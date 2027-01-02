// Zotero adapters and the API-key path. Version 1.0 settings continue to work.
const Bridge=(()=>{
  const pref="extensions.paperleaf.settings";
  const cached=new Map(),pageCounts=new Map();
  function options() {
    try{return Leaf.config(JSON.parse(Services.prefs.getStringPref(pref,"")));}
    catch{return null;}
  }
  function clearConfig(){if(Services.prefs.prefHasUserValue(pref)) Services.prefs.clearUserPref(pref);}
  const keyFor=api=>Vault.get("api",api),keyState=api=>Vault.state("api",api);
  async function saveConfig(config,secret,remember,forget) {
    const cfg=Leaf.config(config);
    if(cfg.kind==="chatgpt") {
      if(!GPT.accounts().some(a=>a.client===cfg.client&&a.ready)) Leaf.fail("请先完成 ChatGPT 授权。");
    }else {
      if(forget) await Vault.remove("api",cfg.api);
      else {
        const value=secret||keyFor(cfg.api);
        if(value) await Vault.put("api",cfg.api,value,remember);
        else if(["api.openai.com","api.deepseek.com"].includes(new URL(cfg.api).hostname))
          Leaf.fail("请输入此服务的 API 密钥。");
      }
    }
    Services.prefs.setStringPref(pref,JSON.stringify(cfg));
    return cfg;
  }
  // A context edit is entirely local. It never fetches models, touches
  // saved credentials, changes the selected service, or alters a live request.
  function setContext(limit,depth){
    const cfg=options();
    if(!cfg)Leaf.fail("请先连接模型。");
    const next=Leaf.config({...cfg,limit,depth});
    Services.prefs.setStringPref(pref,JSON.stringify(next));
    return next;
  }
  function setEffort(value) {
    const cfg=options();
    if(!cfg) Leaf.fail("请先连接模型。");
    if(value!=="auto"&&!Leaf.levelsFor(cfg).includes(value)) Leaf.fail("该模型不支持此档位。");
    const updated=Leaf.config({...cfg,effort:value});
    Services.prefs.setStringPref(pref,JSON.stringify(updated));
    return updated;
  }
  function headers(api,typed) {
    const key=typed??keyFor(api);
    if(!key&&["api.openai.com","api.deepseek.com"].includes(new URL(api).hostname))
      Leaf.fail("请先填写此服务的 API 密钥。");
    if(/[\r\n\0]/.test(key)) Leaf.fail("请重新粘贴密钥，移除换行符。");
    return {Accept:"application/json",...(key?{Authorization:"Bearer "+key}:{})};
  }
  async function complete(config,messages,job,typed) {
    const cfg=Leaf.config(config);
    if(cfg.kind==="chatgpt") return GPT.complete(cfg,messages,job);
    const {api,model}=cfg;
    const body={model,messages,stream:false};
    if(cfg.effort) body.reasoning_effort=cfg.effort;
    if(api==="https://api.openai.com/v1/chat/completions") body.store=false;
    const response=await Transport.request(job,api,{method:"POST",headers:{...headers(api,typed),"Content-Type":"application/json"},
      body:JSON.stringify(body)},async res=>{
        if(!res.ok) {
          const file=Array.isArray(messages.at(-1)?.content);
          let data;try{data=await Transport.json(res);}catch{}
          if(file&&[400,404,422].includes(res.status)){
            const err=data?.error||{};
            if(/file[_ ]?(not[_ ]?found|expired)|no such file|file.*does not exist|file.*not found/i.test([err.code,err.message].join(" "))){
              const ex=new Leaf.UserError("PDF 编号无效。");ex.fileMissing=true;throw ex;
            }
          }
          Leaf.checkProblem(data,res.status,file);
          if(cfg.effort&&[400,422].includes(res.status)&&Leaf.hasEffortError(data))Leaf.effortError();
          if(file&&[400,422].includes(res.status))
            throw Leaf.problem("file","模型拒绝了 PDF 请求。请检查文件和模型权限，已上传的文件编号会保留。","text");
          Leaf.fail(Leaf.httpError(res.status));
        }
        return Transport.json(res);
      },job.type==="chat"?Transport.answerTimeout:cfg.effort?180000:120000,"无法连接模型服务。请核对地址、网络和证书，本机服务需先启动。");
    return Leaf.decode(response);
  }
  async function models(address,typed,job) {
    const api=Leaf.endpoint(address);
    const url=api.replace(/\/chat\/completions$/,"/models");
    const response=await Transport.request(job,url,{headers:headers(api,typed)});
    if(!Array.isArray(response?.data)) Leaf.fail("这个服务不提供模型列表。可直接填写模型 ID。");
    const ids=new Set(),levels=new Map();
    for(const item of response.data) {
      if(typeof item?.id!=="string"||item.id.length>160||!item.id.trim()) continue;
      if(api.startsWith("https://api.openai.com/")&&/embedding|moderation|whisper|dall-e|tts|image|realtime|audio|transcribe|sora|^babbage|^davinci/i.test(item.id)) continue;
      ids.add(item.id);const info=Leaf.modelLevels(item);if(info!==null)levels.set(item.id,info);
    }
    if(!ids.size) Leaf.fail("没有找到文本模型，请手动填写。");
    return [...ids].sort((a,b)=>a.localeCompare(b)).map(id=>({id,name:id,...(levels.has(id)?{levels:levels.get(id)}:{})}));
  }
  const task=Transport.task;
  function uniqueItems(input) {
    const selected=new Map();
    for(const item of input||[]) {
      if(!item||item.deleted||(!item.isRegularItem?.()&&!item.isPDFAttachment?.())) continue;
      const key=item.isPDFAttachment()?(item.parentID||item.id):item.id;
      if(!selected.has(key)||(!selected.get(key).isPDFAttachment()&&item.isPDFAttachment())) selected.set(key,item);
    }
    return Array.from(selected.values());
  }
  function selection(win) {
    if(LibrarySets.inLibrary(win)){
      const view=LibrarySets.activeView(win);
      if(!view)return null;
      const items=uniqueItems(view.itemsView?.getSelectedItems?.()??view.getSelectedItems?.());
      return items.length>1?items:items[0]||selected(win);
    }
    return selected(win);
  }
  function selected(win) {
    const reader=win.reader || (win.Zotero_Tabs && Zotero.Reader.getByTabID(win.Zotero_Tabs.selectedID));
    if (reader?.itemID) return Zotero.Items.get(reader.itemID);
    const view=LibrarySets.activeView(win);
    const items=view?.itemsView?.getSelectedItems?.()??view?.getSelectedItems?.()??[];
    return items.length===1 ? items[0] : null;
  }
  async function paperFor(item) {
    if (!item) return null;
    if (item.isAnnotation?.()) item = item.parentItem;
    if (item?.isNote?.()) item = item.parentItem;
    if (!item || item.deleted) return null;
    let owner=null, pdf=null;
    if (item.isPDFAttachment()) {
      pdf=item;
      owner=item.parentItem || null;
    } else if (item.isRegularItem()) {
      owner=item;
      pdf=(await item.getBestAttachments()).find(a=>a.isPDFAttachment() && !a.deleted) || null;
    } else return null;
    const id=(pdf||owner).id;
    const title=Leaf.clean(owner?.getField("title")||pdf?.getField("title")||"未命名文献");
    const abstract=Leaf.clean(owner?.getField("abstractNote"));
    const libraryID=item.libraryID, library=Zotero.Libraries.get(libraryID);
    const group=library.libraryType==="group";
    const prefix=group ? "groups/"+library.groupID : "library";
    const link=pdf ? "zotero://open-pdf/"+prefix+"/items/"+pdf.key : "";
    const itemLink="zotero://select/"+prefix+"/items/"+(owner||pdf).key;
    const author=Leaf.clean(owner?.getField("firstCreator")||"");
    const year=(String(owner?.getField("date")||"").match(/\b(?:1\d{3}|20\d{2})\b/)||[])[0]||"";
    return {id,title,abstract,author,year,libraryID,pdfID:pdf?.id||null,parentID:owner?.id||null,link,itemLink,group};
  }
  async function textOf(pdfID) {
    const item=await Zotero.Items.getAsync(pdfID);
    if (!item || item.deleted || !item.isPDFAttachment()) Leaf.fail("对应的 PDF 已不可用，请重新选择文献。");
    let pages;
    try {
      const path=await item.getFilePathAsync();
      if (!path) Leaf.fail("找不到这份 PDF，请先在 Zotero 中下载或重新关联附件。");
      const stat=await IOUtils.stat(path);
      const stamp=JSON.stringify([path,stat.size,stat.lastModified]);
      const found=cached.get(pdfID);
      if (found?.stamp===stamp) {cached.delete(pdfID);cached.set(pdfID,found);return found.pages;}
      const result=await Zotero.PDFWorker.getFullText(pdfID,null,true);
      pages=Leaf.pagesFrom(result);
      pageCounts.set(pdfID,Number(result?.totalPages||result?.extractedPages||0));
      if (pages.length) {
        cached.delete(pdfID);
        const size=pages.reduce((n,p)=>n+p.text.length,0);
        if(size<=10000000) cached.set(pdfID,{stamp,pages,size});
        let total=Array.from(cached.values()).reduce((n,x)=>n+x.size,0);
        while(cached.size>24||total>10000000){
          const first=cached.keys().next().value;
          total-=cached.get(first).size;cached.delete(first);
        }
      }
    } catch(e) {
      if (e instanceof Leaf.UserError) throw e;
      Leaf.fail("无法读取 PDF。请检查附件是否已下载、损坏或设有密码。");
    }
    if (!pages.length) Leaf.fail("PDF 中没有可提取的文字。扫描件请先做 OCR，或改用摘要。");
    return pages;
  }
  async function pdfPages(id){
    let pages=[];
    try{pages=await textOf(id);}catch{}
    const count=pageCounts.get(id);
    if(Number.isInteger(count)&&count>0&&count<20000)return Array.from({length:count},(_,i)=>i+1);
    return pages.map(p=>p.page).filter(Boolean);
  }
  function pageIn(win, pdfID) {
    const r=win.reader || (win.Zotero_Tabs && Zotero.Reader.getByTabID(win.Zotero_Tabs.selectedID));
    if (!r || r.itemID!==pdfID) return null;
    try {
      const state=r._internalReader?._state;
      const page=(state?.primary===false ? state?.secondaryViewStats : state?.primaryViewStats)?.pageIndex;
      if (Number.isInteger(page) && page>=0) return page+1;
    } catch {}
    return null;
  }
  async function context(win,paper,selection,scope,question,limit,history=[]) {
    if (!paper) Leaf.fail("请在文献库中右键一篇论文，或在 PDF 工具栏打开研笺。");
    let pages, name, signature;
    if (scope==="selection") {
      if (!selection?.text) Leaf.fail("请在 PDF 中选中文字，再点「提问」。");
      pages=[selection]; name="选文"; signature=selection;
    } else if (scope==="abstract") {
      if (!paper.abstract) Leaf.fail("这篇文献没有摘要，请改用 PDF 或选中文字。");
      pages=[{text:paper.abstract,page:null}]; name="摘要"; signature="abstract";
    } else {
      if (!paper.pdfID) Leaf.fail("这篇文献没有 PDF 附件。可在有摘要时改用摘要提问。");
      let page=null;
      if(scope==="page"){
        // An open PDF can show the toolbar just before it publishes its first page.
        const reader=win.reader||(win.Zotero_Tabs&&Zotero.Reader.getByTabID(win.Zotero_Tabs.selectedID));
        if(reader?.itemID!==paper.pdfID) Leaf.fail("请先在 Zotero 阅读器中打开这篇 PDF。");
        page=pageIn(win,paper.pdfID);
        for(let i=0;i<20&&!page;i++){
          await new Promise(resolve=>setTimeout(resolve,80));
          page=pageIn(win,paper.pdfID);
        }
        if(!page)Leaf.fail("阅读器还没有提供当前页码。请等 PDF 加载完后再试。");
      }
      pages=await textOf(paper.pdfID);
      if (scope==="page") {
        pages=pages.filter(p=>p.page===page);
        if (!pages.length) Leaf.fail("当前页没有可用文字，请换一页或改用「本机全文」。");
        name="第 "+page+" 页"; signature="page-"+page;
      } else { name="PDF"; signature="paper"; }
    }
    const search=scope==="paper"&&typeof PassageSearch!=="undefined"&&(history.length||PassageSearch.requestedPages(question).size);
    const picked=search?PassageSearch.rank(pages,question,limit,history):Leaf.select(pages,question,limit);
    if(search)name="全文检索";
    const source=picked.pages;
    const refs=new Set(source.map(p=>p.page).filter(Boolean));
    const detail=(picked.partial ? " · 部分选段" : (scope==="paper" ? " · 全部可提取文字" : ""));
    const label=name+detail+" · "+picked.size.toLocaleString("en-US")+" 字";
    return {source,refs,label,signature,partial:picked.partial,size:picked.size};
  }
  async function saveNote(paper,title,body,refs,html) {
    if (!paper) Leaf.fail("请先选择一篇文献。");
    if (!Leaf.clean(body)) Leaf.fail("笔记内容为空。");
    if(paper.multi) {
      if(!html) Leaf.fail("无法建立综合笔记，请重试。");
      const note=new Zotero.Item("note");
      note.libraryID=Zotero.Libraries.userLibraryID;
      note.setNote(html);await note.saveTx();return note.id;
    }
    const item=await Zotero.Items.getAsync(paper.id);
    if (!item || item.deleted || item.libraryID!==paper.libraryID ||
        (paper.pdfID && (item.parentID||null)!==paper.parentID)) {
      Leaf.fail("文献或附件位置已变化，请重新打开对应的论文。");
    }
    const parent=paper.parentID && await Zotero.Items.getAsync(paper.parentID);
    if (paper.parentID && (!parent || parent.deleted || !parent.isRegularItem())) Leaf.fail("找不到原文献，请重新选择。");
    if (!Zotero.Libraries.get(paper.libraryID).editable || (parent && !parent.isEditable())) {
      Leaf.fail("当前文库只读。可复制笔记到其他位置。");
    }
    const note=new Zotero.Item("note");
    note.libraryID=paper.libraryID;
    if (parent) note.parentID=parent.id;
    note.setNote(html||Leaf.noteHTML(Leaf.clean(title)||"阅读笔记",body,paper.title,paper.link,refs));
    await note.saveTx();
    return note.id;
  }
  function copy(text) {
    Components.classes["@mozilla.org/widget/clipboardhelper;1"]
      .getService(Components.interfaces.nsIClipboardHelper).copyString(text);
  }
  async function forgetAll(){
    await Vault.clear();
    Services.prefs.deleteBranch("extensions.paperleaf.");
  }
  function stop(){
    GPT.stop();Transport.stop();Vault.reset();cached.clear();
  }
  return {pdfPages,options,setContext,setEffort,selection,uniqueItems,textOf,clearConfig,saveConfig,keyFor,keyState,task,complete,models,selected,paperFor,pageIn,context,saveNote,copy,stop,forgetAll};
})();
