// Reopen past questions from the library, the reader and the panel header.
const ArchiveUI=(()=>{
  const stamp=ms=>{
    const t=new Date(ms),today=new Date();
    const pad=v=>String(v).padStart(2,"0");
    const date=t.toDateString()===today.toDateString()?"今天":(t.getFullYear()!==today.getFullYear()?t.getFullYear()+"/":"")+(t.getMonth()+1)+"/"+t.getDate();
    return date+" "+pad(t.getHours())+":"+pad(t.getMinutes());
  };
  function title(record){
    const docs=record.docs;
    return docs.map(d=>d.title).join("  ·  ");
  }
  function filter(records,type,q){
    q=q.trim().toLowerCase();
    return records.filter(r=>(type==="all"||(type==="multi")===(r.docs.length>1))&&
      (!q||(title(r)+" "+(r.title||"")+" "+r.question).toLowerCase().includes(q)));
  }
  const clearState=s=>{
    LivePDF.release(s);
    s.turns=[];s.focusTurn=null;s.topicName="";s.more=false;s.visibleTurns=24;s.follow=false;s.method="local";s.resumePDF=false;
    s.reviewedChannel=null;s.failed=null;s.parked=null;
    s.resumeSelection=false;s.liveKey=null;s.scrollTop=0;s.lastShown=null;s.saved=false;s.restored=false;s.historyWarning=false;
  };
  function forget(id){
    for(const view of panels.values()){
      const listed=view.topicData.some(r=>r.id===id);
      view.topicData=view.topicData.filter(r=>r.id!==id);
      if(view.archiveData)view.archiveData=view.archiveData.filter(r=>r.id!==id);
      view.topicSearch=null;
      const state=view.states.get(id);
      if(state){
        if(view.previewData?.state===state)view.closePreview();
        clearState(state);
        if(!state.draft&&!state.question&&state!==view.s)view.states.delete(id);
        if(view.lastTopics.get(state.scopeID)===id)view.lastTopics.delete(state.scopeID);
      }
      if(!view.s||view.closed)continue;
      if(view.archiving)view.drawArchive();
      if(!listed&&view.s!==state)continue;
      // The last topic can also be deleted in All History or another reader.
      // Restore the composer immediately, including an in-memory blank draft.
      if(!view.topicData.length&&view.s.choosing){
        view.s.choosing=false;view.s.groupLanding=false;view.s.memberList=false;
        if(view.s.paper?.multi)view.s.expanded=true;
      }
      view.updateTopicBar();
      if(view.s.choosing)view.drawTopics();
      view.drawPapers();view.drawTurns();view.updateControls();
    }
  }
  return {stamp,title,filter,clearState,forget};
})();
Object.assign(LeafPanel.prototype,{
  bindLibrary(){
    const {$,root}=this;
    $("library-history").onclick=()=>this.safely(()=>this.archiving?this.closeArchive():this.showArchive());
    $("archive-back").onclick=()=>this.closeArchive();
    $("archive-search").oninput=()=>this.drawArchive();
    $("archive-enable").onchange=()=>{
      Archive.setEnabled($("archive-enable").checked);
      for(const view of panels.values())view.archiveSetting();
    };
    $("load-past").onclick=()=>this.safely(()=>this.loadPast());
    for(const tab of root.querySelectorAll("[data-archive-type]")){
      tab.onclick=()=>this.safely(async()=>{
        this.archiveType=tab.dataset.archiveType;
        $("archive-search").value="";
        if(this.archiveType==="files")await this.loadRemoteList();
        this.drawArchive();
      });
    }
    $("use-pdf").onclick=()=>this.safely(()=>{
      const cfg=Bridge.options(),s=this.s;
      if(!cfg||s.job||!s.paper)return;
      const supported=Reading.active(s).filter(d=>d.pdfID);
      if(!supported.length)Leaf.fail("请先勾选带 PDF 的文献。");
      const omitted=s.paper.multi?Reading.active(s).length-supported.length:0;
      if(s.paper.multi)s.included=new Set(supported.map(d=>d.code));
      s.method=Papers.channel(cfg)||"local";s.scope=s.paper.multi?"mixed":"paper";s.follow=false;
      s.resumeSelection=false;s.resumePDF=false;
      this.updateScope();this.drawPapers();this.updateControls();
      this.notice(omitted?"PDF 模式已排除 "+omitted+" 篇只有摘要的文献。":"");$("ask").focus();
    });
    $("end-session").onclick=()=>{
      if(!this.s?.liveKey||this.s.job)return;
      LivePDF.close(this.s.liveKey);this.s.method="local";this.s.liveKey=null;
      this.s.follow=false;this.drawPapers();this.updateControls();this.notice("已结束 PDF 会话，当前对话保留。");
    };
  },
  archiveSetting(){
    const {$}=this,enabled=Archive.enabled();
    $("archive-enable").checked=enabled;
    $("archive-setting").textContent=enabled?"自动保存在本机":"暂停保存新问答";
    $("library-history").title=enabled?"问答历史 · 保存在本机":"历史记录 · 已暂停保存";
    $("library-history").classList.toggle("paused",!enabled);
  },
  async showArchive(){
    if(!this.s)return;
    if(this.setup)this.configure(false);
    this.closePreview();this.notice("");
    this.archiving=true;this.archiveType="all";this.archiveData=[];this.remoteData=[];
    const {$}=this;
    $("library-history").setAttribute("aria-pressed","true");
    $("reading").hidden=true;$("archive").hidden=false;
    $("archive-search").value="";
    $("archive-files").hidden=Papers.channel(Bridge.options())!=="api";
    this.archiveSetting();$("archive-list").replaceChildren();
    $("archive-empty").hidden=false;$("archive-empty").textContent="正在读取本机历史…";
    try{this.archiveData=await Archive.recent();}
    catch{$("archive-empty").textContent="暂时无法读取本机历史。请检查配置目录的写入权限。";return;}
    if(!this.archiving||this.closed)return;
    this.drawArchive();$("archive-search").focus();
  },
  closeArchive(){
    if(!this.archiving)return;
    this.archiving=false;this.archiveData=[];this.remoteData=[];this.archiveVersion=(this.archiveVersion||0)+1;
    const {$}=this;
    $("archive").hidden=true;$("library-history").setAttribute("aria-pressed","false");
    $("reading").hidden=!!this.setup;$("archive-list").replaceChildren();this.notice("");
    if(this.s&&!this.setup&&this.s.tab==="chat")this.drawTurns();
    this.afterCover();
  },
  async loadRemoteList(){
    const cfg=Bridge.options();
    this.remoteScope=Papers.account(cfg);
    this.remoteData=await Archive.files(this.remoteScope);
  },
  drawArchive(){
    if(!this.archiving||this.closed)return;
    const {$,doc}=this,mode=this.archiveType,files=mode==="files",q=$("archive-search").value.trim().toLowerCase();
    for(const tab of this.root.querySelectorAll("[data-archive-type]")){
      tab.setAttribute("aria-pressed",String(tab.dataset.archiveType===mode));
    }
    const list=$("archive-list"),empty=$("archive-empty");
    list.replaceChildren();
    $("archive-search").placeholder=files?"搜索已上传的论文":"搜索论文标题或最近的问题";
    $("archive-help").textContent=files?
      "只列出当前 OpenAI API 密钥通过研笺上传的 PDF。删除云端文件会影响所有复用它的对话。":
      "按论文或组合保存。点击继续提问，删除历史不会删除 Zotero 文献、笔记或云端文件。";
    const found=files?(this.remoteData||[]).filter(r=>r.name.toLowerCase().includes(q)):
      ArchiveUI.filter(this.archiveData||[],mode,q);
    empty.hidden=!!found.length;
    empty.textContent=q?"没有匹配的记录。":files?"没有已记录的云端 PDF。":"还没有问答历史。收到第一条回答后，这里会显示相应论文。";
    for(const rec of found){
      const row=el(doc,"div","archive-entry");
      const open=el(doc,files?"div":"button","archive-content");
      const info=el(doc,"span","row archive-meta");
      const group=!files&&rec.docs.length>1;
      info.append(el(doc,"span","entry-tag",files?"OpenAI API":group?rec.docs.length+" 篇对照":"单篇"),
        el(doc,"span",null,files?Papers.pretty(rec.size):rec.count+" 轮"+(rec.interrupted?" · 末次未完成":"")),
        el(doc,"span","spacer"),el(doc,"span",null,ArchiveUI.stamp(files?rec.created*1000:rec.time)));
      const heading=files?rec.name:ArchiveUI.title(rec);
      const sub=files?(rec.expires?((rec.expires*1000<=Date.now()?"已过期 · ":"到期 · ")+new Date(rec.expires*1000).toLocaleDateString()):"保留至手动删除"):(rec.title?rec.title+" · ":"")+rec.question;
      open.append(info,el(doc,"strong",null,heading),el(doc,"small",null,sub));
      open.title=heading;
      if(!files){
        open.setAttribute("aria-label","继续提问 · "+heading);
        open.onclick=()=>this.safely(async()=>{
          if(open.disabled)return;
          open.disabled=true;
          try{
            const item=await Archive.resolve(rec);
            if(!this.archiving||this.closed)return;
            if(!item)Leaf.fail("原文献已移除或不可用。请先在 Zotero 恢复对应条目。");
            await this.open(item,"resume",null,rec);
          }finally{open.disabled=false;}
        });
      }
      const del=el(doc,"button","icon delete-entry");del.append(glyph(doc,"clear"));
      del.title=files?"删除云端 PDF":"删除本机问答历史";
      del.setAttribute("aria-label",del.title+" · "+heading);
      del.onclick=()=>this.safely(async()=>{
        if(files){
          if(!this.win.confirm("从 OpenAI API 删除这份 PDF？所有复用它的对话将不能再使用原文件编号。Zotero 附件和历史不会删除。"))return;
          del.disabled=true;
          try{await Papers.erase(Bridge.options(),this.remoteScope,rec,Bridge.task());await this.loadRemoteList();}
          finally{del.disabled=false;}
        }else{
          if(!await this.deleteHistory(rec.id))return;
          this.archiveData=this.archiveData.filter(r=>r.id!==rec.id);
        }
        this.drawArchive();
      });
      row.append(open,del);list.append(row);
    }
    $("archive-scroll").scrollTop=0;
  },
  async deleteHistory(id){
    if(!id)return false;
    for(const view of panels.values())if(view.states.get(id)?.job)Leaf.fail("此对话仍在处理中，请先停止回答。");
    if(!this.win.confirm("删除此对话的全部本机问答历史？此操作无法撤销。文献、云端 PDF、笔记和笔记草稿会保留。"))return false;
    await Archive.remove(id);ArchiveUI.forget(id);return true;
  },
  async loadPast(){
    const {s,$}=this;
    if(!s||s.loadingPast)return;
    s.loadingPast=true;
    try{
      const before=$("history").scrollHeight,pos=$("history").scrollTop;
      if((s.visibleTurns||24)>=s.turns.length&&s.more){
        const page=await Archive.earlier(s);
        s.turns.unshift(...page.turns);s.more=page.more;
      }
      s.visibleTurns=(s.visibleTurns||24)+24;
      if(this.s!==s)return;
      this.drawTurns();$("history").scrollTop=pos+$("history").scrollHeight-before;
    }finally{s.loadingPast=false;}
  },
  async storeTurn(s,t){
    if(!Archive.enabled()){this.topicChanged(s);return;}
    try{
      t.seq=await Archive.remember(s,t);s.saved=!!t.seq;s.historyWarning=false;
      if(this.archiving){this.archiveData=await Archive.recent();this.drawArchive();}
      // Another open reader may already have this document's state in memory.
      const id=Archive.identity(s);
      const data=JSON.stringify(Archive.entry(t));
      for(const view of panels.values()){
        const other=view.states.get(id);
        if(!other||other===s||other.job||other.turns.some(x=>x.seq&&x.seq===t.seq))continue;
        if(ArchiveUIKey(s.paper)!==ArchiveUIKey(other.paper))continue;
        const copy=Archive.decode(data,other.paper);
        if(!copy)continue;
        copy.seq=t.seq;other.turns.push(copy);
        if(view.s===other&&!view.closed){view.drawTurns();view.updateControls();}
      }
    }catch(e){
      s.historyWarning=true;
      if(this.s===s&&!this.closed)this.notice("回答已显示，但本机历史写入失败。请先复制或保存到笔记。",true);
    }finally{this.topicChanged(s);}
  }
});
function ArchiveUIKey(paper){return (paper.multi?paper.docs:[paper]).map(Archive.docId).join("\n");}
