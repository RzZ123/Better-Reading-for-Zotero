const glyphs = {
  plus:"M12 4v16m-8-8h16",down:"M6 9l6 6 6-6",reply:"M10 5l-7 6 7 6M3 11h10q7 0 7 8",pen:"M4 16L16 4l4 4-12 12-5 1ZM13 7l4 4",
  history:"M3 10A9 9 0 1 1 5 18M3 4v6h6M12 7v5l3.5 2.5",
  swap:"M3 7h17l-4-4m5 14H4l4 4M4 17l4-4m12-6-4 4",
  eye:"M2 12Q6 4 12 4Q18 4 22 12Q18 20 12 20Q6 20 2 12Z M15.5 12A3.5 3.5 0 1 1 8.5 12A3.5 3.5 0 1 1 15.5 12Z",
  gear:"M9 4l1-2h4l1 2 2 1 2-.2 2 3.5-1 2V14l1 2-2 3.4-2-.2-2 1-1 2h-4l-1-2-2-1-2 .2L3 16l1-2v-4L3 8l2-3.4 2 .2Z M15.5 12A3.5 3.5 0 1 1 8.5 12A3.5 3.5 0 1 1 15.5 12Z",
  close:"M5.5 5.5l13 13M18.5 5.5l-13 13", file:"M5 3h9l5 5v13H5Z M14 3v6h5 M8 13h8M8 17h5",
  sync:"M20 10a8 8 0 0 0-14-4l-2 3m0-6v6h6M4 14a8 8 0 0 0 14 4l2-3m0 6v-6h-6",
  chat:"M20.5 13.5A3.5 3.5 0 0 1 17 17H10l-6 4V7.5A3.5 3.5 0 0 1 7.5 4H17a3.5 3.5 0 0 1 3.5 3.5Z M8 9h8M8 12.5h5",
  lang:"M2 5h12M8 2v3M12 5Q11 13 3 17M5 9q2 4 6 6M12 21l5-13 5 13M14 17h6",
  note:"M13 4H5a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-8M9 15l1-4 8-8 3 3-8 8Z",
  target:"M20 12a8 8 0 1 1-8-8M16 12a4 4 0 1 1-4-4M12 12l8-8m-4 4V4l3-2v3h3l-2 3Z",
  layers:"M2 7l10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5",
  scope:"M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0M15 15l6 6M10 7v3M10 13h.01",
  arrow:"M5 12h14m-6-6 6 6-6 6",back:"M19 12H5m6-6-6 6 6 6", clear:"M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7",
  send:"M12 20V4m-7 7 7-7 7 7",stop:"M6 6h12v12H6z",
  copy:"M8 8h12v13H8zM4 15H3V3h12v1", add:"M5 4h14v16H5z M9 12h6M12 9v6",
  save:"M5 3h14v18l-7-4-7 4z M9 9l2 2 4-4", pulse:"M2 12h5l3-8 4 16 3-8h5",check:"M4 12l5 5L20 6",
  book:"M3 4q5-1 9 3 4-4 9-3v14q-5-1-9 3-4-4-9-3zM12 7v14"
};
const XHTML="http://www.w3.org/1999/xhtml";
function el(doc,tag,css,text) {
  const node=doc.createElementNS(XHTML,tag);
  if (css) node.className=css;
  if (text!=null) node.textContent=text;
  return node;
}
function glyph(doc,name) {
  const ns="http://www.w3.org/2000/svg";
  const svg=doc.createElementNS(ns,"svg");
  for (const [a,v] of Object.entries({viewBox:"0 0 24 24",fill:"none",stroke:"currentColor","stroke-width":"1.8","stroke-linecap":"round","stroke-linejoin":"round",class:"glyph","aria-hidden":"true"})) svg.setAttribute(a,v);
  const p=doc.createElementNS(ns,"path");
  p.setAttribute("d",glyphs[name]);
  svg.append(p);
  return svg;
}
function label(button,icon,text) {
  button.replaceChildren(glyph(button.ownerDocument,icon));
  if (text) button.append(text);
}
function newState(paper) {
  return {paper,tab:"chat",selection:null,scope:paper?.multi?"mixed":paper?.pdfID?"paper":"abstract",question:"",
    included:new Set((paper?.docs||[]).filter(p=>p.pdfID||p.abstract).map(p=>p.code)),
    expanded:!!paper?.multi,method:"local",visibleTurns:24,follow:false,draftSources:[],showNote:false,
    turns:[],original:"",originPage:null,translated:"",translatedBy:"",translationRaw:false,translationWarning:"",...Translation.settings(),
    draft:"",title:"",refs:new Set(),job:null,saving:false};
}
const providers={
  chatgpt:["",""],custom:["",""],deepseek:["https://api.deepseek.com","deepseek-flash"],
  openai:["https://api.openai.com/v1","chat-latest"],ollama:["http://127.0.0.1:11434/v1",""]
};

class LeafPanel {
  constructor(win) {
    this.win=win;
    this.doc=win.document;
    this.states=new Map();this.lastTopics=new Map();this.topicData=[];this.topicVersion=0;
    this.loadId=0;
    this.width=Services.prefs.getIntPref("extensions.paperleaf.width",390);
    this.host=el(this.doc,"div");
    this.host.id="paperleaf-panel";
    this.host.style.cssText="display:block;min-height:0;min-width:0;flex:none;align-self:stretch;overflow:visible;z-index:12;position:relative;";
    const parent=this.doc.getElementById("browser") || this.doc.getElementById("zotero-reader")?.parentElement;
    (parent||this.doc.documentElement).append(this.host);
    const root=this.host.attachShadow({mode:"open"});
    this.root=root;
    const parsed=new win.DOMParser().parseFromString(TEMPLATE,"text/html");
    root.append(el(this.doc,"style",null,SHEET),this.doc.importNode(parsed.getElementById("leaf"),true));
    const $=this.$=id=>root.getElementById(id);
    const mark=new win.DOMParser().parseFromString(MARK,"image/svg+xml");
    $("brand").append(this.doc.importNode(mark.documentElement,true));
    for (const btn of root.querySelectorAll("[data-icon]")) btn.prepend(glyph(this.doc,btn.dataset.icon));
    this.layout=()=>{
      const narrow=win.innerWidth<(LibrarySets.inLibrary(win)?1250:1000);
      const style=this.host.style;
      style.width=Math.min(Math.max(325,this.width),Math.min(640,win.innerWidth-36))+"px";
      style.position=narrow ? "fixed" : "relative";
      style.inset=narrow ? ((parent?.getBoundingClientRect().top || 0)+"px 0 0 auto") : "auto";
      style.boxShadow=narrow ? "-5px 0 20px #12312d18" : "none";
    };
    win.addEventListener("resize",this.layout);
    const grip=$("resizer");
    grip.addEventListener("pointerdown",e=>{
      if (e.button!==0) return;
      e.preventDefault(); grip.setPointerCapture(e.pointerId);
    });
    grip.addEventListener("pointermove",e=>{
      if (!grip.hasPointerCapture(e.pointerId)) return;
      this.width=Math.max(325,Math.min(640,win.innerWidth-e.clientX));this.layout();
    });
    grip.addEventListener("lostpointercapture",()=>Services.prefs.setIntPref("extensions.paperleaf.width",Math.round(this.width)));
    this.onUnload=()=>this.destroy();
    win.addEventListener("unload",this.onUnload,{once:true});
    this.chatCopy=ChatCopy.bind(this);
    this.bind();
    this.bindServices();this.bindWorkspace();this.bindLibrary();this.bindTopics();this.bindLibrarySets();this.archiveSetting();
  }
  bind() {
    const {$,root}=this;
    const on=(id,fn,event="click")=>$(id).addEventListener(event,e=>this.safely(()=>fn(e)));
    let composing=false;
    root.addEventListener("compositionstart",()=>{composing=true;});
    root.addEventListener("compositionend",()=>{composing=false;});
    root.addEventListener("focusout",()=>{composing=false;});
    root.addEventListener("keydown",e=>{
      if (!$("welcome").hidden) {
        if(e.key==="Escape") {e.preventDefault();e.stopPropagation();$("welcome-ok").click();}
        if(e.key==="Tab") {
          e.preventDefault();e.stopPropagation();
          (e.target===$("welcome-ok")?$("welcome-usage"):$("welcome-ok")).focus();
        }
        return;
      }
      if (e.key==="Escape" && !e.isComposing && e.target.localName!=="select") {
        if(this.archiving)this.closeArchive();
        else if(this.previewData) this.closePreview();
        else if (!$("translate-config").hidden) this.translationConfig(false);
        else if (this.setup) this.configure(false);
        else if(this.picker?.manual) $("picker-return").click();
        else if(this.s?.choosing&&this.s.tab==="chat")this.chooseView(false);
        else this.hide();
        e.stopPropagation();
      }
      if(e.key!=="Enter"||e.defaultPrevented||e.isComposing||e.keyCode===229||composing)return;
      const chat=e.target===$("ask"),translate=e.target===$("original")&&(e.metaKey||e.ctrlKey);
      if(!chat&&!translate)return;
      e.stopPropagation();
      if(e.shiftKey||e.altKey)return;
      e.preventDefault();
      if(e.repeat||!this.s||this.s.job||this.setup||this.previewData||this.archiving||this.picker)return;
      if(chat&&this.s.tab==="chat"&&!this.s.choosing)this.safely(()=>this.ask());
      if(translate&&this.s.tab==="translate")this.safely(()=>this.translate());
    });
    on("close",()=>this.hide());
    on("rebind",()=>LibrarySets.inLibrary(this.win)?this.openLibrary():this.open(Bridge.selection(this.win)));
    on("settings",()=>this.configure(!this.setup));
    on("setup-btn",()=>this.configure(true));
    on("model",()=>this.configure(true));
    this.bindContext();
    on("context-open",()=>this.configure(true,true));
    on("back",()=>this.configure(false));
    on("dismiss",()=>this.notice(""));
    for (const tab of root.querySelectorAll("[data-tab]")) tab.onclick=()=>this.tab(tab.dataset.tab);
    for (const btn of root.querySelectorAll("[data-prompt]")) {
      btn.onclick=()=>{this.s.question=$("ask").value=btn.dataset.prompt;$("ask").focus();};
    }
    on("ask",()=>{
      const s=this.s;s.question=$("ask").value;
      if(s.failed&&s.failed.question!==Leaf.clean(s.question)){
        s.failed=null;if(this.failedState===s)this.notice("");
        this.topicChanged(s);
      }
    },"input");
    on("scope",()=>{this.s.scope=$("scope").value;if(this.s.paper?.multi)this.s.changedPapers=true;this.s.method="local";this.s.resumeSelection=false;this.s.follow=false;this.updateScope();this.drawPapers();this.updateControls();},"change");
    on("unquote",()=>{this.s.scope=this.s.paper?.pdfID?"paper":"abstract";this.s.follow=false;this.updateScope();this.updateControls();});
    on("send",()=>this.s.job?.type==="chat" ? this.stop() : this.ask());
    on("reset",()=>this.deleteHistory(Archive.identity(this.s)));
    on("original",()=>{
      this.s.original=$("original").value; this.s.originPage=null;
      this.s.translated=""; this.drawTranslation();
    },"input");
    on("clear-original",()=>{
      this.s.original=""; this.s.originPage=null;this.s.translated="";this.drawTranslation();
    });

    on("go-translate",()=>this.s.job?.type==="translate"?this.stop():this.translate());
    on("translation-source",()=>{
      if(!this.s.translated||this.s.job?.type==="translate")return;
      this.s.translationRaw=!this.s.translationRaw;
      this.drawTranslation();
    });
    on("copy-translation",()=>this.copy(this.s.translated));
    on("keep-translation",()=>{
      const s=this.s;
      this.toDraft("原文"+this.pageMark(s.originPage)+"\n"+TranslationMath.canonical(s.original)+"\n\n译文 · "+s.language+" · "+s.translatedBy+"\n"+s.translated,[s.originPage]);
    });
    on("draft",()=>{this.s.draft=$("draft").value;this.updateNote();},"input");
    on("note-title",()=>{this.s.title=$("note-title").value;},"input");
    on("copy-note",()=>this.copy(this.s.draft));
    on("save-note",()=>this.saveNote());
  }
  async safely(fn) {
    try {await fn();}
    catch (e) {
      if (this.closed) return;
      this.notice(e instanceof Leaf.UserError ? e.message : "操作没有完成。请检查文献和设置后重试。",true);
      this.$("notice-usage").hidden=!e.usage;
      if (!(e instanceof Leaf.UserError)) Zotero.debug("Paperleaf operation: "+e.name);
    }
  }
  notice(message,bad=false) {
    const {$}=this;
    clearTimeout(this.timer);
    $("notice-usage").hidden=true;$("notice-recover").hidden=true;this.failedState=null;
    $("feedback").textContent=message;
    $("notice").dataset.fail=String(bad);
    $("notice").hidden=!message;
    if (!bad && message) this.timer=setTimeout(()=>this.notice(""),4200);
  }
  async open(item,action,selection,expected,library) {
    if(action==="settings"&&this.s){
      this.visible=true;this.host.style.display="block";this.layout();
      this.configure(true);return;
    }
    if(action==="archive"&&this.s){
      this.visible=true;this.host.style.display="block";this.layout();
      await this.showArchive();return;
    }
    this.translationConfig(false);
    this.closePreview();
    const origin=this.s;
    const fork=action==="fresh"&&origin?.job?.type==="chat"&&item?.multi
      ?{used:new Set(Reading.active(origin).map(Archive.docId)),scope:origin.scope}:null;
    const ticket=++this.loadId,tabID=this.win.Zotero_Tabs?.selectedID;
    const current=()=>!this.closed&&ticket===this.loadId&&tabID===this.win.Zotero_Tabs?.selectedID;
    await Vault.ready();
    if(!current())return;
    const sameGroup=action==="fresh"||action==="switch";
    const paper=sameGroup?Topics.clone(item):await Reading.resolve(item,current);
    if(!current())return;
    if(library&&!LibrarySets.inLibrary(this.win))return;
    if(library&&Array.isArray(item)&&(!paper?.multi||paper.docs.length!==item.length)){
      Leaf.fail("部分文献已经变化，请在当前列表重新选择。");
    }
    const scope=Archive.key(paper);
    if(expected&&scope!==expected.paper)Leaf.fail("文献或主附件已经变化。为避免混用历史，请先核对原文献。");
    let records=[],warning="";
    if(scope){
      try{records=await Archive.recent(scope);}
      catch{warning="本机历史暂时无法读取。已保留原记录，请检查磁盘空间与权限。";}
    }
    if(!current())return;
    if(origin&&origin.scopeID===scope&&sameGroup&&!origin.job&&!origin.turns.length&&origin.question.trim())origin.parked=Date.now();
    records=Topics.merge(this,scope,records);
    if(expected&&!records.some(row=>row.id===expected.id))Leaf.fail("这条对话已移除，请重新打开历史。");
    const last=this.lastTopics.get(scope);
    let topic=action==="fresh"?Archive.newID(paper):expected?.id||
      (last&&this.states.has(last)?last:null)||records[0]?.id||scope;
    // A new selection must not cancel a running answer or replace its sources.
    if(selection?.text&&action!=="notes"&&this.states.get(topic)?.job?.type==="chat")topic=Archive.newID(paper);
    let target=this.states.get(topic);
    if(!target){
      if(paper?.multi&&records.length)Archive.order(paper,records[0].docs);
      target=newState(paper);
      if(fork){
        // Carry only the checked papers, never the old conversation or PDF connection.
        target.included=new Set(paper.docs.filter(d=>fork.used.has(Archive.docId(d))).map(d=>d.code));
        target.scope=fork.scope;target.changedPapers=true;
      }
      target.scopeID=scope;target.topic=topic;target.topicName="";
      if(records.some(row=>row.id===topic)){
        try{await Archive.restore(target,true);}
        catch{warning="本机问答暂时无法读取。请先核对历史，或另开新对话。";}
      }
      if(!current())return;
      this.states.set(topic,target);
    }else if(paper?.multi)Archive.order(paper,target.paper.docs);
    if(library&&!LibrarySets.inLibrary(this.win))return;
    if(library?.guard&&this.s===library.guard&&LibrarySets.pinned(this.s,false)){
      this.setDelta(LibrarySets.read(this.win));return;
    }
    if(library)delete library.guard;
    this.tabPending=false;
    this.closeArchive();this.leavePicker();this.setDelta(null);
    if(!sameGroup){
      this.libraryContext=library||null;
      if(!library&&LibrarySets.inLibrary(this.win)&&paper){
        const plan=LibrarySets.read(this.win);
        if(!plan)return;
        this.libraryContext=LibrarySets.detail(plan,true);
        this.libraryContext.origin=action==="resume"?"历史组合":"所选文献";
      }
    }
    this.s=target;
    const s=target;
    s.paper=paper;
    this.lastTopics.set(scope,topic);
    this.topicVersion++;this.topicData=records;this.topicSearch=null;
    this.$("topic-search").value="";
    const landing=Topics.landing(paper,action,selection);
    s.choosing=!!(landing&&records.length&&!Topics.locked(s));
    s.groupLanding=!!(s.choosing&&paper.multi);
    s.memberList=false;
    if(paper?.multi&&action==="switch")s.lastShown=null;
    if(landing||["switch","fresh","resume"].includes(action))s.tab="chat";
    if(this.setup)this.configure(false);
    this.visible=true;this.host.style.display="block";this.layout();
    if (selection?.text) {
      if(s.job?.type==="translate"){this.stop();s.job=null;}
      if(!s.job){s.selection=selection;s.follow=false;s.method="local";s.resumeSelection=false;}
      if (action==="translate"||action==="choose") {
        Object.assign(s,Translation.settings());
        s.original=selection.text; s.originPage=selection.page; s.translated="";s.tab="translate";
      } else if (action==="chat") {s.scope="selection";s.tab="chat";}
      else if (action==="notes") {s.tab="notes";}
    } else if (["chat","translate","notes"].includes(action)) s.tab=action;
    this.render();
    if(library&&!library.manual||sameGroup)this.scheduleLibrary();
    if(action==="archive"){await this.showArchive();return;}
    if(warning)this.notice(warning,true);
    if(action==="settings")this.configure(true);
    if (action==="translate" && selection?.text && s.engine) await this.translate();
    if (action==="choose" || (action==="translate"&&!s.engine)) {
      this.$("engine").focus();
      this.notice("选好引擎后，点击「翻译」发送原文。");
    }
    if(!s.choosing&&["chat","library","fresh","resume","switch"].includes(action))this.$("ask").focus();
    if (action==="notes" && selection?.text) this.toDraft("摘录"+this.pageMark(selection.page)+"\n"+selection.text,[selection.page]);
  }
  render() {
    const {$,s}=this, p=s.paper;
    $("title").textContent=p?.title||"尚未选择文献";
    $("title").title=p?.title||"";
    $("source").textContent= !p ? "在文献库中点击研笺，选择多篇文献提问" :
      [(p.pdfID?"PDF":"文献条目"),p.abstract?"含摘要":null,p.group?"群组文库":null].filter(Boolean).join(" · ");
    this.drawSetButtons();
    $("manage-papers").hidden=!p?.multi;
    $("leaf").classList.toggle("is-multi",!!p?.multi);
    $("ask").placeholder=p?.multi?"向所选论文提问…":"向这篇论文提问…";
    $("note-title").placeholder=p?.multi?"多篇研读笔记":"阅读笔记";
    $("ask").value=s.question;
    $("note-title").value=s.title;
    $("draft").value=s.draft;
    $("note-dest").textContent=!p ? "选择文献后可保存笔记" : p.multi?"综合笔记 · 保存到「我的文库」的独立笔记" :
      (p.group ? "群组文库 · " : "")+(p.parentID?"保存为这篇文献的子笔记":"独立 PDF 将保存为独立笔记，附原文链接");
    this.syncEngine();
    $("hint").textContent="Enter 发送 · ⇧ Enter 换行";
    this.updateModel(); this.updateScope(); this.drawPapers(); this.drawTranslation(); this.updateNote();
    this.tab(s.tab);
  }
  tab(tab) {
    if(tab!=="chat")this.chatCopy.reset();
    if(tab!=="translate") this.translationConfig(false);
    else if(!this.s.job) {
      const current=Translation.settings();
      if(this.s.language!==current.language||this.s.source!==current.source) this.s.translated="";
      Object.assign(this.s,current);
      this.syncEngine();this.drawTranslation();
    }
    this.s.tab=tab;
    if(tab!=="chat")this.$("topic-members").hidden=true;
    this.updateTopicBar();
    if(tab==="chat"&&this.s.choosing)this.drawTopics();
    for (const b of this.root.querySelectorAll("[data-tab]")) {
      const selected=b.dataset.tab===tab;
      this.$(b.dataset.tab).hidden=!selected;
      b.setAttribute("aria-pressed",String(selected));
    }
    this.notice("");
    this.updateModel();
    if(tab==="chat"){this.drawPapers();this.drawTurns();this.showAskError(this.s);}
    if(tab==="notes") this.notePreview(this.s.showNote);
    this.updateControls();
  }
  updateModel() {
    const cfg=Bridge.options(),{$}=this;
    const using=cfg?.kind==="chatgpt";
    $("model").textContent=cfg?(using?"ChatGPT 套餐 · ":"")+cfg.model:"连接模型";
    $("model").title=cfg?(using?"使用 ChatGPT 套餐 · "+cfg.model:cfg.api):"打开模型设置";
    $("setup").hidden=!!cfg || this.s.tab!=="chat";
    $("context-open").hidden=!cfg;
    $("context-open").title="原文上限 "+(cfg?.limit||24000).toLocaleString("en-US")+" 字符 · "+(cfg?.depth?cfg.depth+" 轮":"默认轮数")+" · 点击调整";
    $("manage-chat").hidden=!using;$("hint").hidden=using;
    this.routeInfo();this.syncQuickEffort();this.updateSending();
  }
  updateScope() {
    const {s,$}=this;
    for (const opt of $("scope").options) {
      const multi=!!s.paper?.multi;
      opt.hidden=multi!==["mixed","summaries"].includes(opt.value);
      if(multi){
        opt.disabled=opt.hidden||(opt.value==="summaries"&&!s.paper.docs.some(p=>p.abstract));
        continue;
      }
      opt.disabled=opt.value==="selection" ? !s.selection : opt.value==="abstract" ? !s.paper?.abstract : !s.paper?.pdfID;
    }
    $("scope").value=s.scope;
    $("quote").hidden=s.scope!=="selection" || !s.selection;
    $("quote").querySelector("span").textContent=s.selection?.text||"";
    $("quote").title=s.selection?.text||"";
  }
  pageMark(page) {return page?" [p."+page+"]":"";}
  stop() {
    this.s.job?.cancel();
    this.notice("已停止。");
  }
  updateControls() {
    const {s,$}=this;
    const busy=s.job?.type;
    const translating=busy==="translate", chatting=busy==="chat";
    $("send").disabled=translating;
    $("send").title=chatting?"停止回答":"Enter 发送，Shift + Enter 换行";
    $("send").setAttribute("aria-label",chatting?"停止回答":"发送问题");
    label($("send"),chatting?"stop":"send");
    $("go-translate").disabled=chatting;
    label($("go-translate"),translating?"stop":"lang",translating?"停止":"翻译");
    $("scope").disabled=chatting;
    $("unquote").disabled=chatting;
    $("reset").disabled=!!busy || !s.turns.length;
    $("original").readOnly=translating;
    for(const field of ["engine","language","from","swap","engine-settings","translation-model"]) $(field).disabled=translating;
    $("go-translate").disabled=chatting||!$("translate-config").hidden;
    $("clear-original").disabled=translating||!s.original;
    $("copy-translation").disabled=$("keep-translation").disabled=translating||!s.translated;
    this.updateSending();this.updateTopicBar();
  }
  showTranslation() {
    const {$,s}=this,node=$("translated"),toggle=$("translation-source");
    const job=s.job?.type==="translate"?s.job:null;
    const raw=!job&&!!s.translated&&s.translationRaw;
    const body=job?job.partial:s.translated;
    toggle.hidden=!!job||!s.translated;
    toggle.setAttribute("aria-pressed",String(raw));
    toggle.textContent=raw?"排版":"源码";
    toggle.title=raw?"返回排版后的译文":"查看译文和 LaTeX 源码";
    node.setAttribute("aria-busy",String(!!job));
    node.classList.toggle("raw",raw);
    if(body&&!raw){
      Rich.render(node,body);
      if(!job)for(const formula of node.querySelectorAll(".math-row,.math-inline")){
        if(formula.scrollWidth>formula.clientWidth+1)formula.tabIndex=0;
      }
    }else{
      node.classList.remove("rich");
      node.textContent=raw?body:job?job.progress||"正在翻译…":"";
    }
    const warning=!job&&s.translated&&(s.translationWarning||(!raw&&node.querySelector(".tex-fallback")&&"有公式暂时无法排版，已保留原式。"));
    $("translation-warning").hidden=!warning;
    $("translation-warning").textContent=warning||"";
  }
  drawTranslation() {
    const {$,s}=this;
    if ($("original").value!==s.original) $("original").value=s.original;
    $("from-page").textContent=(s.originPage?"第 "+s.originPage+" 页 · ":"")+s.original.length+" 字";
    const running=s.job?.type==="translate";
    this.showTranslation();
    $("translated-by").textContent=!running&&s.translated?s.translatedBy:"";
    $("translated-by").title=$("translated-by").textContent;
    this.updateControls();
  }
  async translate() {
    const {s,$}=this;
    if(s.job||!$("translate-config").hidden) return;
    if(!s.original.trim()) {$("original").focus();return;}
    const math=TranslationMath.prepare(s.original);
    if(!math.local&&!s.engine) {$("engine").focus();Leaf.fail("请先选择翻译引擎。");}
    if(!math.local&&s.engine==="ai"&&!Bridge.options()) {this.configure(true);return;}
    if(!math.local&&Translation.engines[s.engine]?.via==="api"&&!Vault.state("translate",s.engine)) {
      this.translationConfig(true);return;
    }
    const job=s.job=Object.assign(Bridge.task(),{type:"translate"});
    const by=math.local?"本机排版":s.engine==="ai"?(Bridge.options().model||"AI"):Translation.engines[s.engine].name;
    this.notice("");this.drawTranslation();
    const show=text=>{
      if(job.stopped||s.job!==job||this.closed) return;
      job.progress=text;
      if(s===this.s) this.showTranslation();
    };
    let last=0;
    job.preview=text=>{
      if(job.stopped||s.job!==job||this.closed||Date.now()-last<125||text.length>60000)return;
      job.partial=math.decode(text,null,true);
      if(this.s===s&&s.tab==="translate")this.showTranslation();
      last=Date.now();
    };
    try {
      const result=await Translation.translate(s,s.original,job,(i,n)=>show(n>1?"正在翻译 · "+i+" / "+n:"正在翻译…"),null,math);
      job.check();s.translated=result;s.translatedBy=by;
      s.translationRaw=false;s.translationWarning=job.mathWarning||"";
    }catch(e){if(s===this.s&&!job.stopped) throw e;}
    finally {
      if(s.job===job) {
        s.job=null;
        if(s===this.s&&!this.closed) this.drawTranslation();
      }
    }
  }
  copy(text) { if (text) {Bridge.copy(text);this.notice("已复制到剪贴板。");} }
  toDraft(text,pages=[],sources=[]) {
    const {s,$}=this;
    s.draft+=(s.draft.trim()?"\n\n":"")+text;
    for (const p of pages) if (p) s.refs.add(p);
    s.draftSources=Reading.merge(s.draftSources,sources);
    s.showNote=false;
    $("draft").value=s.draft; this.updateNote();this.tab("notes");
    $("draft").focus();$("draft").setSelectionRange(s.draft.length,s.draft.length);
    $("draft").scrollTop=$("draft").scrollHeight;
  }
  updateNote() {
    const {$,s}=this;
    $("draft-dot").hidden=!s.draft.trim();
    $("copy-note").disabled=$("view-note").disabled=!s.draft.trim();
    if(!s.draft.trim()) this.notePreview(false);
    $("save-note").disabled=!s.paper||!s.draft.trim()||s.saving;
    $("note-title").readOnly=$("draft").readOnly=s.saving;
  }
  async saveNote() {
    const {s,$}=this;
    if (s.saving || !s.paper) return;
    const original=s.draft;
    s.saving=true;this.updateNote();
    try {
      const html=Rich.noteHTML(s.title,original,this.noteSources(),!!s.paper.multi);
      await Bridge.saveNote(s.paper,s.title,original,s.refs,html);
      if (s.draft===original) {s.draft="";s.title="";s.refs.clear();s.draftSources=[];s.showNote=false;}
      if (s===this.s) {
        $("draft").value=s.draft;$("note-title").value=s.title;
        this.notice(s.paper.parentID?"已保存为文献子笔记。":"已保存为独立笔记。");
      }
    } finally {s.saving=false;if (s===this.s && !this.closed) this.updateNote();}
  }
  hide() {
    this.chatCopy.reset();
    this.translationConfig(false);
    this.closeArchive();this.closePreview();this.visible=false; this.loadId++;
    if(this.setup) this.configure(false);
    this.host.style.display="none";
  }
  destroy() {
    if (this.closed) return;
    this.closed=true;this.previewData=null;this.chatCopy.destroy();
    clearTimeout(this.timer);clearTimeout(this.coverTimer);clearTimeout(this.readerTimer);this.unlistenLibrary();this.stopSettings();this.engineJob?.cancel();
    for(const state of this.states.values()){state.job?.cancel();LivePDF.release(state);}
    this.topicVersion++;this.states.clear();this.lastTopics.clear();this.win.removeEventListener("resize",this.layout);
    this.win.removeEventListener("unload",this.onUnload);
    this.host.remove();panels.delete(this.win);
  }
}
