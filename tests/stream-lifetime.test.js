// A synthetic clock and an in-memory SSE feed exercise the production
// request / response code. No logins, HTTP requests, documents or real waits.
"use strict";
const {test}=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),path=require("node:path");
const Leaf=require("../src/core");
const source=name=>fs.readFileSync(path.join(__dirname,"../src",name+".js"),"utf8");
function fixture(){
  let clock=0,id=0,cancelled=0;
  const timers=new Map(),events=[],seen=[],calls=[];
  const later=(fn,ms)=>{timers.set(++id,{fn,at:clock+ms});return id;};
  const clear=k=>timers.delete(k);
  const tick=ms=>{
    const end=clock+ms;
    for(;;){
      const pair=[...timers].sort((a,b)=>a[1].at-b[1].at)[0];
      if(!pair||pair[1].at>end)break;
      timers.delete(pair[0]);clock=pair[1].at;pair[1].fn();
    }
    clock=end;
  };
  const turn=()=>new Promise(resolve=>setImmediate(resolve));
  const send=async(...pieces)=>{
    for(const piece of pieces)events.push(typeof piece==="object"&&!Buffer.isBuffer(piece)?
      Buffer.from("data: "+JSON.stringify(piece)+"\r\n\r\n"):Buffer.from(piece));
    await turn();
  };
  let wake;
  const reader={
    async read(){
      if(!events.length)await new Promise(resolve=>{wake=resolve;});
      const bytes=events.shift();
      return bytes?{done:false,value:bytes}:{done:true};
    },
    cancel(){cancelled++;return new Promise(()=>{});}
  };
  const fetch=async(url,opts)=>{
    calls.push({url,opts});
    opts.signal.addEventListener("abort",()=>wake?.(),{once:true});
    return {ok:true,body:{getReader:()=>reader}};
  };
  const factory=new Function("Leaf","Zotero","Services","setTimeout","clearTimeout","fetch",
    source("services")+"\n"+source("chatgpt")+"\nreturn {Transport,GPT}");
  const {Transport:T,GPT:G}=factory(Leaf,{getMainWindow:()=>({AbortController})},{},later,clear,fetch);
  G.accounts=()=>[];
  const job=Object.assign(T.task(),{type:"chat",preview:v=>seen.push(v)});
  const start=async()=>{
    const result=T.request(job,"mock",{},res=>G.stream(res,job),T.answerTimeout);
    const settled=result.then(answer=>({answer}),error=>({error}));
    await turn();
    return {settled};
  };
  const feed=async(...pieces)=>{const ready=send(...pieces);wake?.();await ready;};
  return {T,G,job,seen,timers,feed,tick,turn,start,calls,cancelled:()=>cancelled};
}
const delta=d=>({type:"response.output_text.delta",delta:d});
const done={type:"response.completed",response:{status:"completed"}};
const message=text=>({type:"message",content:[{type:"output_text",text}]});
test("第一段正文只需在等待期内到达，之后暂停一整天不再计时",async()=>{
  const f=fixture(),{settled}=await f.start();
  f.tick(599999);
  assert.equal(f.timers.size,1);
  await f.feed(delta("已开始"));
  assert.equal(f.timers.size,0);assert.equal(f.job.onOutput,undefined);
  for(let i=0;i<2;i++){
    f.tick(24*60*60*1000);
    assert.equal(f.job.controller.signal.aborted,false);
    await f.feed(delta("。"));
    assert.equal(f.timers.size,0);
  }
  await f.feed(done);
  assert.deepEqual(await settled,{answer:"已开始。。"});
  assert.equal(f.calls.length,1);assert.equal(f.cancelled(),1);
});
test("心跳、空白、状态和内部推理均不是可见回答，十分钟后仍可结束等待",async()=>{
  const f=fixture(),{settled}=await f.start();
  await f.feed(":ping\n\n",{type:"response.in_progress"},{type:"response.reasoning.delta",delta:"private"},delta("\n  "));
  f.tick(180001);assert(!f.job.controller.signal.aborted);
  f.tick(419998);assert(!f.job.controller.signal.aborted);
  f.tick(1);
  const {error}=await settled;
  assert.match(error.message,/10 分钟.*回答正文/);
  assert(f.job.controller.signal.aborted);assert.equal(f.timers.size,0);
  assert.equal(f.seen.join("").trim(),"");
  f.G.outputText(delta("late"),"",f.job);assert.equal(f.seen.join("").trim(),"");
});
test("跨 UTF-8 字节和 CRLF 分块，完成后不等待挂起的连接清理",async()=>{
  const f=fixture(),{settled}=await f.start();
  const block=Buffer.from("data: "+JSON.stringify(delta("公式 $x^2$"))+"\r\n\r\n");
  const cut=block.indexOf(Buffer.from("式"))+1;
  await f.feed(block.subarray(0,cut));
  assert.equal(f.seen.length,0);assert.equal(f.timers.size,1);
  await f.feed(block.subarray(cut,block.length-1));assert.equal(f.timers.size,1);
  await f.feed(block.subarray(-1));assert.equal(f.timers.size,0);
  await f.feed({type:"response.output_text.done",text:"公式 $x^2$ 完成"},done);
  assert.deepEqual(await settled,{answer:"公式 $x^2$ 完成"});
  assert.equal(f.cancelled(),1);
});
test("手动停止在已取消超时后依然生效，迟到的输出不覆盖已收内容",async()=>{
  const f=fixture(),{settled}=await f.start();
  await f.feed(delta("保留"),delta("末尾"));
  assert.equal(f.timers.size,0);
  f.job.cancel();
  assert.match((await settled).error.message,/已停止/);
  await f.feed(delta("迟到"),done);
  assert.deepEqual(f.seen,["保留","保留末尾"]);assert.equal(f.calls.length,1);
});
test("服务返回未完成或输出上限时提取可展示的文字，忽略内部字段",async()=>{
  for(const type of ["response.incomplete","response.failed"]){
    const f=fixture(),{settled}=await f.start();
    await f.feed(delta("前缀"),{type,response:{incomplete_details:{reason:"max_output_tokens"},
      output:[{type:"reasoning",content:[{type:"output_text",text:"private"}]},message("前缀和末尾")]}});
    assert.match((await settled).error.message,/输出上限/);
    assert.deepEqual(f.seen,["前缀","前缀和末尾"]);assert.equal(f.timers.size,0);
  }
});
test("完整消息或 output_text.done 可独立解除计时且不重复拼接",async()=>{
  const f=fixture(),{settled}=await f.start();
  await f.feed({type:"response.output_text.done",text:"内容"});
  assert.equal(f.timers.size,0);
  f.tick(9e7);
  await f.feed({type:"response.completed",response:{output:[message("内容")]}});
  assert.deepEqual(await settled,{answer:"内容"});assert.deepEqual(f.seen,["内容"]);
});
test("同时提问的时钟互相独立，不影响设置等短请求",async()=>{
  const f=fixture(),{settled}=await f.start();
  const other=f.T.task(),config=f.T.task();
  const never=()=>new Promise(()=>{});
  const p=f.T.run(other,never,f.T.answerTimeout).catch(e=>e.message);
  const q=f.T.run(config,never,25000).catch(e=>e.message);
  await f.feed(delta("主问题"));
  assert.equal(f.timers.size,2);
  f.tick(25000);assert.match(await q,/25 秒/);
  f.tick(600000);assert.match(await p,/10 分钟/);
  assert(!f.job.controller.signal.aborted);
  await f.feed(done);assert.deepEqual(await settled,{answer:"主问题"});
  assert.equal(f.timers.size,0);
});
