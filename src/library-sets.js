// The current item tree is the boundary. Never enumerate a library or collection while
// building a group, because that would ignore quick search, tags and saved searches.
const LibrarySets=(()=>{
  const automaticLimit=12;
  function inLibrary(win){
    const tabs=win?.Zotero_Tabs;
    return !!win?.ZoteroPane&&(tabs?.selectedIsLibrary??(tabs?.selectedID==="zotero-pane"));
  }
  function activeView(win){
    if(!inLibrary(win))return null;
    const pane=win.ZoteroPane;
    if(!pane.getLibraryView)return pane; // Zotero 10
    const view=pane.getLibraryView(win.Zotero_Tabs.selectedID);
    // While a tab is loading, ZoteroPane may still point at the previous tab.
    return view?.loaded&&view.itemsView?view:null;
  }
  const owner=item=>item.parentID||item.id;
  const eligible=item=>!!item?.id&&!item.deleted&&(item.isRegularItem?.()||
    (item.isPDFAttachment?.()&&!item.parentItem?.deleted));
  const signature=items=>items.map(d=>d.id).sort((a,b)=>a-b).join(",");
  function plan(visible,highlighted){
    const list=new Map();
    // Merely expanding an item must not replace its best PDF with a supplement.
    for(const it of visible||[])if(eligible(it)&&(!list.has(owner(it))||it.isRegularItem()))list.set(owner(it),it);
    const selected=new Map();
    for(const it of highlighted||[]){
      if(!eligible(it)||!list.has(owner(it)))continue;
      if(!selected.has(owner(it))||!selected.get(owner(it)).isPDFAttachment()&&it.isPDFAttachment())selected.set(owner(it),it);
    }
    // An explicitly chosen child PDF is authoritative for its parent.
    for(const [id,item] of selected)if(item.isPDFAttachment())list.set(id,item);
    const all=Array.from(list.values()),picks=all.filter(item=>selected.has(owner(item)));
    const multiple=picks.length>=2,items=multiple?picks:all;
    const choose=items.length<2||(!multiple&&items.length>automaticLimit);
    const origin=multiple?"所选文献":"当前列表";
    const mark=(multiple?"selected:":"list:")+signature(items);
    return {all,picks,items,choose,multiple,origin,mark};
  }
  function read(win){
    const view=activeView(win);
    if(!view)return null;
    const tree=view.itemsView;
    // Always take the list and selection from the same filtered tree.
    const visible=tree?.getSortedItems?.()??view.getSortedItems?.()??[];
    const selected=tree?.getSelectedItems?.()??view.getSelectedItems?.()??[];
    return {...plan(visible,selected),tabID:win.Zotero_Tabs.selectedID};
  }
  function describe(item){
    const top=item.parentItem||item;
    const field=k=>{try{return Leaf.clean(top.getField(k));}catch{return "";}};
    const title=field("title")||"未命名文献",author=field("firstCreator");
    const year=(field("date").match(/\b(?:1\d{3}|20\d{2})\b/)||[])[0]||"";
    const sub=[author,year,item.isPDFAttachment()?"PDF":null].filter(Boolean).join(" · ");
    return {title,sub,search:(title+" "+author+" "+year).toLowerCase()};
  }
  const pinned=(s,manual)=>{
    if(manual||s?.job||s?.saving||s?.question||s?.draft||s?.title||s?.original||s?.tab!=="chat")return true;
    // Browsing the initial history list is not the same as continuing a chat.
    if(s.choosing&&s.groupLanding)return false;
    return !!(s.choosing||s.turns?.length||s.changedPapers||s.method!=="local");
  };
  const action=plan=>plan.choose?"重新选文献":"改用"+(plan.multiple?"所选":"列表")+" "+plan.items.length+" 篇";
  const detail=(plan,manual=false)=>({mark:plan.mark,tabID:plan.tabID,manual,origin:manual?"自选文献":plan.origin,
    automatic:!manual&&!plan.multiple});
  return {inLibrary,activeView,owner,plan,read,signature,describe,pinned,action,detail,automaticLimit};
})();
Object.assign(LeafPanel.prototype,{
  bindLibrarySets(){
    const {$}=this;
    const on=(id,fn)=>$(id).onclick=()=>this.safely(fn);
    on("change-set",()=>this.openPicker(LibrarySets.read(this.win),true));
    on("picker-return",()=>{this.leavePicker();this.render();this.scheduleLibrary();});
    on("picker-sync",()=>this.openPicker(LibrarySets.read(this.win),this.picker?.manual));
    on("picker-apply",()=>this.applyPicker());
    on("picker-all",()=>{
      const p=this.picker;if(!p)return;
      for(const item of p.matches)p.checked.add(LibrarySets.owner(item));
      p.dirty=true;this.drawPicker();
    });
    on("picker-none",()=>{
      const p=this.picker;if(!p)return;
      p.checked.clear();p.dirty=true;this.drawPicker();
    });
    on("picker-more",()=>{
      if(!this.picker)return;
      const index=this.picker.size;this.picker.size+=60;this.drawPicker();
      $("picker-list").querySelectorAll("input")[index]?.focus();
    });
    $("picker-search").oninput=()=>this.safely(()=>this.filterPicker());
    on("use-changed",()=>this.openLibrary());
    on("keep-set",()=>{
      if(this.libraryContext&&this.pendingSet){
        this.libraryContext.mark=this.pendingSet;this.libraryContext.manual=true;
        this.libraryContext.origin="已固定";
      }
      this.setDelta(null);
    });
    this.scheduleLibrary=()=>{
      if(this.closed||!this.visible||!LibrarySets.inLibrary(this.win))return;
      clearTimeout(this.treeTimer);
      this.treeTimer=setTimeout(()=>this.safely(()=>this.syncLibrary()),155);
    };
    this.listenLibrary();
  },
  listenLibrary(){
    const owner=LibrarySets.activeView(this.win),view=owner?.itemsView;
    if(this.treeView===view)return;
    this.unlistenLibrary();
    if(!view)return;
    this.treeOwner=owner;this.treeView=view;
    view.onSelect?.addListener(this.scheduleLibrary);
    view.onRefresh?.addListener(this.scheduleLibrary);
  },
  unlistenLibrary(){
    clearTimeout(this.treeTimer);
    if(!this.treeView)return;
    for(const ev of ["onSelect","onRefresh"]){
      try{this.treeView[ev]?.removeListener(this.scheduleLibrary);}catch{}
    }
    this.treeView=null;this.treeOwner=null;
  },
  afterCover(){
    // A search or tab selection may have changed under a preview, settings,
    // or history. Let the overlay finish closing before updating the context.
    clearTimeout(this.coverTimer);
    const ticket=this.loadId;
    this.coverTimer=setTimeout(()=>this.safely(async()=>{
      if(this.closed||!this.visible||ticket!==this.loadId||this.archiving||this.setup||this.previewData)return;
      if(this.tabPending){this.tabPending=false;this.tabChanged();return;}
      if(!LibrarySets.inLibrary(this.win))return;
      if(!this.picker&&(!this.s?.paper||!this.libraryContext))return this.openLibrary(null,true);
      await this.syncLibrary();
    }),90);
  },
  tabChanged(){
    const tabs=this.win.Zotero_Tabs,id=tabs.selectedID;
    this.layout();
    this.listenLibrary();
    clearTimeout(this.readerTimer);clearTimeout(this.treeTimer);
    if(this.archiving||this.setup||this.previewData){this.tabPending=true;return;}
    this.tabPending=false;
    const ticket=++this.loadId;
    const apply=async(retry=0)=>{
      if(this.closed||!this.visible||ticket!==this.loadId||tabs.selectedID!==id||
        this.archiving||this.setup||this.previewData)return;
      if(LibrarySets.inLibrary(this.win)){
        this.sourceJump=null;
        // 11 may notify selection before restoring the new tab's filters.
        await this.win.ZoteroPane.waitForLibraryView?.(id);
        if(this.closed||!this.visible||ticket!==this.loadId||tabs.selectedID!==id)return;
        if(this.archiving||this.setup||this.previewData){this.tabPending=true;return;}
        this.listenLibrary();
        const plan=LibrarySets.read(this.win),back=this.returnGroup;
        if(!plan)return;
        if(this.s?.paper?.multi&&this.libraryContext?.tabID===id&&!this.picker){
          this.drawSetButtons();return this.syncLibrary();
        }
        if(back?.tabID===id&&back.mark===plan.mark){
          const chosen=plan.all.filter(d=>back.ids.has(LibrarySets.owner(d)));
          if(chosen.length===back.ids.size&&chosen.length>=2)
            return this.open(chosen,"listen",null,null,LibrarySets.detail(plan,true));
        }
        return this.openLibrary(plan,true);
      }
      const r=Zotero.Reader.getByTabID(id);
      const itemID=r?.itemID||tabs.getTabInfo?.(id)?.data?.itemID;
      const pdf=itemID&&Zotero.Items.get(itemID);
      if(!pdf?.isPDFAttachment?.()){
        if(!r&&retry<8){this.readerTimer=setTimeout(()=>this.safely(()=>apply(retry+1)),120);return;}
        this.hide();return;
      }
      // A source button is a round trip for checking a citation. A normal tab
      // change opens the PDF's own conversations, even with a group open.
      const jump=this.sourceJump;this.sourceJump=null;
      if(jump?.pdfID===itemID&&jump.state===this.s&&jump.until>=Date.now()&&
        (this.s?.paper?.multi||this.s?.paper?.pdfID===itemID)){
        if(!this.s.paper.multi){this.libraryContext=null;this.setDelta(null);}
        this.drawSetButtons();return;
      }
      if(!this.picker&&!this.libraryContext&&this.s?.paper?.pdfID===itemID)return;
      if(this.s?.paper?.multi&&this.libraryContext?.manual){
        this.returnGroup={mark:this.libraryContext.mark,tabID:this.libraryContext.tabID,ids:new Set(this.s.paper.docs.map(d=>d.parentID||d.id))};
      }else if(this.libraryContext||this.picker)this.returnGroup=null;
      return this.open(pdf);
    };
    this.readerTimer=setTimeout(()=>this.safely(()=>apply()),115);
  },
  setDelta(plan){
    const {$}=this;
    this.pendingSet=plan?.mark||"";
    $("library-delta").hidden=!plan||!LibrarySets.inLibrary(this.win);
    if(this.s?.paper?.multi)this.setSource();
    if(!plan)return;
    $("delta-message").textContent=this.s?.question&&!this.s.turns.length?"草稿仍用原文献":"仍在使用原文献";
    $("use-changed").textContent=LibrarySets.action(plan);
    $("use-changed").disabled=!!this.s?.job;
  },
  setSource(){
    const {s,$}=this;
    const origin=this.pendingSet?"已固定":this.libraryContext?.origin||"当前组合";
    const shelf=s.choosing&&s.tab==="chat",active=shelf?s.paper.docs:Reading.active(s);
    const n=active.filter(x=>(shelf||s.scope!=="summaries")&&x.pdfID).length;
    const abstracts=active.filter(x=>x.abstract&&(!x.pdfID||(!shelf&&s.scope==="summaries"))).length;
    $("source").textContent=[origin,n?n+" 份 PDF":"",abstracts?abstracts+" 份摘要":"",n+abstracts<active.length?active.length-n-abstracts+" 篇无材料":""].filter(Boolean).join(" · ");
    $("source").title=$("source").textContent;
  },
  drawSetButtons(){
    if(!this.s)return;
    const {$,s}=this,library=LibrarySets.inLibrary(this.win),multi=!!s.paper?.multi;
    const change=library&&multi;
    $("change-set").hidden=!change;
    $("change-set").disabled=!!s.job;
    $("use-changed").disabled=!!s.job;
    $("rebind").hidden=!this.win.ZoteroPane||change;
    const refresh=library?"多篇问答 · 使用当前列表或多选文献":multi?"切换到当前 PDF 的本文对话":"切换到当前选中的文献";
    $("rebind").title=refresh;$("rebind").setAttribute("aria-label",refresh);
    this.root.querySelector(".docicon").replaceChildren(glyph(this.doc,multi?"layers":"file"));
    $("library-delta").hidden=!library||!this.pendingSet;
  },
  reviewList(cfg){
    return !!(this.libraryContext?.automatic&&this.s?.paper?.multi&&this.s.method==="local"&&
      !this.s.follow&&(!cfg||this.s.reviewedChannel!==Reading.key(this.s,cfg)));
  },
  async syncLibrary(){
    if(this.closed||!this.visible||this.archiving||this.setup||this.previewData||
      !LibrarySets.inLibrary(this.win)||!this.s)return;
    const plan=LibrarySets.read(this.win);
    if(!plan)return;
    const p=this.picker;
    const tabID=p?.plan.tabID||this.libraryContext?.tabID;
    if(tabID&&tabID!==plan.tabID)return this.openLibrary(plan,true);
    if(p){
      const changed=p.plan.mark!==plan.mark||p.signature!==LibrarySets.signature(plan.all);
      if(!p.manual&&!p.dirty&&!this.$("picker-search").value&&
        (changed||LibrarySets.signature(p.plan.picks)!==LibrarySets.signature(plan.picks))){
        return this.openLibrary(plan,true);
      }
      this.$("picker-delta").hidden=!changed;
      return;
    }
    const context=this.libraryContext;
    if(!context)return;
    if(context.mark===plan.mark){this.setDelta(null);return;}
    if(!context.manual&&context.mark.split(":")[1]===plan.mark.split(":")[1]){
      this.libraryContext=LibrarySets.detail(plan);
      this.setDelta(null);this.drawPapers();this.updateControls();return;
    }
    if(LibrarySets.pinned(this.s,context.manual)){
      this.setDelta(plan);return;
    }
    return this.openLibrary(plan,true,this.s);
  },
  async openLibrary(plan=null,passive=false,guard=null){
    if(this.closed||!LibrarySets.inLibrary(this.win))return;
    this.listenLibrary();
    plan=plan||LibrarySets.read(this.win);
    if(!plan||plan.tabID&&plan.tabID!==this.win.Zotero_Tabs.selectedID)return;
    if(plan.choose){
      if(!this.s||this.s.paper){
        const ticket=this.loadId+1;
        await this.open(null,"basis");
        if(this.closed||ticket!==this.loadId||!LibrarySets.inLibrary(this.win))return;
      }
      return this.openPicker(plan,false);
    }
    await this.open(plan.items,passive?"listen":"library",null,null,{...LibrarySets.detail(plan),guard});
  },
  openPicker(plan,manual=false){
    if(!plan||this.closed)return;
    const {$}=this;
    this.loadId++;
    if(this.setup)this.configure(false);
    this.closeArchive();this.closePreview();this.notice("");this.setDelta(null);
    this.visible=true;this.host.style.display="block";this.layout();
    const current=manual&&this.s?.paper?.multi?
      (this.s.choosing?this.s.paper.docs:Reading.active(this.s)).map(d=>d.parentID||d.id):[];
    const allowed=new Set(plan.all.map(LibrarySets.owner));
    const keep=current.filter(id=>allowed.has(id));
    const checked=new Set(keep.length?keep:plan.picks.map(LibrarySets.owner));
    this.picker={plan,manual,checked,signature:LibrarySets.signature(plan.all),size:60,cache:new Map(),matches:[]};
    $("reading").classList.add("is-picking");$("source-picker").hidden=false;
    $("picker-return").hidden=!manual||!this.s?.paper;
    $("picker-help").textContent=plan.all.length>1?
      "从当前列表勾选文献，也可以在 Zotero 中直接多选。":"在 Zotero 中切换分类或调整筛选，选取多篇文献。";
    $("picker-search").hidden=plan.all.length<2;
    $("picker-search").parentElement.hidden=plan.all.length<2;
    $("picker-search").value="";$("picker-delta").hidden=true;
    this.filterPicker();
    if(manual&&plan.all.length>1)$("picker-search").focus();
  },
  leavePicker(){
    if(!this.picker)return;
    const {$}=this;
    this.picker=null;$("picker-search").value="";
    $("reading").classList.remove("is-picking");$("source-picker").hidden=true;$("picker-list").replaceChildren();
  },
  pickerEntry(item){
    const p=this.picker;
    if(!p.cache.has(item.id))p.cache.set(item.id,LibrarySets.describe(item));
    return p.cache.get(item.id);
  },
  filterPicker(){
    const p=this.picker;
    if(!p)return;
    const terms=Leaf.clean(this.$("picker-search").value).toLowerCase().split(/\s+/).filter(Boolean);
    p.matches=terms.length?p.plan.all.filter(item=>{
      const text=this.pickerEntry(item).search;return terms.every(t=>text.includes(t));
    }):p.plan.all;
    p.size=60;this.$("picker-scroll").scrollTop=0;this.drawPicker();
  },
  pickerControls(){
    const p=this.picker,{$}=this;
    if(!p)return;
    const n=p.checked.size,count=p.matches.length;
    const filtered=!!$("picker-search").value.trim();
    $("picker-count").textContent=(filtered?"匹配 ":"共 ")+count+" 篇 · 已选 "+n+" 篇";
    $("picker-all").textContent=filtered?"全选匹配":"全选";
    $("picker-all").disabled=!count||p.matches.every(d=>p.checked.has(LibrarySets.owner(d)));
    $("picker-none").disabled=!n;
    $("picker-apply").disabled=!n;
    label($("picker-apply"),n===1?"file":"layers",n===1?"只问这一篇":n?"用这 "+n+" 篇提问":"请勾选要对照的文献");
  },
  drawPicker(){
    const p=this.picker,{$,doc}=this;
    if(!p)return;
    this.pickerControls();
    const scroll=$("picker-scroll"),pos=scroll.scrollTop;
    const list=doc.createDocumentFragment();
    for(const item of p.matches.slice(0,p.size)){
      const id=LibrarySets.owner(item),info=this.pickerEntry(item);
      const input=el(doc,"input"),row=el(doc,"label","paper-choice");
      input.type="checkbox";input.checked=p.checked.has(id);
      input.setAttribute("aria-label","选择文献 "+info.title);
      input.onchange=()=>{
        if(p!==this.picker)return;
        if(input.checked)p.checked.add(id);else p.checked.delete(id);
        p.dirty=true;this.pickerControls();
      };
      const text=el(doc,"span","doc-entry");
      text.append(el(doc,"strong",null,info.title));
      if(info.sub)text.append(el(doc,"small",null,info.sub));
      row.title=info.title;row.append(input,text);list.append(row);
    }
    $("picker-list").replaceChildren(list);scroll.scrollTop=pos;
    $("picker-more").hidden=p.matches.length<=p.size;
    $("picker-empty").hidden=!!p.matches.length;
    $("picker-empty").textContent=p.plan.all.length?"没有匹配的文献，请试试其他关键词。":"当前列表没有论文。笔记和已删除的条目不会纳入。";
  },
  async applyPicker(){
    const p=this.picker;
    if(!p||!p.checked.size||!LibrarySets.inLibrary(this.win))return;
    const now=LibrarySets.read(this.win),{$}=this;
    if(!now||now.tabID!==p.plan.tabID)Leaf.fail("文献库标签页已切换，请重新选择。");
    const selected=now.all.filter(item=>p.checked.has(LibrarySets.owner(item)));
    if(selected.length!==p.checked.size||LibrarySets.signature(selected)!==
      LibrarySets.signature(p.plan.all.filter(item=>p.checked.has(LibrarySets.owner(item))))){
      $("picker-delta").hidden=false;
      Leaf.fail("部分文献或附件已不在当前列表，请重新选择。");
    }
    $("picker-apply").disabled=true;
    try{
      const single=selected.length===1;
      await this.open(single?selected[0]:selected,single?"chat":"library",null,null,LibrarySets.detail(now,true));
    }finally{if(this.picker===p)this.pickerControls();}
  }
});
