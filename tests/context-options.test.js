// All providers, item identifiers and key events are local fixtures.
"use strict";
const {test}=require("node:test");
const assert=require("node:assert/strict");
const {readFileSync}=require("node:fs");
const {join}=require("node:path");
const Leaf=require("../src/core.js");
const code=name=>readFileSync(join(__dirname,"../src",name+".js"),"utf8");
const api={api:"https://example.invalid/v1",model:"sample",effort:"high",autoFollow:false};
const account={kind:"chatgpt",client:"local-user",model:"sample",effort:"high"};
test("上下文设置接受六档原文和五档历史，不把字符上限发给模型",()=>{
  for(const service of [account,api]){
    const cfg=Leaf.config(service);
    assert.equal(cfg.limit,24000);
    assert.equal(Leaf.depth(cfg),2);assert.equal(Leaf.depth(cfg,true),4);
    for(const limit of [8000,24000,60000,120000,240000,480000]){
      for(const depth of [2,4,8,12,24]){
        const next=Leaf.config({...cfg,limit:String(limit),depth:String(depth)});
        assert.equal(next.limit,limit);assert.equal(Leaf.depth(next,true),depth);
        assert.equal(Leaf.depth(next),depth);assert.deepEqual(Leaf.config(next),next);
      }
    }
    for(const depth of [null,-1,1,5,50,"auto",80000]){
      const next=Leaf.config({...cfg,limit:987654321,depth});
      assert.deepEqual(next,cfg);
    }
  }
});
test("快捷设置只写本机原配置，不读写密钥或拉取模型列表",()=>{
  for(const service of [api,account]){
    const original=Leaf.config(service);
    let text=JSON.stringify(original);
    const prefs={getStringPref:()=>text,setStringPref(key,value){
      assert.equal(key,"extensions.paperleaf.settings");text=value;
    }};
    const bridge=new Function("Leaf","Services","Transport",code("zotero")+"\nreturn Bridge;")(Leaf,{prefs},{});
    bridge.setContext("480000","24");
    assert.deepEqual(JSON.parse(text),{...original,limit:480000,depth:24});
    bridge.setContext("24000","auto");assert.deepEqual(JSON.parse(text),original);
  }
});
test("长对话有总量限制，保留首尾、最近轮次和 Unicode 字符边界",()=>{
  for(const [depth,cap] of [[8,24000],[12,36000],[24,64000]]){
    const rows=Array.from({length:36},(_,i)=>({seq:i+1,question:"Q"+"🪴".repeat(3000)+"?",answer:"A"+"🌿".repeat(16000)+"!"}));
    const snapshot=rows.map(t=>t.answer);
    const selected=Leaf.fitHistory(rows,{depth});
    assert.equal(selected.length,depth);
    assert.equal(selected[0].seq,37-depth);
    const total=selected.reduce((sum,x)=>sum+x.question.length+x.answer.length,0);
    assert(total<=cap&&total>=cap-4*depth);
    for(const x of selected){
      assert(x.question.startsWith("Q")&&x.question.endsWith("?"));
      assert(x.answer.startsWith("A")&&x.answer.endsWith("!"));
      assert.match(x.answer,/节选/);
      for(const t of [x.question,x.answer])assert.equal(Buffer.from(t).toString(),t);
    }
    assert.deepEqual(rows.map(t=>t.answer),snapshot);
  }
});
test("默认问答长度与旧版一致，长模式能保留更多完整问题",()=>{
  const rows=Array.from({length:30},(_,i)=>({question:"开始 "+i+" "+"Q".repeat(2000),answer:"A".repeat(6500)}));
  const old=Leaf.historyMessages(rows);
  assert.equal(old.length,4);assert.equal(old[0].content.length,1200);assert.equal(old[1].content.length,2400);
  assert.equal(Leaf.fitHistory(rows,{},true).length,4);
  const wide=Leaf.historyMessages(rows.slice(-2),{depth:12});
  assert.equal(wide[0].content,rows[28].question);assert.equal(wide[1].content,rows[28].answer);
});
test("PDF、上下文、权限、断线、用量和输出截断各自提供安全提示",()=>{
  const cases=[
    [413,"","size","text"],[400,"file_too_large","size","text"],
    [400,"maximum context length","context","text"],[0,"context_length_exceeded","context","text"],
    [422,"input_file","unsupported","text"],[400,"invalid_file_type","unsupported","text"],
    [400,"unsupported_file","unsupported","text"],[400,"encrypted document","file","text"],
    [400,"unrecognized parameter input[0].content[0].detail","detail","text"],
    [400,"previous_response_not_found","disconnected","text"],[429,"rate_limit_exceeded","usage",""],
    [429,"Request too large for model on tokens per min","tokens","text"],[404,"model_not_found","access",""],
    [400,"output_length_exceeded","output",""],[400,"model does not support image inputs","unsupported","text"]
  ];
  for(const [status,code,kind,recovery] of cases){
    const e={code,message:"private-provider-value "+code};
    for(const wrapped of [{error:e},{response:{error:e}}]){
      assert.throws(()=>Leaf.checkProblem(wrapped,status,true,true),ex=>{
        assert(ex instanceof Leaf.UserError);assert.equal(ex.kind,kind,code);
        assert.equal(ex.recovery,recovery,code);assert.doesNotMatch(ex.message,/private-provider-value/);
        return true;
      });
    }
  }
  assert.throws(()=>Leaf.checkProblem({error:{code:"context_length_exceeded"}},400,false,true),
    ex=>ex.recovery==="compact"&&ex.kind==="context");
  assert.throws(()=>Leaf.checkProblem({response:{incomplete_details:{reason:"max_output_tokens"}}}),ex=>ex.kind==="output");
  assert.throws(()=>Leaf.checkProblem(null,413,false),ex=>ex.kind==="size"&&ex.recovery==="compact");
  for(const status of [401,402,403])assert.doesNotThrow(()=>Leaf.checkProblem({error:"input_file"},status,true));
  assert.doesNotThrow(()=>Leaf.checkProblem({error:{param:"reasoning_effort"}},400,true,true));
});
function keys(){
  const nodes=new Map(),events={},calls=[];
  const $=id=>{
    if(!nodes.has(id))nodes.set(id,{hidden:true,addEventListener(){}});
    return nodes.get(id);
  };
  const root={addEventListener(id,fn){events[id]=fn;},querySelectorAll(){return [];}};
  const view={$,root,s:{tab:"chat"},bindContext(){},safely(fn){fn();},ask(){calls.push("ask");},translate(){calls.push("translate");}};
  const Panel=new Function("Leaf",code("panel")+"\nreturn LeafPanel;")(Leaf);
  Panel.prototype.bind.call(view);
  const dispatch=(id,props={})=>{
    let prevented=false;
    events.keydown({target:$(id),key:"Enter",preventDefault(){prevented=true;},stopPropagation(){},...props});
    return prevented;
  };
  return {dispatch,calls,view,events,$};
}
test("仅聊天输入框的 Enter 发送，换行、中文输入法和长按不会误发",()=>{
  const {dispatch,calls,events}=keys();
  for(const props of [{shiftKey:true},{altKey:true},{isComposing:true},{keyCode:229},{defaultPrevented:true}]){
    assert.equal(dispatch("ask",props),false);
  }
  events.compositionstart();assert.equal(dispatch("ask"),false);events.compositionend();
  assert.equal(dispatch("ask",{repeat:true}),true);
  for(const id of ["note-title","draft","original","topic-search","history-depth","key","preview-send"])assert.equal(dispatch(id),false);
  assert.deepEqual(calls,[]);
  for(const props of [{},{ctrlKey:true},{metaKey:true}])assert(dispatch("ask",props));
  assert.deepEqual(calls,["ask","ask","ask"]);
});
test("预览、设置、历史、已有回答生成时 Enter 不会触发提交或停止",()=>{
  const {dispatch,calls,view}=keys();
  for(const k of ["previewData","setup","picker","archiving"]){view[k]={};dispatch("ask");view[k]=null;}
  view.s.choosing=true;dispatch("ask");view.s.choosing=false;
  view.s.job={type:"chat"};dispatch("ask");view.s.job=null;
  view.s.tab="translate";dispatch("ask");dispatch("original");assert.deepEqual(calls,[]);
  dispatch("original",{metaKey:true});assert.deepEqual(calls,["translate"]);
});
