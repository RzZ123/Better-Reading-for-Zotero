"use strict";
const {test}=require("node:test");
const assert=require("node:assert/strict");
const {readFileSync}=require("node:fs");
const {join}=require("node:path");
const {createHash,webcrypto}=require("node:crypto");
const sources=["core","services","rich","translate-math","translate","chatgpt","zotero"].map(f=>readFileSync(join(__dirname,"../src/"+f+".js"),"utf8")).join("\n");
function fixture(){
  const prefs=new Map(), store=[], requests=[],sent=[];
  const Services={prefs:{getStringPref:(k,d)=>prefs.get(k)??d,setStringPref:(k,v)=>prefs.set(k,v),
    prefHasUserValue:key=>prefs.has(key),clearUserPref:k=>prefs.delete(k)},
    logins:{findLogins:(h,_,realm)=>store.filter(x=>x.realm===realm&&x.host===h),
      removeLogin:o=>store.splice(store.indexOf(o),1),modifyLogin:(o,n)=>store.splice(store.indexOf(o),1,n),
      addLoginAsync:async x=>{store.push(x);}}};
  const Components={classes:{"@mozilla.org/login-manager/loginInfo;1":{createInstance:()=>({
    init(host,_,realm,username,password){Object.assign(this,{host,realm,username,password});}
  })}},interfaces:{}};
  const Zotero={getMainWindow:()=>({AbortController}),PDFTranslate:{api:{
    getServices:()=>["googleapi","huoshanweb","iciba","bing","cnki"].map(id=>({id})),
    async translate(input,opts){sent.push({input,opts});return {status:"success",service:opts.service,result:"译文"};}
  }}};
  const server={reply:()=>Response.json({})};
  const fetch=async(url,options)=>{requests.push({url,options});return server.reply(url,options);};
  const api=new Function("Services","Components","Zotero","fetch","crypto","module","Typesetter","Markdown",sources+"\nreturn {Leaf,Vault,Transport,Translation,GPT,Bridge};");
  return {...api(Services,Components,Zotero,fetch,webcrypto,undefined,require("../vendor/katex.min"),require("../vendor/markdown-it.min")),Zotero,requests,prefs,server,sent,store};
}
test("新装不隐式选择远端引擎，已有 1.0 模型延续 AI 路由",async()=>{
  const {Translation:T,Bridge:B,prefs}=fixture();
  assert.equal(T.settings().engine,"");
  const cfg={api:"https://example.org/v1",model:"test",limit:8000};
  await B.saveConfig(cfg,"test-key",true,false);
  assert.equal(T.settings().engine,"ai");
  T.remember({engine:"huoshanweb",language:"English",source:"简体中文",key:"skip"});
  assert.equal(T.settings().engine,"huoshanweb");assert.equal(B.options().model,"test");
  assert.doesNotMatch([...prefs.values()].join(""),/test-key|skip/);
});
test("凭据按服务和地址隔离，临时凭据随会话销毁",async()=>{
  const {Vault:V,Bridge:B}=fixture(),api="https://example.org/v1/chat/completions";
  await B.saveConfig({api,model:"demo"},"sample",true,false);
  assert.equal(V.get("translate",api),"");assert.equal(V.get("gpt",api),"");
  assert.equal(B.keyFor("https://example.org/chat/completions"),"");
  await B.saveConfig({api,model:"demo"},"",false,false);
  assert.equal(B.keyFor(api),"sample");V.reset();assert.equal(B.keyFor(api),"");
});
test("插件调用只有选中的引擎和原文，不触发自动故障转发",async()=>{
  const {Translation:T,Transport:N,Zotero,sent,requests}=fixture();
  const pick={engine:"googleapi",source:"auto",language:"简体中文"};
  assert.equal(await T.translate(pick,"example",N.task()),"译文");
  assert.deepEqual(sent,[{input:"example",opts:{pluginID:"paperleaf@yanjian.local",service:"googleapi",langfrom:"auto",langto:"zh-CN"}}]);
  let count=0;
  Zotero.PDFTranslate.api.translate=async()=>{count++;return {status:"fail",result:"untrusted"};};
  await assert.rejects(T.translate(pick,"example",N.task()),/没有返回译文/);
  assert.equal(count,1);assert.equal(requests.length,0);
  delete Zotero.PDFTranslate;
  await assert.rejects(T.translate(pick,"example",N.task()),/Translate for Zotero/);
  assert.equal(requests.length,0);
});
test("长选文保留完整字符，多段按顺序发送",async()=>{
  const {Translation:T,Transport:N,sent}=fixture();
  const s="界".repeat(1199)+"🌱"+"Sample.".repeat(404);
  const chunks=T.split(s,1200);
  assert.equal(chunks.map(c=>c.body).join(""),s);
  assert.ok(chunks.every(c=>c.body.length<=1200&&!/[\uD800-\uDBFF]$/.test(c.body)));
  const result=await T.translate({engine:"googleapi",source:"auto",language:"简体中文"},s,N.task());
  assert.equal(sent.length,chunks.length);assert.equal(result,"译文".repeat(chunks.length));
});
test("停止后不继续发送后续片段，过长输入在本地终止",async()=>{
  const {Translation:T,Transport:N,Zotero}=fixture(),task=N.task();
  const opts={engine:"huoshanweb",source:"auto",language:"简体中文"};
  let calls=0;Zotero.PDFTranslate.api.translate=()=>{calls++;return new Promise(()=>{});};
  const result=T.translate(opts,"word ".repeat(700),task);task.cancel();
  await assert.rejects(result,/停止/);assert.equal(calls,1);
  await assert.rejects(T.translate(opts,"x".repeat(16001),N.task()),/16,000/);
  assert.equal(calls,1);
});
test("Google Cloud 采用请求头密钥，自动检测时省略来源语言",async()=>{
  const {Translation:T,Transport:N,requests,server}=fixture();
  server.reply=()=>Response.json({data:{translations:[{translatedText:"sample"}]}});
  await T.save("googlecloud","","secret-test",true);
  const result=await T.translate({engine:"googlecloud",source:"auto",language:"English"},"样本",N.task());
  const {url,options}=requests[0];
  assert.equal(result,"sample");assert.equal(url,"https://translation.googleapis.com/language/translate/v2");
  assert.equal(options.headers["x-goog-api-key"],"secret-test");
  assert.deepEqual(JSON.parse(options.body),{q:["样本"],format:"text",target:"en"});
  assert.equal(options.redirect,"error");assert.equal(options.credentials,"omit");
});
test("有道 v3 长输入、语种映射和密钥隔离",async()=>{
  const {Translation:T}=fixture();
  const msg="0123456789aa9876543210",s=await T.signed(msg,"en","zh-CN",{app:"sample",key:"private"},"unique",1000);
  assert.equal(s.sign,createHash("sha256").update("sample0123456789229876543210unique1000private").digest("hex"));
  assert.equal(s.to,"zh-CHS");assert.equal(s.signType,"v3");assert.ok(!JSON.stringify(s).includes("private"));
  await T.save("youdaoapi","old-app","fake",true);
  assert.throws(()=>T.secret("youdaoapi","new-app",""),/重新填写密钥/);
});
test("ChatGPT 凭据固定到 OpenAI，普通服务地址不能截取",async()=>{
  const {Leaf:L,GPT,requests,Bridge:B,Transport:N}=fixture();
  const cfg=L.config({kind:"chatgpt",client:"oaiapp_sample",model:"demo",api:"https://example.org"});
  assert.equal(cfg.api,"https://api.openai.com/v1/responses");
  assert.throws(()=>L.config({...cfg,client:"dynamic_agent_client"}),/登录/);
  await assert.rejects(B.complete(cfg,[{role:"user",content:"test"}],N.task(),"api-key"),/登录/);
  assert.equal(requests.length,0);
  assert.deepEqual(GPT.payload("demo",[{role:"system",content:"规则"},{role:"user",content:"问"}]),
    {model:"demo",instructions:"规则",input:[{role:"user",content:"问"}],store:false,stream:true});
});
test("授权回调检查 state、错误、重复参数和 client_id",()=>{
  const {GPT:G}=fixture();
  const f=(s,client)=>G.handle(new URLSearchParams(s),"u",client);
  assert.equal(f("state=wrong&code=x"),null);
  assert.equal(f("state=u&state=u&code=x"),null);
  assert.throws(()=>f("state=u&error=access_denied"),/取消/);
  assert.throws(()=>f("state=u&code=q&code=w&client_id=app"),/回调/);
  assert.throws(()=>f("state=u&code=q&client_id=dynamic_agent_client"),/不完整/);
  assert.throws(()=>f("state=u&code=q&client_id=app","alt"),/不匹配/);
  assert.deepEqual(f("state=u&code=x","app"),{client:"app",code:"x"});
});
test("ChatGPT 按流拼接中文，缺少完成事件或额度不足时不给出伪结果",async()=>{
  const {GPT:G,Transport:N}=fixture();
  const stream="data: "+JSON.stringify({type:"response.output_text.delta",delta:"示例📘"})+"\r\n\r\n";
  const bytes=new TextEncoder().encode(stream+'data: {"type":"response.completed"}\r\n\r\n');
  const response=new Response(new ReadableStream({start(c){for(const b of bytes)c.enqueue(Uint8Array.of(b));c.close();}}));
  assert.equal(await G.stream(response,N.task()),"示例📘");
  await assert.rejects(G.stream(new Response(stream),N.task()),/中断/);
  await assert.rejects(G.stream(new Response('data: {"type":"error","code":"subscription_sharing_usage_limit_exceeded"}\n\n'),N.task()),
    err=>err.usage===true&&err.message.includes("用量"));
});
test("OpenAI API 仅使用填写的密钥获取模型，筛除专用音频等模型",async()=>{
  const {Bridge:B,Transport:N,requests,server}=fixture();
  server.reply=()=>Response.json({data:[{id:"chat-latest"},{id:"whisper-1"},{id:"chat-latest"}]});
  const models=await B.models("https://api.openai.com/v1","fixture",N.task());
  assert.deepEqual(models,[{id:"chat-latest",name:"chat-latest"}]);
  assert.equal(requests[0].url,"https://api.openai.com/v1/models");
  assert.equal(requests[0].options.headers.Authorization,"Bearer fixture");
});
test("普通 API 返回错误不显示远程回显的密钥",async()=>{
  const {Bridge:B,Transport:N,server}=fixture();
  server.reply=()=>Response.json({error:{message:"test-secret"}},{status:401});
  const cfg={api:"https://example.org/v1",model:"synthetic"};
  await assert.rejects(B.complete(cfg,[{role:"user",content:"test"}],N.task(),"test-secret"),
    e=>e.message.includes("401")&&!e.message.includes("test-secret"));
});

test("推理强度优先使用模型声明，空列表关闭，默认值和无效档位不写入参数",()=>{
  const {Leaf:L,GPT}=fixture();
  const config={kind:"chatgpt",model:"model-a",client:"demo-id"};
  const m={supported_reasoning_levels:[{effort:"high"},{effort:"low"},"xhigh",{value:"max"},"invented","low"]};
  assert.deepEqual(L.modelLevels(m),["low","high","xhigh","max"]);
  assert.deepEqual(L.levelsFor({model:"x",supported_reasoning_efforts:[]}),[]);
  assert.deepEqual(L.levelsFor(config),["low","medium","high"]);
  assert.deepEqual(L.levelsFor({...config,model:"gpt-4o"}),[]);
  assert.equal(L.config({...config,levels:[],effort:"high"}).effort,undefined);
  assert.equal(L.config({...config,...m,effort:"medium"}).effort,undefined);
  assert.equal(L.config({...config,...m,effort:"xhigh"}).effort,"xhigh");
  const items=[{role:"system",content:"task"},{role:"user",content:"question"}];
  for(const level of ["low","medium","high","minimal","none","xhigh","max"]){
    const body=GPT.payload(config.model,items,level);
    assert.deepEqual(body.reasoning,{effort:level});
    assert.equal(body.instructions,"task");assert.deepEqual(body.input,[items[1]]);
    assert.equal(body.store,false);assert.equal(body.stream,true);
    assert.ok(!("previous_response_id" in body));
  }
  for(const choice of [undefined,"auto","unsupported"]) assert.ok(!("reasoning" in GPT.payload(config.model,items,choice)));
});
test("Chat Completions 只发送选定的 reasoning_effort，默认和旧配置兼容", async()=>{
  const {Bridge:B,server,requests}=fixture();
  server.reply=()=>Response.json({choices:[{message:{content:"ok"}}]});
  const cfg={api:"https://api.openai.com/v1",model:"test-model",limit:60000};
  await B.saveConfig(cfg,"sample",true,false);
  const send=async()=>{
    assert.equal(await B.complete(B.options(),[{role:"user",content:"hello"}],B.task()),"ok");
    return JSON.parse(requests.at(-1).options.body);
  };
  assert.ok(!("reasoning_effort" in await send()));
  for(const value of ["high","medium","low"]){
    B.setEffort(value);
    const body=await send();
    assert.equal(body.reasoning_effort,value);
    assert.equal(body.store,false);
    assert.ok(!("reasoning" in body));
  }
  B.setEffort("auto");
  assert.ok(!("reasoning_effort" in await send()));
  assert.equal(B.options().limit,60000);
  assert.throws(()=>B.setEffort("unknown"),/档位/);
});
test("接口拒绝指定强度时提示操作，避免在没有确认时重复发送原文",async()=>{
  const {Bridge:B,server,requests}=fixture();
  const config={api:"https://example.org/v1",model:"test",effort:"high"};
  server.reply=()=>Response.json({error:{param:"reasoning_effort",message:"unsupported value"}},{status:400});
  await assert.rejects(B.complete(config,[{role:"user",content:"only once"}],B.task()),/推理强度/);
  assert.equal(requests.length,1);
});
test("模型列表按服务返回的可用档位过滤，自动追问可以关闭并保留",async()=>{
  const {Bridge:B,server}=fixture();
  server.reply=()=>Response.json({data:[{id:"a",supported_reasoning_efforts:["low","high"]},{id:"b",supported_reasoning_levels:[]},{id:"c"}]});
  const api="https://example.org/v1";
  const list=await B.models(api,"",B.task());
  assert.deepEqual(list,[{id:"a",name:"a",levels:["low","high"]},{id:"b",name:"b",levels:[]},{id:"c",name:"c"}]);
  await B.saveConfig({api,model:"a",levels:list[0].levels,autoFollow:false},"",false,false);
  B.setEffort("high");assert.equal(B.options().autoFollow,false);
  assert.throws(()=>B.setEffort("medium"),/档位/);
});
