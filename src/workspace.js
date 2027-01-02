// The workspace remains attached to the selected set when a citation opens another PDF.
Object.assign(LeafPanel.prototype,{
  bindWorkspace(){
    const {$}=this;
    const on=(id,fn,event="click")=>$(id).addEventListener(event,()=>this.safely(fn));
    on("manage-papers",()=>{
      if(this.s.choosing){
        this.s.memberList=this.s.tab!=="chat"||!this.s.memberList;
        if(this.s.tab!=="chat")this.tab("chat");
        else this.drawPapers();
        return;
      }
      this.s.expanded=this.s.tab!=="chat"||!this.s.expanded;
      if(this.s.tab!=="chat") this.tab("chat");
      this.drawPapers();
    });
    on("bundle-none",()=>{
      const s=this.s;
      if(s.job) return;
      s.included.clear();s.follow=false;s.changedPapers=true;
      this.drawPapers();this.updateControls();
    });
    $("history").addEventListener("scroll",()=>{
      if(this.s?.tab==="chat"&&$("history").clientHeight) this.s.scrollTop=$("history").scrollTop;
    });
    on("bundle-all",()=>{
      const s=this.s;
      for(const item of s.paper.docs) if((item.pdfID||item.abstract)&&(s.scope!=="summaries"||item.abstract)&&(s.method==="local"||item.pdfID)) s.included.add(item.code);
      s.follow=false;s.resumePDF=false;s.changedPapers=true;this.drawPapers();this.updateControls();
    });
    on("quick-effort",()=>{
      const cfg=Bridge.setEffort($("quick-effort").value);
      this.syncQuickEffort();refreshWindows(this);
      this.notice("已设置推理强度 · "+Leaf.effortNames[cfg.effort||"auto"]);
    },"change");
    on("only-follow",()=>{this.s.follow=true;this.s.method="local";this.drawPapers();this.updateControls();$("ask").focus();});
    on("attach-text",()=>{this.s.follow=false;this.s.method="local";this.s.resumePDF=false;this.s.resumeSelection=false;this.updateScope();this.drawPapers();this.updateControls();$("ask").focus();});
    on("view-note",()=>this.notePreview(!this.s.showNote));
    on("preview",()=>this.ask(true));
    on("notice-recover",()=>{
      const s=this.s;
      if(!s?.failed||s!==this.failedState||s.failed.question!==Leaf.clean(s.question))return;
      return this.adjustPreview(s.failed.recovery);
    });
    on("preview-local",()=>{
      const data=this.previewData;
      if(!data||data.state!==this.s||data.question!==Leaf.clean(this.s.question))return;
      return this.adjustPreview(data.packet.pdf?"text":"compact");
    });
    for(const id of ["pdf-low","pdf-once"])on(id,()=>{
      const data=this.previewData,pdf=data?.packet.pdf;
      if(!pdf||data.state!==this.s||pdf.mode!=="live"||!pdf.count||pdf.previous)return;
      pdf.low=$("pdf-low").checked;pdf.once=$("pdf-once").checked;
      $("file-disclosure").textContent=Papers.explain(pdf);
      this.describePreview(data);
    },"change");
    for(const id of ["preview-edit","preview-back"]) on(id,()=>{this.closePreview();$("ask").focus();});
    on("preview-send",()=>{
      const cached=this.previewData;
      if(!cached)return;
      if(cached.packet.pdf)cached.packet.pdf.expire=$("expire-cloud").checked;
      this.closePreview();
      if(!cached.cfg) {this.configure(true);return;}
      if(!cached.question){$("ask").focus();return;}
      return this.ask(false,cached);
    });
  },
  fillEffort(node,levels,chosen,short=false) {
    node.replaceChildren();
    addChoice(node,"auto",short?"强度默认":Leaf.effortNames.auto);
    for(const level of levels) {
      const name=Leaf.effortNames[level];
      addChoice(node,level,short?name.split(" · ")[0]:name);
    }
    node.value=levels.includes(chosen)?chosen:"auto";
  },
  syncQuickEffort(){
    const {$}=this,cfg=Bridge.options();
    const levels=cfg?Leaf.levelsFor(cfg):[];
    $("quick-effort").hidden=!cfg||!levels.length;
    this.fillEffort($("quick-effort"),levels,cfg?.effort,true);
    $("quick-effort").title="推理强度 · "+Leaf.effortNames[cfg?.effort||"auto"]+"，用于问答和 AI 翻译";
  },
  drawPapers(){
    const {s,$,doc}=this;
    const multi=!!s.paper?.multi,browse=!!(multi&&s.choosing&&s.tab==="chat");
    const members=$("topic-members"),toggle=$("manage-papers");
    members.hidden=!browse||!s.memberList;
    members.replaceChildren();
    this.drawSetButtons();
    $("bundle").hidden=!!s.choosing||!multi||!s.expanded;
    toggle.hidden=!multi;
    if(!multi) {$("paper-list").replaceChildren();return;}
    const papers=s.paper.docs,active=browse?papers:Reading.active(s);
    const disabled=!!s.job;
    const abstract=s.scope==="summaries",files=s.method!=="local";
    const expanded=browse?!members.hidden:!$("bundle").hidden&&s.tab==="chat";
    toggle.textContent=expanded?"收起清单":"文献清单";
    toggle.setAttribute("aria-controls",browse?"topic-members":"bundle");
    toggle.setAttribute("aria-expanded",String(expanded));
    toggle.title=browse?"查看这组文献，进入对话后可调整勾选":"查看和调整本次提问的文献";
    $("title").textContent="多篇问答 · "+active.length+" 篇";
    $("title").title=papers.map(d=>d.code+" · "+d.title).join("\n");
    this.setSource();
    if(browse){
      // A group includes all members. The last conversation may have used
      // only a subset. Keep its checkboxes untouched until it is opened.
      $("paper-list").replaceChildren();
      if(!members.hidden){
        const list=doc.createDocumentFragment();
        for(const d of papers){
          const item=el(doc,"div","topic-member");
          item.setAttribute("role","listitem");
          item.append(el(doc,"span","doc-key",d.code),el(doc,"span",null,d.title));
          item.title=[d.title,d.author,d.year].filter(Boolean).join(" · ");
          list.append(item);
        }
        members.append(list);
      }
      return;
    }
    $("bundle-count").textContent="已勾选 "+active.length+" / "+papers.length+" 篇";
    $("bundle-hint").textContent=files?"只使用带 PDF 的文献，上传前会先请你确认。":this.reviewList(Bridge.options())?
      "首次发送前会先预览勾选的文献和材料。":abstract?"缺少摘要的文献不会发送。":"优先从 PDF 选取文字，无法提取时使用摘要。";
    $("bundle-all").disabled=disabled||!papers.some(p=>!s.included.has(p.code)&&(files?p.pdfID:abstract?p.abstract:p.pdfID||p.abstract));
    $("bundle-none").disabled=disabled||!active.length;
    const list=$("paper-list"),old=list.scrollTop;
    list.replaceChildren();
    for(const paper of papers) {
      const canUse=files?!!paper.pdfID:abstract?!!paper.abstract:!!(paper.pdfID||paper.abstract);
      const row=el(doc,"div","paper-row");
      const labelEl=el(doc,"label","paper-choice");
      const input=el(doc,"input");
      input.type="checkbox";input.checked=canUse&&s.included.has(paper.code);
      input.disabled=!canUse||disabled;input.dataset.paper=paper.code;
      input.setAttribute("aria-label","纳入文献 "+paper.code+" "+paper.title);
      input.onchange=()=>{
        if(s.job||s!==this.s) return;
        if(input.checked) s.included.add(paper.code);
        else s.included.delete(paper.code);
        s.follow=false;s.resumePDF=false;s.changedPapers=true;this.drawPapers();this.updateControls();
        list.querySelector('[data-paper="'+paper.code+'"]')?.focus();
      };
      const badge=el(doc,"span","doc-key",paper.code);
      const text=el(doc,"span","doc-entry");
      text.dataset.kind=canUse?(!abstract&&paper.pdfID?"PDF":"摘要"):(files?"无 PDF":abstract?"无摘要":"无 PDF 或摘要");
      const detail=[paper.author,paper.year,text.dataset.kind].filter(Boolean).join(" · ");
      text.append(el(doc,"strong",null,paper.title),el(doc,"small",null,detail));
      labelEl.title=paper.title+"\n"+detail;labelEl.append(input,badge,text);
      row.classList.toggle("unchecked",!input.checked);
      const open=el(doc,"button","icon");
      open.append(glyph(doc,"arrow"));open.title=paper.pdfID?"打开 PDF":"查看文献条目";
      open.setAttribute("aria-label",open.title+" "+paper.code);open.onclick=()=>this.goSource(paper,0,true);
      row.append(labelEl,open);list.append(row);
    }
    list.scrollTop=old;
  },
  updateSending(){
    const {$,s}=this;
    if(!s) return;
    const cfg=Bridge.options(),history=Reading.history(s,cfg);
    const busy=!!s.job, multi=s.paper?.multi;
    if(!history.length) s.follow=false;
    const follow=!!s.follow;
    const route=Papers.channel(cfg);
    const canUse=route&&(multi?s.paper.docs.some(d=>d.pdfID):s.paper?.pdfID);
    if(s.method!=="local"&&s.method!==route){s.method="local";s.resumePDF=true;}
    const pdf=!follow&&s.method!=="local";
    const live=pdf&&route==="live"&&LivePDF.current(s,Reading.key(s,cfg));
    if(live)s.liveKey=live.key;
    const whole=["paper","mixed"].includes(s.scope);
    const full=Continuity.available(s,cfg),keep=Continuity.active(s,cfg);
    const channel=full?Reading.key(s,cfg):"";
    if(s.focusTurn&&(!keep||!Continuity.canFocus(s,cfg,s.focusTurn,channel)))s.focusTurn=null;
    $("focus-turn").hidden=!s.focusTurn;
    $("focus-turn").querySelector("span").textContent=s.focusTurn?(s.focusTurn.interrupted?"接续未完成回答 · ":"接着问 · ")+s.focusTurn.question:"";
    $("remove-focus").disabled=busy;
    for(const t of s.turns){
      const button=t.element?.querySelector(".focus-question");
      if(button){
        button.hidden=!Continuity.canFocus(s,cfg,t,channel);button.disabled=busy;
        button.title=t.interrupted?"选用这段未完成回答和本机全文，编辑问题后再发送":full&&t.channel===channel?"以这轮问答为重点，结合本机全文继续提问":"切换至全文续问，并接续这轮问答";
      }
    }
    $("attach-text").textContent=full?"全文续问":whole?"全文检索":"带原文";
    $("attach-text").title=full?"从这篇论文或当前组合的本机全文中检索证据，结合本话题的相关问答。重启后也能继续。":whole?"在本机检索 PDF 全文，向模型发送选取的文字，不上传 PDF 文件":"发送指定范围的文字";
    $("use-pdf").hidden=!canUse;$("use-pdf").disabled=busy;
    $("use-pdf").textContent=route==="live"?"PDF 会话":"PDF 复用";
    $("use-pdf").title=route==="live"?"确认后发送完整 PDF，同一连接后续只发新问题":"确认后上传完整 PDF，跨会话复用 OpenAI 文件编号";
    $("use-pdf").setAttribute("aria-pressed",String(pdf));
    $("attach-text").setAttribute("aria-pressed",String(!follow&&!pdf));
    $("only-follow").setAttribute("aria-pressed",String(follow));
    $("only-follow").disabled=busy||!history.length;
    $("attach-text").disabled=busy;
    $("only-follow").title=history.length?"只发最近 "+history.length+" 轮问答片段和新问题，不附论文原文":"当前文献、范围和模型有了回答后即可追问";
    $("preview").disabled=busy||!s.paper;
    label($("preview"),"eye",s.job?.preparing?"读取中…":"发送预览");
    $("quick-effort").disabled=busy;
    $("quote").hidden=follow||s.scope!=="selection"||!s.selection;
    $("scope").hidden=follow||pdf;
    $("follow-hint").hidden=!follow&&!pdf;
    $("follow-hint").textContent=pdf?(route==="api"?"按文件编号引用":live?"已连接 · 不重传":"首次需确认"):"最近 "+history.length+" 轮";
    let tip="";
    if(pdf)tip=route==="api"?"复用同一密钥下的文件。需要新上传时会先预览。":live?"沿用已发送的 PDF，只发送新问题。":"仅在此连接内复用。首次上传或断线后需确认。";
    else if(s.resumeSelection&&follow)tip="已恢复选文对话，不重新发送原选文。";
    else if(keep&&s.resumePDF)tip=history.length?"接续本话题 · 从本机查全文，不重传 PDF":"从本机全文找证据 · 不上传 PDF";
    else if(keep&&history.length)tip="接续本话题 · 查本机全文，不上传 PDF";
    else if(keep)tip="从本机全文找证据 · 不上传 PDF";
    else if(s.resumePDF&&!follow)tip="上次的 PDF 连接已结束。现在从本机全文检索相关文字。";
    else if(!follow&&whole&&history.length)tip="本机检索全文 · 只发送选段与最近问答";
    $("material-note").hidden=!tip;$("material-tip").textContent=tip;
    $("end-session").hidden=!live;$("end-session").disabled=busy;
    const review=this.reviewList(cfg);
    $("send").title=s.job?"停止操作":(pdf&&!live?"Enter 核对文件":review?"Enter 预览本组问题":"Enter 发送")+" · Shift + Enter 换行";
    $("send").setAttribute("aria-label",s.job?.type==="chat"?"停止回答":review?"预览本组问题":"发送问题");
    const hint=follow?"沿用对话，不附论文原文":multi?"向这 "+Reading.active(s).length+" 篇文献提问":"向这篇论文提问";
    $("ask").placeholder=hint+(cfg?.kind==="chatgpt"?" · Enter 发送，⇧ Enter 换行":"…");
    $("composer").classList.toggle("follow",follow);
    if(multi&&!busy&&!Reading.active(s).length) {
      $("preview").disabled=true;
      $("send").disabled=true;
      $("ask").placeholder="请先从清单勾选可用文献";
    }
  },
  goSource(src,page,preferPDF=false){
    return this.safely(async()=>{
      if(page&&(!src.pdfID||!src.pages?.has(page))) return;
      const target=src.pdfID&&(page||preferPDF||!src.parentID);
      if(target){
        if(this.s?.paper&&this.win.Zotero_Tabs&&Zotero.Reader.getByTabID(this.win.Zotero_Tabs.selectedID)?.itemID!==src.pdfID){
          this.sourceJump={pdfID:src.pdfID,state:this.s,until:Date.now()+8000};
        }
        if(this.win.reader?.itemID===src.pdfID){
          if(page) await this.win.reader.navigate({pageIndex:page-1});
        } else await Zotero.Reader.open(src.pdfID,page?{pageIndex:page-1}:null,{window:this.win});
      }else{
        const win=this.win.ZoteroPane?this.win:Zotero.getMainWindow();
        const pane=win.ZoteroPane;
        // selectItem opens a library tab in reader-only Zotero 11 windows.
        if(!pane.getLibraryView)win.Zotero_Tabs?.select("zotero-pane");
        await pane.selectItem(src.parentID||src.id,{libraryView:pane.libraryView});
      }
    });
  },
  noteSources(){
    const {s}=this;
    if(!s.paper) return [];
    if(s.paper.multi) return s.draftSources.length?s.draftSources:Reading.active(s).map(doc=>Reading.source(doc,[]));
    return Reading.merge([Reading.source(s.paper,s.refs)],s.draftSources);
  },
  notePreview(show){
    const {s,$}=this;
    s.showNote=!!(show&&s.draft.trim());
    $("draft").hidden=s.showNote;$("draft-view").hidden=!s.showNote;
    label($("view-note"),s.showNote?"note":"eye",s.showNote?"编辑":"预览");
    if(s.showNote){
      Rich.render($("draft-view"),s.draft,this.noteSources(),(src,page)=>this.goSource(src,page));
      $("draft-view").scrollTop=0;
    }else $("draft-view").replaceChildren();
  },
  showAskError(s){
    const failed=s?.failed;
    if(!failed||this.s!==s||this.closed||s.choosing||s.tab!=="chat"||this.archiving||this.previewData||this.setup||this.picker)return;
    this.notice(failed.message,true);
    const {$}=this;
    this.failedState=s;
    $("notice-usage").hidden=!failed.usage;
    $("notice-recover").hidden=!failed.recovery||failed.question!==Leaf.clean(s.question);
    $("notice-recover").textContent=failed.recovery==="once"?"预览单次发送":failed.recovery==="text"?"预览文字":"精简预览";
  },
  adjustPreview(mode){
    const s=this.s;
    if(!s?.paper||s.job||s.choosing||this.archiving||this.setup||this.picker||!["text","compact","once"].includes(mode))return;
    if(mode==="once"){
      const failed=s.failed,cfg=Bridge.options();
      if(this.previewData||failed?.recovery!=="once"||failed.question!==Leaf.clean(s.question)||!failed.pdfKey)return;
      if(cfg?.kind!=="chatgpt"||failed.channel!==Reading.key(s,cfg)||s.follow||LivePDF.status(failed.pdfKey))
        Leaf.fail("文献、账号或会话已变化。请重新选择「PDF 会话」并预览。");
      s.method="live";s.resumePDF=false;s.resumeSelection=false;
      this.updateScope();this.drawPapers();this.updateControls();
      return this.ask(true,null,false,{key:failed.pdfKey,low:failed.low});
    }
    if(mode==="compact"&&s.method!=="local")return;
    this.closePreview();
    if(mode==="text"){
      s.method="local";s.scope=s.paper.multi?"mixed":"paper";s.follow=false;s.resumeSelection=false;s.resumePDF=false;
      this.updateScope();this.drawPapers();this.updateControls();
    }
    // Rebuild locally. Only the explicit confirm action may send this new packet.
    return this.ask(true,null,mode==="compact");
  },
  describePreview({packet,compact}){
    let label=packet.follow?"仅追问 · 0 字原文":packet.label;
    if(packet.pdf?.once)label="单次发送 PDF";
    if(packet.pdf?.low)label+=" · 低细节图片";
    this.$("preview-stats").textContent=(compact?"本次精简 · ":"")+label+" · "+packet.count+" 轮对话片段";
  },
  openPreview(data){
    const {$,doc}=this;
    const {packet,cfg,question}=data;
    this.previewData=data;
    $("reading").hidden=true;$("request-preview").hidden=false;
    const route=cfg?(cfg.kind==="chatgpt"?"ChatGPT 套餐":new URL(cfg.api).host)+" · "+cfg.model+" · "+Leaf.effortNames[cfg.effort||"auto"]:"尚未连接模型 · 本地预览";
    $("preview-service").textContent=route;
    const upload=packet.pdf?.count>0;
    $("pdf-options").hidden=!(upload&&packet.pdf?.mode==="live"&&!packet.pdf.previous);
    $("pdf-low").checked=!!packet.pdf?.low;
    $("pdf-once").checked=!!packet.pdf?.once;
    $("preview-local").hidden=!packet.pdf&&(data.compact||!cfg||packet.size<=8000&&packet.count<=2);
    $("preview-local").textContent=packet.pdf?"改为预览文字，不上传 PDF":"仅本次精简原文与对话";
    $("file-disclosure").hidden=!packet.pdf;
    $("file-disclosure").textContent=packet.pdf?Papers.explain(packet.pdf):"";
    $("file-expiration").hidden=!(packet.pdf?.mode==="api"&&upload);
    $("expire-cloud").checked=false;$("send-explanation").hidden=!!(packet.pdf||packet.continuation);
    this.describePreview(data);
    $("preview-docs").replaceChildren();
    for(const entry of packet.brief){
      const row=el(doc,"div","preview-doc");
      if(entry.code) row.append(el(doc,"span","doc-key",entry.code));
      const title=el(doc,"span","preview-title",entry.title);title.title=entry.title;
      row.append(title,el(doc,"small",null,entry.kind+" · "+(entry.amount||entry.size.toLocaleString("en-US")+" 字")));
      $("preview-docs").append(row);
    }
    const evidence=$("local-evidence");
    evidence.hidden=!packet.continuation;evidence.replaceChildren();
    if(packet.continuation){
      const ctx=packet.continuation;
      const selected=ctx.turns.map(t=>t.number+(t.important?"（重点）":"")).join("、");
      evidence.append(el(doc,"strong",null,"本机全文检索 · 不上传 PDF"));
      for(const item of ctx.evidence){
        const ref=item.kind==="PDF"?Continuity.pagesLabel(item.pages):"摘要";
        evidence.append(el(doc,"div",null,(item.code?"文献 "+item.code+" · ":"原文 · ")+ref));
      }
      if(selected)evidence.append(el(doc,"div",null,"对话 · 第 "+selected+" 轮"));
      if(ctx.unavailable)evidence.append(el(doc,"div","recall-note","未匹配到指定轮次。可返回，点相应回答下方的「接着问」。"));
      evidence.append(el(doc,"small",null,"只发送下列文字和模型参数。不会附加 PDF 或图片。"));
    }
    const characters=packet.messages.reduce((n,m)=>n+m.content.length,0).toLocaleString("en-US");
    $("preview-size").textContent=packet.pdf?"附加文字约 "+characters+" 字符":"合计约 "+characters+" 字符";
    $("preview-text").replaceChildren();
    for(const [i,message] of packet.messages.entries()){
      const details=el(doc,"details","preview-part");
      const last=i===packet.messages.length-1;
      const name=last?(packet.follow?"本次问题":"本次材料和问题"):message.role==="system"?"模型指令":message.role==="assistant"?"之前的回答":"之前的问题";
      const earlier=packet.continuation&&i>0&&!last?packet.continuation.turns[Math.floor((i-1)/2)]:null;
      const kind=earlier?"第 "+earlier.number+" 轮"+(message.role==="user"?"问题":"回答")+(earlier.important?" · 重点":""):name;
      const caption=el(doc,"summary",null,kind+" · "+message.content.length.toLocaleString("en-US")+" 字符");
      details.append(caption,el(doc,"pre",null,message.content));details.open=last;
      $("preview-text").append(details);
    }
    label($("preview-send"),cfg&&question?"send":"arrow",!cfg?"设置模型":question?(upload?"确认发送 PDF":"确认发送"):"返回提问");
    $("preview-scroll").scrollTop=0;$("preview-back").focus();
  },
  closePreview(){
    if(!this.previewData) return;
    this.previewData=null;
    this.$("request-preview").hidden=true;
    this.$("reading").hidden=!!this.setup;
    this.$("preview-text").replaceChildren();this.$("preview-docs").replaceChildren();
    this.afterCover();
  },
  answerTurn(question,answer,packet,cfg,provider,compact,interrupted=false){
    const cited=packet.sources.map(src=>({...src,pages:new Set()}));
    const subset=Rich.markers(answer.slice(0,2400),packet.sources,false);
    for(const m of subset.matchAll(/data-ref="(\d+)" data-page="(\d+)"/g)) if(+m[2]>0)cited[+m[1]]?.pages.add(+m[2]);
    const label=(compact?"精简 · ":"")+(packet.pdf?.once?"单次发送 PDF":packet.label)+(packet.pdf?.low?" · 低细节图片":"");
    return {question,answer,sources:packet.sources,cited,label,channel:packet.channel,
      signature:packet.signature,coverage:packet.coverage,effort:cfg.effort,provider,pdfMode:packet.pdf?.mode||false,
      time:Date.now(),model:cfg.model,...(interrupted?{interrupted:true}:{})};
  },
  turnElement(t,state){
    const doc=this.doc;
    const block=el(doc,"article","turn");
    const q=el(doc,"div","bubble",t.question);
    const meta=el(doc,"div","byline");
    if(t.interrupted)meta.append(el(doc,"strong","partial-answer","未完成"));
    meta.append(glyph(doc,"book"),el(doc,"span",null,t.label));
    if(t.time){
      const time=el(doc,"small","turn-time",ArchiveUI.stamp(t.time));
      time.title=(t.model||"")+" · "+new Date(t.time).toLocaleString();meta.append(time);
    }
    if(t.effort) meta.append(el(doc,"small","level-badge",Leaf.effortNames[t.effort].split(" · ")[0]));
    block.append(q,meta);
    const content=el(doc,"div","prose");
    const render=()=>Rich.render(content,t.answer,t.sources,(p,n)=>this.goSource(p,n));
    render();block.append(content);
    if(state.paper?.multi&&t.sources.length){
      const row=el(doc,"div","turn-sources");
      for(const source of t.sources){
        const b=el(doc,"button","doc-pill",source.code+" · "+(source.kind==="摘要"?"摘要":"PDF"));
        b.title=source.title;
        b.setAttribute("aria-label",source.code+" "+source.title);
        b.onclick=()=>this.goSource(source,0,source.kind!=="摘要");
        row.append(b);
      }
      block.append(row);
    }
    const row=el(doc,"div","row answer-actions");
    const copy=el(doc,"button","plain"),add=el(doc,"button","plain"),raw=el(doc,"button","plain","原文格式");
    label(copy,"copy","复制");label(add,"add","加入笔记");
    raw.title="显示 Markdown 和 LaTeX 源码";raw.textContent="源码";
    raw.onclick=()=>{
      const show=!content.classList.contains("raw");
      content.classList.toggle("raw",show);raw.textContent=show?"排版":"源码";
      if(show){content.textContent=t.answer;content.classList.remove("rich");}else render();
    };
    copy.classList.add("copy-answer");
    copy.title="复制这轮选中的文字。未选中时复制完整回答，保留 Markdown 和 LaTeX";
    copy.onclick=()=>this.safely(()=>{if(!this.chatCopy?.copy(block))this.copy(t.answer);});
    add.onclick=()=>this.toDraft("**问 · "+t.question+"**\n\n"+(t.interrupted?"**回答未完成**\n\n":"")+t.answer,[],t.sources);
    const action=t.interrupted?"接着写":"接着问";
    const focus=el(doc,"button","plain focus-question",action);
    focus.prepend(glyph(doc,"reply"));focus.title="以这轮问答为重点，结合本机全文继续提问";
    focus.setAttribute("aria-label",action+" · "+Topics.line(t.question,54));
    focus.hidden=true;
    focus.onclick=()=>this.safely(()=>{
      if(this.s!==state||state.job)return;
      const cfg=Bridge.options();
      if(!Continuity.canFocus(state,cfg,t,Reading.key(state,cfg)))Leaf.fail("请先切回这轮问答使用的文献、范围和模型。");
      state.focusTurn=t;state.method="local";state.follow=false;state.resumePDF=false;state.resumeSelection=false;
      if(!state.paper.multi)state.scope="paper";
      if(t.interrupted&&(!state.question.trim()||Leaf.clean(state.question)===t.question)){
        state.question=this.$("ask").value="请从上次回答中断的位置接着写，避免重复已写的部分。";
        if(state.failed){state.failed=null;this.notice("");this.topicChanged(state);}
      }
      this.updateScope();this.drawPapers();this.updateSending();this.$("ask").focus();
    });
    row.append(copy,raw,focus,el(doc,"span","spacer"),add);
    block.append(row);
    return block;
  },
  drawTurns(){
    const {$,s,doc}=this;
    const list=$("conversation");
    const current=s.job?.type==="chat"&&!s.job.preparing?s.job:null;
    if(s.choosing){this.chatCopy?.reset();list.replaceChildren();return;}
    if(this.chatCopy?.defer(s))return;
    const restore=this.chatCopy?.preserve();
    const any=!!(s.turns.length||current);
    $("starter").hidden=any||!!s.paper?.multi;
    $("bundle-start").hidden=any||!s.paper?.multi;
    const fragment=doc.createDocumentFragment();
    const visible=s.visibleTurns||24;
    $("load-past").hidden=!(s.more||s.turns.length>visible);
    $("load-past").disabled=!!s.job;
    for(const turn of s.turns.slice(-visible)) {
      if(!turn.element) turn.element=this.turnElement(turn,s);
      fragment.append(turn.element);
    }
    if(current){
      const block=el(doc,"article","turn current");
      if(current.question) block.append(el(doc,"div","bubble",current.question));
      const meta=el(doc,"div","byline");
      current.statusNode=el(doc,"span",null,current.label);
      meta.append(glyph(doc,"book"),current.statusNode);
      block.append(meta);
      current.partialNode=el(doc,"div","pending");
      if(current.partialText)this.drawPartial(current);
      block.append(current.partialNode);fragment.append(block);
    }
    list.replaceChildren(fragment);
    restore?.();
    const scroll=$("history"),last=list.lastElementChild;
    // Open a long answer at its question. Returning from Notes preserves position.
    const latest=current||s.turns.at(-1);
    if(!last) {s.scrollTop=0;s.lastShown=null;}
    else if(scroll.clientHeight&&s.lastShown!==latest){
      const anchor=last.getBoundingClientRect().top-scroll.getBoundingClientRect().top+scroll.scrollTop;
      s.scrollTop=Math.max(0,anchor-9);
      s.lastShown=latest;
    }
    scroll.scrollTop=s.scrollTop||0;
    this.updateSending();
  },
  drawPartial(job){
    const text=job.partialText,node=job.partialNode;
    if(!node||!text||this.chatCopy?.dragging)return;
    const restore=node.isConnected&&this.chatCopy?.preserve(node);
    if(text.length<60000)Rich.render(node,text,job.sources);
    else {node.classList.add("raw-stream");node.textContent=text;}
    if(restore)restore();
  },
  async ask(preview=false,cached=null,compact=false,oncePreview=null){
    const {s,$}=this;
    if(s.job||s.choosing||this.picker||this.previewData||this.setup||this.archiving) return;
    const question=Leaf.clean(s.question);
    if(!question&&!preview){$("ask").focus();return;}
    if(!s.paper) Leaf.fail("请先在文献库中选中论文，右键选择研笺提问。");
    if(s.paper.multi&&!Reading.active(s).length)Leaf.fail("请先在清单中勾选可用文献。");
    const cfg=Bridge.options();
    if(oncePreview&&(!preview||cached||compact||cfg?.kind!=="chatgpt"||s.method!=="live"||s.follow))
      Leaf.fail("请重新核对单次发送的 PDF。");
    if(!cfg&&!preview){this.configure(true);return;}
    if(cached&&(cached.state!==s||cached.question!==question||JSON.stringify(cached.cfg)!==JSON.stringify(cfg)||
       cached.packet.channel!==Reading.key(s,cfg)||cached.method!==s.method||cached.follow!==s.follow||cached.focus!==s.focusTurn)) Leaf.fail("文献、问题或模型已变化，请重新预览后发送。");
    if(!cached&&this.reviewList(cfg))preview=true;
    const priorMethod=s.method,priorFollow=s.follow;
    const preflight=preview||(!cached&&priorMethod!=="local");
    const hadError=!!s.failed;
    const job=s.job=Object.assign(Bridge.task(),{type:"chat",preparing:preflight,question,
      started:Date.now(),model:cfg?.model,label:"正在本机整理材料…"});
    s.failed=null;
    if(!preflight){s.parked=null;this.topicChanged(s);}
    const current=()=>s===this.s&&!this.closed&&s.job===job&&!job.stopped;
    this.notice("");
    if(!preflight){s.question="";$("ask").value="";}
    this.drawPapers();this.drawTurns();this.updateControls();
    const status=msg=>{job.label=msg;if(current()&&job.statusNode) job.statusNode.textContent=msg;};
    let packet,provider,paintTimer;
    try{
      const effective=compact&&cfg?{...cfg,limit:Math.min(8000,Math.floor(cfg.limit/2)),depth:2}:cfg;
      packet=cached?.packet||await Reading.packet(this.win,s,effective||{api:"",model:"",limit:24000},question,job,status);
      job.check();
      if(priorFollow!==s.follow||priorMethod!==s.method)Leaf.fail("问答模式已经变化，请重新预览。");
      if(oncePreview){
        const pdf=packet.pdf;
        if(pdf?.mode!=="live"||pdf.key!==oncePreview.key||!pdf.count||pdf.previous||LivePDF.status(pdf.key)||
           packet.channel!==Reading.key(s,Bridge.options())||Leaf.clean(s.question)!==question)
          Leaf.fail("文件或会话已变化。请重新选择「PDF 会话」并预览。");
        pdf.once=true;pdf.low=!!oncePreview.low;
      }
      if(preview||(packet.pdf?.count&&!cached)){
        if(current()&&this.visible&&!this.setup&&!this.archiving) this.openPreview({cfg,question,packet,compact,state:s,method:s.method,follow:s.follow,focus:s.focusTurn});
        return;
      }
      if(JSON.stringify(cfg)!==JSON.stringify(Bridge.options())||packet.channel!==Reading.key(s,cfg))Leaf.fail("模型或文献范围已改变，请重新预览。");
      if(preflight){
        if(!current()||!this.visible||this.archiving||this.setup||s.question.trim()!==question)return;
        job.preparing=false;s.parked=null;s.question="";$("ask").value="";this.drawTurns();this.updateControls();this.topicChanged(s);
      }
      if(s.paper.multi) {
        if(cached)s.reviewedChannel=packet.channel;
        s.expanded=false;
        if(current()) this.drawPapers();
      }
      job.sources=packet.sources;status(packet.label+" · 等待回答…");
      let last=0;
      const paint=()=>{
        paintTimer=null;
        if(!current()||s.choosing||!job.partialNode||s.tab!=="chat") return;
        last=Date.now();
        const sc=$("history"),atEnd=sc.scrollHeight-sc.scrollTop-sc.clientHeight<32;
        this.drawPartial(job);
        if(atEnd&&job.partialNode.parentNode.offsetHeight<sc.clientHeight) sc.scrollTop=sc.scrollHeight;
      };
      job.preview=text=>{
        if(job.stopped||job.controller.signal.aborted||s.job!==job||this.closed||job.finished)return;
        // Keep every received character, including a final delta just before
        // a disconnect. Only expensive DOM re-rendering is coalesced.
        job.partialText=text;
        if(!job.began&&text.trim()){
          job.began=true;status(packet.label+" · 正在回答…");
        }
        if(paintTimer!=null||!current()||s.choosing||s.tab!=="chat")return;
        const wait=(text.length>8000?350:125)-(Date.now()-last);
        if(wait>0)paintTimer=setTimeout(paint,wait);
        else paint();
      };
      provider=Archive.provider(cfg);
      const changed=()=>{
        if(this.closed||s.job)return;
        if(s.method==="live"&&s.liveKey===packet.pdf?.key&&!LivePDF.status(s.liveKey)){
          s.liveKey=null;s.method="local";s.resumePDF=true;s.follow=false;
        }
        if(s===this.s){this.drawPapers();this.updateSending();}
      };
      const answer=packet.pdf?await Papers.send(s,cfg,packet,job,!!cached,changed):await Bridge.complete(cfg,packet.messages,job);
      job.check();
      const t=this.answerTurn(question,answer,packet,cfg,provider,cached?.compact);
      job.finished=true;
      if(s.lastShown===job)s.lastShown=t;
      s.turns.push(t);s.resumePDF=!!packet.pdf?.once;s.focusTurn=null;
      if(packet.pdf?.once){s.method="local";s.liveKey=null;}
      s.follow=!packet.pdf&&(packet.follow||cfg.autoFollow===true||!["paper","mixed"].includes(s.scope)&&cfg.autoFollow!==false);
      await this.storeTurn(s,t);
    }catch(e){
      if(s.job!==job||this.closed)return;
      if(!preview&&!s.question)s.question=question;
      if(s===this.s)$("ask").value=s.question;
      if(s.method==="live"&&s.liveKey&&!LivePDF.status(s.liveKey)){
        s.liveKey=null;s.method="local";s.resumePDF=true;s.follow=false;
      }
      const partial=!preview&&!job.finished&&packet?Leaf.clean(job.partialText):"";
      if(partial){
        const t=this.answerTurn(question,partial,packet,cfg,provider,cached?.compact,true);
        job.finished=true;s.turns.push(t);s.focusTurn=null;
        if(packet.pdf?.once){s.method="local";s.liveKey=null;s.resumePDF=true;s.follow=false;}
        if(s.lastShown===job)s.lastShown=t;
        if(job.stopped&&s===this.s)this.notice("已停止，已收到的文字保留在原对话中。");
        await this.storeTurn(s,t);
      }
      if(!job.stopped){
        const safe=e instanceof Leaf.UserError;
        const reason=safe?e.message:"本次提问未完成，请检查文献和模型设置。";
        const message=partial?reason+" 已收到的内容已保留。":reason;
        let recovery=safe?(e.recovery||""):"";
        const pdf=packet?.pdf;
        const once=recovery==="once"&&pdf?.mode==="live"&&pdf.count&&!pdf.previous&&!pdf.once&&pdf.key;
        if(recovery==="once"&&!once)recovery="";
        s.failed={message,recovery,usage:safe&&!!e.usage,question,model:cfg?.model,time:Date.now(),interrupted:!!partial,
          ...(once?{pdfKey:pdf.key,low:!!pdf.low,channel:packet.channel}:{})};
        if(!safe)Zotero.debug("Paperleaf ask: "+e?.name);
        if(!partial||!s.historyWarning)this.showAskError(s);
      }
    }finally {
      clearTimeout(paintTimer);
      job.preview=null;
      if(s.job===job){
        s.job=null;
        if(!this.closed&&!job.finished&&(!job.preparing||s.failed||hadError))this.topicChanged(s);
        if(s===this.s&&!this.closed) {
          this.drawPapers();this.drawTurns();this.updateControls();
        }
      }
    }
  }
});
