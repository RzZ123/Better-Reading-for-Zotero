// Sign in with ChatGPT for local open-source applications. OAuth endpoints are fixed.
// An OpenAI API key never enters this flow. No cookies, app sessions or local CLI logins are read.
const GPT=(()=>{
  const issuer="https://auth.openai.com", base=issuer+"/api/accounts", resource="https://api.openai.com/v1";
  const scopeName="chatgpt.tokens.use.direct", initial="dynamic_agent_client";
  const usage="https://chatgpt.com/settings/usage";
  const hostPref="extensions.paperleaf.chatgpt.host";
  const text=new TextEncoder();
  const encode=bytes=>btoa(String.fromCharCode(...bytes)).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");
  const random=()=>encode(crypto.getRandomValues(new Uint8Array(32)));
  const now=()=>Math.floor(Date.now()/1000);
  const validClient=id=>typeof id==="string"&&/^[a-zA-Z0-9._~-]{3,240}$/.test(id)&&id!==initial;
  const allows=r=>!!(r?.access_token&&r?.scopes?.includes(scopeName));
  const refreshes=new Map(), leaving=new Set(), inFlight=new Map();
  let pending=null, shutdown=false;
  function hostID() {
    let id=Services.prefs.getStringPref(hostPref,"");
    if(!/^urn:uuid:[a-f\d-]{36}$/i.test(id)) {
      id="urn:uuid:"+crypto.randomUUID();
      Services.prefs.setStringPref(hostPref,id);
    }
    return id;
  }
  function decode(part) {
    if(!/^[A-Za-z0-9_-]+$/.test(part)) throw Error("format");
    const s=part.replace(/_/g,"/").replace(/-/g,"+");
    return Uint8Array.from(atob(s+"=".repeat((4-s.length%4)%4)),c=>c.charCodeAt(0));
  }
  async function identity(token,client,nonce,job) {
    const invalid="无法验证 ChatGPT 登录身份。请检查系统时间，并重新登录。";
    let header,claims,parts,signature;
    try {
      parts=token.split(".");
      if(parts.length!==3||token.length>65536) throw Error("format");
      const parse=part=>JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(decode(part)));
      header=parse(parts[0]); claims=parse(parts[1]); signature=decode(parts[2]);
      if(header.alg!=="RS256"||typeof header.kid!=="string"||!header.kid||header.crit) throw Error("format");
    }catch{Leaf.fail(invalid);}
    const jwks=await Transport.request(job,issuer+"/.well-known/jwks.json",{});
    try {
      const keys=jwks.keys.filter(k=>k.kid===header.kid&&k.kty==="RSA"&&(!k.use||k.use==="sig")&&(!k.alg||k.alg==="RS256"));
      if(keys.length!==1) throw Error("key");
      const key=await crypto.subtle.importKey("jwk",keys[0],{name:"RSASSA-PKCS1-v1_5",hash:"SHA-256"},false,["verify"]);
      const valid=await crypto.subtle.verify("RSASSA-PKCS1-v1_5",key,signature,text.encode(parts[0]+"."+parts[1]));
      const aud=Array.isArray(claims.aud)?claims.aud:[claims.aud];
      if(!valid || claims.iss!==issuer || !aud.includes(client) ||
        ((aud.length>1||claims.azp!=null)&&claims.azp!==client) ||
        !Number.isFinite(claims.exp)||claims.exp<=now()||!Number.isFinite(claims.iat)||claims.iat>now()+90 ||
        (claims.nbf!=null&&(!Number.isFinite(claims.nbf)||claims.nbf>now()+90)) ||
        (nonce!=null&&claims.nonce!==nonce) || typeof claims.sub!=="string"||!claims.sub) throw Error("claims");
      return {subject:claims.sub,email:typeof claims.email==="string"?Leaf.clean(claims.email).slice(0,240):""};
    } catch {Leaf.fail(invalid);}
  }
  function record(client) {
    if(!validClient(client)) return null;
    const raw=Vault.get("gpt",client);
    if(!raw) return null;
    let r;
    try {r=JSON.parse(raw);}catch{}
    if(!r||r.client!==client||!r.subject||r.issuer!==issuer||r.host!==hostID()) Leaf.fail("这条 ChatGPT 注册与本机不匹配。请添加新账号。");
    return r;
  }
  function accounts() {
    return Vault.list("gpt").map(record).filter(Boolean).map(r=>({client:r.client,
      label:(r.email||"ChatGPT")+" · "+r.client.slice(-6),active:!!r.access_token,ready:allows(r),welcomed:!!r.welcomed}));
  }
  function metadata(r) {
    const {subject,client,host,issuer,email,welcomed}=r;
    return {subject,client,host,issuer,email,welcomed:!!welcomed};
  }
  async function store(r) {
    if(shutdown) Leaf.fail("研笺已关闭。");
    await Vault.put("gpt",r.client,JSON.stringify(r));
  }
  async function welcomed(client) {
    const r=record(client);
    if(r&&allows(r)&&!r.welcomed) await store({...r,welcomed:true});
  }
  function handle(params,state,previous) {
    if(params.getAll("state").length!==1||params.get("state")!==state) return null;
    if(["error","code","client_id","iss"].some(n=>params.getAll(n).length>1)||
       (params.has("iss")&&params.get("iss")!==issuer)) Leaf.fail("无法验证授权回调，请重新登录。");
    if(params.has("error")) Leaf.fail(params.get("error")==="access_denied"?"已取消授权。也可以选择 OpenAI API。":"ChatGPT 未完成授权，请在浏览器中确认账号和权限。");
    const client=params.has("client_id")?params.get("client_id"):previous;
    const code=params.get("code");
    if(!validClient(client)||(previous&&client!==previous)||!code||code.length>8192) Leaf.fail("ChatGPT 授权信息不完整或账号不匹配，请重新登录。");
    return {client,code};
  }
  function browser(job,previous,state,nonce,challenge) {
    job.check();
    return new Promise((resolve,reject)=>{
      let server,timer,done=false;
      const abort=()=>finish(null,new Leaf.UserError("已取消登录。"));
      function finish(result,error) {
        if(done) return;
        done=true; clearTimeout(timer);
        job.controller.signal.removeEventListener("abort",abort);
        try{server?.stop(()=>{});}catch{}
        if(error) reject(error); else resolve(result);
      }
      const respond=(req,res,ok,message)=>{
        res.setStatusLine(req.httpVersion,ok?200:400,ok?"OK":"Bad Request");
        res.setHeader("Cache-Control","no-store",false);
        res.setHeader("Referrer-Policy","no-referrer",false);
        res.setHeader("Content-Security-Policy","default-src 'none'; frame-ancestors 'none'",false);
        res.setHeader("Content-Type","text/plain; charset=utf-8",false);
        const bytes=text.encode(message);
        res.bodyOutputStream.write(String.fromCharCode(...bytes),bytes.length);
      };
      try {
        const {HttpServer}=ChromeUtils.importESModule("chrome://remote/content/server/httpd.sys.mjs");
        server=new HttpServer();
        const bad=(req,res)=>respond(req,res,false,"Invalid request.");
        server.registerPathHandler("/",bad);
        server.registerPathHandler("/trace",bad);
        server.registerPathHandler("/auth/callback",(req,res)=>{
          if(done||req.method!=="GET"||req.host!=="127.0.0.1"||req.port!==server.identity.primaryPort) return bad(req,res);
          let got;
          try {got=handle(new URLSearchParams(req.queryString),state,previous?.client);}
          catch(e) {
            respond(req,res,false,"授权没有完成。请回到 Zotero 查看详情。");
            finish(null,e);return;
          }
          if(!got) return bad(req,res);
          respond(req,res,true,"研笺已收到授权回调。请回到 Zotero 选择模型并保存设置，可以关闭此页。");
          finish({...got,redirect_uri});
        });
        server.start(-1);
        const redirect_uri="http://127.0.0.1:"+server.identity.primaryPort+"/auth/callback";
        const p=new URLSearchParams({client_id:previous?.client||initial,ext_agent_host_id:hostID(),
          response_type:"code",redirect_uri,scope:"openid profile email offline_access resource.invoke "+scopeName,
          resource,state,nonce,code_challenge_method:"S256",code_challenge:challenge});
        if(!previous) p.set("agent_name_hint","Paperleaf");
        else if(previous.access_token&&!allows(previous)) p.set("prompt","consent");
        job.controller.signal.addEventListener("abort",abort,{once:true});
        timer=setTimeout(()=>finish(null,new Leaf.UserError("授权等待超过 10 分钟，请重新登录。")),600000);
        // Avoid putting identity or tokens into browser history or application URL logs.
        Zotero.launchURL(base+"/authorize?"+p.toString());
      }catch{finish(null,new Leaf.UserError("无法启动本机授权回调或浏览器。请重试，或使用 OpenAI API。"));}
    });
  }
  async function exchange(job,payload) {
    return Transport.request(job,base+"/oauth/token",Transport.post({...payload,resource}),async res=>{
      const data=await Transport.json(res);
      if(!res.ok||data?.error) {
        const code=typeof data?.error==="string"?data.error:data?.error?.code;
        const terminal=["invalid_grant","invalid_refresh_token","token_expired","refresh_token_expired","refresh_token_invalidated","refresh_token_reused"].includes(code);
        const error=new Leaf.UserError(terminal?"ChatGPT 授权已失效，请再次登录。":"ChatGPT 授权暂时不可用。请检查网络和账号权限。");
        error.clearSession=terminal;
        throw error;
      }
      if(typeof data.access_token!=="string"||!data.access_token||/[\s\0]/.test(data.access_token)||
         !Number.isFinite(+data.expires_in)||+data.expires_in<=0||String(data.token_type).toLowerCase()!=="bearer")
        Leaf.fail("ChatGPT 没有返回完整的授权信息，请重新登录。");
      return data;
    });
  }
  function tokens(data,prior) {
    return {access_token:data.access_token,refresh_token:data.refresh_token||prior?.refresh_token||"",
      scopes:typeof data.scope==="string"?data.scope.split(/\s+/):(prior?.scopes||[]),expires:now()+Number(data.expires_in)};
  }
  async function login(client,job) {
    if(pending||leaving.has(client)||refreshes.has(client)) Leaf.fail("有一项账号操作正在进行，请稍后再试。");
    pending=job;
    try {
      const previous=client?record(client):null;
      if(client&&!previous) Leaf.fail("已保存的注册不存在，请添加新账号。");
      const state=random(),nonce=random(),verifier=random();
      const challenge=encode(new Uint8Array(await crypto.subtle.digest("SHA-256",text.encode(verifier))));
      const code=await browser(job,previous,state,nonce,challenge);
      if(!previous&&record(code.client)) Leaf.fail("此注册已存在。请从账号列表中选择后登录。");
      const data=await exchange(job,{grant_type:"authorization_code",client_id:code.client,code:code.code,
        redirect_uri:code.redirect_uri,code_verifier:verifier});
      const user=await identity(data.id_token,code.client,nonce,job);
      if(previous&&user.subject!==previous.subject) Leaf.fail("登录的身份不匹配，原账号已保留。请添加新账号。");
      job.check();
      const r={...user,client:code.client,issuer,host:hostID(),welcomed:!!previous?.welcomed,...tokens(data)};
      await store(r);
      return {client:r.client,ready:allows(r),welcome:allows(r)&&!r.welcomed};
    }finally{pending=null;}
  }
  async function refresh(r) {
    if(!r.refresh_token) Leaf.fail("ChatGPT 登录已到期，请在模型设置中重新登录。");
    const job=Transport.task();
    let data;
    try {data=await exchange(job,{grant_type:"refresh_token",client_id:r.client,refresh_token:r.refresh_token});}
    catch(e) {
      if(e.clearSession && record(r.client)?.refresh_token===r.refresh_token) await store(metadata(r));
      throw e;
    }
    if(data.id_token) {
      const user=await identity(data.id_token,r.client,null,job);
      if(user.subject!==r.subject) Leaf.fail("刷新后的账号无法验证，请重新登录。");
    }
    const latest=record(r.client);
    if(latest?.refresh_token!==r.refresh_token) Leaf.fail("账号已更改，请重试。");
    const next={...metadata(latest),...tokens(data,r)};
    await store(next);
    return next;
  }
  async function access(client) {
    if(shutdown||leaving.has(client)) Leaf.fail("此账号正在退出。");
    let r=record(client);
    if(!r?.access_token) Leaf.fail("请先在模型设置中登录 ChatGPT。");
    if(!allows(r)) Leaf.fail("尚未获得使用 ChatGPT 套餐的权限。请在设置中重新授权或选择其他服务。");
    if(r.expires<=now()+90) {
      if(!refreshes.has(client)) refreshes.set(client,refresh(r).finally(()=>refreshes.delete(client)));
      r=await refreshes.get(client);
    }
    if(leaving.has(client)||!allows(r)) Leaf.fail("ChatGPT 授权不可用，请重新登录。");
    return r.access_token;
  }
  async function signOut(client) {
    const r=record(client);
    if(!r) return true;
    if(leaving.has(client)||pending) Leaf.fail("有一项账号操作正在进行，请稍后再试。");
    leaving.add(client);
    if(typeof LivePDF!=="undefined")LivePDF.stop(client);
    try {
      for(const [job,owner] of inFlight) if(owner===client) job.cancel();
      try {await refreshes.get(client);}catch{}
      const current=record(client);
      let ok=!current?.refresh_token;
      for(let i=0;i<2&&!ok&&!shutdown;i++){
        if(i) await new Promise(resolve=>setTimeout(resolve,650));
        try {
          const status=await Transport.request(Transport.task(),base+"/oauth/revoke",
            Transport.post({token:current.refresh_token,token_type_hint:"refresh_token",client_id:client}),res=>res.status,7000);
          ok=status===200;
          if(status<500) break;
        } catch{}
      }
      await store(metadata(current||r));
      return ok;
    }finally {leaving.delete(client);}
  }
  function failure(status,code) {
    const reason={
      400:"所选模型或请求参数不受支持，请更换模型并核对材料长度。",
      401:"请检查 ChatGPT 登录状态和授权，必要时重新登录。",
      403:"当前账号、工作区或所在地区不允许此操作。可改选其他服务。",
      404:"找不到该模型，请刷新模型列表。",
      429:"ChatGPT 用量或请求频率已达限制，请查看用量或稍后重试。",
      503:"ChatGPT 套餐调用暂时不可用，请稍后重试。"
    };
    const msg=code==="subscription_sharing_user_not_eligible"?"此账号或工作区暂不支持在研笺中使用 ChatGPT 套餐。":
      code==="subscription_sharing_usage_limit_exceeded"?reason[429]:reason[status]||"ChatGPT 暂时无法完成操作，请稍后再试。";
    const error=new Leaf.UserError((status?"HTTP "+status+" · ":"")+msg);
    error.usage=status===429||code==="subscription_sharing_usage_limit_exceeded";
    throw error;
  }
  async function withAccess(client,job,callback) {
    inFlight.set(job,client);
    try{const token=await access(client);job.check();return await callback(token);}
    finally{inFlight.delete(job);}
  }
  async function api(client,job,path,body,read) {
    if(!["models","responses"].includes(path)) Leaf.fail("不支持的 ChatGPT 接口。");
    inFlight.set(job,client);
    try {
      const token=await access(client);
      job.check();
      const opts={headers:{Authorization:"Bearer "+token,Accept:body?"text/event-stream":"application/json"}};
      if(body) Object.assign(opts,{method:"POST",body:JSON.stringify(body),headers:{...opts.headers,"Content-Type":"application/json"}});
      return await Transport.request(job,resource+"/"+path,opts,async res=>{
        if(!res.ok) {
          let data;
          try{data=await Transport.json(res);}catch{}
          if(body)Leaf.checkProblem(data,res.status,Array.isArray(body.input?.at(-1)?.content),true);
          if(body?.reasoning&&[400,422].includes(res.status)&&Leaf.hasEffortError(data)) Leaf.effortError();
          if(Array.isArray(body?.input?.at(-1)?.content)&&[400,422].includes(res.status))
            throw Leaf.problem("rejected","ChatGPT 拒绝了这次 PDF 请求。请核对模型和文件，或改用文字。没有自动重传。","text");
          failure(res.status,data?.error?.code);
        }
        return read(res);
      },!body?25000:job.type==="chat"?Transport.answerTimeout:180000,"无法连接 ChatGPT。请检查网络，或在设置中选择其他服务。");
    } finally {inFlight.delete(job);}
  }
  async function models(client,job) {
    const response=await api(client,job,"models",null,Transport.json);
    const found=[],seen=new Set();
    const all=Array.isArray(response.models)?response.models:[];
    for(const m of all) {
      if(m?.visibility!=="list"||typeof m.slug!=="string"||!m.slug.trim()||seen.has(m.slug)) continue;
      seen.add(m.slug);
      const entry={id:m.slug,name:Leaf.clean(m.display_name)||m.slug};
      const levels=Leaf.modelLevels(m);
      if(levels!==null) entry.levels=levels;
      found.push(entry);
    }
    if(!found.length) Leaf.fail("该账号没有返回可选模型。请检查套餐权限或选择 OpenAI API。");
    return found;
  }
  function payload(model,messages,effort) {
    const instructions=messages.filter(m=>m.role==="system").map(m=>m.content).join("\n");
    const input=messages.filter(m=>["user","assistant"].includes(m.role)).map(({role,content})=>({role,content}));
    return {model,input,...(Leaf.efforts.includes(effort)?{reasoning:{effort}}:{}),...(instructions?{instructions}:{}),store:false,stream:true};
  }
  // SSE and PDF WebSockets use the same output events. Never expose private
  // reasoning, control events, request fields, or error payloads as an answer.
  function outputText(ev,answer,job){
    let next=answer;
    if(ev.type==="response.output_text.delta"&&typeof ev.delta==="string"){
      next+=ev.delta;
    }else if(ev.type==="response.output_text.done"&&typeof ev.text==="string"){
      if(ev.text.startsWith(answer))next=ev.text;
    }else if(["response.completed","response.incomplete","response.failed"].includes(ev.type)&&Array.isArray(ev.response?.output)){
      const whole=ev.response.output.filter(t=>!t?.type||t.type==="message")
        .flatMap(t=>Array.isArray(t?.content)?t.content:[])
        .filter(c=>c?.type==="output_text"&&typeof c.text==="string").map(c=>c.text).join("");
      if(whole&&(ev.type==="response.completed"||whole.startsWith(answer)))next=whole;
    }
    if(next.length>2000000) Leaf.fail("输出过长，请缩短问题。");
    if(next!==answer&&!job.controller?.signal.aborted){
      job.onOutput?.(next);
      job.preview?.(next);
    }
    return next;
  }
  async function stream(res,job,file=false) {
    let buffer="",answer="",done=false,lines=[];
    function event() {
      if(!lines.length) return;
      const data=lines.join("\n");lines=[];
      if(!data||data==="[DONE]") return;
      let ev;
      try {ev=JSON.parse(data);}catch{Leaf.fail("ChatGPT 返回了无法读取的数据。");}
      answer=outputText(ev,answer,job);
      if(ev.type==="response.refusal.delta") Leaf.fail("模型拒绝回答。请调整问题。");
      if(["error","response.failed","response.incomplete"].includes(ev.type))
        Leaf.checkProblem(ev,Number(ev.status)||0,file,true);
      if((ev.type==="response.failed"||ev.type==="error")&&Leaf.hasEffortError(ev.response?.error||ev.error||ev)) Leaf.effortError();
      if(file&&(ev.type==="response.failed"||ev.type==="error")&&![401,402,403,404].includes(Number(ev.status)))
        throw Leaf.problem("rejected","服务未完成这次 PDF 请求。可换用支持文件的模型，或改用文字。没有自动重传。","text");
      if(ev.type==="response.failed"||ev.type==="error") failure(Number(ev.status)||null,ev.response?.error?.code||ev.code||ev.error?.code);
      if(ev.type==="response.incomplete") Leaf.fail("ChatGPT 未完成这次回答。");
      if(ev.type==="response.completed") {
        if(ev.response?.status&&ev.response.status!=="completed") Leaf.fail("ChatGPT 回答未完成。");
        done=true;
      }
    }
    function consume(chunk) {
      buffer+=chunk;
      const rows=buffer.split("\n");buffer=rows.pop();
      if(buffer.length>8000000) Leaf.fail("ChatGPT 返回的数据过长。");
      for(let row of rows) {
        if(done) break;
        if(row.endsWith("\r")) row=row.slice(0,-1);
        if(!row) event();
        else if(row.startsWith("data:")) lines.push(row.slice(5).replace(/^ /,""));
      }
    }
    if(res.body?.getReader) {
      const reader=res.body.getReader(), decoder=new TextDecoder();
      try {
        while(!done) {
          job.check();
          const chunk=await reader.read();
          if(chunk.done) break;
          consume(decoder.decode(chunk.value,{stream:true}));
        }
        consume(decoder.decode()+"\n\n");
      } finally {
        // A server or proxy can leave the transport open after the terminal
        // event. Stream teardown must not hold a completed answer hostage.
        try{reader.cancel()?.catch?.(()=>{});}catch{}
      }
    } else consume(await res.text()+"\n\n");
    job.check();
    if(!done) Leaf.fail(answer.trim()?"ChatGPT 连接中断，回答未完成。":"ChatGPT 连接中断，未收到回答。请重试。");
    if(!answer.trim()) Leaf.fail("ChatGPT 没有返回文字，请检查模型设置。");
    return Leaf.clean(answer);
  }
  async function complete(cfg,messages,job) {
    const file=Array.isArray(messages.at(-1)?.content);
    return api(cfg.client,job,"responses",payload(cfg.model,messages,cfg.effort),res=>stream(res,job,file));
  }
  function stop() {
    shutdown=true;pending?.cancel();
    for(const job of inFlight.keys()) job.cancel();
  }
  return {withAccess,usage,accounts,login,welcomed,models,signOut,complete,stop,handle,payload,stream,outputText};
})();
