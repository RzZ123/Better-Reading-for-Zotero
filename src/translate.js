// Only one explicitly chosen translation service receives the source text.
const Translation=(()=>{
  const pref="extensions.paperleaf.translation";
  const engines={
    ai:{name:"AI 翻译",short:"AI",via:"model"},
    googleapi:{name:"Google 翻译",short:"Google",via:"plugin"},
    huoshanweb:{name:"火山翻译",short:"火山",via:"plugin"},
    iciba:{name:"金山词霸",short:"金山",via:"plugin"},
    cnki:{name:"知网翻译 · 中英",short:"知网",via:"plugin"},
    bing:{name:"微软必应",short:"必应",via:"plugin"},
    googlecloud:{name:"Google Cloud Translation",short:"Google 云",via:"api"},
    youdaoapi:{name:"有道智云",short:"有道",via:"api"}
  };
  const codes={"简体中文":"zh-CN","繁體中文":"zh-TW",English:"en","日本語":"ja","한국어":"ko",Deutsch:"de",Français:"fr",Español:"es"};
  const has=(obj,k)=>Object.prototype.hasOwnProperty.call(obj,k);
  function available(id) {
    if (!has(engines,id)) return false;
    if (engines[id].via!=="plugin") return true;
    try {
      const api=Zotero.PDFTranslate?.api;
      return !!api?.translate && api.getServices().some(s=>s.id===id);
    }catch{return false;}
  }
  function settings() {
    let o;
    try {o=JSON.parse(Services.prefs.getStringPref(pref,"{}"));}catch{}
    const engine=has(engines,o?.engine)?o.engine:(Bridge.options()?"ai":"");
    return {engine,source:has(codes,o?.source)?o.source:"auto",language:has(codes,o?.language)?o.language:"简体中文"};
  }
  function remember({engine,source,language}) {
    if(!has(engines,engine)||(!has(codes,source)&&source!=="auto")||!has(codes,language)) return;
    Services.prefs.setStringPref(pref,JSON.stringify({engine,source,language}));
  }
  function secret(id,appID,key) {
    if(!["googlecloud","youdaoapi"].includes(id)) Leaf.fail("请选择官方翻译接口。");
    let prior={};
    const raw=Vault.get("translate",id);
    if (raw) try {prior=JSON.parse(raw);} catch {}
    const app=id==="youdaoapi"?(appID??prior.app??"").trim():"";
    if(id==="youdaoapi"&&!app) Leaf.fail("请填写有道应用 ID。");
    if(!key&&app!==(prior.app||"")) Leaf.fail("更换应用 ID 后，请重新填写密钥。");
    const value=(key||prior.key||"").trim();
    if(!value||/[\s\0]/.test(value+app)) Leaf.fail("请填写有效的"+engines[id].name+"密钥。");
    return {app,key:value};
  }
  function appName(id) {
    const val=Vault.get("translate",id);
    if(val) try{return JSON.parse(val).app||"";}catch{}
    return "";
  }
  async function save(id,appID,key,permanent) {
    const cred=secret(id,appID,key);
    return Vault.put("translate",id,JSON.stringify(cred),permanent);
  }
  function split(text,max,protect=false) {
    const result=[];
    let start=0;
    while(start<text.length) {
      let end=Math.min(start+max,text.length);
      if(end<text.length) {
        const segment=text.slice(start,end);
        const breakAt=Math.max(segment.lastIndexOf("\n"),segment.lastIndexOf(". "),segment.lastIndexOf("。"),
          segment.lastIndexOf("！"),segment.lastIndexOf("？"));
        if(breakAt>max*.45) end=start+breakAt+1;
        else if(segment.lastIndexOf(" ")>max*.65) end=start+segment.lastIndexOf(" ")+1;
        if(/[\uD800-\uDBFF]/.test(text[end-1])) end--;
        if(protect)end=TranslationMath.splitAt(text,end);
      }
      const piece=text.slice(start,end);
      if(piece.trim()) result.push({body:piece.trim(),newline:/\n\s*$/.test(piece)||/^\s*\n/.test(text.slice(end,end+4))});
      start=end;
    }
    return result;
  }
  async function signed(text,from,to,credential,salt=crypto.randomUUID(),time=Math.floor(Date.now()/1000)) {
    const {app,key}=credential, curtime=String(time);
    const chars=Array.from(text);
    const part=chars.length<=20?text:chars.slice(0,10).join("")+chars.length+chars.slice(-10).join("");
    const bytes=new TextEncoder().encode(app+part+salt+curtime+key);
    const hash=await crypto.subtle.digest("SHA-256",bytes);
    const sign=Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,"0")).join("");
    const y=code=>code==="zh-CN"?"zh-CHS":code==="zh-TW"?"zh-CHT":code;
    return {q:text,from:y(from),to:y(to),appKey:app,salt,signType:"v3",curtime,sign,strict:"true"};
  }
  function guess(text) {
    if(/[\u3040-\u30ff]/.test(text)) return "ja";
    if(/[\uac00-\ud7af]/.test(text)) return "ko";
    if((text.match(/[\u3400-\u9fff]/g)||[]).length>text.length*0.15) return "zh-CN";
    return "en";
  }
  async function piece(id,text,from,to,job,cred) {
    const title=engines[id].name;
    let value;
    if(id==="youdaoapi") {
      const body=await signed(text,from,to,cred);
      const data=await Transport.request(job,"https://openapi.youdao.com/api",Transport.post(body));
      if(String(data?.errorCode)!=="0") {
        const code=/^\d{1,6}$/.test(data?.errorCode)?String(data.errorCode):"";
        const issue=({"108":"请核对应用 ID。","202":"请核对应用 ID 与应用密钥。","206":"请校准本机时间。",
          "207":"请求重复，请稍后重试。","401":"账户欠费或额度不足。","411":"请求过快，请稍后重试。",
          "412":"长请求过于频繁，请稍后重试。"})[code] || "请检查文本翻译权限、密钥与服务额度。";
        Leaf.fail("有道智云 "+code+" · "+issue);
      }
      if(Array.isArray(data.translation)) value=data.translation.filter(t=>typeof t==="string").join("\n");
    } else if(id==="googlecloud") {
      const payload={q:[text],format:"text",target:to};
      if(from!=="auto") payload.source=from;
      const data=await Transport.request(job,"https://translation.googleapis.com/language/translate/v2",
        {method:"POST",headers:{"Content-Type":"application/json","x-goog-api-key":cred.key},body:JSON.stringify(payload)});
      value=data?.data?.translations?.[0]?.translatedText;
    } else {
      if(!available(id)) Leaf.fail("请启用 Translate for Zotero 并确认它提供"+title+"，或改选其他翻译引擎。");
      const langfrom=id==="bing"&&from==="auto"?guess(text):from;
      const result=await Transport.run(job,()=>Zotero.PDFTranslate.api.translate(text,{
        pluginID:"paperleaf@yanjian.local",service:id,langfrom,langto:to
      }),40000,title+" 暂时不可用。请稍后重试或手动切换引擎。");
      if(result?.status==="success" && (!result.service||result.service===id)) value=result.result;
    }
    if(typeof value!=="string"||!value.trim()) Leaf.fail(title+" 没有返回译文。请核对语种，或换一个翻译引擎。");
    return Leaf.clean(value);
  }
  async function translate({engine,source,language},input,job,progress,credentials,prepared) {
    const text=Leaf.clean(input);
    if(!text) Leaf.fail("请输入原文。");
    job.check();
    const math=prepared||TranslationMath.prepare(text);
    if(math.local)return math.decode(math.input,job);
    if(!has(engines,engine)) Leaf.fail("请先选一个翻译引擎。");
    if((source!=="auto"&&!has(codes,source))||!has(codes,language)) Leaf.fail("请检查翻译语种。");
    if(source===language) Leaf.fail("原文和译文语言相同，请更换语种。");
    if(engine==="ai") {
      const cfg=Bridge.options();
      if(!cfg) Leaf.fail("请先在模型设置中连接 AI。");
      if(text.length>cfg.limit) Leaf.fail("原文超过 "+cfg.limit+" 字，请分段翻译或提高材料上限。");
      const messages=Leaf.translationMessages(math.input,language);
      if(math.count)messages[0].content+=" 形如 "+math.example+" 的字符串是原文中的公式。每个标记必须在译文相应位置逐字保留一次，不要加空格、代码、括号或数学定界符，单独一行的标记保持独立成行。";
      if(source!=="auto") messages[0].content+=" 原文语言是"+source+"。";
      const result=await Bridge.complete(cfg,messages,job);
      job.check();
      return math.decode(result,job);
    }
    if(text.length>16000) Leaf.fail("单次最多翻译 16,000 字符，请分段处理。");
    const from=codes[source]||"auto",to=codes[language];
    if(engine==="cnki" && (!["zh-CN","en"].includes(to) || !["zh-CN","en","auto"].includes(from) ||
      (from==="auto"&&guess(text)===to))) Leaf.fail("知网自动判断中英方向。请选择相反的目标语言，或换用其他引擎。");
    if(["huoshanweb","iciba"].includes(engine)&&to==="zh-TW") Leaf.fail("此通道无法区分简繁体。请改用 Google、AI 或有道智云。");
    const cred=engines[engine].via==="api"?(credentials||secret(engine)):null;
    const chunks=split(math.input,({googleapi:1200,iciba:1000,cnki:800,huoshanweb:1600,googlecloud:4500,youdaoapi:1600})[engine]||2000,!!math.count);
    let result="";
    for(const [i,chunk] of chunks.entries()) {
      job.check();progress?.(i+1,chunks.length);
      const translated=await piece(engine,chunk.body,from,to,job,cred);
      job.check();
      if(i) result+=chunks[i-1].newline?"\n":/^(zh|ja)/.test(to)?"":" ";
      result+=translated;
    }
    return math.decode(result,job);
  }
  return {codes,engines,settings,remember,available,appName,save,secret,translate,split,signed,guess};
})();
