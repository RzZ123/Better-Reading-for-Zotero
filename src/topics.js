// Show only conversations for this exact paper or set of papers.
// Full-library history stays on the clock. Nothing here asks a model to name or search a topic.
const Topics=(()=>{
  const landing=(paper,action,selection)=>!!(paper&&!selection?.text&&
    (!action||["chat","listen","library"].includes(action)));
  const clone=p=>!p||!p.multi?p:{...p,docs:p.docs.map(d=>({...d}))};
  const line=(s,n=92)=>Leaf.clean(s).replace(/\s+/g," ").slice(0,n);
  const name=item=>line(item.title||item.first||item.question||"未命名对话",96);
  function snippet(s){
    const candidates=Leaf.clean(s).split("\n").map(x=>x.trim()).filter(x=>x&&!/^(?:#{1,6}\s|\||\$\$|\\\[|~~~)/.test(x));
    const text=candidates.find(x=>!/^[-: |]+$/.test(x))||"打开查看完整回答";
    return line(text,160).replace(/^[\s#>*_-]+/,"").replace(/[*_]{2}/g,"").replace(/\x60/g,"").replace(/\[([^\]]+)\]\([^)]+\)/g,"$1");
  }
  const locked=s=>!!s?.job&&(s.job.type!=="chat"||s.job.preparing);
  function merge(view,scope,records){
    if(!scope)return [];
    const map=new Map(records.filter(r=>r.paper===scope).map(r=>[r.id,{...r}]));
    for(const s of view.states.values()){
      if(s.scopeID!==scope)continue;
      const pending=s.job&&!locked(s)&&!s.job.stopped&&!s.job.finished?s.job:null;
      const failed=!pending&&s.failed&&!s.failed.interrupted&&s.question?.trim()?s.failed:null;
      const draft=!pending&&!failed&&!s.turns.length&&s.parked&&s.question?.trim();
      if(!pending&&!failed&&!draft&&!s.turns.length)continue;
      const id=Archive.identity(s),old=map.get(id),last=s.turns.at(-1);
      const extra=s.turns.filter(t=>!t.seq);
      const transient=pending||failed||draft;
      // Pending requests and unsent drafts stay in the originating window.
      // Only a turn with received answer text can create an archive row.
      if(!extra.length&&!transient)continue;
      const question=pending?.question||(failed||draft?s.question:last.question);
      const answer=pending?"正在回答…":failed?failed.message:draft?"未发送，仅在本窗口保留。":last.answer.slice(0,260);
      const used=transient?Reading.active(s):last.sources||[];
      map.set(id,{...old,id,paper:scope,title:old?.title||s.topicName||"",time:pending?.started||failed?.time||(draft?s.parked:last?.time),
        docs:old?.docs||(s.paper.multi?s.paper.docs:[s.paper]).map(Archive.record),
        first:old?.first||s.turns[0]?.question||question,question,answer,
        model:pending?.model||failed?.model||last?.model||"",used:used.map(Archive.docId),
        count:(old?.count||0)+extra.length,temporary:!!extra.length||!!transient,stored:!!old,
        pending:!!pending,failed:!!failed,draft:!!draft,interrupted:!transient&&!!last?.interrupted});
    }
    return [...map.values()].sort((a,b)=>b.time-a.time);
  }
  function filter(rows,query,questions){
    const q=line(query,6000).toLowerCase();
    if(!q)return rows;
    const hits=new Map();
    for(const t of questions||[]){
      if(!hits.has(t.id)&&t.question.toLowerCase().includes(q))hits.set(t.id,t);
    }
    return rows.flatMap(row=>{
      const hit=hits.get(row.id);
      if(!hit&&![row.title,row.first,row.question].some(v=>v?.toLowerCase().includes(q)))return [];
      return [{...row,hit}];
    });
  }
  // Match by identity, never by a display letter or a possibly repeated title.
  function material(row,paper){
    if(!paper?.multi||!row.used?.length)return null;
    const used=new Set(row.used);
    const docs=paper.docs.filter(d=>used.has(Archive.docId(d)));
    if(!docs.length||docs.length!==used.size)return null;
    const full=docs.length===paper.docs.length;
    const text=full?"全部 "+docs.length+" 篇":docs.length+" / "+paper.docs.length+" 篇";
    return {full,text,title:"上次使用的文献\n"+docs.map(d=>d.code+" · "+d.title).join("\n")};
  }
  function shortcut(s,rows,query){
    const latest=rows[0];
    const current=s.turns.length||s.question||s.draft||s.title||s.job;
    const previous=s.question||s.draft||s.title?"返回草稿":"返回当前对话";
    if(query)return {};
    if(s.paper?.multi&&latest){
      return {text:"继续最近对话",target:latest,back:current&&s.topic!==latest.id?previous:""};
    }
    return {text:current?(s.topic===latest?.id?"继续最近对话":previous):""};
  }
  return {landing,clone,locked,line,name,snippet,merge,filter,material,shortcut};
})();
Object.assign(LeafPanel.prototype,{
  bindTopics(){
    const {$}=this;
    $("topic-toggle").onclick=()=>this.safely(async()=>{
      if(Topics.locked(this.s))return;
      if(this.s.choosing)return this.chooseView(false);
      const current=this.s;
      await this.refreshTopics();
      if(current&&current===this.s&&!this.closed&&!Topics.locked(current))this.chooseView(true);
    });
    $("topic-current").onclick=()=>this.safely(async()=>{
      const s=this.s;
      if(!s?.choosing||Topics.locked(s))return;
      const plan=Topics.shortcut(s,this.topicData,$("topic-search").value.trim());
      if(!plan.text)return;
      if(plan.target){
        if(plan.target.id!==s.topic||!s.turns.length)return this.openTopic(plan.target);
        s.lastShown=null;
      }
      this.chooseView(false);
    });
    $("topic-back").onclick=()=>this.chooseView(false);
    $("topic-new").onclick=()=>this.safely(async()=>{
      const s=this.s;
      if(!s?.paper||Topics.locked(s))return;
      if(!s.job&&!s.turns.length&&!s.draft&&!s.title&&!s.question&&!s.changedPapers){this.chooseView(false);return;}
      await this.open(s.paper,"fresh");
      if(this.s!==s&&this.s?.scopeID===s.scopeID&&!this.s.choosing)$("ask").focus();
    });
    $("topic-search").oninput=()=>this.safely(async()=>{
      const s=this.s;
      if(!s?.choosing)return;
      s.groupLanding=false;
      const version=this.topicVersion;
      if($("topic-search").value.trim()&&!this.topicSearch){
        const questions=await Archive.questions(s.scopeID);
        if(version!==this.topicVersion||this.s!==s||!s.choosing||this.closed)return;
        for(const other of this.states.values()){
          if(other.scopeID===s.scopeID)for(const t of other.turns)if(!t.seq)questions.unshift({id:other.topic,question:t.question,turn:t});
        }
        this.topicSearch=questions;
      }
      this.drawTopics();
    });
    $("remove-focus").onclick=()=>{
      if(!this.s||this.s.job)return;
      this.s.focusTurn=null;this.updateSending();$("ask").focus();
    };
  },
  async openTopic(row){
    const s=this.s;
    if(!s?.choosing||Topics.locked(s)||row.paper!==s.scopeID)return;
    await this.open(s.paper,"switch",null,row);
    if(row.hit&&this.s?.topic===row.id&&!this.s.choosing)await this.findQuestion(row.hit);
  },
  async refreshTopics(){
    const s=this.s,version=++this.topicVersion;
    if(!s?.scopeID)return;
    const records=await Archive.recent(s.scopeID);
    if(this.closed||this.s?.scopeID!==s.scopeID||version!==this.topicVersion)return;
    this.topicData=Topics.merge(this,s.scopeID,records);this.topicSearch=null;
    this.updateTopicBar();
    if(this.s.choosing)this.drawTopics();
  },
  topicChanged(s){
    for(const view of panels.values()){
      if(view.closed||view.s?.scopeID!==s.scopeID)continue;
      view.refreshTopics().catch(()=>{});
    }
  },
  chooseView(show){
    const {$,s}=this;
    if(!s||Topics.locked(s))return;
    if(show)this.chatCopy?.reset();
    s.choosing=!!show;s.groupLanding=false;s.memberList=false;
    $("topic-search").value="";
    this.updateTopicBar();this.drawPapers();
    if(s.choosing){this.notice("");this.drawTopics();}
    else {this.drawTurns();this.updateSending();this.showAskError(s);$("ask").focus();}
  },
  updateTopicBar(){
    const {$,s}=this;
    if(!s)return;
    const rows=this.topicData||[],multi=!!s.paper?.multi,show=!!(s.choosing&&s.paper);
    const cur=rows.find(r=>r.id===s.topic);
    $("topic-bar").hidden=!s.paper;
    $("topic-bar").classList.toggle("topic-open",show);
    $("topic-kind").textContent=multi?"本组对话":"本文对话";
    $("topic-count").textContent=rows.length?String(rows.length):"";
    $("topic-toggle").setAttribute("aria-expanded",String(show));
    $("topic-toggle").title=show?"收起对话列表":multi?"仅看这一组论文的历史":"仅看这篇论文的历史";
    $("topic-new").disabled=$("topic-toggle").disabled=Topics.locked(s);
    $("topic-new").title=s.job?"新建独立对话，当前回答会在后台继续":"新建独立对话";
    const others=rows.filter(r=>r.pending&&r.id!==s.topic).length;
    $("topic-name").textContent=show?"":others?"后台回答中 · "+others:cur?Topics.name(cur):s.turns.length?"":rows.length?(multi?"":"新对话"):"暂无历史";
    $("topic-name").title=$("topic-name").textContent;
    $("topic-shelf").hidden=!show;
    $("chat-bottom").hidden=show;
    $("history").hidden=show;
    if(show)$("bundle").hidden=true;
    $("topic-search").placeholder=multi?"搜索本组的话题或问题":"搜索本文的话题或问题";
    $("topic-search").setAttribute("aria-label",$("topic-search").placeholder);
    if(!show)$("topic-list").replaceChildren();
  },
  drawTopics(){
    const {$,s,doc}=this;
    if(!s?.choosing)return;
    const list=$("topic-list"),q=$("topic-search").value.trim();
    const rows=Topics.filter(this.topicData,q,this.topicSearch);
    list.replaceChildren();
    $("topic-empty").hidden=!!rows.length;
    $("topic-empty").textContent=q?"没有匹配的问题，试试更短的关键词。":"还没有问答记录，点「新对话」开始提问。";
    const turns=this.topicData.reduce((n,r)=>n+r.count,0);
    $("topic-summary").textContent=q?"找到 "+rows.length+" 段对话":rows.length+" 段对话 · "+turns+" 轮问答";
    const jump=Topics.shortcut(s,rows,q);
    $("topic-current").hidden=!jump.text;
    $("topic-current").textContent=jump.text||"";
    $("topic-current").title=jump.target?Topics.name(jump.target):"";
    $("topic-back").hidden=!jump.back;
    if(jump.back)label($("topic-back"),"back",jump.back);
    $("topic-help").textContent=Archive.enabled()?"只显示"+(s.paper.multi?"这个组合":"这篇论文")+"的对话。新对话单独保存。":"已暂停保存。新问答仅留在当前窗口。";
    for(const [i,row] of rows.entries()){
      const card=el(doc,"article","topic-card");
      if(!i&&!q)card.classList.add("latest");
      const open=el(doc,"button","topic-open-entry");
      const name=Topics.name(row);
      const info=el(doc,"span","row topic-meta");
      if(!i&&!q)info.append(el(doc,"span","entry-tag","最近"));
      if(row.count)info.append(el(doc,"span",null,row.count+" 轮"));
      info.append(el(doc,"span","topic-time",ArchiveUI.stamp(row.time)));
      if(row.pending||row.interrupted||row.failed||row.draft)info.append(el(doc,"span","entry-tag",row.pending?"回答中":row.interrupted?"未完成":row.failed?"待重试":"草稿"));
      else if(row.temporary)info.append(el(doc,"span",null,row.stored?"有临时问答":"仅本窗口"));
      info.append(el(doc,"span","spacer"),glyph(doc,"arrow"));
      const title=el(doc,"strong",null,name);
      const summary=row.hit?.question||row.question;
      const description=summary&&Topics.line(summary,96)!==name?Topics.line(summary,180):Topics.snippet(row.answer);
      open.append(info,title);
      if(description)open.append(el(doc,"span","topic-last",description));
      open.setAttribute("aria-label",(row.hit?"转到问题 · ":"继续对话 · ")+name);
      open.title=name;
      open.onclick=()=>this.safely(async()=>{
        if(open.disabled||s!==this.s)return;
        open.disabled=true;
        try{
          await this.openTopic(row);
        }finally{open.disabled=false;}
      });
      const tools=el(doc,"div","row topic-actions");
      const model=el(doc,"small",null,row.model||"");model.title=row.model||"";
      const material=Topics.material(row,s.paper);
      if(material){
        const chip=el(doc,"span","topic-material",material.text);
        chip.classList.toggle("some",!material.full);
        chip.title=material.title;chip.setAttribute("aria-label",material.title);
        tools.append(chip);
      }
      tools.append(model,el(doc,"span","spacer"));
      const rename=el(doc,"button","icon topic-rename");
      rename.title="重命名";rename.setAttribute("aria-label","重命名对话 · "+name);rename.append(glyph(doc,"pen"));
      rename.onclick=()=>this.renameTopic(row,card);
      const del=el(doc,"button","icon topic-delete");
      del.title="删除这段对话";del.setAttribute("aria-label","删除对话 · "+name);del.append(glyph(doc,"clear"));
      del.onclick=()=>this.safely(async()=>{
        if(!await this.deleteHistory(row.id))return;
        await this.refreshTopics();
        if(!this.topicData.length)this.chooseView(false);
      });
      rename.disabled=del.disabled=!!(row.pending||row.draft||row.failed&&!row.stored&&!row.count);
      tools.append(rename,del);
      card.append(open,tools);list.append(card);
    }
    $("topic-scroll").scrollTop=0;
  },
  renameTopic(row,card){
    const {doc}=this;
    if(this.s)this.s.groupLanding=false;
    const input=el(doc,"input","field");
    input.type="text";input.maxLength=96;input.value=Topics.name(row);
    input.setAttribute("aria-label","对话名称");
    const commands=el(doc,"div","row topic-actions");
    const ok=el(doc,"button","link topic-apply","保存名称");
    const cancel=el(doc,"button","plain","取消");
    commands.append(el(doc,"span","spacer"),cancel,ok);
    const box=el(doc,"div","topic-editor");
    box.append(input,commands);card.replaceChildren(box);
    const back=()=>this.drawTopics();
    cancel.onclick=back;
    ok.onclick=()=>this.safely(async()=>{
      if(ok.disabled)return;
      const name=Topics.line(input.value,96);
      if(!name){input.focus();return;}
      ok.disabled=true;
      try{
        if(!row.temporary||row.stored)await Archive.rename(row.id,row.paper,name);
        for(const view of panels.values()){
          const state=view.states.get(row.id);
          if(state)state.topicName=name;
          const record=view.topicData.find(r=>r.id===row.id);
          if(record){record.title=name;view.updateTopicBar();if(view.s?.choosing)view.drawTopics();}
          const item=view.archiveData?.find(r=>r.id===row.id);
          if(item){item.title=name;view.drawArchive();}
        }
      }finally{ok.disabled=false;}
    });
    input.onkeydown=e=>{
      if(e.isComposing||!["Enter","Escape"].includes(e.key))return;
      e.stopPropagation();e.preventDefault();if(e.key==="Enter")ok.click();else back();
    };
    input.focus();input.select();
  },
  async findQuestion(hit){
    const s=this.s;
    const find=()=>hit.turn||s.turns.find(t=>t.seq===hit.seq);
    while(!find()&&s.more&&this.s===s&&!this.closed){
      const older=await Archive.earlier(s);
      if(!older.turns.length)break;
      s.turns.unshift(...older.turns);s.more=older.more;
    }
    if(this.s!==s||this.closed)return;
    const turn=find();
    if(!turn)return;
    s.visibleTurns=Math.max(s.visibleTurns,s.turns.length-s.turns.indexOf(turn));
    this.drawTurns();
    const bubble=turn.element?.querySelector(".bubble");
    if(bubble){
      const scroll=this.$("history");
      scroll.scrollTop+=bubble.getBoundingClientRect().top-scroll.getBoundingClientRect().top-9;
      bubble.classList.add("found-question");
      setTimeout(()=>bubble.classList.remove("found-question"),3000);
    }
  }
});

