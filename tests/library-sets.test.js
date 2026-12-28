"use strict";
// Isolated library-view fixtures. No files, model or full text are opened.
const {test}=require("node:test");
const assert=require("node:assert/strict");
const {readFileSync}=require("node:fs");
const {join}=require("node:path");
const Leaf=require("../src/core");
const source=name=>readFileSync(join(__dirname,"../src/"+name+".js"),"utf8");
function system(){
  const Bridge={uniqueItems:p=>p,paperFor:async()=>assert.fail("unexpected attachment lookup")};
  const Zotero={Libraries:{userLibraryID:1}};
  class LeafPanel {}
  const env=new Function("Leaf","Bridge","LeafPanel","Zotero",source("reading")+"\n"+source("library-sets")+
    "\nreturn {L:LibrarySets,Panel:LeafPanel,Reading};")(Leaf,Bridge,LeafPanel,Zotero);
  return {...env,Bridge,Zotero};
}
const {L}=system();
const item=id=>({id,isRegularItem:()=>true,isPDFAttachment:()=>false,getField:key=>({title:"Sample "+id,firstCreator:"Hu",date:"2026-01-03"})[key]});
const pdf=(id,top)=>({id,parentID:top?.id,parentItem:top,isRegularItem:()=>false,isPDFAttachment:()=>true});
const rows=Array.from({length:70},(_,i)=>item(i+1)),four=rows.slice(0,4);
const win=(visible,selected)=>({Zotero_Tabs:{selectedID:"zotero-pane"},ZoteroPane:{
  itemsView:{},getSortedItems:()=>visible,getSelectedItems:()=>selected,
  getAllItems(){assert.fail("unfiltered items must not be consulted");}
}});
test("文献库只有一行高亮时，四篇都进入本组问答",()=>{
  const scope=L.read(win(four,[four[3]]));
  assert.deepEqual(scope.items,four);assert.equal(scope.origin,"当前列表");
  assert.equal(scope.choose,false);assert.equal(scope.multiple,false);
  assert(L.detail(scope).automatic);assert(!L.detail(scope,true).automatic);
});
test("未高亮时遵循界面可见范围，工具栏不回退到未筛选分类",()=>{
  assert.deepEqual(L.read(win(four,[])).items,four);
  assert.deepEqual(L.read(win(four.slice(1,3),[rows[64]])).items,four.slice(1,3));
  assert.deepEqual(L.read(win([],rows)).items,[]);
});
test("明确多选只用选中的文献，按列表顺序而非点击顺序排列",()=>{
  const plan=L.plan(rows,[rows[12],rows[2],rows[0]]);
  assert.deepEqual(plan.items,[rows[0],rows[2],rows[12]]);
  assert.equal(plan.choose,false);assert.equal(plan.multiple,true);
  assert.equal(L.detail(plan).automatic,false);
  assert.match(L.action(plan),/所选 3 篇/);
});
test("切到阅读器时不读取后台文库",()=>{
  const w=win(four,[]);w.Zotero_Tabs.selectedID="pdf-7";
  w.ZoteroPane.getSortedItems=()=>assert.fail("accessed background library");
  assert.equal(L.read(w),null);assert.equal(L.read({reader:{}}),null);
});
test("展开附件不重复、不擅自选补充材料，指定附件优先",()=>{
  const a=rows[0],b=rows[1],main=pdf(100,a),support=pdf(101,a),extra=pdf(102);
  const visible=[a,main,support,b,extra];
  assert.deepEqual(L.plan(visible,[]).items,[a,b,extra]);
  assert.deepEqual(L.plan(visible,[support,b]).items,[support,b]);
  assert.deepEqual(L.plan(visible,[support,a,b]).items,[support,b]);
  assert.deepEqual(L.plan([support,a,b],[]).items,[a,b]);
  assert.equal(L.plan(visible,[support,a]).picks.length,1);
});
test("跳过笔记、删除条目和回收站父文献下的 PDF",()=>{
  const gone={...item(92),deleted:true};
  const p=L.plan([{},null,...four,{id:56,isRegularItem:()=>false},gone,pdf(90,gone)],[]);
  assert.deepEqual(p.items,four);
});
test("零篇、仅一篇、大列表留在多篇选择页，明确多选无 12 篇截断",()=>{
  for(const n of [0,1,13,60,70])assert(L.plan(rows.slice(0,n),rows.slice(0,1)).choose,n);
  for(const n of [2,4,12])assert(!L.plan(rows.slice(0,n),[]).choose,n);
  const xl=L.plan(rows,rows.slice(0,26));
  assert(!xl.choose);assert.equal(xl.items.length,26);
});
test("排序、单行焦点的改变不导致重新绑定",()=>{
  const a=L.plan(four,[four[0]]),b=L.plan(four.toReversed(),[four[1]]);
  assert.equal(a.mark,b.mark);
  assert.notEqual(a.mark,L.plan(four.slice(1),[]).mark);
  assert.notEqual(a.mark,L.plan(four,four.slice(0,2)).mark);
});
test("筛选标签只读取作者、题名和年份，不读取摘要",()=>{
  const one=item(1),seen=[],read=one.getField;
  one.getField=key=>{seen.push(key);return read(key);};
  const info=L.describe(pdf(20,one));
  assert.deepEqual(seen,["title","firstCreator","date"]);
  assert.equal(info.title,"Sample 1");assert.equal(info.sub,"Hu · 2026 · PDF");
  assert.match(info.search,/sample 1 hu 2026/);
});
const blank=()=>({method:"local",tab:"chat",turns:[],paper:{multi:true}});
test("未进入对话的组历史首页跟随选区，继续问答或编辑后固定原组",()=>{
  const browsing={...blank(),turns:[{}],choosing:true,groupLanding:true};
  assert(!L.pinned(browsing,false));assert(L.pinned(browsing,true));
  for(const change of [{choosing:false},{groupLanding:false},{tab:"notes"},{draft:"D"},{question:"Q"},{job:{}},{saving:true}])
    assert(L.pinned({...browsing,...change},false));
});
test("问答、选择范围、翻译和草稿均可固定原组，空白问题跟随列表",()=>{
  assert(!L.pinned(blank(),false));assert(L.pinned(blank(),true));
  for(const state of [{question:"Q"},{draft:"N"},{turns:[1]},{job:{}},{saving:true},
    {tab:"notes"},{tab:"translate"},{choosing:true},{original:"source"},{changedPapers:true},{method:"live"}]){
    assert(L.pinned({...blank(),...state},false),JSON.stringify(state));
  }
});
test("手动多选可直接发，当前整组首问需预览，切换范围重新检查",()=>{
  const {Panel,Reading}=system(),p=new Panel();
  const cfg={model:"offline"};Reading.key=(_s,c)=>c.model;
  p.s=blank();p.libraryContext=L.detail(L.plan(four,[four[1]]));
  assert(p.reviewList(cfg));p.s.reviewedChannel="offline";assert(!p.reviewList(cfg));
  assert(p.reviewList({model:"other"}));p.s.follow=true;assert(!p.reviewList({model:"other"}));
  p.s.follow=false;p.s.reviewedChannel=null;p.s.method="live";assert(!p.reviewList(cfg));
  p.s.method="local";p.libraryContext=L.detail(L.plan(four,four.slice(0,2)));
  assert(!p.reviewList(cfg));
});
test("绑定和卸载文献库选择监听器时不产生重复回调",()=>{
  const {Panel}=system(),p=new Panel(),events=new Set();
  const bind=name=>({addListener:f=>{assert(f);events.add(name);},removeListener:f=>{assert(f);events.delete(name);}});
  p.win=win(four,[]);p.scheduleLibrary=()=>{};
  p.win.ZoteroPane.itemsView={onSelect:bind("select"),onRefresh:bind("refresh")};
  p.listenLibrary();p.listenLibrary();assert.equal(events.size,2);
  p.unlistenLibrary();assert.equal(events.size,0);
});
test("连续改变选区可停止过时的附件查询，正常解析不改变 A/B 编号",async()=>{
  const {Reading,Bridge}=system();let calls=0;
  Bridge.paperFor=async item=>{calls++;return {id:item.id};};
  assert.equal(await Reading.resolve(rows,()=>calls<6),null);
  assert.equal(calls,6);
  const result=await Reading.resolve(rows.slice(0,28));
  assert.equal(result.docs[26].code,"AA");assert.equal(result.docs[27].id,28);
});
test("同一批文献的阅读范围如已固定，刷新只显示提示",async()=>{
  const {Panel}=system(),p=new Panel();
  p.s={...blank(),question:"Q"};p.visible=true;p.win=win(four,[four[0],four[1]]);
  p.libraryContext=L.detail(L.plan(four,[]));
  p.openLibrary=()=>assert.fail("draft was replaced");
  p.setDelta=plan=>assert.equal(plan.items.length,2);
  await p.syncLibrary();assert.equal(p.s.question,"Q");
  p.s.question="";p.setDelta=()=>assert.fail("unexpected lock");
  let called=0;p.openLibrary=async (plan,passive,guard)=>{assert.equal(plan.items.length,2);assert(passive);assert.equal(guard,p.s);called++;};
  await p.syncLibrary();assert.equal(called,1);
});
test("预览、设置和历史打开时不换材料",async()=>{
  const {Panel}=system(),p=new Panel();p.s=blank();p.visible=true;
  p.win=win(four,rows);p.win.ZoteroPane.getSortedItems=()=>assert.fail("library accessed in overlay");
  for(const prop of ["setup","archiving","previewData"]){p[prop]=true;await p.syncLibrary();p[prop]=false;}
});
async function enterPDF(multi,trigger){
  const {Panel,Zotero}=system(),p=new Panel(),doc=pdf(311,rows[0]);
  const state={...blank(),paper:multi?{multi:true}:{pdfID:doc.id}};
  Zotero.Items={get:id=>id===doc.id?doc:null};Zotero.Reader={getByTabID:()=>({itemID:doc.id})};
  p.s=state;p.visible=true;p.win=win(four,[rows[0]]);p.win.Zotero_Tabs.selectedID="reader";
  p.loadId=1;p.layout=()=>{};p.libraryContext=L.detail(L.plan(four,[]));p.setDelta=()=>{};
  let event;
  p.open=target=>{assert.equal(target,doc);event="opened";};p.drawSetButtons=()=>{event="retained";};
  if(trigger)p.sourceJump={state:trigger==="old"?{}:state,pdfID:doc.id,until:Date.now()+5000};
  await new Promise((resolve,reject)=>{
    p.safely=fn=>Promise.resolve().then(fn).then(resolve,reject);
    p.tabChanged();
  });
  return {p,event};
}
test("在文库单篇回答中点页码，保留当前问答并解除文库选区",async()=>{
  const {p,event}=await enterPDF(false,"citation");
  assert.equal(event,"retained");assert.equal(p.libraryContext,null);assert.equal(p.sourceJump,null);
});
test("在多篇回答中点页码，保留该文献组合",async()=>{
  const {p,event}=await enterPDF(true,"citation");assert.equal(event,"retained");
  assert.equal(p.libraryContext.origin,"当前列表");assert.equal(p.sourceJump,null);
});
test("手动打开 PDF 或使用旧话题的跳转标记时，进入本文对话",async()=>{
  const results=await Promise.all([enterPDF(true),enterPDF(true,"old"),enterPDF(false)]);
  for(const r of results)assert.equal(r.event,"opened");
});

function tabFixture(){
  const a=new Set(),b=new Set();
  const make=(tabID,visible,selected,listeners)=>({
    tabID,loaded:true,
    itemsView:{
      getSortedItems:()=>visible,getSelectedItems:()=>selected,
      onSelect:{addListener:f=>listeners.add(f),removeListener:f=>listeners.delete(f)}
    }
  });
  const first=make("zotero-pane",four,[four[0]],a);
  const next=make("tab-B",rows.slice(3,7),rows.slice(4,6),b);
  const views=new Map([first,next].map(v=>[v.tabID,v]));
  const window={
    Zotero_Tabs:{selectedID:"tab-B",selectedIsLibrary:true,selectedIndex:0},
    ZoteroPane:{getLibraryView:id=>views.get(id),libraryView:first,itemsView:first.itemsView,
      getSortedItems(){assert.fail("read from the first view");},
      getSelectedItems(){assert.fail("read from the first view");}}
  };
  return {window,first,next,a,b};
}
test("Zotero 11 置顶的第二个文献库只读本标签的筛选结果和选择",()=>{
  const {window}=tabFixture();
  const pick=L.read(window);
  assert.equal(pick.tabID,"tab-B");
  assert.deepEqual(pick.items,rows.slice(4,6));
  assert.deepEqual(pick.all,rows.slice(3,7));
  assert.equal(L.detail(pick).tabID,"tab-B");
  window.Zotero_Tabs.selectedID="zotero-pane";
  assert.deepEqual(L.read(window).items,four);
});
test("Zotero 11 正在加载的标签、纯阅读器窗口均不借用旧文献库",()=>{
  const {window,next}=tabFixture();
  next.loaded=false;
  assert(L.inLibrary(window));assert.equal(L.read(window),null);
  window.Zotero_Tabs.selectedID="unloaded";
  assert.equal(L.read(window),null);
  window.Zotero_Tabs.selectedIsLibrary=false;
  window.ZoteroPane.libraryView=null;
  assert(!L.inLibrary(window));assert.equal(L.read(window),null);
  window.Zotero_Tabs.selectedID="zotero-pane";
  assert(!L.inLibrary(window));
});
test("Zotero 11 切换至另一标签、阅读器及重新加载时解绑原列表",()=>{
  const {Panel}=system(),p=new Panel(),{window,first,next,a,b}=tabFixture();
  p.win=window;p.scheduleLibrary=()=>{};
  p.listenLibrary();p.listenLibrary();assert.equal(p.treeOwner,next);
  assert.deepEqual([a.size,b.size],[0,1]);
  window.Zotero_Tabs.selectedID=first.tabID;p.listenLibrary();
  assert.deepEqual([a.size,b.size],[1,0]);
  window.Zotero_Tabs.selectedIsLibrary=false;p.listenLibrary();
  assert.deepEqual([a.size,b.size],[0,0]);
  window.Zotero_Tabs.selectedIsLibrary=true;p.listenLibrary();p.unlistenLibrary();
  assert.deepEqual([a.size,b.size],[0,0]);
});
test("Zotero 11 不把上个标签页的勾选应用到另一个标签",async()=>{
  const {Panel}=system(),p=new Panel(),{window,first}=tabFixture();
  p.win=window;p.picker={checked:new Set([5,6]),plan:L.read(window)};
  window.Zotero_Tabs.selectedID=first.tabID;
  await assert.rejects(p.applyPicker(),/标签页已切换/);
});
