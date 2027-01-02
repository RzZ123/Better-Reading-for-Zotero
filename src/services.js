// The only credential store used by Paperleaf. Realms deliberately never overlap.
const Vault = (() => {
  const host="chrome://paperleaf";
  const realms={api:"Paperleaf · Chat Completions",translate:"Paperleaf · Translation",gpt:"Paperleaf · ChatGPT"};
  const memory=new Map();
  const id=(domain,user)=>domain+"\n"+user;
  // Zotero 11 still exposes findLogins(), but calling it throws. Keep an
  // in-memory view for synchronous UI and route checks, populated on first use.
  const asyncOnly=()=>typeof Services.logins.modifyLoginAsync==="function";
  let saved=null,loading=null,writes=Promise.resolve();
  const locked=()=>Leaf.fail("请解锁 Zotero 登录管理器后重试。");
  function realm(domain){
    if(!Object.hasOwn(realms,domain))Leaf.fail("无效的凭据类型。");
    return realms[domain];
  }
  async function ready(){
    if(!asyncOnly()||saved)return;
    if(!loading){
      const pending=Promise.all(Object.keys(realms).map(async domain=>{
        const rows=await Services.logins.searchLoginsAsync({origin:host,httpRealm:realm(domain)});
        return [domain,rows];
      }));
      loading=pending;
      try{
        const values=await pending;
        if(loading===pending)saved=new Map(values);
      }catch{locked();}
      finally{if(loading===pending)loading=null;}
    }else{
      try{await loading;}catch{locked();}
    }
  }
  function entries(domain) {
    const name=realm(domain);
    if(asyncOnly())return saved?.get(domain)??locked();
    try{return Services.logins.findLogins(host,null,name);}
    catch{locked();}
  }
  function find(domain,user){return entries(domain).find(l=>l.username===user);}
  function get(domain,user){return memory.get(id(domain,user))??find(domain,user)?.password??"";}
  function state(domain,user){
    if(memory.has(id(domain,user)))return "本次运行有效";
    return find(domain,user)?"已保存，留空不变":"";
  }
  // Serialize writes across panels. A failed write must not replace a working credential.
  function write(fn){
    const result=writes.then(ready).then(fn);
    writes=result.catch(()=>{});
    return result;
  }
  async function erase(domain,old){
    if(!old)return;
    const rows=saved?.get(domain);
    try{
      if(asyncOnly()){
        await Services.logins.removeLoginAsync(old);
        rows.splice(rows.indexOf(old),1);
      }else Services.logins.removeLogin(old);
    }catch{Leaf.fail("无法删除凭据。请解锁 Zotero 登录管理器后重试。");}
  }
  function remove(domain,user){
    return write(async()=>{
      await erase(domain,find(domain,user));
      memory.delete(id(domain,user));
    });
  }
  async function put(domain,user,value,remember=true){
    if(!value||/[\r\n\0]/.test(value))Leaf.fail("凭据格式无效，请重新填写。");
    return write(async()=>{
      const old=find(domain,user);
      if(!remember){
        await erase(domain,old);
        memory.set(id(domain,user),value);
        return;
      }
      const rows=saved?.get(domain);
      try{
        const entry=Components.classes["@mozilla.org/login-manager/loginInfo;1"].createInstance(Components.interfaces.nsILoginInfo);
        entry.init(host,null,realm(domain),user,value,"","");
        if(old){
          if(asyncOnly()){
            await Services.logins.modifyLoginAsync(old,entry);
            rows[rows.indexOf(old)]=entry;
          }else Services.logins.modifyLogin(old,entry);
        }else{
          const stored=await Services.logins.addLoginAsync(entry);
          rows?.push(stored||entry);
        }
        memory.delete(id(domain,user));
      }catch{Leaf.fail("凭据保存失败，请确认 Zotero 登录管理器已解锁。");}
    });
  }
  function clear(){
    return write(async()=>{
      memory.clear();
      for(const domain of Object.keys(realms)){
        for(const entry of [...entries(domain)])await erase(domain,entry);
      }
    });
  }
  function reset(){memory.clear();saved=null;loading=null;}
  return {ready,get,put,state,remove,clear,reset,list:domain=>entries(domain).map(l=>l.username)};
})();

// Requests never follow redirects, include browser cookies, or surface remote error bodies.
const Transport = (() => {
  const active=new Set();
  // For questions, time only the wait for the first visible answer text.
  // Later pauses are governed by the user (Stop) or the connection itself.
  const answerTimeout=Object.freeze({first:600000});
  function task() {
    const win=Zotero.getMainWindow()||Services.wm.getMostRecentWindow("zotero:reader");
    const controller=new win.AbortController();
    return {controller,stopped:false,cancel(){this.stopped=true;controller.abort();},
      check(){if(this.stopped) Leaf.fail("已停止。");}};
  }
  async function run(job,call,ms=30000,reason="网络连接失败。请检查服务地址和网络。") {
    job.check();
    let timer,onAbort;
    const answering=ms===answerTimeout;
    const pending=new Promise((_,reject)=>{
      onAbort=()=>reject(new Leaf.UserError("已停止。"));
      job.controller.signal.addEventListener("abort",onAbort,{once:true});
      const expire=()=>{
        if(answering)reject(Leaf.problem("timeout","等待 10 分钟仍未收到回答正文。请检查连接或稍后重试。"));
        else reject(new Leaf.UserError("等待超过 "+Math.round(ms/1000)+" 秒，请缩短输入或稍后重试。"));
        job.controller.abort();
      };
      timer=setTimeout(expire,answering?ms.first:ms);
      if(answering)job.onOutput=text=>{
        if(job.controller.signal.aborted||!text.trim())return;
        clearTimeout(timer);
        timer=null;
        delete job.onOutput;
      };
    });
    active.add(job);
    try {
      const result=await Promise.race([pending,call()]);
      job.check();
      return result;
    } catch(e) {
      if(e instanceof Leaf.UserError) throw e;
      job.check(); Leaf.fail(reason);
    } finally {
      clearTimeout(timer);
      if(answering)delete job.onOutput;
      job.controller.signal.removeEventListener("abort",onAbort);
      active.delete(job);
    }
  }
  async function request(job,url,options={},read,ms,reason) {
    return run(job,async()=>{
      const response=await fetch(url,{...options,signal:job.controller.signal,credentials:"omit",redirect:"error",
        cache:"no-store",referrerPolicy:"no-referrer"});
      if(read) return read(response);
      if(!response.ok) Leaf.fail(Leaf.httpError(response.status));
      return json(response);
    },ms,reason);
  }
  async function json(response) {
    const text=await response.text();
    try {return JSON.parse(text);}
    catch {Leaf.fail("服务没有返回可用的 JSON。请检查服务地址及网络。");}
  }
  const post=data=>({method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded;charset=UTF-8",Accept:"application/json"},
    body:new URLSearchParams(data).toString()});
  function stop(){for(const job of active) job.cancel();active.clear();}
  return {task,run,request,json,post,stop,answerTimeout};
})();
