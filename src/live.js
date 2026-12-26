// ChatGPT plan access can retain a Responses context only on this exact socket.
// No socket reconnect, full-file replay, or switch to another billing route.
const LivePDF=(()=>{
  const endpoint="wss://api.openai.com/v1/responses";
  const handshake="https://api.openai.com/v1/responses";
  const sockets=new Map();
  const error=text=>new Leaf.UserError(text);
  const lost="PDF 会话已结束。可切换「全文续问」继续，或重新确认发送 PDF。没有自动重传。";
  function status(key){
    const active=sockets.get(key);
    return active?.ready&&!active.closed&&active.previous?active:null;
  }
  function current(owner,route){
    for(const e of sockets.values())if(e.owner===owner&&e.route===route&&status(e.key))return e;
    return null;
  }
  function dispose(entry,reason){
    if(!entry||entry.closed)return;
    entry.closed=true;entry.ready=false;
    entry.openReject?.(reason||error(lost));entry.openReject=null;
    if(sockets.get(entry.key)===entry)sockets.delete(entry.key);
    entry.remove?.();clearTimeout(entry.expire);
    try{entry.ws?.close(1000,"");}catch{}
    entry.active?.reject(reason||error(lost));
    entry.active=null;
    try{entry.changed?.();}catch{}
  }
  function close(key){dispose(sockets.get(key));}
  function stop(client){for(const e of Array.from(sockets.values()))if(!client||client===e.client)dispose(e);}
  function release(state){for(const e of Array.from(sockets.values()))if(e.owner===state)dispose(e);}
  function event(e,text){
    if(!e.active||e.closed)return;
    const a=e.active;
    try{
      if(text.length>8000000)throw error("ChatGPT 返回的数据过长。");
      const msg=JSON.parse(text);
      if(msg.stream_id&&msg.stream_id!=="paperleaf")return;
      if(msg.type==="response.output_text.delta"&&typeof msg.delta==="string"){
        a.answer+=msg.delta;
        if(a.answer.length>2000000)throw error("回答过长，请缩短问题。");
        a.job.preview?.(a.answer);return;
      }
      if(msg.type==="response.refusal.delta")throw error("模型拒绝回答。请调整问题或材料。");
      if(["error","response.failed","response.incomplete"].includes(msg.type)){
        const info=msg.response?.error||msg.error||msg;
        if(Leaf.hasEffortError(info))Leaf.effortError();
        if(/previous_response|connection_limit|connection_expired/.test(info.code||""))throw error(lost);
        if(/file|image|context_length|limit_exceeded|size/i.test(info.code||"")&&!/usage|rate/.test(info.code))
          throw error("PDF 过大或当前模型不支持文件。请减少文献，或改用「全文续问」。");
        if(msg.status===429||/usage|rate/.test(info.code||""))throw error("ChatGPT 额度或频率受限，请稍后再试。");
        throw error("模型没有完成 PDF 请求。请检查模型权限和文件大小，或改用「全文续问」。");
      }
      if(msg.type!=="response.completed")return;
      const response=msg.response;
      const id=response?.id;
      if(typeof id!=="string"||!id.length||id.length>500||(response.status&&response.status!=="completed"))throw error(lost);
      const whole=(response.output||[]).flatMap(t=>t.content||[]).filter(t=>t.type==="output_text").map(t=>t.text).join("");
      const answer=Leaf.clean(whole||a.answer);
      if(!answer||answer.length>2000000)throw error("ChatGPT 未返回可用文字，请检查模型设置。");
      e.previous=id;e.active=null;
      a.resolve(answer);
    }catch(ex){dispose(e,ex instanceof Leaf.UserError?ex:error("无法解析 PDF 会话的响应。"));}
  }
  function connect(e,token){
    return new Promise((resolve,reject)=>{
      const {classes:Cc,interfaces:Ci}=Components;
      const uri=Services.io.newURI(endpoint);
      const ws=e.ws=Cc["@mozilla.org/network/protocol;1?name=wss"].createInstance(Ci.nsIWebSocketChannel);
      ws.initLoadInfo(null,Services.scriptSecurityManager.getSystemPrincipal(),null,
        Ci.nsILoadInfo.SEC_ALLOW_CROSS_ORIGIN_SEC_CONTEXT_IS_NULL,Ci.nsIContentPolicy.TYPE_WEBSOCKET);
      ws.loadInfo.allowDeprecatedSystemRequests=true;
      const failure=()=>error("ChatGPT 的 PDF 长连接未建立。可切换「全文续问」，或检查网络和账号权限。");
      let applied=false,registered=false;
      const topic="http-on-modify-request";
      // nsIWebSocketChannel has no request-header setter. Bind our auth exclusively
      // to its own native channel ID *and* loadInfo. Never inspect other headers.
      const observer=subject=>{
        try{
          const ch=subject.QueryInterface(Ci.nsIHttpChannel);
          if(!ws.httpChannelId||ws.httpChannelId!==ch.channelId||ch.loadInfo!==ws.loadInfo)return;
          if(e.closed||applied||ch.URI.spec!==handshake||ch.originalURI.spec!==handshake||
             ch.loadInfo.externalContentPolicyType!==Ci.nsIContentPolicy.TYPE_WEBSOCKET||
             !ch.loadInfo.triggeringPrincipal?.isSystemPrincipal){
            ch.cancel(Components.results.NS_BINDING_ABORTED);return;
          }
          ch.loadFlags|=Ci.nsIRequest.LOAD_ANONYMOUS;
          ch.redirectionLimit=0;
          ch.setRequestHeader("Authorization","Bearer "+token,false);
          applied=true;e.remove();
        }catch{reject(failure());}
      };
      e.remove=()=>{
        token="";
        if(registered){registered=false;try{Services.obs.removeObserver(observer,topic);}catch{}}
        clearTimeout(timer);
      };
      const timer=setTimeout(()=>{e.remove();reject(failure());},21000);
      e.openReject=reject;
      Services.obs.addObserver(observer,topic);registered=true;
      try{
        ws.asyncOpen(uri,uri.spec,{},0,{
          onStart(){
            e.remove();
            if(!applied||e.closed||ws.URI.spec!==endpoint){reject(failure());return;}
            e.ready=true;e.openReject=null;
            e.expire=setTimeout(()=>dispose(e),59*60*1000);
            resolve();
          },
          onStop(){if(!e.ready)reject(failure());dispose(e);},
          onMessageAvailable(ctx,text){event(e,text);},
          onBinaryMessageAvailable(){dispose(e,error("无法读取二进制响应。"));},
          onAcknowledge(){},onServerClose(){if(!e.ready)reject(failure());dispose(e);}
        },null);
      }catch{e.remove();reject(failure());}
    });
  }
  function frame(cfg,messages,inputs,previous){
    const standard=GPT.payload(cfg.model,messages,cfg.effort);
    delete standard.stream;
    if(previous){
      standard.previous_response_id=previous;
      standard.input=standard.input.slice(-1);
    }else{
      const last=standard.input.at(-1);
      last.content=[...inputs,{type:"input_text",text:last.content}];
    }
    return {type:"response.create",stream_id:"paperleaf",...standard};
  }
  async function send(owner,cfg,packet,job,inputs,changed){
    const pdf=packet.pdf;
    let e=sockets.get(pdf.key);
    if(pdf.previous){
      if(!e||e.owner!==owner||e.previous!==pdf.previous||!e.ready||e.closed)throw error(lost);
    }else{
      if(e&&!e.closed)throw error("此 PDF 会话已经存在或正在建立。请返回原窗口继续，避免重复发送。");
      if(sockets.size>=10)throw error("打开的 PDF 会话数量较多。请先结束一个会话，或改用全文续问。");
      e={key:pdf.key,route:packet.channel,client:cfg.client,owner,previous:null,ready:false,closed:false,changed};
      sockets.set(pdf.key,e);
    }
    if(e.active||e.busy)throw error("这个 PDF 会话正在回答。");
    e.busy=true;
    const cancel=()=>{const why=error("已停止。");e.openReject?.(why);dispose(e,why);};
    job.controller.signal.addEventListener("abort",cancel,{once:true});
    try{
      return await Transport.run(job,async()=>{
        if(!pdf.previous){
          await GPT.withAccess(cfg.client,job,token=>connect(e,token));
        }
        job.check();if(e.closed||!e.ready)throw error(lost);
        const request=frame(cfg,packet.messages,inputs,e.previous);
        return new Promise((resolve,reject)=>{
          e.active={resolve,reject,job,answer:""};
          e.ws.sendMsg(JSON.stringify(request));
        });
      },240000,"ChatGPT 的 PDF 会话中断。可改用「全文续问」，不会自动重传。");
    }catch(ex){dispose(e);throw ex;}
    finally{e.busy=false;job.controller.signal.removeEventListener("abort",cancel);}
  }
  return {status,current,send,close,stop,release,frame};
})();
