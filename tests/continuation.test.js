// Plain Node, no profile or network. Synthetic Zotero item links only.
const {test}=require("node:test");
const assert=require("node:assert/strict");
const {readFileSync}=require("node:fs");
const {join}=require("node:path");
const {createHash}=require("node:crypto");
const Leaf=require("../src/core");
const source=name=>readFileSync(join(__dirname,"../src",name+".js"),"utf8");
const src=["chatgpt","zotero","search","archive","live","pdf","reading"].map(source).join("\n")+
  "\n"+source("library").split("Object.assign(LeafPanel")[0];
function harness(){
  const Components={classes:{"@mozilla.org/security/hash;1":{createInstance:()=>({
    init(){this.h=createHash("sha256");},update(bytes){this.h.update(bytes);},finish(){return this.h.digest("latin1");}
  })}},interfaces:{nsICryptoHash:{}}};
  const vault={secret:"test-only",get(){return this.secret;}};
  const out=new Function("Leaf","Components","Transport","Vault",src+
    "\nreturn {Archive,PassageSearch,Papers,LivePDF,GPT,Reading,Bridge,ArchiveUI};")(Leaf,Components,{},vault);
  return {...out,vault};
}
const {Archive:A,PassageSearch:S,Papers:P,LivePDF:L,Reading:R,ArchiveUI:UI}=harness();
const paper=(n,code="")=>({id:n,pdfID:n+10,parentID:n,title:"论文"+n,code,abstract:"local-abstract",
  link:"zotero://open-pdf/library/items/PDF"+n,itemLink:"zotero://select/library/items/BOOK"+n});
const group=(...ids)=>({multi:true,docs:ids.map((n,i)=>paper(n,R.code(i)))});
const state=()=>({paper:group(1,2),included:new Set(["A","B"]),scope:"mixed",method:"local",turns:[]});
const cfg={api:"https://api.openai.com/v1/chat/completions",model:"demo",limit:24000,effort:"high"};
const gpt={kind:"chatgpt",client:"sample",api:"https://api.openai.com/v1/responses",model:"demo",effort:"high"};
const prior={question:"请详细解释方法。",answer:"主要见 [p.1]。",cited:[{code:"",pages:new Set([1])}]};
const text=[{role:"system",content:"instructions"},{role:"user",content:"previous question"},
  {role:"assistant",content:"previous answer"},{role:"user",content:"new question"}];
test("single and multi-paper history is stable across sort, title and numerical ID changes",()=>{
  assert.equal(A.key(group(1,2)),A.key(group(2,1)));
  assert.equal(A.key(paper(1)),A.key({...paper(1),id:30,title:"changed"}));
  assert.notEqual(A.key(paper(1)),A.key(paper(2)));
  assert.notEqual(A.key(group(1,2)),A.key(group(1,3)));
  assert.notEqual(A.key(group(1,2)),A.key(paper(1)));
  assert.notEqual(A.key(paper(1)),A.key({...paper(1),link:paper(2).link}));
  assert.notEqual(A.key(paper(1)),A.key({...paper(1),link:paper(1).link.replace("library","groups/1")}));
});
test("a restored group keeps the saved letters, source links and original page numbers",()=>{
  const docs=group(1,2).docs.map(A.record);
  const p=A.order(group(2,1),docs);
  assert.deepEqual(p.docs.map(d=>[d.id,d.code]),[[1,"A"],[2,"B"]]);
  const src=R.source(p.docs[1],[1,3],"PDF");
  const stored=A.entry({...prior,cited:[src],sources:[src],answer:"参见 [B p.3]"});
  const restored=A.decode(JSON.stringify(stored),p);
  assert.deepEqual([...restored.sources[0].pages],[1,3]);
  assert.equal(restored.cited[0].pdfID,p.docs[1].pdfID);
  assert.equal(restored.cited[0].code,"B");
  assert.equal(A.decode("{broken",p),null);
  assert.deepEqual(A.decode(JSON.stringify(stored),paper(1)).sources,[]);
  assert.deepEqual(A.order(group(1,2),[docs[1],docs[1]]).docs.map(d=>d.id),[1,2]);
});
test("the local history serializer keeps answers and citations, not extracted text, tokens or request data",()=>{
  const selection={page:4,text:"PRIVATE-SELECTED"};
  const doc={...paper(1),secret:"PRIVATE-KEY",file_data:"PRIVATE-PDF",body:"PRIVATE-REQUEST"};
  const saved=A.entry({...prior,selection,signature:selection,channel:A.route({paper:doc,scope:"selection",selection},cfg),
     sources:[{...doc,pages:[1,2]}],cited:[],fileid:"PRIVATE-HANDLE",apiKey:"PRIVATE-SECRET",previous:"PRIVATE-RESPONSE"});
  const raw=JSON.stringify(saved);
  assert.doesNotMatch(raw,/PRIVATE|local-abstract|test-only|file_data|signature|apiKey/);
  assert.match(saved.channel,/^[a-f0-9]{64}$/);
  assert.equal(saved.answer,prior.answer);
});
test("context is isolated by included documents, selected text, service, key and model",()=>{
  const {Archive,Reading,vault}=harness(),s=state(),key=Archive.route(s,cfg);
  s.turns.push({...prior,channel:key});
  assert.equal(Reading.history(s,cfg).length,1);
  s.included.delete("B");assert.equal(Reading.history(s,cfg).length,0);s.included.add("B");
  assert.equal(Reading.history(s,{...cfg,model:"other"}).length,0);
  assert.equal(Reading.history(s,gpt).length,0);
  assert.equal(Reading.history(s,{...cfg,effort:"low"}).length,1);
  vault.secret="other key";assert.equal(Reading.history(s,cfg).length,0);
  const selection={scope:"selection",paper:paper(2),selection:{text:"abcdef",page:2}};
  assert.notEqual(Archive.route(selection,cfg),Archive.route({...selection,selection:{text:"abc",page:2}},cfg));
});
test("all local turns stay readable while a request uses only recent relevant excerpts",()=>{
  const s=state(),key=A.route(s,cfg);
  s.turns=Array.from({length:40},(_,i)=>({...prior,question:"Q"+i,answer:"A".repeat(3600),channel:key}));
  s.turns.push({...prior,channel:"foreign"});
  const list=R.history(s,cfg);
  assert.deepEqual(list.map(t=>t.question),["Q38","Q39"]);
  assert.equal(R.historyMessages(list)[1].content.length,2400);
  assert.equal(s.turns.length,41);
  const f=R.onlyHistory(list,"继续");
  assert.equal(f.size,0);assert.equal(f.messages.length,6);
  assert.throws(()=>R.onlyHistory([],"empty"),/没有可沿用/);
});
test("filter history by type, Chinese recent question or case-insensitive title",()=>{
  const rows=[{docs:[{title:"Radiology"}],question:"解释概念"},{docs:[{title:"中文"},{title:"English"}],question:"比较结论"}];
  assert.deepEqual(UI.filter(rows,"all","radIO"),[rows[0]]);
  assert.deepEqual(UI.filter(rows,"multi","比较"),[rows[1]]);
  assert.deepEqual(UI.filter(rows,"single",""),[rows[0]]);
  assert.deepEqual(UI.filter(rows,"multi","RADIO"),[]);
});
test("a ChatGPT session attaches the PDF only to the first response.create",()=>{
  const inputs=[{type:"input_file",filename:"paper.pdf",file_data:"data:application/pdf;base64,JVBER"}];
  const initial=L.frame(gpt,text,inputs,null);
  assert.equal(initial.type,"response.create");assert.equal(initial.store,false);
  assert.equal(initial.reasoning.effort,"high");assert.equal(initial.stream,undefined);
  assert.equal(initial.input.at(-1).content[0].type,"input_file");
  assert.equal(initial.input.at(-1).content.at(-1).text,"new question");
  const follow=L.frame(gpt,text,inputs,"resp_7");
  assert.deepEqual(follow.input,[text.at(-1)]);
  assert.equal(follow.previous_response_id,"resp_7");
  assert.doesNotMatch(JSON.stringify(follow),/input_file|file_data|previous question|previous answer/);
  assert.equal(text[3].content,"new question");
});
test("lost ChatGPT connection never silently recreates a session or uploads again",async()=>{
  await assert.rejects(L.send({},gpt,{pdf:{key:"absent",previous:"resp_lost"}},{},[],null),/没有自动重传/);
  await assert.rejects(P.send({method:"live"},gpt,{pdf:{mode:"live",count:1}},{},false),/需要先确认/);
});
test("file IDs are reused by digest with short-lived, missing and duplicate cases handled",()=>{
  const rows=[{hash:"a",fileid:"file-a",expires:0},{hash:"b",fileid:"file-b",expires:1},
    {hash:"c",fileid:"file-c",expires:Math.floor(Date.now()/1000)+29}];
  const plans=P.plans(["a","b","c","d","a"].map(hash=>({hash})),rows);
  assert.deepEqual(plans.map(p=>p.fileid),["file-a","","","","file-a"]);
  assert.deepEqual(plans.map(p=>p.duplicate),[false,false,false,false,true]);
  assert.notEqual(A.digest(new Uint8Array([1,2])),A.digest(new Uint8Array([1,3])));
});
test("API requests contain references to PDF files only and never forward them to compatible services",()=>{
  assert.equal(P.channel(cfg),"api");assert.equal(P.channel(gpt),"live");
  for(const api of ["https://api.openai.com.other.test/v1/chat/completions","http://localhost:11434/v1/chat/completions","https://example.invalid/chat/completions"]){
    assert.equal(P.channel({api}),"");assert.throws(()=>P.account({api}));
  }
  const request=P.apiInput(text,["file-1","file-2"]);
  assert.deepEqual(request.at(-1).content,[{type:"file",file:{file_id:"file-1"}},{type:"file",file:{file_id:"file-2"}},{type:"text",text:"new question"}]);
  assert.doesNotMatch(JSON.stringify(request),/file_data|base64/);
  const {Papers,vault}=harness(),key=Papers.account(cfg);
  vault.secret="other-account";assert.notEqual(key,Papers.account(cfg));
  vault.secret="";assert.throws(()=>Papers.account(cfg),/密钥/);
});
test("binary PDFs are preserved across base64 chunk boundaries",()=>{
  for(const n of [1,2,3,24575,24576,24577,60002]){
    const bytes=Uint8Array.from({length:n},(_,i)=>(i*17)%256);
    assert.equal(P.base64(bytes),Buffer.from(bytes).toString("base64"));
  }
});
test("Chinese and English page ranges respect multi-document references",()=>{
  assert.deepEqual([...S.requestedPages("文献A 第 3–5 页和 [B p.7]","A")],[3,4,5]);
  assert.deepEqual([...S.requestedPages("文献A 第 3–5 页和 [B p.7]","B")],[7]);
  assert.deepEqual([...S.requestedPages("看看第 3 页和 pp. 6-7")],[3,6,7]);
  const pages=[1,2,3].map(page=>({page,text:"材料"+page+"。".repeat(180)}));
  assert.deepEqual(S.rank(pages,"第 2 页",1000,[prior]).pages.map(p=>p.page),[2]);
  assert.throws(()=>S.rank(pages,"第 9 页",1000,[prior]),/指定页/);
});
test("a Chinese follow-up can find English evidence deep in the paper within its text budget",()=>{
  const pages=Array.from({length:70},(_,i)=>({page:i+1,text:"neutral text. ".repeat(60)}));
  pages[67].text="Discussion. Limitations and future bias. "+"Discussion of limitations. ".repeat(40);
  const result=S.rank(pages,"局限和偏倚是什么？",20000,[prior]);
  assert.equal(result.partial,true);
  assert(result.pages.some(p=>p.page===68&&p.text.includes("limitations")));
  assert(result.size<=4800&&result.size>0);
  assert(S.rank(pages,"future",325,[prior]).size<=325);
  assert.equal(S.index(pages),S.index(pages));
});
test("local multi-paper follow-up uses the requested pages per paper",async()=>{
  const {Reading,Bridge,Archive}=harness(),s=state();
  Bridge.textOf=async id=>[1,2,3].map(page=>({page,text:"doc"+id+" page"+page+" continued ".repeat(150)}));
  s.turns=[{...prior,channel:Archive.route(s,cfg)}];
  const packet=await Reading.packet(null,s,cfg,"A 第2页和 B 第3页的区别",{check(){}});
  assert.equal(packet.count,1);
  assert.deepEqual(packet.sources.map(d=>[d.code,...d.pages]),[["A",2],["B",3]]);
  assert.doesNotMatch(JSON.stringify(packet.messages),/input_file|file_id|base64|doc11 page1|doc12 page2/);
});
