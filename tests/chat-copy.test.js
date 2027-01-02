// No external DOM dependency or system clipboard. The integration suite also
// drags real ranges in an isolated Zotero window with a synthetic article.
"use strict";
const {test}=require("node:test");
const assert=require("node:assert/strict");
const {readFileSync}=require("node:fs"),{join}=require("node:path");
const src=readFileSync(join(__dirname,"../src/chat-copy.js"),"utf8");
const api=(calls=[])=>new Function("Bridge","label",src+"\nreturn ChatCopy;")(
  {copy:text=>calls.push(text)},(node,icon,name)=>{node.label=name;});
const C=api();
function tag(localName,...children){
  const n={nodeType:1,localName,classes:new Set(),contains(child){return child===n||n.childNodes.some(c=>c.contains?.(child)||c===child);},
    closest(query){return query.split(",").some(q=>n.classes.has(q.slice(1)))?n:n.parentElement?.closest(query);}};
  n.classList={contains:k=>n.classes.has(k)};
  n.childNodes=children.map(c=>typeof c==="string"?{nodeType:3,data:c}:c);
  for(const c of n.childNodes)c.parentElement=n;
  return n;
}
const math=(tex,css="math-inline")=>{
  const node=tag(css==="math-row"?"div":"span",tag("math","raw presentation",tag("annotation",tex)));
  node.title=tex;node.classes.add(css);return node;
};
test("选区使用可见文字，换行和缩进保留，隐藏内容不复制",()=>{
  const root=tag("div",tag("p","一",tag("strong","二"),tag("br"),"三"),tag("pre",tag("code","  alpha\n\tbeta")),
    {...tag("span","secret"),hidden:true},tag("p","<保留文字>"));
  assert.equal(C.plain(root),"一二\n三\n  alpha\n\tbeta\n<保留文字>");
});
test("行内和整行公式仅复制一份可编辑 LaTeX，避免 MathML 隐藏注释",()=>{
  assert.equal(C.plain(tag("p","值为 ",math("x^2"),"。")),"值为 $x^2$。");
  assert.equal(C.plain(tag("div","前",math("\\frac{a}{b}","math-row"),"后")),"前\n$$\\frac{a}{b}$$\n后");
  const row=tag("div",tag("math","ignored"));row.classes.add("math-row");row.title="y_i";
  assert.equal(C.plain(tag("div","前",row,"后")),"前\n$$y_i$$\n后");
  assert.equal(C.plain(tag("span","值",tag("annotation","重复"))),"值");
});
test("表格以制表符分列，代码块、列表和表格不会粘在一起",()=>{
  const table=tag("table",tag("thead",tag("tr",tag("th","项目"),tag("th","结果"))),
    tag("tbody",tag("tr",tag("td","甲"),tag("td","3")),tag("tr",tag("td","乙"),tag("td","5"))));
  assert.equal(C.plain(tag("div",table,tag("ul",tag("li","A"),tag("li","B")))),"项目\t结果\n甲\t3\n乙\t5\nA\nB");
});
test("只认复制快捷键，不拦截换行、输入法或组合快捷键",()=>{
  for(const props of [{key:"C",metaKey:true},{key:"c",ctrlKey:true},{code:"KeyC",metaKey:true}]){
    assert(C.shortcut(props));
    for(const extra of [{altKey:true},{shiftKey:true},{keyCode:229},{isComposing:true}])assert(!C.shortcut({...props,...extra}));
  }
  for(const key of ["Enter","c","x","Escape"])assert(!C.shortcut({key}));
});
test("跨越问答边界的选区、空选区和已断开的文档不会触发复制",()=>{
  const a=tag("p","正文"),b=tag("p","外面"),list=tag("div",a);
  let r={startContainer:a,endContainer:a},ranges=[r];
  const sel=()=>({getRangeAt:i=>ranges[i],rangeCount:ranges.length});
  assert.deepEqual(C.selection({getSelection:sel},{},list),[r]);
  assert.deepEqual(C.selection({},{getSelection:sel},list),[r]);
  ranges=[r,{startContainer:a,endContainer:b}];
  assert.deepEqual(C.selection({getSelection:sel},{},list),[]);
  ranges=[];assert.deepEqual(C.selection({getSelection:sel},{},list),[]);
  assert.deepEqual(C.selection({getSelection(){throw Error("closed");}},{},list),[]);
});
function fixture(){
  const calls=[],events=new Map();
  const asTarget=x=>Object.assign(x,{
    addEventListener(k,f){events.set(k,f);},removeEventListener(k,f){if(events.get(k)===f)events.delete(k);}
  });
  const part=tag("div","完整回答");part.classes.add("prose");
  const list=asTarget(tag("div",part)),host=tag("div",list);
  const win=asTarget({requestAnimationFrame:()=>9,cancelAnimationFrame(){},getSelection:()=>sel});
  const doc=asTarget({activeElement:host});
  const root=asTarget({activeElement:list});
  const scroll=asTarget(tag("div")),popup=asTarget(tag("button"));
  let range={startContainer:part.childNodes[0],endContainer:part.childNodes[0],
    intersectsNode:n=>n.contains(part),cloneRange:()=>({cloneContents:()=>tag("div","整回")})};
  const sel={rangeCount:0,getRangeAt:()=>range,removeAllRanges(){this.rangeCount=0;}};
  const panel={root,doc,host,win,visible:true,s:{tab:"chat"},safely:f=>f(),$:id=>({
    conversation:list,history:scroll,"copy-selection":popup,welcome:{hidden:true}})[id]};
  const binding=api(calls).bind(panel);binding.defer(panel.s);sel.rangeCount=1;
  const press=(target=list,overrides={})=>{
    let consumed=false;
    events.get("keydown")({type:"keydown",target,key:"c",metaKey:true,preventDefault(){consumed=true;},stopImmediatePropagation(){},...overrides});
    return consumed;
  };
  return {panel,events,root,doc,popup,list,calls,binding,press,sel};
}
test("快捷键和回答按钮都只复制选中片段，失去选区后恢复原按钮行为",t=>{
  const f=fixture();t.after(()=>f.binding.destroy());
  assert(f.press());assert.equal(f.popup.label,"已复制");
  assert(f.binding.copy(f.list));
  assert.deepEqual(f.calls,["整回","整回"]);
  assert(!f.binding.copy(tag("div","其他回答")));
  f.sel.removeAllRanges();assert(!f.press());assert(!f.binding.copy(f.list));assert.equal(f.calls.length,2);
});
test("原生复制事件提供干净的纯文本，不额外写入剪贴板",t=>{
  const f=fixture();t.after(()=>f.binding.destroy());
  const pairs=[];
  assert(f.press(f.list,{type:"copy",clipboardData:{setData:(type,v)=>pairs.push([type,v])}}));
  assert.deepEqual(pairs,[["text/plain","整回"]]);assert.deepEqual(f.calls,[]);
});
test("输入框、PDF、其他对话和设置窗口不接管快捷键",t=>{
  const f=fixture();t.after(()=>f.binding.destroy());
  for(const name of ["input","textarea","browser","iframe","select","textbox"]) {
    f.doc.activeElement=tag(name);assert(!f.press());assert(!f.press(f.doc.activeElement));
  }
  f.doc.activeElement=f.panel.host;
  f.root.activeElement=tag("textarea");assert(!f.press());
  f.root.activeElement=f.list;assert(!f.press(tag("div","outside")));
  for(const key of ["picker","archiving","previewData","closed","setup"]){
    f.panel[key]=true;assert(!f.press());f.panel[key]=false;
  }
  f.panel.s.choosing=true;assert(!f.press());
  f.panel.s={tab:"chat"};assert(!f.press());f.binding.defer(f.panel.s);
  assert.equal(f.sel.rangeCount,0);assert.equal(f.calls.length,0);
});
test("卸载移除按键与鼠标监听，避免更新后重复处理同一次复制",()=>{
  const f=fixture();assert(f.events.size>5);
  f.binding.destroy();assert.equal(f.events.size,0);
});
