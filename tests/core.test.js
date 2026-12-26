"use strict";
const {test}=require("node:test");
const assert=require("node:assert/strict");
const L=require("../src/core.js");
test("地址补全只发生一次，兼容无 /v1 的 API 和本机 Ollama",()=>{
  const api="https://example.com/v1/chat/completions";
  assert.equal(L.endpoint(api+"/"),api);
  assert.equal(L.endpoint("https://example.com/v1"),api);
  assert.equal(L.endpoint("https://api.deepseek.com"),"https://api.deepseek.com/chat/completions");
  assert.equal(L.endpoint("http://127.0.0.1:11434/v1/"),"http://127.0.0.1:11434/v1/chat/completions");
  assert.equal(L.endpoint("http://[::1]/v1"),"http://[::1]/v1/chat/completions");
});
test("拒绝含凭据的 URL、远程明文连接及不支持的协议",()=>{
  for(const addr of ["http://localhost.example.com","file:///a","ftp://test.net","https://abc:secret@test.net","https://test.net/v1?api_key=key","https://test.net/v1#foo","https://test.net/v1/responses"]) {
    assert.throws(()=>L.endpoint(addr),L.UserError);
  }
});
test("模型设置仅保留非密钥字段",()=>{
  const data=L.config({api:"https://example.test/v1",model:" model ",key:"secret",limit:8000});
  assert.deepEqual(data,{api:"https://example.test/v1/chat/completions",model:"model",limit:8000});
  assert.throws(()=>L.config({...data,model:" "}),L.UserError);
});
test("保留空白页的物理序号，分隔不可靠时隐藏页码",()=>{
  assert.deepEqual(L.pagesFrom({text:"Alpha\f\fGamma",extractedPages:3}),[{page:1,text:"Alpha"},{page:3,text:"Gamma"}]);
  assert.equal(L.pagesFrom({text:"One chunk",extractedPages:3})[0].page,null);
  assert.throws(()=>L.select([],"test",8000),/OCR/);
});
test("长文选段满足预算并检索研究局限，短文不截断",()=>{
  const pages=Array.from({length:39},(_,i)=>({page:i+1,text:(i===23?"Limitations of sampling bias ":"Results ")+"ordinary ".repeat(105)}));
  const result=L.select(pages,"有何局限？",8000);
  assert.ok(result.partial && result.size<=8000 && result.pages.some(p=>p.page===24));
  assert.equal(result.pages[0].page,1);
  assert.equal(result.pages.at(-1).page,39);
  assert.deepEqual(L.select(pages,"总结",60000).pages,pages);
});
test("翻译请求只包含指令和选文，问答仅保留最近两轮",()=>{
  const selected="Word by word.";
  const t=L.translationMessages(selected,"简体中文");
  assert.equal(t.length,2);assert.equal(t[1].content,selected);
  const m=L.qaMessages({title:"s",source:[{page:4,text:"body"}],question:"why?",
    history:[1,2,3].map(i=>({question:"q"+i,answer:"a"+i}))});
  assert.equal(m.length,6);assert.equal(m[1].content,"q2");
  assert.match(m.at(-1).content,/\[p\.4\] body/);
});
test("仅给实际材料内的页码生成深层链接，转义笔记中的 HTML",()=>{
  const html=L.noteHTML("<title>","[p.1] [p.3] <script> & \n\nbody","<x>","zotero://open-pdf/groups/456/items/ABCDEFGH",new Set([3]));
  assert.match(html,/ABCDEFGH\?page=3/);assert.doesNotMatch(html,/\?page=1/);
  assert.doesNotMatch(html,/<script>|<title>|<x>/);assert.match(html,/&lt;script&gt;/);
});
test("解析常见响应，忽略推理字段及错误消息中的服务端数据",()=>{
  assert.equal(L.decode({choices:[{message:{content:" OK ",reasoning_content:"private"}}]}),"OK");
  assert.equal(L.decode({choices:[{message:{content:[{text:"分"},{text:"段"}]}}]}),"分段");
  assert.throws(()=>L.decode({error:{message:"secret"}}),/没有收到/);
  assert.match(L.httpError(401),/密钥/); assert.match(L.httpError(429),/额度/);
});
