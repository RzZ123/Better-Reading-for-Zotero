// The only credential store used by Paperleaf. Realms deliberately never overlap.
const Vault = (() => {
  const host="chrome://paperleaf";
  const realms={api:"Paperleaf · Chat Completions", translate:"Paperleaf · Translation", gpt:"Paperleaf · ChatGPT"};
  const memory=new Map();
  const id=(domain,user)=>domain+"\n"+user;
  function entries(domain) {
    if (!realms[domain]) Leaf.fail("无效的凭据类型。");
    try {return Services.logins.findLogins(host,null,realms[domain]);}
    catch {Leaf.fail("请解锁 Zotero 登录管理器后重试。");}
  }
  function find(domain,user) {return entries(domain).find(l=>l.username===user);}
  function get(domain,user) {return memory.get(id(domain,user)) ?? find(domain,user)?.password ?? "";}
  function state(domain,user) {
    if (memory.has(id(domain,user))) return "本次运行有效";
    return find(domain,user) ? "已保存，留空不变" : "";
  }
  function remove(domain,user) {
    const old=find(domain,user);
    try {if(old) Services.logins.removeLogin(old);}
    catch {Leaf.fail("无法删除凭据。请解锁 Zotero 登录管理器后重试。");}
    memory.delete(id(domain,user));
  }
  async function put(domain,user,value,remember=true) {
    if (!value || /[\r\n\0]/.test(value)) Leaf.fail("凭据格式无效，请重新填写。");
    if (!remember) {
      remove(domain,user); memory.set(id(domain,user),value); return;
    }
    const old=find(domain,user);
    try {
      const entry=Components.classes["@mozilla.org/login-manager/loginInfo;1"].createInstance(Components.interfaces.nsILoginInfo);
      entry.init(host,null,realms[domain],user,value,"","");
      if(old) Services.logins.modifyLogin(old,entry);
      else await Services.logins.addLoginAsync(entry);
      memory.delete(id(domain,user));
    } catch {Leaf.fail("凭据保存失败，请确认 Zotero 登录管理器已解锁。");}
  }
  function clear() {
    memory.clear();
    for(const domain of Object.keys(realms)) {
      for(const entry of entries(domain)) Services.logins.removeLogin(entry);
    }
  }
  return {get,put,state,remove,clear,reset:()=>memory.clear(),list:domain=>entries(domain).map(l=>l.username)};
})();

// Requests never follow redirects, include browser cookies, or surface remote error bodies.
const Transport = (() => {
  const active=new Set();
  function task() {
    const win=Zotero.getMainWindow()||Services.wm.getMostRecentWindow("zotero:reader");
    const controller=new win.AbortController();
    return {controller,stopped:false,cancel(){this.stopped=true;controller.abort();},
      check(){if(this.stopped) Leaf.fail("已停止。");}};
  }
  async function run(job,call,ms=30000,reason="网络连接失败。请检查服务地址和网络。") {
    job.check();
    let timer, onAbort;
    const pending=new Promise((_,reject)=>{
      onAbort=()=>reject(new Leaf.UserError("已停止。"));
      job.controller.signal.addEventListener("abort",onAbort,{once:true});
      timer=setTimeout(()=>{
        reject(new Leaf.UserError("等待超过 "+Math.round(ms/1000)+" 秒，请缩短输入或稍后重试。"));
        job.controller.abort();
      },ms);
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
  return {task,run,request,json,post,stop};
})();
