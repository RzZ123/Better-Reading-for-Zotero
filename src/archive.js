// A separate database inside the local Zotero profile. No changes to zotero.sqlite.
// Store the user's exchanges and links, never the request body or extracted PDF text.
const Archive=(()=>{
  let pending=null,tail=Promise.resolve();
  const table="paperleaf-history.sqlite";
  const pageSize=24;
  const pref="extensions.paperleaf.keepHistory";
  const enabled=()=>Services.prefs.getBoolPref(pref,true);
  const setEnabled=on=>Services.prefs.setBoolPref(pref,!!on);
  function digest(value){
    const data=typeof value==="string"?new TextEncoder().encode(value):value;
    const h=Components.classes["@mozilla.org/security/hash;1"].createInstance(Components.interfaces.nsICryptoHash);
    h.init(h.SHA256);h.update(data,data.length);
    return Array.from(h.finish(false),c=>c.charCodeAt(0).toString(16).padStart(2,"0")).join("");
  }
  const docId=doc=>[doc.itemLink,doc.link].filter(Boolean).join("|")||String(doc.id);
  const refs=p=>p?.multi?p.docs:(p?[p]:[]);
  function key(p){return p?digest(JSON.stringify(refs(p).map(docId).sort())):"";}
  const identity=s=>s.topic||key(s.paper);
  function newID(paper){
    const id=Services.uuid.generateUUID().toString();
    return digest(key(paper)+"/topic/"+id);
  }
  function provider(cfg){
    if(!cfg)return "";
    const context=cfg.kind==="chatgpt"?cfg.client:Bridge.keyFor(cfg.api)||"";
    return digest(JSON.stringify([cfg.api,cfg.model,context]));
  }
  function route(s,cfg){
    if(!s.paper||!cfg)return "";
    const set=s.paper.multi?Reading.active(s).map(docId).sort():null;
    return digest(JSON.stringify([identity(s),provider(cfg),s.scope,set,
      s.scope==="selection"&&s.selection?[s.selection.page,s.selection.text]:null]));
  }
  function order(p,list){
    if(!p.multi||!list?.length)return p;
    const map=new Map(p.docs.map(doc=>[docId(doc),doc]));
    const sorted=list.map(d=>map.get(docId(d)));
    if(sorted.length===p.docs.length&&sorted.every(Boolean)&&new Set(sorted).size===p.docs.length)
      p.docs=sorted.map((doc,i)=>({...doc,code:Reading.code(i)}));
    return p;
  }
  const json=(raw,fallback)=>{try{return JSON.parse(raw);}catch{return fallback;}};
  async function connect(){
    const {Sqlite}=ChromeUtils.importESModule("resource://gre/modules/Sqlite.sys.mjs");
    const path=PathUtils.join(PathUtils.profileDir,table);
    const db=await Sqlite.openConnection({path});
    try{
      await IOUtils.setPermissions(path,0o600);
      await db.execute("PRAGMA secure_delete=ON");
      await db.execute("CREATE TABLE IF NOT EXISTS chats (id TEXT PRIMARY KEY, docs TEXT NOT NULL, state TEXT NOT NULL, modified INTEGER NOT NULL, last TEXT NOT NULL)");
      await db.execute("CREATE TABLE IF NOT EXISTS turns (seq INTEGER PRIMARY KEY AUTOINCREMENT, chat TEXT NOT NULL, entry TEXT NOT NULL)");
      await db.execute("CREATE INDEX IF NOT EXISTS turns_by_chat ON turns(chat,seq)");
      await db.execute("CREATE TABLE IF NOT EXISTS pdf_refs (account TEXT NOT NULL, hash TEXT NOT NULL, fileid TEXT NOT NULL, name TEXT NOT NULL, size INTEGER NOT NULL, expires INTEGER NOT NULL, created INTEGER NOT NULL, PRIMARY KEY(account,hash))");
      // Preserve every 1.3 chat ID and turn number. Only add a paper-to-topic index.
      await db.execute("CREATE TABLE IF NOT EXISTS topics (chat TEXT PRIMARY KEY, paper TEXT NOT NULL, title TEXT NOT NULL DEFAULT '')");
      await db.execute("CREATE INDEX IF NOT EXISTS topics_by_paper ON topics(paper)");
      await db.execute("INSERT OR IGNORE INTO topics(chat,paper) SELECT id,id FROM chats");
      return db;
    }catch(e){await db.close();throw e;}
  }
  function run(action){
    const request=tail.then(async()=>{
      if(!pending)pending=connect().catch(error=>{pending=null;throw error;});
      const db=await pending;
      return action(db);
    });
    tail=request.catch(()=>{});return request;
  }
  async function close(){
    await tail;
    const db=pending;pending=null;
    if(db)try{await (await db).close();}catch{}
  }
  function record(doc){
    return {link:doc.link||"",itemLink:doc.itemLink||"",title:doc.title.slice(0,800),code:doc.code||""};
  }
  function entry(t){
    const source=src=>({...record(src),kind:src.kind,pages:Array.from(src.pages||[])});
    return {question:t.question,answer:t.answer,time:t.time,label:t.label,effort:t.effort,model:t.model,
      ...(t.interrupted?{interrupted:true}:{}),
      channel:t.channel,provider:t.provider,coverage:t.coverage?{scanned:t.coverage.scanned,used:t.coverage.used,history:t.coverage.history}:undefined,signature:typeof t.signature==="string"?t.signature:undefined,
      sources:t.sources.map(source),cited:(t.cited||t.sources).map(source),pdfMode:t.pdfMode||false};
  }
  function decode(raw,paper){
    const t=json(raw,null);
    if(!t||typeof t.question!=="string"||typeof t.answer!=="string")return null;
    const map=new Map(refs(paper).map(d=>[docId(d),d]));
    const parse=sources=>Array.isArray(sources)?sources.flatMap(old=>{
      const doc=map.get(docId(old));
      if(!doc)return [];
      const pages=Array.isArray(old.pages)?old.pages.filter(p=>Number.isInteger(p)&&p>0&&p<=1000000):[];
      return [Reading.source({...doc,code:old.code||""},pages,old.kind)];
    }):[];
    return {...t,element:null,sources:parse(t.sources),cited:parse(t.cited)};
  }
  function binding(s) {
    return {scope:s.scope,included:Array.from(s.included),follow:!!s.follow,
      ...(s.turns.at(-1)?.interrupted?{interrupted:true}:{}),
      method:s.method==="api"?"api":s.method==="live"?"live":"local",lastChannel:s.turns.at(-1)?.channel||"",
      provider:s.turns.at(-1)?.provider||"",selection:!!(s.resumeSelection||s.scope==="selection")};
  }
  function remember(s,turn){
    if(!s.paper||!enabled())return Promise.resolve(null);
    const id=identity(s),paper=key(s.paper),docs=JSON.stringify(refs(s.paper).map(record));
    const state=JSON.stringify(binding(s)),data=JSON.stringify(entry(turn));
    const last=turn.question.slice(0,180),modified=turn.time;
    return run(async db=>db.executeTransaction(async conn=>{
      await conn.execute("INSERT OR IGNORE INTO topics(chat,paper,title) VALUES (:id,:paper,:title)",{id,paper,title:s.topicName||""});
      await conn.execute("INSERT OR REPLACE INTO chats(id,docs,state,modified,last) VALUES (:id,:docs,:state,:modified,:last)",{id,docs,state,modified,last});
      await conn.execute("INSERT INTO turns(chat,entry) VALUES(:id,:data)",{id,data});
      const [row]=await conn.execute("SELECT last_insert_rowid() AS seq");
      return row.getResultByName("seq");
    }));
  }
  async function states(db,id,paper,until=Number.MAX_SAFE_INTEGER){
    const rows=await db.execute("SELECT seq,entry FROM turns WHERE chat=:id AND seq<:until ORDER BY seq DESC LIMIT :limit",{id,until,limit:pageSize+1});
    const more=rows.length>pageSize;
    const turns=rows.slice(0,pageSize).reverse().map(row=>{
      const obj=decode(row.getResultByName("entry"),paper);
      if(obj)obj.seq=row.getResultByName("seq");
      return obj;
    }).filter(Boolean);
    return {turns,more};
  }
  async function restore(s,force=false){
    const paper=s.paper;
    if(!paper||(!enabled()&&!force))return false;
    const id=identity(s),scope=key(paper);
    return run(async db=>{
      const [row]=await db.execute("SELECT c.docs,c.state,t.title FROM chats c JOIN topics t ON t.chat=c.id WHERE c.id=:id AND t.paper=:scope",{id,scope});
      if(!row)return false;
      s.topicName=row.getResultByName("title")||"";
      const state=json(row.getResultByName("state"),{});
      order(paper,json(row.getResultByName("docs"),[]));
      const result=await states(db,id,paper);
      if(!result.turns.length)return false;
      Object.assign(s,result);
      // 1.3 kept the provider for the last channel on the chat record.
      for(const t of s.turns)if(!t.provider&&t.channel===state.lastChannel&&state.provider)t.provider=state.provider;
      if(paper.multi){
        s.scope=state.scope==="summaries"?"summaries":"mixed";
        if(Array.isArray(state.included))s.included=new Set(paper.docs.filter(d=>state.included.includes(d.code)).map(d=>d.code));
        s.expanded=false;
      }else if(["paper","page","abstract"].includes(state.scope)){
        if((state.scope==="abstract"&&paper.abstract)||(state.scope!=="abstract"&&paper.pdfID))s.scope=state.scope;
      }
      const cfg=Bridge.options();
      const same=!!cfg&&state.lastChannel===route(s,cfg);
      s.follow=!!(same&&(state.follow||state.scope==="page")&&state.scope!=="selection");
      if(state.method==="api"&&same&&cfg.api==="https://api.openai.com/v1/chat/completions"){
        s.method="api";
      }else if(state.method==="live"||state.method==="api"){
        s.method="local";s.resumePDF=true;s.follow=false;
      }
      if(cfg?.kind==="chatgpt"&&s.method==="local"&&["paper","mixed"].includes(s.scope)&&cfg.autoFollow!==true){
        s.follow=false;
      }
      s.restored=true;
      if(state.selection&&!s.selection&&state.provider===provider(cfg)) {
        s.resumeSelection=true;s.follow=true;s.selectionChannel=state.lastChannel;s.selectionRoute=state.provider;
      }
      return true;
    });
  }
  function earlier(s){
    const first=s.turns.find(t=>t.seq);
    if(!first)return Promise.resolve({turns:[],more:false});
    return run(db=>states(db,identity(s),s.paper,first.seq));
  }
  // The scoped picker also needs to identify the sources of the last answer.
  // Use the already stored turn, without changing the history schema.
  async function recent(paper=""){
    return run(async db=>{
      const extra=paper?
        ",(SELECT entry FROM turns WHERE chat=c.id ORDER BY seq LIMIT 1) AS first_entry,(SELECT entry FROM turns WHERE chat=c.id ORDER BY seq DESC LIMIT 1) AS last_entry":"";
      const query="SELECT c.id,c.docs,c.state,c.modified,c.last,t.paper,t.title,(SELECT COUNT(*) FROM turns WHERE chat=c.id) AS count"+
        extra+" FROM chats c JOIN topics t ON t.chat=c.id"+(paper?" WHERE t.paper=:paper":"")+" ORDER BY c.modified DESC,c.rowid DESC";
      const rows=await db.execute(query,paper?{paper}:null);
      return rows.map(row=>{
        const get=k=>row.getResultByName(k);
        const first=paper?json(get("first_entry"),null):null;
        const last=paper?json(get("last_entry"),null):null;
        return {id:get("id"),paper:get("paper"),title:get("title")||"",docs:json(get("docs"),[]),
          interrupted:!!(last?.interrupted||json(get("state"),{})?.interrupted),
          time:get("modified"),question:get("last"),count:get("count"),
          first:first?.question?.slice(0,180)||"",answer:last?.answer?.slice(0,260)||"",model:last?.model||"",
          used:Array.isArray(last?.sources)?last.sources.filter(Boolean).map(docId):[]};
      }).filter(c=>c.docs.length&&c.count);
    });
  }
  async function rename(id,scope,title){
    return run(db=>db.execute("UPDATE topics SET title=:title WHERE chat=:id AND paper=:scope",{title,id,scope}));
  }
  // A paper's search box searches its questions locally. It never reads another paper's messages.
  async function questions(paper){
    if(!paper)return [];
    return run(async db=>{
      const result=[];
      await db.execute("SELECT e.seq,e.chat,e.entry FROM turns e JOIN topics t ON t.chat=e.chat WHERE t.paper=:paper ORDER BY e.seq DESC",{paper},row=>{
        const t=json(row.getResultByName("entry"),null);
        if(t&&typeof t.question==="string")result.push({id:row.getResultByName("chat"),seq:row.getResultByName("seq"),question:t.question});
      });
      return result;
    });
  }
  // Stream past the visible batch instead of loading or rendering all stored answers.
  function visitEarlier(s,channel,job,visitor){
    const first=s.turns.find(t=>t.seq);
    if(!first||!s.more||!enabled())return Promise.resolve();
    const id=identity(s),until=first.seq;
    return run(async db=>{
      let before=until;
      for(;;){
        job.check();
        const rows=await db.execute("SELECT seq,entry FROM turns WHERE chat=:id AND seq<:before ORDER BY seq DESC LIMIT 32",{id,before});
        for(const row of rows){
          before=row.getResultByName("seq");
          const t=json(row.getResultByName("entry"),null);
          if(t&&!t.interrupted&&t.channel===channel&&typeof t.answer==="string"&&typeof t.question==="string"){
            visitor({...t,seq:before});
          }
        }
        if(rows.length<32)return;
      }
    });
  }
  async function resolve(record){
    const found=[];
    for(const ref of record.docs){
      const matched=(ref.link||ref.itemLink||"").match(/^zotero:\/\/(?:open-pdf|select)\/(library|groups\/(\d+))\/items\/([A-Z0-9]+)$/);
      if(!matched)return null;
      const libraryID=matched[2]?Zotero.Groups.getLibraryIDFromGroupID(Number(matched[2])):Zotero.Libraries.userLibraryID;
      if(!libraryID)return null;
      const item=await Zotero.Items.getByLibraryAndKeyAsync(libraryID,matched[3]);
      if(!item||item.deleted||(!item.isPDFAttachment()&&!item.isRegularItem()))return null;
      found.push(item);
    }
    return found.length===1?found[0]:found;
  }
  function remove(id){
    return run(db=>db.executeTransaction(async conn=>{
      await conn.execute("DELETE FROM turns WHERE chat=:id",{id});
      await conn.execute("DELETE FROM chats WHERE id=:id",{id});
      await conn.execute("DELETE FROM topics WHERE chat=:id",{id});
    }));
  }
  // Only file handles and their content digests are kept. Account is a one-way key fingerprint.
  async function files(account){
    return run(async db=>{
      const rows=await db.execute("SELECT hash,fileid,name,size,expires,created FROM pdf_refs WHERE account=:account ORDER BY created DESC",{account});
      return rows.map(row=>Object.fromEntries(["hash","fileid","name","size","expires","created"].map(k=>[k,row.getResultByName(k)])));
    });
  }
  function keepFile(info) {
    return run(db=>db.execute("INSERT OR REPLACE INTO pdf_refs(account,hash,fileid,name,size,expires,created) VALUES(:account,:hash,:fileid,:name,:size,:expires,:created)",info));
  }
  function forgetFile(account,hash){
    return run(db=>db.execute("DELETE FROM pdf_refs WHERE account=:account AND hash=:hash",{account,hash}));
  }
  return {enabled,setEnabled,digest,docId,key,identity,newID,rename,questions,visitEarlier,route,provider,order,record,entry,decode,remember,restore,earlier,recent,resolve,remove,close,files,keepFile,forgetFile};
})();
