// ChatGPT plan access can retain a Responses context only on this exact socket.
// No socket reconnect, full-file replay, or switch to another billing route.
const LivePDF=(()=>{
  const endpoint="wss://api.openai.com/v1/responses";
  const handshake="https://api.openai.com/v1/responses";
  const sockets=new Map();
  const lost="PDF 会话已结束。可切换「全文续问」继续，或重新确认发送 PDF。没有自动重传。";
  const error=text=>text===lost?Leaf.problem("disconnected",text,"text"):new Leaf.UserError(text);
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
      // This socket only uses the implicit default stream. Ignore named
      // streams, including unrelated completions with a different response ID.
      if(msg.stream_id)return;
      a.answer=GPT.outputText(msg,a.answer,a.job);
      if(msg.type==="response.refusal.delta")throw error("模型拒绝回答。请调整问题或材料。");
      if(["error","response.failed","response.incomplete"].includes(msg.type)){
        const info=msg.response?.error||msg.error||msg;
        const status=Number(msg.status)||0;
        Leaf.checkProblem(msg,status,true,true);
        if(Leaf.hasEffortError(info))Leaf.effortError();
        if([401,402,403].includes(status))throw error("ChatGPT 授权或工作区权限不足，请在设置中检查账号和模型。");
        // Only describe categories we recognize. Never expose arbitrary error
        // bodies (they can contain input data). No silent replay over HTTP.
        const number=Number.isInteger(status)&&status>=400&&status<=599?"（"+status+"）":"";
        const parameter=info.code==="unsupported_parameter"||/unsupported parameter|unknown parameter|unrecognized request argument/i.test(String(info.message||""));
        const why=parameter?"ChatGPT 不接受本次 PDF 长连接的请求参数":"ChatGPT 未完成 PDF 会话请求";
        if(!e.previous&&msg.type==="error"&&!a.answer){
          throw Leaf.problem(parameter?"parameter":"rejected",why+number+"。可预览单次发送完整 PDF，确认后才会重传。","once");
        }
        throw Leaf.problem("rejected",why+number+"。没有自动重传。","text");
      }
      if(msg.type!=="response.completed")return;
      const response=msg.response;
      const id=response?.id;
      if(typeof id!=="string"||!id.length||id.length>500||(response.status&&response.status!=="completed"))throw error(lost);
      const answer=Leaf.clean(a.answer);
      if(!answer||answer.length>2000000)throw error("ChatGPT 未返回可用文字，请检查模型设置。");
      e.previous=id;e.active=null;
      // An idle socket may be released. Never expire one mid-answer.
      e.expire=setTimeout(()=>{if(!e.active&&!e.busy)dispose(e);},59*60*1000);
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
      const failure=()=>Leaf.problem("connection","无法建立 PDF 长连接。本次未传 PDF，可预览单次发送。","once");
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
    // We already dedicate a connection to each conversation. The ChatGPT
    // account endpoint rejects the optional stream_id field, even on turn 1.
    return {type:"response.create",...standard};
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
    clearTimeout(e.expire);e.expire=null;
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
          try{e.ws.sendMsg(JSON.stringify(request));}
          catch{reject(Leaf.problem("connection","长连接未能发送请求。没有自动重传。",pdf.previous?"text":"once"));}
        });
      },Transport.answerTimeout,"ChatGPT 的 PDF 会话中断。可改用「全文续问」，不会自动重传。");
    }catch(ex){dispose(e);throw ex;}
    finally{e.busy=false;job.controller.signal.removeEventListener("abort",cancel);}
  }
  return {status,current,send,close,stop,release,frame};
})();
