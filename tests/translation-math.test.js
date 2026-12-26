"use strict";
const {test}=require("node:test");
const assert=require("node:assert/strict");
const {readFileSync}=require("node:fs");
const {join}=require("node:path");
const Leaf=require("../src/core");
const Typesetter=require("../vendor/katex.min");
const Markdown=require("../vendor/markdown-it.min");
const body=["rich","translate-math","translate"].map(f=>readFileSync(join(__dirname,"../src/"+f+".js"),"utf8")).join("\n");
function context(){
  const requests=[];
  const reply={convert:s=>s};
  const Bridge={
    options:()=>({kind:"chatgpt",model:"demo",limit:24000}),
    async complete(cfg,messages,job){requests.push({cfg,messages});return reply.convert(messages[1].content);}
  };
  const Zotero={PDFTranslate:{api:{
    getServices:()=>["googleapi","cnki","bing","iciba","huoshanweb"].map(id=>({id})),
    async translate(input,opts){
      requests.push({input,opts});
      return {status:"success",service:opts.service,result:reply.convert(input)};
    }
  }}};
  const Transport={run:(job,fn)=>fn(),post:value=>({body:new URLSearchParams(value).toString()}),
    request:async(job,url,opts)=>{
      const google=url.includes("googleapis"),input=google?JSON.parse(opts.body).q[0]:new URLSearchParams(opts.body).get("q");
      requests.push({input,url});
      return google?{data:{translations:[{translatedText:reply.convert(input)}]}}:{errorCode:"0",translation:[reply.convert(input)]};
    }};
  const mod=new Function("Leaf","Typesetter","Markdown","Bridge","Zotero","Transport","crypto",
    body+"\nreturn {Rich,T:TranslationMath,Translation};")(Leaf,Typesetter,Markdown,Bridge,Zotero,Transport,require("node:crypto").webcrypto);
  const job={check(){}};
  return {...mod,Bridge,reply,requests,job,translate:(s,engine="ai",credentials)=>mod.Translation.translate(
    {engine,source:"English",language:"简体中文"},s,job,null,credentials)};
}
const {Rich,T}=context();
function typeset(value,n){
  const html=Rich.markup(value);
  assert.equal((html.match(/<math /g)||[]).length,n,"math count in "+value);
  assert.doesNotMatch(html,/tex-fallback|PLX\d+XLP/);
  return html;
}
test("ChatGPT 保留公式，不额外发送论文、问答或原公式",async()=>{
  const {requests,translate,reply}=context();
  reply.convert=s=>s.replace("Given","已知").replace("compute","求");
  const text="Given $x_i$, compute\n\\[L(x)=\\frac1N\\sum_{i=1}^N(x_i-y_i)^2\\]";
  const out=await translate(text);
  assert.equal(requests.length,1);
  const {messages}=requests[0];assert.equal(messages.length,2);
  assert.match(messages[0].content,/LaTeX.*公式|公式.*LaTeX/);
  assert.equal(messages[1].content,"Given PLX1XLP, compute\nPLX2XLP");
  assert.doesNotMatch(JSON.stringify(requests),/frac|x_i|file_data|file_id/);
  const html=typeset(out,2);assert.match(html,/mfrac/);assert.match(html,/math-row/);
});
test("Google、火山、金山、知网、必应和两个密钥接口均原位恢复分式、变量和矩阵",async()=>{
  for(const engine of ["googleapi","huoshanweb","iciba","cnki","bing","googlecloud","youdaoapi"]){
    const {translate,requests,reply,job}=context();
    reply.convert=s=>s.replace("Compare","对照").replace("and","与").replace("PLX1XLP","p l x 1 x l p").replace("PLX2XLP","ＰＬＸ２ＸＬＰ");
    const out=await translate("Compare \\(\\frac{a}{b}\\) and $x_i$.\n\\begin{bmatrix}1&2\\\\3&4\\end{bmatrix}",engine,{app:"demo",key:"fake"});
    assert.equal(requests.length,1);
    assert.ok(!requests[0].input.includes("\\")&&!requests[0].input.includes("x_i"),engine);
    assert.equal(job.mathWarning,undefined);
    const html=typeset(out,3);
    for(const tag of ["<mfrac","<mtable","<msub"])assert.ok(html.includes(tag),tag);
  }
});
test("纯数学选文不触发联网、配置检查、模型调用和计费",async()=>{
  const {translate,requests,Bridge}=context();Bridge.options=()=>{throw Error("No account");};
  for(const engine of ["","ai","googleapi","youdaoapi"]){
    const out=await translate("$$\\sqrt{\\frac{1}{n}}$$",engine);
    assert.equal(out,"$$\\sqrt{\\frac{1}{n}}$$");
    assert.match(typeset(out,1),/<msqrt/);
  }
  assert.equal(requests.length,0);
});
test("未标记的重建模型、TeX 分式、误差项与 Unicode 上下标",()=>{
  const source="观测 y=Ax+ε。噪声 σ²，x₁ + x₂ ≤ x₃，E=mc^2，\\frac{1}{\\sqrt{N}}，f(x)=x^2+2x+1，x_{i+1}，T₂-weighted。";
  const out=T.canonical(source),html=typeset(out,8);
  assert.match(html,/<msqrt/);assert.match(html,/<mfrac/);assert.match(html,/<msup/);assert.match(html,/<msub/);
  assert.equal(T.canonical(out),out);
});
test("转义、全角、反引号、公式代码块和多行公式的兼容",()=>{
  const source=["行内 ＄\\alpha_i＄，\x60$z_i$\x60，\\\\(\\\\frac{a}{b}\\\\) 与 \\(y_i\\)。","",
    "~~~latex","\\begin{pmatrix}a&b\\\\c&d\\end{pmatrix}","~~~","",
    "\\begin{align}x&=1\\\\y&=2\\end{align}","","\\[\\sqrt{x}\\]"].join("\n");
  const out=T.canonical(source);
  const html=typeset(out,7);assert.equal((html.match(/<mtable/g)||[]).length,2);
  assert.equal((html.match(/math-row/g)||[]).length,3);
});
test("相邻公式、重排的标记、引擎额外添加的定界符和空格",()=>{
  const p=T.prepare("We have \\(x\\)\\(y\\) and $\\sigma$.");
  const v=p.decode("因此 $PLX3XLP$ 是 \\(PLX1XLP\\)\x60PLX2XLP\x60。");
  typeset(v,3);
  assert.ok(v.indexOf("\\sigma")<v.indexOf("$x$"));
  typeset(p.decode("PLX1XLPPLX2XLPPLX3XLP"),3);
  typeset(p.decode("＄ＰＬＸ１ＸＬＰ＄，plx2xlp 和 P L X 3 X L P"),3);
});
test("公式缺位、重复或引擎生成未知编号时提示核对，不编造位置",()=>{
  const p=T.prepare("$x_k$ equals $\\gamma$."),job={};
  const v=p.decode("PLX1XLP 等于 PLX99XLP。",job);
  assert.match(v,/以下原式.*未确认/);assert.match(job.mathWarning,/核对/);
  assert.ok(v.endsWith("$\\gamma$"));assert.doesNotMatch(v,/PLX/);
  const second={};p.decode("PLX1XLP PLX2XLP PLX1XLP",second);
  assert.ok(second.mathWarning);
});
test("逐字显示完整公式，不展示还没收全的保护标记",()=>{
  const plan=T.prepare("Use $x_i$, then $y_i$.");
  const v=plan.decode("先用 PLX1XLP，接着 PLX2X",null,true);
  typeset(v,1);assert.doesNotMatch(v,/PLX|未确认/);
  typeset(plan.decode("先用 PLX1XLP，接着 PLX2XLP。"),2);
});
test("普通文本、原有的标记、价格、代码和网址不被解释为公式",()=>{
  for(const t of ["$20 and $30. 50% of records. In 3D MRI and T1-weighted images.",
    "U-Net and CT data. price is 5 USD. 3-T MRI. C++ and B-mode.",
    "https://example.org/x_i?q=3 and \x60some_file.py\x60 or \x60foo_bar()\x60.",
    "~~~python\nx_i = x_i + 1\n~~~"]){
    assert.equal(T.prepare(t).count,0);
    assert.equal(T.canonical(t),t);typeset(t,0);
  }
  const p=T.prepare("PLX1XLP was $20，另一个 $25，变量 $x_i$。");
  assert.equal(p.count,1);const v=p.decode(p.input);
  assert.ok(v.includes("PLX1XLP was $20，另一个 $25，变量 $x_i$。"));
  assert.equal((Rich.markup(v).match(/<math /g)||[]).length,1);
});
test("极长原文分段时不会切断标签，即使正好卡在字符上限",async()=>{
  for(let i=1;i<7;i++){
    const {translate,requests}=context();
    const text="z".repeat(1200-i)+"$\\lambda$"+"a".repeat(500);
    const out=await translate(text,"googleapi");
    assert.equal(requests.length,2);
    assert.ok(requests.every(r=>r.input.length<=1200));
    assert.ok(requests[1].input.startsWith("PLX1XLP"),i);
    assert.equal(out,text);typeset(out,1);
  }
});
test("复制后的混排和笔记保留 LaTeX、分式、独立公式及矩阵",()=>{
  const text="行内 $\\alpha_i$ 与 \\(\\frac{x_i}{N}\\)。\n$$\\begin{bmatrix}1&2\\\\3&4\\end{bmatrix}$$";
  const p=T.prepare(text),v=p.decode(p.input);
  const note=Rich.noteHTML("翻译与公式",v,[],false);
  assert.equal((note.match(/<span class="math">/g)||[]).length,2);
  assert.equal((note.match(/<pre class="math">/g)||[]).length,1);
  assert.match(note,/\\frac\{x_i\}\{N\}/);assert.doesNotMatch(note,/PLX|<math /);
});
test("表格内的范数和绝对值保留原有列数",()=>{
  const t="| 指标 | 表达式 |\n| --- | --- |\n| 范数 | $\\|Ax-y\\|_2$ |\n| 绝对值 | $|x-y|$ |";
  const p=T.prepare(t),out=p.decode(p.input);
  const html=typeset(out,2);
  assert.equal((html.match(/<td>/g)||[]).length,4);
});
test("不支持或外部引用的公式保留文字，屏蔽模型给的 HTML 和链接",()=>{
  const raw="输入 $\\badcommand{A}$ 和 $\\href{https://example.org}{X}$。<script>test()</script> <img src=x> [click](https://example.org)";
  const p=T.prepare(raw),out=p.decode(p.input);
  for(const html of [Rich.markup(out),Rich.noteHTML("t",out,[],false)]){
    assert.doesNotMatch(html,/<img\b|<script\b|<a\b|<iframe\b/);
    assert.equal((html.match(/tex-fallback/g)||[]).length,2);
    assert.match(html,/\\badcommand/);
  }
});
test("模型自行补出的公式收到右定界符后才排版",()=>{
  const p=T.prepare("Describe the regularization term.");
  assert.equal(p.decode("目标项为 \\[\\fra",null,true),"目标项为");
  assert.equal(p.decode("目标项为 $$\\fra",null,true),"目标项为");
  typeset(p.decode("目标项为 \\[\\frac 12\\]",null,true),1);
  typeset(p.decode("能量为 $E=mc^2$，价格为 $5",null,true),1);
});
test("换行的行内表达式、紧跟数字的变量和数值中的百分号",()=>{
  const p=T.prepare("结果为 \\(x_i =\n\\frac{p_i}{N}\\)，\\(n\\)2，$p=50%$。");
  const out=p.decode(p.input);
  assert.match(out,/50\\%/);
  const h=typeset(out,3);
  assert.match(h,/<mfrac/);assert.match(h,/>%<\/m/);
});
test("异常长度的反斜线、未闭合定界符和连续反引号均安全保留",()=>{
  for(const value of ["\\(".repeat(12000),"\x60".repeat(12000),"PLX"+"X".repeat(12000),"a-".repeat(12000)]){
    const p=T.prepare(value);assert.equal(p.count,0);
    assert.equal(p.decode(p.input),value);
  }
});
