"use strict";
const {test}=require("node:test");
const assert=require("node:assert/strict");
const {readFileSync}=require("node:fs");
const {join}=require("node:path");
const Leaf=require("../src/core");
const Typesetter=require("../vendor/katex.min");
const Markdown=require("../vendor/markdown-it.min");
const body=["zotero","reading","rich"].map(f=>readFileSync(join(__dirname,"../src/"+f+".js"),"utf8")).join("\n");
const fixture=()=>new Function("Leaf","Typesetter","Markdown","Transport","Zotero",
  body+"\nreturn {Bridge,Reading,Rich};")(Leaf,Typesetter,Markdown,{}, {Libraries:{userLibraryID:1}});
const job={check(){}};
const cfg={api:"https://example.org/v1/chat/completions",model:"test",limit:8000};
function bundle(){
  const docs=[{id:21,code:"A",title:"Paper one",pdfID:11,abstract:"ONE_ABSTRACT"},
    {id:22,code:"B",title:"Paper two",pdfID:12,abstract:"TWO_ABSTRACT"},
    {id:23,code:"C",title:"Summary only",abstract:"THREE_ABSTRACT"},
    {id:24,code:"D",title:"Unavailable"}];
  return {paper:{multi:true,id:"multi-21-22-23-24",docs},included:new Set(["A","B","C","D"]),scope:"mixed",turns:[]};
}
test("多篇菜单按父文献去重，优先选中的 PDF，跳过笔记和已删除条目",async()=>{
  const {Bridge,Reading}=fixture();
  const regular=id=>({id,isRegularItem:()=>true,isPDFAttachment:()=>false});
  const pdf=(id,parentID)=>({id,parentID,isRegularItem:()=>false,isPDFAttachment:()=>true});
  const a=regular(1),b=pdf(2,1),c=pdf(3,1),d=pdf(4),e=regular(5);
  assert.deepEqual(Bridge.uniqueItems([a,b,c,a,d,d,{},null,e,{...regular(6),deleted:true}]),[b,d,e]);
  Bridge.paperFor=async p=>p;
  const group=await Reading.resolve([a,b,c,a,d,d,{},null,e]);
  assert.equal(group.id,"multi-2-4-5");
  assert.equal((await Reading.resolve([a,b])).id,2);
  assert.deepEqual([0,1,25,26,51,52,701,702].map(Reading.code),["A","B","Z","AA","AZ","BA","ZZ","AAA"]);
});
test("多篇共享原文字数上限，短文献的剩余预算让给长文献",()=>{
  const {Reading}=fixture();
  assert.deepEqual(Reading.allocate([20000,500,300,15000],24000),[11600,500,300,11600]);
  for(let n=1;n<120;n++){
    const sizes=Array.from({length:n},(_,i)=>(i*6789)%5000);
    const cap=8000+n;
    const out=Reading.allocate(sizes,cap);
    assert.ok(out.every((v,i)=>v>=0&&v<=sizes[i]));
    const sum=a=>a.reduce((p,q)=>p+q,0);
    assert.equal(sum(out),Math.min(cap,sum(sizes)));
  }
});
test("多篇混合材料排除未选、不可用文献，PDF 不可提取时明确标出摘要",async()=>{
  const {Bridge,Reading}=fixture(),s=bundle();
  let read=[];
  Bridge.textOf=async id=>{read.push(id);if(id===12) Leaf.fail("no text");return [{page:2,text:"A_RAW.".repeat(2700)}];};
  const p=await Reading.packet(null,s,cfg,"实验结果",job);
  assert.deepEqual(read,[11,12]);
  assert.ok(p.size<=8000&&p.size>6000);
  assert.deepEqual(p.sources.map(d=>d.code),["A","B","C"]);
  assert.equal(p.sources[0].pages.has(2),true);
  assert.match(p.brief[1].kind,/摘要.*未能提取/);
  assert.match(p.label,/含 2 份摘要/);
  assert.doesNotMatch(p.messages.at(-1).content,/Unavailable|ONE_ABSTRACT/);
  assert.match(p.messages.at(-1).content,/TWO_ABSTRACT/);
  read=[];s.scope="summaries";s.included.delete("B");
  const b=await Reading.packet(null,s,cfg,"对比",job);
  assert.deepEqual(read,[]);
  assert.match(b.messages.at(-1).content,/ONE_ABSTRACT/);
  assert.doesNotMatch(b.messages.at(-1).content,/TWO_ABSTRACT|Paper two|A_RAW/);
  s.included.clear();
  await assert.rejects(Reading.packet(null,s,cfg,"?",job),/没有可用/);
});
test("此前选中的原文不跟随追问，不调用提取器，不附论文标题，不传输跨模型和跨组合历史",async()=>{
  const {Bridge,Reading}=fixture(),s=bundle();
  Bridge.textOf=async()=>{throw Error("must not read PDF");};
  const channel=Reading.key(s,cfg);
  const sources=[Reading.source(s.paper.docs[0],[1,2],"PDF")];
  s.turns=[1,2,3].map(i=>({channel,sources,question:"q"+i+"X".repeat(3000),answer:"ans"+i+"Y".repeat(4000)}));
  s.follow=true;
  const packet=await Reading.packet(null,s,cfg,"continue",job);
  assert.equal(packet.size,0);assert.equal(packet.count,2);
  assert.deepEqual(packet.messages.map(x=>x.role),["system","user","assistant","user","assistant","user"]);
  assert.equal(packet.messages[1].content.length,1200);
  assert.equal(packet.messages[2].content.length,2400);
  assert.doesNotMatch(JSON.stringify(packet.messages),/q1|ans1|Paper one|ABSTRACT|Paper two/);
  assert.match(packet.messages[2].content,/ans2/);
  assert.deepEqual(Reading.history(s,{...cfg,effort:"high"}),s.turns.slice(-2));
  for(const alt of [{model:"new"},{api:"https://other.org"},{client:"other"}])
    await assert.rejects(Reading.packet(null,s,{...cfg,...alt},"?",job),/带原文/);
  s.included.delete("B");
  await assert.rejects(Reading.packet(null,s,cfg,"?",job),/带原文/);
});
test("单篇不会混用不同页的对话，追问沿用上次的页，选文切换重新开始",async()=>{
  const {Reading,Bridge}=fixture();
  const s={paper:{id:1,title:"Confidential",pdfID:1},scope:"page",turns:[],follow:true};
  const channel=Reading.key(s,cfg);
  s.turns=["page-1","page-2","page-3"].map(signature=>({signature,channel,sources:[],question:"q",answer:signature}));
  const follow=await Reading.packet(null,s,cfg,"解释",job);
  assert.equal(follow.signature,"page-3");assert.equal(follow.count,1);
  assert.doesNotMatch(JSON.stringify(follow.messages),/page-[12]|Confidential/);
  s.follow=false;
  Bridge.context=async()=>({signature:"page-1",source:[{text:"Sample",page:1}],refs:[1],size:6,label:"第 1 页"});
  const attach=await Reading.packet(null,s,cfg,"核查",job);
  assert.equal(attach.messages[2].content,"page-1");assert.equal(attach.count,1);
  s.scope="selection";s.selection={text:"selected",page:3};
  const before=Reading.key(s,cfg);
  s.selection={text:"changed",page:3};
  assert.notEqual(Reading.key(s,cfg),before);
});
test("材料下限在读取 PDF 之前验证",async()=>{
  const {Reading,Bridge}=fixture(),s=bundle();
  Bridge.textOf=async()=>{throw Error("must not read PDF");};
  await assert.rejects(Reading.packet(null,s,{...cfg,limit:500},"?",job),/减少勾选数量/);
});

const sources=[{code:"A",id:1,pdfID:1,title:"Alpha & gamma",link:"zotero://open-pdf/library/items/ABC12345",itemLink:"zotero://select/library/items/JKLMN789",pages:new Set([2,3]),kind:"PDF"},
  {code:"B",id:2,title:"Beta",itemLink:"zotero://select/groups/222/items/BE123456",pages:new Set(),kind:"摘要"}];
test("本地排版 Markdown 标题、列表、代码、行内与独立公式及矩阵",()=>{
  const {Rich}=fixture();
  const text=["## 对照","", "**行内** $ x^2 $ 与 \\(\\frac{1}{2}\\)，保留 $20 和 $30。","",
    "$$","\\sum_{i=1}^n i","$$","",
    "\\[\\sqrt{a+b}\\]","","\\begin{aligned}x&=y\\\\a&=b\\end{aligned}","",
    "~~~math","\\begin{bmatrix}a&b\\\\c&d\\end{bmatrix}","~~~","","- 代码 \x60$k$\x60","- 结论"].join("\n");
  const out=Rich.markup(text);
  assert.equal((out.match(/<math /g)||[]).length,6);
  for(const tag of ["<h3>","<ul>","<strong>","<mfrac","<msqrt","<mtable","<code>$k$</code>","$20 和 $30"]) assert.ok(out.includes(tag),tag);
  assert.doesNotMatch(out,/tex-fallback/);
});
test("表格内的绝对值、范数和引用不会切断相邻单元格",()=>{
  const {Rich}=fixture();
  const table="| 指标 | 公式 | 证据 |\n| --- | --- | --- |\n| 绝对值 | $|x-y|$ | [A p.2] |\n| 范数 | \\(\\|x\\|_2\\) | [B] |";
  const out=Rich.markup(table,sources);
  assert.equal((out.match(/<td>/g)||[]).length,6);
  assert.equal((out.match(/<math /g)||[]).length,2);
  assert.equal((out.match(/<button /g)||[]).length,2);
  assert.doesNotMatch(out,/tex-fallback|\uE0A6/);
  const note=Rich.markup(table,sources,true);
  assert.ok(note.includes("$|x-y|$"));assert.ok(note.includes("$\\|x\\|_2$"));
});
test("公式异常与外部资源都安全退回文字，代码、HTML、用户链接不可操作",()=>{
  const {Rich}=fixture();
  const bad=['$\\badcommand{x}$','$\\href{https://example.org}{visit}$',
    '<img src="file:///tmp/private">', '![image](https://example.org/1.jpg)', '[外部](https://example.org)',
    '<script>run()</script>', '\x60[A p.2]\x60', '[B p.99] [Z p.5] [A p.77]'].join("\n\n");
  for(const html of [Rich.markup(bad,sources),Rich.markup(bad,sources,true)]){
    assert.doesNotMatch(html,/<script|<img\b|<a\b|<button\b|<math\b/);
    assert.equal((html.match(/tex-fallback/g)||[]).length,2);
    assert.ok(html.includes("[A p.77]"));
  }
});
test("回查仅对已有来源和页码生效，原生笔记包含公式、父记录和可点击的 PDF 页码",()=>{
  const {Rich}=fixture();
  const text="**主张** [A p.2] 和 [B]，补充 [A 第 3 页]。未提供 [A p.4]。\n\n$\\RR$ 与 $\\EE$。\n\n$$\\argmin_x \\|x\\|^2$$";
  const out=Rich.markup(text,sources);
  assert.equal((out.match(/<button /g)||[]).length,3);
  assert.match(out,/A · 第 2 页/);assert.match(out,/B · 摘要/);
  const note=Rich.noteHTML("对照 <标题>",text,sources,true);
  assert.ok(note.includes('<pre class="math">$$\\operatorname*{arg\\,min}_x'));
  assert.ok(note.includes('<span class="math">$\\mathbb{R}$</span>'));
  assert.ok(note.includes('ABC12345?page=2'));assert.ok(note.includes('ABC12345?page=3'));assert.ok(note.includes('BE123456'));
  assert.doesNotMatch(note,/page=4|<标题>|<button|<math /);
  assert.equal(Rich.linkFor({link:"javascript:bad()"},1),"");
  assert.equal(Rich.linkFor({itemLink:"file:///local/file"},0),"");
});
test("带原文和仅追问都不携带本机文件名、附件二进制或跳转地址",async()=>{
  const {Reading}=fixture(),s=bundle();
  s.scope="summaries";s.paper.docs[0].link="zotero://open-pdf/library/items/FIXTURE";
  s.paper.docs[0].path="/local/test/private.pdf";
  const packet=await Reading.packet(null,s,cfg,"主要方法",job);
  assert.ok(packet.sources[0].link);
  assert.doesNotMatch(JSON.stringify(packet.messages),/zotero:|private\.pdf|base64|application\/pdf/);
  assert.match(packet.messages.at(-1).content,/ONE_ABSTRACT/);
});
