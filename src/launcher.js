// Library toolbar. Use Zotero's own flexible space; leave adjacent extensions intact.
const Launchers=(()=>{
  const entries=new Map();
  function mount(win){
    if(!win||win.closed||entries.has(win))return;
    const doc=win.document,search=doc.getElementById("zotero-tb-search");
    const row=search?.parentElement;
    if(!row||doc.getElementById("paperleaf-launcher"))return;
    const group=el(doc,"div");group.id="paperleaf-launcher";
    group.setAttribute("role","group");group.setAttribute("aria-label","研笺");
    const style=el(doc,"style");
    style.textContent=[
      "#paperleaf-launcher{display:flex;align-items:center;flex:0 0 auto;height:26px;gap:0;margin:0 4px;border-radius:6px;color:var(--fill-primary,currentColor);-moz-window-dragging:no-drag;}",
      "#paperleaf-launcher button{appearance:none;background:transparent;display:inline-flex;justify-content:center;align-items:center;padding:0 5px;height:25px;border:none;border-radius:5px;gap:5px;color:inherit;font:550 12px/1 system-ui,sans-serif;white-space:nowrap;cursor:pointer;min-width:0;margin:0;-moz-window-dragging:no-drag;}",
      "#paperleaf-launcher button:hover{background:var(--fill-quinary,rgba(67,164,137,.14))}",
      "#paperleaf-launcher button:focus-visible{outline:2px solid #409d8b;outline-offset:-1px}",
      "#paperleaf-launcher button:active{background:rgba(79,170,141,.22)}",
      "#paperleaf-launcher svg{height:18px;width:18px;flex:none}",
      "#paperleaf-launcher #paperleaf-library-recent svg{width:16px;height:16px;opacity:.82}",
      "#paperleaf-launcher .leaf-separator{width:1px;height:13px;margin:0 2px;background:currentColor;opacity:.18}",
      "#paperleaf-launcher[data-compact] .leaf-name,#paperleaf-launcher[data-compact] .leaf-separator{display:none}",
      "#paperleaf-launcher[data-compact]{margin-inline:1px}#paperleaf-launcher[data-compact] button{padding-inline:3px}"
    ].join("\n");
    const main=el(doc,"button");main.id="paperleaf-library-open";
    const recent=el(doc,"button");recent.id="paperleaf-library-recent";
    const logo=new win.DOMParser().parseFromString(MARK,"image/svg+xml");
    main.append(doc.importNode(logo.documentElement,true),el(doc,"span","leaf-name","研笺"));
    main.title="研笺 · 多篇问答（当前列表或多选文献）";
    recent.append(glyph(doc,"history"));recent.title="研笺 · 问答历史";
    for(const b of [main,recent]){
      b.type="button";b.setAttribute("aria-label",b.title);b.setAttribute("tooltiptext",b.title);
      b.addEventListener("mousedown",e=>e.stopPropagation());
    }
    main.onclick=e=>{
      e.stopPropagation();
      openLibraryPanel(win);
    };
    recent.onclick=e=>{e.stopPropagation();openPanel(win,null,"archive");};
    group.append(style,main,el(doc,"span","leaf-separator"),recent);
    const spacer=Array.from(row.children).find(n=>n.localName==="spacer"&&n.getAttribute("flex")==="1");
    row.insertBefore(group,spacer?.nextElementSibling||doc.getElementById("zotero-tb-search-spinner")||search);
    const layout=()=>group.toggleAttribute("data-compact",row.clientWidth<690);
    const observer=new win.ResizeObserver(layout);observer.observe(row);layout();
    entries.set(win,{group,observer});
  }
  function drop(win){
    const entry=entries.get(win);
    if(entry){entry.observer.disconnect();entry.group.remove();entries.delete(win);}
  }
  function start(){
    for(const win of Zotero.getMainWindows?.()||[Zotero.getMainWindow()]) {
      try{mount(win);}catch(e){report(e);}
    }
  }
  function stop(){for(const win of Array.from(entries.keys()))drop(win);}
  return {mount,drop,start,stop};
})();
