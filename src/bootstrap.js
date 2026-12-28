const panels=new Map();
const readerDocs=new Set();
const menuIDs=[];
let tabListener=null, addonID=null;
function install(){}
function onMainWindowLoad({window}){try{Launchers.mount(window);}catch(e){report(e);}}
function onMainWindowUnload({window}) {Launchers.drop(window);panels.get(window)?.destroy();}
function onLibraryViewLoad({window,libraryView}){
  try{
    Launchers.mount(window,libraryView);
    const panel=panels.get(window);
    if(libraryView.isVisible&&panel?.visible)panel.tabChanged();
  }catch(e){report(e);}
}
function onLibraryViewUnload({window,libraryView}){
  Launchers.drop(libraryView);
  const panel=panels.get(window);
  if(panel?.treeOwner===libraryView)panel.unlistenLibrary();
}
function report(error){
  Zotero.debug("Paperleaf: "+error.name+" "+(error.lineNumber||""));
}
function panelFor(win) {
  if (!panels.has(win)) panels.set(win,new LeafPanel(win));
  return panels.get(win);
}
function openPanel(win,item,action,selection) {
  try {
    const panel=panelFor(win);
    return panel.safely(()=>panel.open(item,action,selection));
  } catch(e) {report(e);}
}
function openLibraryPanel(win) {
  try {
    const panel=panelFor(win);
    return panel.safely(()=>panel.openLibrary());
  }catch(e){report(e);}
}
function registerMenus(root) {
  const menu=(text,action,itemMenu=false)=>({
    menuType:"menuitem",icon:root+"icon.svg",
    onShowing(_event,c) {
      c.menuElem.setAttribute("label",text);
      if(itemMenu) {
        const items=Bridge.uniqueItems(c.items);
        c.setVisible(action==="single"?items.length===1:items.length>0);
        if(action==="group"&&items.length>1)c.menuElem.setAttribute("label","研笺 · 多篇问答（"+items.length+" 篇）");
      }
    },
    onCommand(_event,c) {
      const win=c.menuElem?.ownerDocument.defaultView||Zotero.getMainWindow();
      const selected=itemMenu?Bridge.uniqueItems(c.items):null;
      if(LibrarySets.inLibrary(win)&&(!action||action==="group"&&selected.length===1)){
        openLibraryPanel(win);return;
      }
      const item=itemMenu?(selected.length>1?selected:selected[0]):LibrarySets.inLibrary(win)?null:Bridge.selection(win);
      openPanel(win,item,itemMenu?"chat":action);
    }
  });
  for (const [menuID,target,menus] of [
    ["paperleaf-tools","main/menubar/tools",[menu("研笺 · 阅读助手"),menu("研笺 · 问答历史","archive"),menu("研笺 · 模型设置","settings")]],
    ["paperleaf-library","main/library/item",[menu("研笺 · 多篇问答（当前列表）","group",true),menu("研笺 · 只问这篇","single",true)]]
  ]) {
    const id=Zotero.MenuManager.registerMenu({menuID,pluginID:addonID,target,menus});
    if (id) menuIDs.push(id);
  }
}
function observeDoc(doc){
  for (const ref of readerDocs) {
    const old=ref.deref();
    if (!old) readerDocs.delete(ref);
    else if (old===doc) return;
  }
  readerDocs.add(new WeakRef(doc));
}
function readerControl(doc,text,title,activate,small=false) {
  const button=el(doc,"button","paperleaf-action",text);
  button.title=title;button.setAttribute("aria-label",title);
  button.style.cssText="display:inline-flex;align-items:center;justify-content:center;gap:4px;padding:0 7px;border:0;border-radius:5px;width:auto;height:"+ (small?"23":"26")+"px;min-width:0;cursor:pointer;white-space:nowrap;line-height:1;font:500 12px -apple-system,BlinkMacSystemFont,sans-serif;color:inherit;background:transparent;-moz-window-dragging:no-drag;";
  button.addEventListener("mouseenter",()=>button.style.backgroundColor=button.dataset.leafAction==="translate"?"#07584e":"rgba(67,164,137,.18)");
  button.addEventListener("mouseleave",()=>button.style.backgroundColor=button.dataset.leafAction==="translate"?"#126d60":"transparent");
  button.addEventListener("pointerdown",e=>e.stopPropagation());
  button.addEventListener("mousedown",e=>{e.preventDefault();e.stopPropagation();});
  button.addEventListener("click",e=>{e.preventDefault();e.stopPropagation();activate();});
  return button;
}
function toolbar({doc,reader,append}) {
  if (reader.type!=="pdf") return;
  try {
    observeDoc(doc);
    const button=readerControl(doc,"研笺","打开或收起研笺",()=>{
      const win=reader._window||Zotero.getMainWindow(), panel=panels.get(win);
      if (panel?.visible&&!panel.picker&&panel.s?.paper?.pdfID===reader.itemID) panel.hide();
      else openPanel(win,Zotero.Items.get(reader.itemID));
    });
    const icon=glyph(doc,"book");
    icon.style.cssText="width:16px;height:16px;color:#30957e;";
    button.prepend(icon);button.classList.add("paperleaf-tool");
    append(button);
  }catch(e){report(e);}
}
// Zotero dispatches renderToolbar when mounting a PDF. During a live update
// that mount already happened. Add one slot without reloading any open file.
function attachOpenReaders() {
  for(const reader of Zotero.Reader._readers||[]) {
    try {
      if(reader.type!=="pdf") continue;
      const doc=reader._iframeWindow?.document;
      const row=doc?.querySelector(".toolbar .end .custom-sections");
      if(!row||row.querySelector(".paperleaf-tool")) continue;
      toolbar({doc,reader,append(button) {
        const slot=el(doc,"div","section paperleaf-action paperleaf-slot");
        slot.append(button);row.append(slot);
      }});
    }catch(e){report(e);}
  }
}
function refreshButtons(){
  const engine=Translation.settings().engine;
  const short=Translation.engines[engine]?.short;
  for(const ref of readerDocs) {
    try {
      for(const b of ref.deref()?.querySelectorAll(".paperleaf-popup [data-leaf-action='translate']")||[]) {
        b.textContent=short?short+" 译":"翻译";
        b.dataset.engine=engine;
        b.setAttribute("aria-label","研笺 · "+b.textContent);
        b.title="研笺 · "+b.textContent;
      }
    }catch{}
  }
}
function refreshWindows(origin,languageChanged=false) {
  refreshButtons();
  for (const view of panels.values()) {
    if(!view.s||view.closed) continue;
    try {
      view.updateModel();
      if(view===origin||view.s.job?.type==="translate"||!view.$("translate-config").hidden) continue;
      const fresh=Translation.settings();
      if(languageChanged&&(view.s.source!==fresh.source||view.s.language!==fresh.language)) view.s.translated="";
      Object.assign(view.s,fresh);
      view.syncEngine();view.drawTranslation();
    }catch(e){report(e);}
  }
}
function popup({reader,doc,params,append}) {
  const a=params?.annotation;
  const text=Leaf.clean(a?.text);
  if (reader.type!=="pdf"||!text) return;
  try {
    observeDoc(doc);
    const pageIndex=a.position?.pageIndex;
    const page=Number.isInteger(pageIndex)&&pageIndex>=0?pageIndex+1:null;
    const bar=el(doc,"div","paperleaf-action paperleaf-popup");
    bar.style.cssText="display:flex;flex-direction:row;align-items:center;justify-content:space-between;gap:2px;min-width:160px;padding:2px 1px;";
    const brand=el(doc,"span",null,"研笺");
    brand.style.cssText="font-size:11px;font-weight:600;opacity:.72;margin-right:4px;";
    bar.append(brand);
    const engine=Translation.settings().engine;
    const short=Translation.engines[engine]?.short;
    for (const [action,name] of [["translate",short?short+" 译":"翻译"],["chat","提问"],["notes","摘录"]]) {
      const b=readerControl(doc,name,"研笺 · "+name,()=>openPanel(reader._window||Zotero.getMainWindow(),
        Zotero.Items.get(reader.itemID),action==="translate"&&b.dataset.engine!==Translation.settings().engine?"choose":action,{page,text}),true);
      b.dataset.leafAction=action;
      if(action==="translate") {b.dataset.engine=engine;b.style.background="#126d60";b.style.color="#fff";}
      bar.append(b);
      if(action==="translate") {
        const choose=readerControl(doc,"▾","选择翻译引擎，暂不发送原文",()=>openPanel(reader._window||Zotero.getMainWindow(),
          Zotero.Items.get(reader.itemID),"choose",{page,text}),true);
        choose.dataset.leafAction="choose";choose.style.padding="0 4px";choose.style.fontSize="13px";
        bar.append(choose);
      }
    }
    append(bar);
  }catch(e){report(e);}
}
async function startup({id,rootURI}) {
  addonID=id;
  await Zotero.initializationPromise;
  registerMenus(rootURI);
  Zotero.Reader.registerEventListener("renderToolbar",toolbar,id);
  Zotero.Reader.registerEventListener("renderTextSelectionPopup",popup,id);
  attachOpenReaders();Launchers.start();
  tabListener=Zotero.Notifier.registerObserver({
    notify(event,type,ids,extraData) {
      if (type!=="tab"||event!=="select") return;
      for (const [win,p] of panels) {
        const tabs=win.Zotero_Tabs;
        if(!p.visible||!tabs||!ids.includes(tabs.selectedID))continue;
        if(tabs.isOwnTabEvent&&!tabs.isOwnTabEvent(extraData,tabs.selectedID))continue;
        p.tabChanged();
      }
    }
  },["tab"],"paperleaf-reader");
}
async function shutdown() {
  Launchers.stop();LivePDF.stop();
  if (tabListener) Zotero.Notifier.unregisterObserver(tabListener);
  Zotero.Reader.unregisterEventListener("renderToolbar",toolbar);
  Zotero.Reader.unregisterEventListener("renderTextSelectionPopup",popup);
  for (const id of menuIDs.splice(0)) Zotero.MenuManager.unregisterMenu(id);
  for (const p of panels.values()) p.destroy();
  for (const ref of readerDocs) {
    try {ref.deref()?.querySelectorAll(".paperleaf-action").forEach(node=>node.remove());} catch {}
  }
  readerDocs.clear();Bridge.stop();await Archive.close();
}
async function uninstall(_data,reason) {
  if (reason===ADDON_UNINSTALL) {
    try {await Bridge.forgetAll();} catch(e) {report(e);}
  }
}
