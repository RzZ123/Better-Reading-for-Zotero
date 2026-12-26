// Any text or account in this file is synthetic. These tests do not open Zotero or a network socket.
const {test}=require("node:test"), assert=require("node:assert/strict");
const fs=require("node:fs"), path=require("node:path"), {createHash}=require("node:crypto");
const Leaf=require("../src/core");
function fixture(){
  const source=name=>fs.readFileSync(path.join(__dirname,"../src",name+".js"),"utf8");
  const src=["search","continuity","archive","reading"].map(source).join("\n")+
    "\n"+source("topics").split("Object.assign(LeafPanel")[0];
  const Components={classes:{"@mozilla.org/security/hash;1":{createInstance(){return {
    init(){this.h=createHash("sha256");},update(x){this.h.update(x);},finish(){return this.h.digest("latin1");}
  };}}},interfaces:{nsICryptoHash:{}}};
  let n=0;
  const Services={uuid:{generateUUID:()=>String(++n)}};
  const Bridge={keyFor(){throw new Error("No API key access is allowed during an account request");}};
  const out=new Function("Leaf","Components","Services","Bridge",src+"\nreturn {A:Archive,R:Reading,C:Continuity,S:PassageSearch,T:Topics};")(Leaf,Components,Services,Bridge);
  return {...out,Bridge};
}
const cfg={kind:"chatgpt",client:"demo-only",api:"https://api.openai.com/v1/responses",model:"chat-demo",limit:24000};
const paper=(i,code="")=>({id:i,title:"Synthetic study "+i,code,abstract:"META-DATA",pdfID:i+5,link:"zotero://open-pdf/library/items/PDF"+i,itemLink:"zotero://select/library/items/ITEM"+i});
const state=()=>({paper:paper(1),included:new Set(),turns:[],method:"local",scope:"paper",follow:false});
const group=()=>({...state(),paper:{multi:true,docs:[paper(1,"A"),paper(2,"B")]},included:new Set(["A","B"]),scope:"mixed"});
const empty={turns:[],count:0};
const job={check(){}};
const pages=()=>Array.from({length:40},(_,n)=>({
  page:n+1,text:({0:"Introduction and background.",7:"Methods and experimental design.",22:"Results and outcomes.",27:"Figure 17. Kestrel-7 reported a reconstruction error of 0.018.",30:"Limitations. External validation is still lacking.",36:"Discussion and limitations. Selection bias.",39:"Conclusion: controlled study."}[n]||"Control experiment.")+" Example ".repeat(100)
}));
const turn=(channel,seq,question="普通对话 "+seq,answer="结果 "+seq)=>({question,answer,channel,seq,cited:[],sources:[{pdfID:6}],time:1000*seq});
test("多篇和单篇普通入口都先看历史，明确指定话题、选文和新对话直接进入",()=>{
  const {T}=fixture();
  for(const p of [state().paper,group().paper]){
    for(const action of [undefined,"chat","library","listen"])
      assert(T.landing(p,action),String(action));
    for(const action of ["archive","settings","fresh","switch","resume","notes","translate","choose"])
      assert(!T.landing(p,action),action);
    assert(!T.landing(p,"chat",{text:"selected phrase"}));
  }
  assert(!T.landing(null,"library"));
});
test("本组历史只按完整的文献和附件集合命中，同名、重排序和交集的处理正确",()=>{
  const {A,T}=fixture(),p=group().paper,reverse=T.clone(p),other=T.clone(p);
  reverse.docs.reverse();other.docs[1]={...paper(9,"B"),title:p.docs[1].title};
  const changed=T.clone(p);changed.docs[0].link+="NEW";
  assert.equal(A.key(reverse),A.key(p));
  for(const d of [other,changed,p.docs[0],{multi:true,docs:[...p.docs,paper(4)]}])assert.notEqual(A.key(d),A.key(p));
  const rows=[p,other,reverse,changed,p.docs[0]].map((doc,i)=>({id:String(i),paper:A.key(doc),time:10+i}));
  assert.deepEqual(T.merge({states:new Map()},A.key(p),rows).map(r=>r.id),["2","0"]);
});
test("继续最近对话按最后问答时间跳转，查看过更早的话题不会改变顺序",()=>{
  const {T}=fixture(),s=group(),rows=[{id:"new"},{id:"old"}];
  s.topic="old";s.turns=[turn("t",5)];
  const jump=T.shortcut(s,rows,"");
  assert.equal(jump.target.id,"new");assert.equal(jump.text,"继续最近对话");assert.equal(jump.back,"返回当前对话");
  s.topic="new";assert.equal(T.shortcut(s,rows,"").back,"");
  assert.deepEqual(T.shortcut(s,rows,"关键词"),{});
});
test("多篇空白新话题和未发送草稿不覆盖最近对话",()=>{
  const {T}=fixture(),s=group(),rows=[{id:"latest"}];s.topic="new-empty";
  assert(!T.shortcut(s,[],"").text);
  assert.equal(T.shortcut(s,rows,"").target.id,"latest");assert(!T.shortcut(s,rows,"").back);
  s.question="draft";
  assert.equal(T.shortcut(s,rows,"").back,"返回草稿");
  assert.equal(T.shortcut(s,rows,"").target.id,"latest");
  assert.equal(T.shortcut({...s,paper:paper(1)},rows,"").text,"返回草稿");
});
test("每张本组对话卡片按来源身份标明上次实际使用的文献，编号只作展示",()=>{
  const {T,A}=fixture(),p=group().paper,[a,b]=p.docs.map(A.docId);
  assert.equal(T.material({used:[a,b]},p).text,"全部 2 篇");
  const selected=T.material({used:[b,b]},p);
  assert.equal(selected.text,"1 / 2 篇");assert(selected.title.includes("B · Synthetic study 2"));
  assert(!selected.title.includes("study 1"));assert(!selected.full);
  assert.equal(T.material({used:[a,"gone"]},p),null);
  assert.equal(T.material({used:[b]},paper(2)),null);
  assert.equal(T.material({},p),null);
});
test("暂停保存的本组临时记录只在本窗口提供，保留实际材料范围",()=>{
  const {T,A}=fixture(),s=group(),scope=A.key(s.paper);
  Object.assign(s,{scopeID:scope,topic:"temp",turns:[{...turn("",1),seq:null,sources:[s.paper.docs[1]]}]});
  const other={...s,topic:"other",scopeID:"different"};
  const rows=T.merge({states:new Map([["temp",s],["other",other]])},scope,[]);
  assert.equal(rows.length,1);assert(rows[0].temporary);
  assert.equal(T.material(rows[0],s.paper).text,"1 / 2 篇");
  assert.equal(T.merge({states:new Map()},scope,[]).length,0);
});
test("existing 1.3 channel stays valid while new topics isolate shared-paper history and socket keys",()=>{
  const {A,R}=fixture(),s=state(),old=A.route(s,cfg);
  s.topic=A.key(s.paper);assert.equal(A.route(s,cfg),old);
  s.turns.push(turn(old,1));
  assert.equal(R.history(s,cfg).length,1);
  const first=A.newID(s.paper),second=A.newID(s.paper);
  assert.notEqual(first,second);
  s.topic=first;assert.notEqual(A.route(s,cfg),old);assert.equal(R.history(s,cfg).length,0);
  assert.notEqual(A.route(s,cfg),A.route({...s,topic:second},cfg));
});
test("a paper's own list excludes both other papers and multi-paper records",()=>{
  const {T,A}=fixture(),s=state(),p=A.key(s.paper);
  const records=[{id:"1",paper:p,title:"实验",time:1},{id:"2",paper:A.key(group().paper),time:3},{id:"3",paper:A.key(paper(3)),time:6},{id:"4",paper:p,time:2}];
  assert.deepEqual(T.merge({states:new Map()},p,records).map(x=>x.id),["4","1"]);
  assert.deepEqual(T.merge({states:new Map()},"",records),[]);
  const group1=group().paper;
  assert.notEqual(T.clone(group1).docs[0],group1.docs[0]);
});
test("history search reaches middle questions without searching or showing another paper",()=>{
  const {T}=fixture(),rows=[{id:"one",title:"方法验证",first:"Which data?",question:"为何选用这个对照？"},{id:"two",title:"Limitations",first:"问题",question:"外部验证"}];
  assert.equal(T.filter(rows,"验证",[]).length,2);
  assert.equal(T.filter(rows,"limitations",[])[0].id,"two");
  const match=T.filter(rows,"bias",[{id:"one",seq:14,question:"Selection Bias?"},{id:"hidden",seq:15,question:"Bias"}]);
  assert.equal(match.length,1);assert.equal(match[0].hit.seq,14);
  assert.equal(T.snippet("## 小结\n**模型表现良好。**\n| sample | value |\n| --- | --- |"),"模型表现良好。");
});
test("paused answers are visible in their original window without duplicating saved turns",()=>{
  const {T,A}=fixture(),s=state(),p=A.key(s.paper);
  Object.assign(s,{scopeID:p,topic:p,turns:[turn("",1),{...turn("",2),seq:null}]});
  const rows=[{id:p,paper:p,title:"name",count:1,time:1,first:"first"}];
  const result=T.merge({states:new Map([[p,s]])},p,rows);
  assert.equal(result.length,1);assert.equal(result[0].count,2);assert.equal(result[0].first,"first");
  assert.equal(result[0].temporary,true);
  assert.equal(T.merge({states:new Map()},p,rows)[0].count,1);
});
test("after restart a requested early round is carried over from beyond the visible 24",async()=>{
  const {C,A}=fixture(),s=state(),channel=A.route(s,cfg);
  s.turns=Array.from({length:24},(_,i)=>turn(channel,i+7));s.more=true;
  A.visitEarlier=async (state,key,task,visit)=>{
    assert.equal(key,channel);
    for(let i=6;i>=1;i--)visit(turn(channel,i,i===1?"最初取值 Kestrel-7":"早先 "+i));
  };
  let ctx=await C.context(s,channel,"第一轮谈到的是什么？",job,cfg);
  assert.equal(ctx.count,30);assert.equal(ctx.focus.seq,1);
  assert.deepEqual(ctx.turns.map(t=>t.number),[1,29,30]);
  ctx=await C.context(s,channel,"请复查第 5 次提问",job,cfg);
  assert.equal(ctx.focus.number,5);
  ctx=await C.context(s,channel,"再谈谈 Kestrel-7",job,cfg);
  assert(ctx.turns.some(t=>t.number===1));assert(ctx.turns.length<=4);
  assert.equal((await C.context(s,channel,"第 100 轮",job,cfg)).unavailable,true);
});
test("conversation ordinals are independent of PDF page numbers",()=>{
  const {C,S}=fixture();
  assert.equal(C.ordinal("论文第 18 页，问题在倒数第三轮提过"),-3);
  assert.equal(C.ordinal("见第 7 页"),0);
  assert.equal(C.ordinal("第十二轮"),12);
  assert.equal(C.ordinal("第一个问题"),1);
  assert.deepEqual([...S.requestedPages("参照第三页、第十二页和第 27 页。")],[3,12,27]);
});
test("manually focusing a turn is isolated by the chosen document and account",async()=>{
  const {C,A}=fixture(),s=state(),channel=A.route(s,cfg);
  s.turns=Array.from({length:18},(_,i)=>turn(channel,i+1));
  s.focusTurn=s.turns[4];
  const ctx=await C.context(s,channel,"为什么？",job,cfg);
  assert.equal(ctx.focus.seq,5);assert(ctx.turns.length<=4);
  const cfg2={...cfg,client:"other-account"};
  assert(!C.canFocus(s,cfg2,s.focusTurn,A.route(s,cfg2)));
  await assert.rejects(()=>C.context(s,A.route(s,cfg2),"继续",job,cfg2),/重新选择/);
  s.focusTurn=turn(channel,100);
  await assert.rejects(()=>C.context(s,channel,"继续",job,cfg),/重新选择/);
});
test("explicitly following one old page question reopens the paper without expanding to other sources",async()=>{
  const {C,A}=fixture(),s=state(),channel=A.route(s,cfg);
  s.focusTurn={...turn("old-page",1),provider:A.provider(cfg)};s.turns=[s.focusTurn,turn("other-page",2)];
  assert(C.canFocus(s,cfg,s.focusTurn,channel));
  const ctx=await C.context(s,channel,"用全文解释",job,cfg);
  assert.equal(ctx.focus.seq,1);assert.equal(ctx.turns.length,1);
  assert(!C.canFocus({...s,paper:paper(2)},cfg,s.focusTurn,"different"));
  assert(!C.canFocus(group(),cfg,s.focusTurn,"different"));
});
test("figure search finds a late English caption, limiting unrelated evidence",()=>{
  const {C}=fixture();
  const result=C.rank(pages(),"图17的误差是多少？",24000,{turns:[],count:1});
  assert.equal(result.scanned,40);assert(result.used.includes(28));
  assert(result.pages.some(p=>p.text.includes("0.018")));
  assert(result.used.length<10);assert(result.size<=6800);
  const one=C.rank(pages(),"只找第三十一页",24000,empty);
  assert.deepEqual(one.used,[31]);
  assert.throws(()=>C.rank(pages(),"第 41 页",24000,empty),/没有可提取/);
});
test("a whole-paper question samples the major sections and preserves the budget",()=>{
  const {C}=fixture(),r=C.rank(pages(),"请通读全文并总结方法、结果和局限",5000,{count:1,turns:[]});
  assert(r.used.includes(1)&&r.used.includes(8)&&r.used.includes(23)&&r.used.some(n=>[31,37,40].includes(n)));
  assert(r.size<=5000&&r.size>0);assert.equal(r.size,r.pages.reduce((n,p)=>n+p.text.length,0));
});
test("the account request uses no API key, handles or inline file attachments",async()=>{
  const {C,A,R,Bridge}=fixture(),s=state(),channel=A.route(s,cfg);
  s.turns=[turn(channel,1,"Kestrel-7","见 [p.28]"),turn("hidden",2,"别的话题","DO-NOT-SEND")];
  Bridge.textOf=async()=>pages();
  const p=await R.packet(null,s,cfg,"第28页的误差是什么？",job);
  assert.equal(p.coverage.scanned,40);assert.equal(p.count,1);
  assert.deepEqual(p.continuation.evidence[0].pages,[28]);
  assert(p.messages.at(-1).content.includes("0.018"));
  assert(p.messages.every(m=>typeof m.content==="string"));
  assert.doesNotMatch(JSON.stringify(p.messages),/DO-NOT-SEND|input_file|file_id|file_data|previous_response_id|base64|zotero:|demo-only/);
  assert(!C.active({...s,follow:true},cfg));assert(!C.active({...s,method:"live"},cfg));
  assert(!C.active(s,{...cfg,kind:"api"}));assert(!C.active({...s,scope:"selection"},cfg));
});
test("a multi-paper answer has separate evidence and page constraints for each document",async()=>{
  const {A,R,Bridge}=fixture(),s=group(),channel=A.route(s,cfg);
  s.turns=[turn(channel,1,"哪些条件不同？","两篇对照")];
  Bridge.textOf=async id=>pages().map(p=>({...p,text:"DOC"+id+" "+p.text}));
  let p=await R.packet(null,s,cfg,"A 第 28 页和 B 第 8 页的对照",job);
  assert.deepEqual(p.sources.map(t=>[t.code,...t.pages]),[["A",28],["B",8]]);
  assert.equal(p.count,1);assert.equal(p.coverage.scanned,80);
  s.included.delete("B");
  p=await R.packet(null,s,cfg,"给我第28页的数据",job);
  assert.equal(p.count,0);assert.doesNotMatch(JSON.stringify(p.messages),/DOC7|哪些条件不同/);
});
test("when a local attachment cannot be read, do not retry with a full PDF or silently use an API",async()=>{
  const {R,Bridge}=fixture(),s=state();
  Bridge.textOf=async()=>Leaf.fail("找不到 PDF");
  await assert.rejects(R.packet(null,s,cfg,"请继续",job),/找不到 PDF/);
  const g=group();
  const p=await R.packet(null,g,cfg,"对比",job);
  assert(p.brief.every(x=>x.kind.includes("摘要")));assert.equal(p.coverage.used,0);
});
test("retained context stays bounded and does not split supplementary characters",async()=>{
  const {C,A}=fixture(),s=state(),channel=A.route(s,cfg);
  s.turns=Array.from({length:20},(_,i)=>turn(channel,i+1,"Kestrel-7"+"x".repeat(1190)+"🧪","a".repeat(2399)+"🧪"));
  const context=await C.context(s,channel,"Kestrel-7",job,cfg);
  assert(context.turns.length<=4&&context.turns.length>=2);
  for(const t of context.turns){
    assert(t.answer.length<=2400&&t.question.length<=1200);
    assert(!/[\uD800-\uDBFF]$/.test(t.answer+t.question));assert(!/[\uD800-\uDBFF]$/.test(t.answer));
  }
});
