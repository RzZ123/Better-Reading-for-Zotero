// Settings and engine controls are local to the window. Login items are shared across windows.
function addChoice(node,value,name) {
  const option=el(node.ownerDocument,"option",null,name);
  option.value=value;node.append(option);return option;
}
Object.assign(LeafPanel.prototype,{
  bindServices(){
    const {$}=this;
    const on=(id,fn,event="click")=>$(id).addEventListener(event,e=>this.safely(()=>fn(e)));
    addChoice($("from"),"auto","自动识别");
    for(const name of Object.keys(Translation.codes)){
      addChoice($("from"),name,name);addChoice($("language"),name,name);
    }
    on("engine",()=>{
      this.translationConfig(false);this.notice("");
      this.s.engine=$("engine").value;
      Translation.remember(this.s);refreshWindows(this,true);
      this.routeInfo();this.drawTranslation();
      if(Translation.engines[this.s.engine]?.via==="api"&&!Vault.state("translate",this.s.engine)) this.translationConfig(true);
    },"change");
    for(const [id,key] of [["language","language"],["from","source"]]) on(id,()=>{
      const s=this.s;
      s[key]=$(id).value;
      s.translated="";Translation.remember(s);refreshWindows(this,true);
      this.notice("");this.routeInfo();this.drawTranslation();
    },"change");
    on("swap",()=>{
      const s=this.s;
      const source=s.source==="auto"?Object.keys(Translation.codes).find(k=>Translation.codes[k]===Translation.guess(s.original)):s.source;
      if(s.source==="auto"&&(!s.original||source===s.language)) Leaf.fail("请先明确选择原文语言，再交换语言。");
      [s.source,s.language]=[s.language,source];
      if(s.translated){s.original=s.translated;s.originPage=null;}
      s.translated="";Translation.remember(s);refreshWindows(this,true);this.syncEngine();this.drawTranslation();this.notice("");
    });
    on("engine-settings",()=>this.s.engine==="ai"?this.configure(true):this.translationConfig($("translate-config").hidden));
    on("translation-model",()=>this.configure(true));
    on("cancel-engine",()=>this.translationConfig(false));
    on("test-engine",()=>this.testTranslation());
    on("save-engine",()=>this.saveTranslation());
    on("delete-key",async()=>{
      const id=this.s.engine;
      if(!this.win.confirm("删除研笺保存的"+Translation.engines[id].name+"密钥？")) return;
      await Vault.remove("translate",id);
      if(!this.closed&&this.s.engine===id){this.translationConfig(true);this.notice("密钥已删除。");}
    });
    on("api-help",()=>Zotero.launchURL(this.s.engine==="youdaoapi"?"https://ai.youdao.com/DOCSIRMA/html/trans/api/wbfy/index.html":"https://docs.cloud.google.com/translate/docs/reference/rest/v2/translate"));
    on("preset",()=>this.changeService($("preset").value),"change");
    on("switch-api",()=>this.changeService("openai"));
    on("create-openai",()=>Zotero.launchURL("https://platform.openai.com/api-keys"));
    on("api",()=>{
      this.stopSettings();
      $("preset").value="custom";this.serviceArea("custom");this.editAPI();
    },"input");
    on("forget",()=>{if($("forget").checked) $("key").value="";this.resetChoices();},"change");
    on("key",()=>{$("forget").checked=false;this.resetChoices();},"input");
    on("fetch-models",()=>this.loadModels(false));
    on("api-choices",()=>{
      const model=$("api-choices").value;
      $("model-name").hidden=!!model;
      if(model) $("model-name").value=model;
      else $("model-name").focus();
    },"change");
    on("api-choices",()=>this.syncEffortForm(),"change");
    on("gpt-model",()=>this.syncEffortForm(),"change");
    on("model-name",()=>this.syncEffortForm(),"input");
    on("account",()=>this.selectAccount($("account").value,true),"change");
    on("sign-in",()=>this.startLogin());on("reauthorize",()=>this.startLogin());
    on("login-cancel",()=>{this.connecting?.cancel();this.notice("已取消登录。");});
    on("refresh-gpt",()=>this.loadModels(true));
    on("sign-out",()=>this.signOut());
    for(const id of ["manage","manage-chat","notice-usage","welcome-usage"]) on(id,()=>Zotero.launchURL(GPT.usage));
    on("welcome-ok",async()=>{
      this.welcome(false);
      await GPT.welcomed($("account").value);
      $("gpt-model").focus();
    });
    on("test",()=>this.test());on("save",()=>this.saveConfig());
  },
  syncEngine() {
    const {$,s}=this;
    $("engine").replaceChildren();
    addChoice($("engine"),"","选择翻译引擎…").disabled=true;
    for(const [via,heading] of [["model","当前问答模型"],["plugin","Translate for Zotero"],["api","独立接口 · 需密钥"]]) {
      const group=el(this.doc,"optgroup");group.label=heading;
      for(const [id,engine] of Object.entries(Translation.engines)) if(engine.via===via) {
        addChoice(group,id,engine.name+(!Translation.available(id)?" · 未启用":""));
      }
      $("engine").append(group);
    }
    $("engine").value=s.engine;$("from").value=s.source;$("language").value=s.language;
    this.routeInfo();
  },
  routeInfo() {
    const {$,s}=this;
    if(!s) return;
    const cfg=Bridge.options(),id=s.engine,engine=Translation.engines[id];
    const model=id==="ai",keyed=engine?.via==="api";
    $("engine-settings").hidden=!model&&!keyed;
    $("translation-model").hidden=!model;
    $("translation-model").textContent=cfg?(cfg.kind==="chatgpt"?"ChatGPT 套餐 · ":"")+cfg.model:"设置 AI 模型";
    $("translation-model").title=$("translation-model").textContent;
    $("translate-hint").textContent=model?"":(Zotero.isMac?"⌘":"Ctrl")+" + Enter 翻译";
    $("swap").title=s.translated?"用译文作为原文，交换语言":"交换语言";
    let help;
    if(!id) help=Translation.available("googleapi")?"Google、火山等可直接使用。请选择一个引擎。":"请选择 AI 或独立翻译接口。";
    else if(model) help=cfg?"使用问答模型，仅发送原文和翻译指令。":"点击齿轮连接 ChatGPT 或其他模型。";
    else if(keyed) {
      let credential="";
      try{credential=Vault.state("translate",id);}catch{}
      help=!$("translate-config").hidden?"仅此引擎使用以下凭据，问答模型保持不变。":credential?"独立接口 · "+(credential.startsWith("已")?"密钥已保存":"本次运行有效")+"。仅发送原文，可能计费。":"请点齿轮填写"+engine.name+"凭据。";
    }else if(!Translation.available(id)) help="需要启用 Translate for Zotero，并确认此通道可用。";
    else if(id==="cnki") help="通过 Translate for Zotero 发送原文。仅支持中英互译。";
    else if(id==="bing"&&s.source==="auto") help="通过 Translate for Zotero 翻译。默认识别中英日韩，其他语种请手选。";
    else help="通过 Translate for Zotero 发送原文，无需 AI 密钥。";
    $("route").textContent=help;
  },
  translationConfig(show) {
    const {$,s}=this;
    this.engineJob?.cancel();
    $("translate-key").value="";$("app-id").value="";
    $("translate-config").hidden=!show;
    if(!s) return;
    this.routeInfo();this.updateControls();
    if(!show) return;
    this.notice("");
    const id=s.engine,yd=id==="youdaoapi";
    $("translate-title").textContent=Translation.engines[id].name;
    $("application-row").hidden=!yd;
    if(yd) $("app-id").value=Translation.appName(id);
    $("translate-key-name").textContent=yd?"应用密钥":"API 密钥";
    const state=Vault.state("translate",id);
    $("translate-key").placeholder=state||"粘贴此服务的密钥";
    $("keep-key").checked=state!=="本次运行有效";
    $("delete-key").hidden=!state;
    (yd&&!$("app-id").value?$("app-id"):$("translate-key")).focus();
  },
  async saveTranslation(){
    const {$,s}=this;
    if(this.engineJob) return;
    $("save-engine").disabled=true;
    try {
      await Translation.save(s.engine,$("app-id").value.trim(),$("translate-key").value.trim(),$("keep-key").checked);
      if(this.s===s&&!this.closed){
        this.translationConfig(false);
        this.notice("已保存。点击「翻译」即可使用。");
      }
    }finally{$("save-engine").disabled=false;}
  },
  async testTranslation(){
    const {$,s}=this;
    if(this.engineJob){this.engineJob.cancel();return;}
    const selected={engine:s.engine,source:"English",language:"简体中文"};
    const credential=Translation.secret(s.engine,$("app-id").value.trim(),$("translate-key").value.trim());
    const job=this.engineJob=Bridge.task();
    $("save-engine").disabled=$("delete-key").disabled=true;$("test-engine").textContent="停止测试";this.notice("");
    try{
      const answer=await Translation.translate(selected,"The sky is blue.",job,null,credential);
      if(!job.stopped) this.notice("连接成功 · "+answer.slice(0,90));
    }catch(e){if(!job.stopped) throw e;}
    finally{
      this.engineJob=null;
      $("save-engine").disabled=$("delete-key").disabled=false;$("test-engine").textContent="测试翻译";
    }
  },
  stopSettings(){
    for(const key of ["testing","connecting","loading"]) {
      this[key]?.cancel();this[key]=null;
    }
    this.welcome(false);
    this.settingsControls();
  },
  welcome(show){
    const {$}=this;
    $("welcome").hidden=!show;
    $("config").inert=show;
    this.root.querySelector("header").inert=show;
    if(show) $("welcome-ok").focus();
  },
  settingsControls(){
    const {$}=this;
    const direct=$("preset").value==="chatgpt";
    const busy=!!(this.connecting||this.testing||this.loading||this.busySaving||this.loggingOut);
    const noModel=direct&&!$("gpt-model").value;
    $("test").disabled=(!this.testing&&busy)||noModel;
    $("save").disabled=busy||!this.contextOnly&&noModel;
    label($("test"),this.testing?"stop":"pulse",this.testing?"停止测试":"测试连接");
    for(const id of ["api","account","api-choices","key","remember","forget","model-name","gpt-model","limit","history-depth","sign-in","reauthorize","sign-out","switch-api"]) $(id).disabled=busy;
    $("effort").disabled=busy||$("effort").options.length<=1;
    $("auto-follow").disabled=busy;
    $("preset").disabled=!!(this.connecting||this.busySaving||this.loggingOut);
    $("login-cancel").hidden=!this.connecting;
    $("login-status").textContent=this.connecting?"请在系统浏览器中授权，完成后回到研笺。":this.loggingOut?"正在退出…":this.loading&&direct?"正在获取此账号的模型…":"";
    for(const [id,text] of [["fetch-models","获取模型列表"],["refresh-gpt","刷新列表"]]){
      $(id).disabled=busy&&!this.loading;label($(id),this.loading?"stop":"sync",this.loading?"停止获取":text);
    }
  },
  bindContext(){
    const {$}=this;
    const presets=[["context-small","8000","2"],["context-default","24000","auto"],["context-long","120000","12"]];
    const sync=()=>{
      for(const [id,n,d] of presets)$(id).setAttribute("aria-pressed",String($("limit").value===n&&$("history-depth").value===d));
    };
    for(const [id,n,d] of presets)$(id).onclick=()=>{$("limit").value=n;$("history-depth").value=d;sync();};
    for(const id of ["limit","history-depth"])$(id).onchange=sync;
    this.syncContext=sync;
  },
  configure(show,contextOnly=false){
    const {$}=this;
    this.closeArchive();this.closePreview();this.notice("");this.stopSettings();this.translationConfig(false);
    this.contextOnly=!!(show&&contextOnly&&Bridge.options());
    $("config").classList.toggle("context-only",this.contextOnly);
    $("config-heading").textContent=this.contextOnly?"上下文设置":"模型设置";
    this.setup=show;$("settings").setAttribute("aria-pressed",String(show));
    $("reading").hidden=show;$("config").hidden=!show;
    $("key").value="";
    if(!show){this.updateModel();this.afterCover();return;}
    const cfg=Bridge.options();
    const url=cfg?.api.replace(/\/chat\/completions$/,"")||"";
    const service=!cfg||cfg.kind==="chatgpt"?"chatgpt":Object.keys(providers).find(k=>providers[k][0]===url)||"custom";
    $("limit").value=String(cfg?.limit||24000);
    $("history-depth").value=String(cfg?.depth||"auto");
    $("auto-follow").checked=cfg?.autoFollow===true;this.editModelID=null;
    $("config").querySelector(".scroll").scrollTop=0;
    if(this.contextOnly){
      this.syncContext();this.settingsControls();$("limit").focus();return;
    }
    this.changeService(service,cfg);
    $("preset").focus();
  },
  serviceArea(service){
    const {$}=this,direct=service==="chatgpt",openai=service==="openai";
    $("gpt-area").hidden=!direct;$("api-area").hidden=direct;
    $("create-openai").hidden=!openai;
    $("address-row").hidden=openai;
    $("billing").textContent=openai?"OpenAI API 单独计费，不使用 ChatGPT 套餐。密钥仅用于 api.openai.com。":"密钥按接口地址保存在 Zotero 登录管理器。";
    $("api-tip").textContent=openai?"默认使用 chat-latest。也可选择账号可用的对话模型，或手动填写 ID。":"如果服务不提供列表，直接填写模型 ID 即可。";
  },
  changeService(service,cfg){
    const {$}=this;
    this.stopSettings();this.notice("");
    $("preset").value=service;
    this.serviceArea(service);
    const direct=service==="chatgpt";
    const prior=cfg||Bridge.options();
    const [base,model]=providers[service];
    const restore=prior&&prior.kind!=="chatgpt"&&(cfg||prior.api.replace(/\/chat\/completions$/,"")===base);
    $("api").value=restore?prior.api.replace(/\/chat\/completions$/,""):base;
    $("model-name").value=restore?prior.model:model;
    $("model-name").placeholder=service==="ollama"?"填写 ollama list 中的模型名":"填写服务商提供的模型 ID";
    this.editAPI();
    if(direct) this.selectAccount(prior?.client,true);
    this.syncEffortForm();
    this.settingsControls();
  },
  resetChoices(){
    const {$}=this, isOpen=$("preset").value==="openai";
    const current=$("model-name").value;
    this.drawChoices(isOpen?[{id:"chat-latest",name:"ChatGPT · chat-latest"}]:[],current);
  },
  drawChoices(models,current) {
    const {$}=this,select=$("api-choices");
    this.apiModels=models;select.replaceChildren();
    for(const m of models) addChoice(select,m.id,m.name);
    addChoice(select,"","手动填写模型 ID");
    select.hidden=!models.length;
    select.value=models.some(m=>m.id===current)?current:"";
    $("model-name").hidden=!!select.value;this.syncEffortForm();
  },
  editAPI(){
    const {$}=this;
    $("key").value="";$("forget").checked=false;
    let state="";
    try{state=Bridge.keyState(Leaf.endpoint($("api").value));}catch{}
    $("forget-label").hidden=!state;
    $("remember").checked=state!=="本次运行有效";
    $("key").placeholder=state||($("preset").value==="openai"?"粘贴 OpenAI API 密钥":"无需鉴权的服务可留空");
    this.resetChoices();
  },
  selectAccount(client,load) {
    const {$}=this;
    this.loading?.cancel();this.loading=null;
    this.gptModels=[];$("account").replaceChildren();$("gpt-model").replaceChildren();
    const list=GPT.accounts();
    const active=Bridge.options()?.client;
    for(const acc of list) addChoice($("account"),acc.client,(active===acc.client?"当前 · ":"")+acc.label);
    addChoice($("account"),"","＋ 添加其他账号或工作区");
    const current=list.find(a=>a.client===client)||(client===undefined?list[0]:null);
    $("account-field").hidden=!list.length;
    $("account").value=current?.client||"";
    $("sign-out").hidden=!current?.active;
    $("account-state").textContent=!current?"新账号":current.ready?"已授权":current.active?"请重新授权套餐使用权限":"已退出";
    $("login-block").hidden=!!current?.ready;
    $("gpt-choices").hidden=!current?.ready;
    this.settingsControls();
    this.syncEffortForm();
    if(load&&current?.ready) this.safely(()=>this.loadModels(true));
  },
  typedKey(){
    const {$}=this;
    return $("key").value.trim()||($("forget").checked?"":undefined);
  },
  async loadModels(direct) {
    const {$}=this;
    if(this.loading){this.loading.cancel();return;}
    if(this.testing||this.connecting) return;
    const job=this.loading=Bridge.task();
    this.settingsControls();this.notice("");
    const client=$("account").value;
    try {
      if(direct) {
        const models=await GPT.models(client,job);
        job.check();
        if(!this.setup||this.closed||client!==$("account").value) return;
        const saved=Bridge.options();
        const preferred=$("gpt-model").value||(saved?.client===client?saved.model:"");
        this.gptModels=models;$("gpt-model").replaceChildren();
        for(const m of models) addChoice($("gpt-model"),m.id,m.name);
        if(models.some(m=>m.id===preferred)) $("gpt-model").value=preferred;
        else if(preferred) this.notice("原模型不在列表中，请重新选择并保存。");
        this.syncEffortForm();
      }else{
        const models=await Bridge.models($("api").value.trim(),this.typedKey(),job);
        job.check();
        const value=$("model-name").value.trim();
        const picked=models.some(m=>m.id===value)?value:models[0].id;
        $("model-name").value=picked;
        this.drawChoices(models,picked);
        this.notice("已获取 "+models.length+" 个模型，请选择支持文本对话的模型。");
      }
    } catch(e) {if(!job.stopped) throw e;}
    finally {if(this.loading===job){this.loading=null;if(!this.closed)this.settingsControls();}}
  },
  async startLogin(){
    const {$}=this;
    if(this.connecting||this.loading) return;
    const job=this.connecting=Bridge.task();
    this.notice("");this.settingsControls();
    let result;
    try{
      result=await GPT.login($("account").value,job);
      job.check();
    }catch(e){if(!job.stopped) throw e;return;}
    finally {if(this.connecting===job){this.connecting=null;if(!this.closed)this.settingsControls();}}
    if(this.closed||!this.setup) return;
    this.selectAccount(result.client,false);
    if(!result.ready) {this.notice("账号已登录，但没有授权使用 ChatGPT 套餐。可再次授权或选择 OpenAI API。",true);return;}
    if(result.welcome) this.welcome(true);
    await this.loadModels(true);
  },
  async signOut() {
    const {$}=this,client=$("account").value;
    if(!client||this.loggingOut) return;
    if(!this.win.confirm("退出此 ChatGPT 账号并撤销研笺的当前授权？本机会保留账号名称，方便再次登录。")) return;
    this.loggingOut=true;this.settingsControls();this.notice("");
    try{
      const done=await GPT.signOut(client);
      if(Bridge.options()?.client===client) Bridge.clearConfig();
      refreshWindows(this);
      if(!this.closed){
        this.selectAccount(client,false);
        this.updateModel();
        this.notice(done?"已退出此账号。":"本机已退出，远端撤销未确认。请在 ChatGPT 设置中检查并断开研笺。",!done);
      }
    }finally{this.loggingOut=false;if(!this.closed)this.settingsControls();}
  },
  syncEffortForm(){
    const {$}=this;
    const direct=$("preset").value==="chatgpt";
    const model=direct?$("gpt-model").value:$("model-name").value.trim();
    const models=direct?this.gptModels:this.apiModels;
    const info=models?.find(m=>m.id===model);
    const saved=Bridge.options();
    let endpoint="";
    if(!direct) try{endpoint=Leaf.endpoint($("api").value);}catch{}
    const same=saved&&saved.model===model&&(direct?saved.client===$("account").value:saved.api===endpoint);
    const previous=JSON.stringify([direct?$("account").value:endpoint,model]);
    const preferred=this.editModelID===previous?$("effort").value:same?saved.effort:"auto";
    this.editModelID=previous;
    const levels=info?.levels??(same?saved.levels:null);
    this.effortMetadata=levels;
    const available=Leaf.levelsFor({kind:direct?"chatgpt":"",api:endpoint,model,levels});
    this.fillEffort($("effort"),available,preferred);
    $("effort-field").hidden=direct&&!model;
    $("effort").disabled=!available.length||!!(this.loading||this.testing||this.busySaving||this.connecting);
    $("effort-help").textContent=!available.length?"这个模型未提供可选档位，将使用模型默认值。":
      (levels?"档位来自服务返回的模型信息。":"档位支持因模型而异。若请求被拒绝，请选「模型默认」。")+"问答和 AI 翻译共用，强度越高可能越慢。";
  },
  getConfig(){
    const {$}=this;
    const common={limit:$("limit").value,depth:$("history-depth").value,levels:this.effortMetadata,effort:$("effort").value,autoFollow:$("auto-follow").checked};
    if($("preset").value==="chatgpt"){
      return Leaf.config({...common,kind:"chatgpt",client:$("account").value,model:$("gpt-model").value});
    }
    return Leaf.config({...common,api:$("api").value,model:$("model-name").value});
  },
  async test(){
    const {$}=this;
    if(this.testing){this.testing.cancel();return;}
    if(this.loading||this.connecting) return;
    const cfg=this.getConfig(),job=this.testing=Bridge.task();
    this.notice("");this.settingsControls();
    try{
      await Bridge.complete(cfg,[{role:"user",content:"你好，请只回复 OK。"}],job,this.typedKey());
      if(this.setup&&!job.stopped) this.notice("连接成功。点击「保存设置」即可使用。");
    }catch(e){if(!job.stopped) throw e;}
    finally{
      if(this.testing===job){this.testing=null;if(!this.closed)this.settingsControls();}
    }
  },
  async saveConfig(){
    const {$}=this;
    if(this.testing||this.loading||this.connecting||this.busySaving||this.loggingOut) return;
    if(this.contextOnly){
      Bridge.setContext($("limit").value,$("history-depth").value);
      this.configure(false);refreshWindows(this);
      this.notice("已保存上下文设置，下一问生效。");$("ask").focus();return;
    }
    const cfg=this.getConfig();
    this.busySaving=true;this.settingsControls();
    try{
      await Bridge.saveConfig(cfg,$("key").value.trim(),$("remember").checked,$("forget").checked);
      if(this.closed) return;
      if(!this.s.engine) {this.s.engine="ai";this.syncEngine();}
      this.configure(false);refreshWindows(this);
      this.notice(this.s.tab==="translate"&&this.s.original?"已保存。点「翻译」发送这段原文。":"设置已保存。");
    }finally{this.busySaving=false;if(!this.closed)this.settingsControls();}
  }
});
