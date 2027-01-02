// Run the complete PDF transport and preview paths against an in-memory
// nsIWebSocketChannel. No browser, network, library, account, or real paper.
"use strict";
const {test}=require("node:test");
const assert=require("node:assert/strict");
const {createHash}=require("node:crypto");
const {readFileSync}=require("node:fs");
const {join}=require("node:path");
const Leaf=require("../src/core");
const source=name=>readFileSync(join(__dirname,"..","src",name+".js"),"utf8");
const cfg=Leaf.config({kind:"chatgpt",client:"fixture-actor",model:"demo",effort:"medium"});
const ready=(id,text)=>({type:"response.completed",response:{id,status:"completed",output:[{content:[{type:"output_text",text}]}]}});
const rejected={type:"error",status:400,error:{type:"invalid_request_error",message:"Unsupported parameter: stream_id. private-error-detail"}};
const digest=bytes=>createHash("sha256").update(bytes).digest("hex");
const task=()=>({controller:new AbortController(),check(){}});
function fixture(replies){
  const frames=[],posts=[],connections=[],observers=new Set(),auth=[];
  const Services={
    io:{newURI:spec=>({spec})},scriptSecurityManager:{getSystemPrincipal:()=>({})},
    obs:{addObserver:f=>observers.add(f),removeObserver:f=>observers.delete(f)}
  };
  const interfaces={nsILoadInfo:{},nsIContentPolicy:{TYPE_WEBSOCKET:3},nsIRequest:{LOAD_ANONYMOUS:1}};
  const channel=()=>({
    httpChannelId:connections.length+101,
    loadInfo:{externalContentPolicyType:3,triggeringPrincipal:{isSystemPrincipal:true}},
    initLoadInfo(){},close(){this.closed=true;},
    asyncOpen(uri,origin,attrs,b,listener){
      connections.push(this);this.URI=uri;
      const target={spec:"https://api.openai.com/v1/responses"};
      const http={URI:target,originalURI:target,channelId:this.httpChannelId,loadInfo:this.loadInfo,
        QueryInterface(){return this;},setRequestHeader(name,value){auth.push([name,value]);},cancel(){throw Error("incorrect origin");}};
      for(const observe of [...observers])observe(http);
      listener.onStart();
      this.sent=events=>{for(const event of events)listener.onMessageAvailable(null,JSON.stringify(event));};
    },
    sendMsg(raw){
      const frame=JSON.parse(raw);frames.push(frame);
      const list=replies.shift()||[];
      // The account rejects named streams even if the rest of the payload is valid.
      const result=Object.hasOwn(frame,"stream_id")?[rejected]:list;
      queueMicrotask(()=>this.sent(result));
    }
  });
  const Components={interfaces,classes:{"@mozilla.org/network/protocol;1?name=wss":{createInstance:channel}}};
  const data=Buffer.from("%PDF-1.6\nexample\n%%EOF");
  const item={key:"A",isPDFAttachment:()=>true,getFilePathAsync:async()=>"/fixture/only.pdf"};
  const Zotero={Items:{getAsync:async n=>n===1?item:null},debug:()=>{}};
  const IOUtils={stat:async()=>({size:data.length,lastModified:data[10]}),read:async()=>data};
  const config={...cfg};
  const Bridge={task,options:()=>({...config}),pdfPages:async()=>[1,2]};
  const Archive={digest,provider:()=>"-",route:(s,c)=>[s.topic,c.client,c.model,s.scope].join("/")};
  const Rich={markers:()=>""};
  class LeafPanel{}
  const node=()=>({events:{},append(){},replaceChildren(){},focus(){},addEventListener(k,fn){this.events[k]=fn;}});
  const label=(target,icon,text)=>{target.textContent=text;};
  const factory=new Function("Leaf","Zotero","IOUtils","Bridge","Archive","Components","Services","LeafPanel","Rich","el","label",
    ["services","chatgpt","live","pdf","reading","workspace"].map(source).join("\n")+"\nreturn {GPT,LivePDF,Papers,Reading};");
  const {GPT,LivePDF,Papers,Reading}=factory(Leaf,Zotero,IOUtils,Bridge,Archive,Components,Services,LeafPanel,Rich,node,label);
  GPT.withAccess=(_client,_job,run)=>run("mock");
  GPT.complete=async(c,m)=>{posts.push(GPT.payload(c.model,m,c.effort));return "confirmed";};
  const state=topic=>({tab:"chat",paper:{id:1,pdfID:1,title:"Sample",link:"zotero://open-pdf/library/items/A"},scope:"paper",method:"live",turns:[],question:"demo",follow:false,topic});
  const s=state("first"),elements={};
  const panel=Object.assign(new LeafPanel(),{
    s,visible:true,$:id=>elements[id]??=node(),safely:fn=>fn(),reviewList:()=>false,afterCover(){},
    drawPapers(){},drawTurns(){},updateScope(){},updateControls(){},topicChanged(){},storeTurn(){},
    notice(text){this.failedState=null;this.message=text;}
  });
  panel.bindWorkspace();
  const prepare=(who=s)=>Reading.packet(null,who,config,who.question,task());
  const send=(p,who=s,yes=true)=>Papers.send(who,config,p,task(),yes,()=>{});
  const click=id=>panel.$(id).events.click();
  return {GPT,LivePDF,prepare,send,frames,posts,connections,auth,observers,s,state,panel,click,config,data};
}
test("account socket uses default stream for the PDF and reuses that response for the next question",async t=>{
  const f=fixture([[{...ready("wrong","ignore"),stream_id:"other"},ready("first-id","first")],[ready("second-id","second")]]);
  t.after(()=>f.LivePDF.stop());
  const p=await f.prepare();
  await assert.rejects(f.send(p,f.s,false),/确认/);
  assert.equal(f.connections.length,0);
  assert.equal(await f.send(p),"first");
  f.s.question="second question";
  const q=await f.prepare();
  assert.equal(q.pdf.count,0);
  assert.equal(await f.send(q,f.s,false),"second");
  assert.deepEqual(f.auth,[["Authorization","Bearer mock"]]);
  assert.equal(f.connections.length,1);assert.equal(f.observers.size,0);
  assert.equal(f.frames.length,2);assert.equal(f.posts.length,0);
  const [initial,follow]=f.frames;
  for(const r of f.frames){
    assert.equal(r.type,"response.create");assert.equal(r.store,false);
    for(const k of ["stream_id","stream","background"])assert.equal(Object.hasOwn(r,k),false);
  }
  assert.equal(initial.input[0].content[0].file_data,"data:application/pdf;base64,"+f.data.toString("base64"));
  assert.deepEqual(follow.input,[{role:"user",content:"second question"}]);
  assert.equal(follow.previous_response_id,"first-id");
  assert.doesNotMatch(JSON.stringify(follow),/file_data|input_file|base64/);
});
test("two topics on the same paper use independent connections without named streams",async t=>{
  const f=fixture([[ready("one","a")],[ready("two","b")],[ready("three","c")]]);
  t.after(()=>f.LivePDF.stop());
  const other=f.state("other");
  await f.send(await f.prepare());
  await f.send(await f.prepare(other),other);
  await f.send(await f.prepare(),f.s,false);
  assert.equal(f.connections.length,2);
  assert.equal(f.frames[2].previous_response_id,"one");
  assert.equal(f.frames[1].previous_response_id,undefined);
});
test("first-turn rejection lets the user check the same complete PDF before a separate HTTP confirmation",async()=>{
  const f=fixture([[rejected]]),p=f.panel;
  await p.ask();assert(p.previewData);assert.equal(f.frames.length,0);
  assert.match(p.$("preview-size").textContent,/附加文字/);
  p.$("pdf-low").checked=true;p.$("pdf-low").events.change();
  await f.click("preview-send");
  assert.equal(f.s.question,"demo");assert.equal(f.s.turns.length,0);
  assert.match(p.message,/参数.*400/);assert.doesNotMatch(p.message,/private-error-detail/);
  assert.equal(p.$("notice-recover").textContent,"预览单次发送");
  assert.equal(f.frames.length,1);assert.equal(f.posts.length,0);
  assert(f.connections[0].closed);
  await f.click("notice-recover");
  assert.equal(f.posts.length,0);assert.equal(f.frames.length,1);
  assert(p.previewData.packet.pdf.once);assert(p.$("pdf-once").checked);assert(p.$("pdf-low").checked);
  assert.equal(p.$("preview-send").textContent,"确认发送 PDF");
  await f.click("preview-send");
  assert.equal(f.posts.length,1);assert.equal(f.frames.length,1);
  assert.deepEqual(f.posts[0].input,f.frames[0].input);
  assert.equal(f.s.method,"local");assert.equal(f.s.turns[0].answer,"confirmed");
});
test("account or document changes after a refusal cannot silently redirect or resend a PDF",async()=>{
  for(const change of ["client","file","question","cancel"]){
    const f=fixture([[rejected]]);
    await f.panel.ask();await f.click("preview-send");
    if(change==="client"){f.config.client="other-account";assert.throws(()=>f.click("notice-recover"),/已变化/);}
    if(change==="file"){f.data[10]^=1;await f.click("notice-recover");assert.match(f.panel.message,/已变化/);}
    if(change==="question"){f.s.question="edited";await f.click("notice-recover");}
    if(change==="cancel"){await f.click("notice-recover");await f.click("preview-edit");}
    assert(!f.panel.previewData);assert.equal(f.posts.length,0);assert.equal(f.frames.length,1);
  }
});
test("quota, permission, context and follow-up errors do not turn into a duplicate file request",async()=>{
  for(const [status,code] of [[429,"usage_limit"],[403,"forbidden"],[400,"context_length_exceeded"]]){
    const f=fixture([[{type:"error",status,error:{code}}]]);
    await f.panel.ask();await f.click("preview-send");
    assert.notEqual(f.s.failed.recovery,"once");
    assert.equal(f.frames.length,1);assert.equal(f.posts.length,0);
  }
  const f=fixture([[ready("one","a")],[rejected]]);
  await f.send(await f.prepare());
  await assert.rejects(f.send(await f.prepare(),f.s,false),e=>e.recovery!=="once");
  assert.equal(f.posts.length,0);assert.equal(f.frames.length,2);
  assert.doesNotMatch(JSON.stringify(f.frames[1]),/file_data/);
});
test("PDF socket removes the first-answer timeout and any previous idle timer while responding",async t=>{
  const f=fixture([[ready("one","first")],[{type:"response.output_text.delta",delta:"start"}]]);
  t.after(()=>f.LivePDF.stop());
  const p=await f.prepare();await f.send(p);
  const idle=f.LivePDF.status(p.pdf.key).expire;
  assert(idle);
  f.s.question="a second question";
  const second=f.send(await f.prepare(),f.s,false);
  await new Promise(resolve=>setImmediate(resolve));
  const live=f.LivePDF.status(p.pdf.key);
  assert.equal(live.expire,null);
  assert.equal(live.active.answer,"start");
  assert.equal(live.active.job.onOutput,undefined);
  f.connections[0].sent([ready("two","start and finish")]);
  assert.equal(await second,"start and finish");
  assert(live.expire);assert.notEqual(live.expire,idle);
  assert.equal(f.frames.length,2);
  assert.doesNotMatch(JSON.stringify(f.frames[1]),/file_data|input_file/);
});
test("an interrupted PDF answer keeps the final delta exactly once without retrying or reuploading",async()=>{
  const f=fixture([[{type:"response.output_text.delta",delta:"first "},
    {type:"response.output_text.delta",delta:"last bit"},rejected]]);
  const stored=[];
  f.panel.storeTurn=(s,t)=>stored.push(t);
  await f.panel.ask();await f.click("preview-send");
  assert.equal(f.s.question,"demo");
  assert.equal(f.s.turns.length,1);assert.deepEqual(stored,f.s.turns);
  assert.equal(stored[0].answer,"first last bit");assert.equal(stored[0].interrupted,true);
  assert.equal(f.s.method,"local");assert.equal(f.s.liveKey,null);
  assert.equal(f.frames.length,1);assert.equal(f.posts.length,0);
  assert.equal(f.s.failed.interrupted,true);assert.notEqual(f.s.failed.recovery,"once");
  assert.doesNotMatch(f.s.failed.message,/private-error-detail/);
});
test("single-send PDF preserves a server-truncated answer and returns to local text",async()=>{
  const f=fixture([]),p=f.panel;
  f.GPT.complete=async(c,m,job)=>{
    assert.equal(job.type,"chat");assert.equal(m.at(-1).content[0].type,"input_file");
    const data={type:"response.incomplete",response:{incomplete_details:{reason:"max_output_tokens"},
      output:[{type:"message",content:[{type:"output_text",text:"output in the terminal event"}]}]}};
    return f.GPT.stream(new Response("data: "+JSON.stringify(data)+"\n\n"),job,true);
  };
  await p.ask();p.$("pdf-once").checked=true;p.$("pdf-once").events.change();
  await f.click("preview-send");
  assert.equal(f.frames.length,0);assert.equal(f.s.turns.length,1);
  const [partial]=f.s.turns;
  assert(partial.interrupted);assert.equal(partial.answer,"output in the terminal event");
  assert.match(partial.label,/单次发送/);assert.equal(f.s.method,"local");
  assert.match(p.message,/输出上限/);
});
test("manual Stop during PDF streaming keeps the answer in its original topic and leaves a newer draft intact",async()=>{
  const f=fixture([[{type:"response.output_text.delta",delta:"keep this"}]]);
  await f.panel.ask();
  const result=f.click("preview-send");
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(f.s.job.partialText,"keep this");
  const other=f.panel.s=f.state("other");
  f.s.question="already editing";
  f.s.job.stopped=true;f.s.job.controller.abort();
  await result;
  assert.equal(f.s.question,"already editing");
  assert.equal(f.s.turns[0].answer,"keep this");assert(f.s.turns[0].interrupted);
  assert.equal(f.s.failed,null);assert.equal(other.turns.length,0);assert(f.connections[0].closed);
});
