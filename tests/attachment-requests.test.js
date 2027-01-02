// Exercise the request boundary without a real Zotero profile, file, socket or account.
"use strict";
const {test}=require("node:test");
const assert=require("node:assert/strict");
const {readFileSync}=require("node:fs");
const {join}=require("node:path");
const Leaf=require("../src/core.js");
const code=name=>readFileSync(join(__dirname,"../src",name+".js"),"utf8");
const cfg=Leaf.config({kind:"chatgpt",client:"test-identity",model:"model",effort:"high"});
const job={check(){}};
const paper={pdfID:42,title:"Synthetic",link:"zotero://open-pdf/library/items/DEMO"};
function fixture(){
  const data=new TextEncoder().encode("%PDF-1.4\nsynthetic fixture\n%%EOF");
  const stat={size:data.length,lastModified:20};
  const item={isPDFAttachment:()=>true,key:"DEMO",getFilePathAsync:async()=>"/private/test.pdf"};
  const state={paper,method:"live",turns:[],scope:"paper"};
  const reads=[],http=[],live=[];
  const Zotero={Items:{getAsync:async id=>id===42?item:null}};
  const IOUtils={stat:async()=>stat,read:async()=>{reads.push(1);return data;}};
  const Bridge={pdfPages:async()=>[1,2,3,4],keyFor:()=>{throw Error("no API key on account path");}};
  const Archive={route:()=>"route",digest:x=>Buffer.from(x).toString("hex")};
  const factory=new Function("Leaf","Zotero","IOUtils","Bridge","Archive",
    ["chatgpt","reading","live","pdf"].map(code).join("\n")+"\nreturn {GPT,Reading,LivePDF,Papers};");
  const {GPT,Reading,LivePDF,Papers}=factory(Leaf,Zotero,IOUtils,Bridge,Archive);
  GPT.complete=async(conf,messages)=>{http.push(GPT.payload(conf.model,messages,conf.effort));return "HTTP";};
  LivePDF.send=async(s,conf,p,j,files)=>{live.push(LivePDF.frame(conf,p.messages,files,p.pdf.previous));return "WebSocket";};
  const make=()=>Reading.packet(null,state,cfg,"question",job);
  const send=(p,confirmed=true)=>Papers.send(state,cfg,p,job,confirmed);
  return {state,stat,reads,http,live,data,make,send,LivePDF,Papers};
}
test("50 MB 单文件边界在读取文件内容前阻止上传，提示可改用文字",async()=>{
  for(const size of [50000000,50000001,83886080]){
    const f=fixture();f.stat.size=size;
    await assert.rejects(f.make(),ex=>ex.kind==="size"&&ex.recovery==="text"&&/50 MB/.test(ex.message));
    assert.equal(f.reads.length+f.http.length+f.live.length,0);
    assert.equal(f.state.method,"live");
  }
});
test("PDF 预览仅在本机进行，显示页数和体积，默认无图片参数和单次发送",async()=>{
  const f=fixture(),packet=await f.make();
  assert.equal(packet.pdf.low,false);assert.equal(packet.pdf.once,false);
  assert.equal(packet.pdf.count,1);assert.match(packet.brief[0].amount,/4 页.*KB/);
  assert.match(f.Papers.explain(packet.pdf),/ChatGPT.*每页图片/);
  assert.equal(f.http.length+f.live.length,0);
  await assert.rejects(f.send(packet,false),/确认/);
  assert.equal(f.http.length+f.live.length,0);
  assert.equal(await f.send(packet),"WebSocket");
  assert(!("detail" in f.live[0].input[0].content[0]));
  assert.equal(f.http.length,0);
});
test("显式单次发送走同一账号的 HTTP，请求无文件编号、旧连接或本机路径",async()=>{
  const f=fixture(),packet=await f.make();
  packet.pdf.once=packet.pdf.low=true;
  await assert.rejects(f.send(packet,false),/确认/);assert(!f.http.length&&!f.live.length);
  assert.equal(await f.send(packet),"HTTP");
  assert.equal(f.live.length,0);assert.equal(f.http.length,1);
  const r=f.http[0],file=r.input.at(-1).content[0];
  assert.equal(file.type,"input_file");assert.equal(file.detail,"low");
  assert.equal(file.file_data,"data:application/pdf;base64,"+Buffer.from(f.data).toString("base64"));
  assert.equal(r.input.at(-1).content[1].type,"input_text");assert(r.stream&&!r.store);
  assert.doesNotMatch(JSON.stringify(r),/file_id|previous_response_id|zotero:|private|test-identity|\/files/);
  assert.equal(typeof packet.messages.at(-1).content,"string");
});
test("低细节只用于第一帧，后续仅带响应编号和新问题，不能改成单次重传",async()=>{
  const f=fixture(),packet=await f.make();
  packet.pdf.low=true;await f.send(packet);
  assert.equal(f.live[0].input.at(-1).content[0].detail,"low");
  f.LivePDF.status=()=>({owner:f.state,previous:"resp_fixture"});
  const follow=await f.make();assert.equal(follow.pdf.count,0);
  assert.match(f.Papers.explain(follow.pdf),/只发新问题/);
  await f.send(follow,false);assert.equal(f.live.length,2);
  assert.equal(f.live[1].previous_response_id,"resp_fixture");
  assert.doesNotMatch(JSON.stringify(f.live[1]),/input_file|file_data|detail/);
  for(const option of ["once","low"]){
    follow.pdf[option]=true;
    await assert.rejects(f.send(follow),/已连接/);follow.pdf[option]=false;
  }
  assert.equal(f.live.length,2);assert.equal(f.http.length,0);
});
test("单次发送前附件被替换或者出现了连接时中止，不转发内容",async()=>{
  for(const mode of ["bytes","live"]){
    const f=fixture(),packet=await f.make();
    packet.pdf.once=true;
    if(mode==="bytes")f.data[10]^=1;
    else f.LivePDF.status=()=>({owner:f.state,previous:"another"});
    await assert.rejects(f.send(packet),/改变|重新核对/);
    assert.equal(f.http.length+f.live.length,0);
  }
});
