"use strict";
const {test}=require("node:test");
const assert=require("node:assert/strict");
const {readFileSync}=require("node:fs");
const {join}=require("node:path");
const Leaf=require("../src/core");
const source=name=>readFileSync(join(__dirname,"../src",name),"utf8");

test("维护同一插件 ID，安装包涵盖 Zotero 10 和 11",()=>{
  const {name,applications}=JSON.parse(source("manifest.json"));
  assert.equal(name,"研笺 · Paperleaf");
  assert.equal(applications.zotero.id,"paperleaf@yanjian.local");
  assert.equal(applications.zotero.strict_min_version,"10.0");
  assert.equal(applications.zotero.strict_max_version,"11.*");
});

function modern(){
  const origin="chrome://paperleaf";
  const row=(realm,username,password)=>({origin,httpRealm:"Paperleaf · "+realm,username,password});
  const db=[row("Chat Completions","same","api"),row("Translation","same","translation"),
    row("ChatGPT","same","account"),row("Other","same","other"),
    {...row("ChatGPT","foreign","other"),origin:"chrome://other"}];
  const calls=[];
  const logins={
    findLogins(){assert.fail("findLogins throws in Firefox 153");},
    async searchLoginsAsync({origin,httpRealm}){
      calls.push(httpRealm);
      return db.filter(entry=>entry.origin===origin&&entry.httpRealm===httpRealm);
    },
    async addLoginAsync(entry){db.push(entry);return entry;},
    async modifyLoginAsync(old,entry){
      const i=db.indexOf(old);assert(i>=0);db[i]=entry;
    },
    async removeLoginAsync(old){
      const i=db.indexOf(old);assert(i>=0);db.splice(i,1);
    }
  };
  const Components={classes:{"@mozilla.org/login-manager/loginInfo;1":{createInstance:()=>({
    init(origin,_,httpRealm,username,password){Object.assign(this,{origin,httpRealm,username,password});}
  })}},interfaces:{}};
  const vault=new Function("Services","Components","Leaf",source("services.js")+"\nreturn Vault;")({logins},Components,Leaf);
  return {vault,db,logins,calls};
}

test("Zotero 11 同时开多个窗口只建立一个凭据快照，沿用三个原有分区",async()=>{
  const {vault:v,calls}=modern();
  assert.equal(calls.length,0);
  await Promise.all([v.ready(),v.ready(),v.ready()]);
  assert.equal(calls.length,3);
  assert.deepEqual(v.list("gpt"),["same"]);
  assert.deepEqual(["api","translate","gpt"].map(d=>v.get(d,"same")),["api","translation","account"]);
  assert.throws(()=>v.get("constructor","same"),/无效/);
});
test("Zotero 11 并发保存依次生效，切到临时密钥后不再持久化",async()=>{
  const {vault:v,db}=modern();
  await Promise.all([v.put("api","x","v1"),v.put("api","x","v2"),v.put("api","x","v3")]);
  assert.equal(v.get("api","x"),"v3");assert.equal(db.filter(e=>e.username==="x").length,1);
  await v.put("api","x","temporary",false);
  assert(!db.some(e=>e.username==="x"));assert.match(v.state("api","x"),/本次/);
  v.reset();await v.ready();
  assert.equal(v.get("api","x"),"");assert.equal(v.get("translate","same"),"translation");
});
test("Zotero 11 修改或删除失败不丢原凭据，失败也不阻断后续操作",async()=>{
  const {vault:v,logins}=modern();
  await v.ready();
  const modify=logins.modifyLoginAsync,remove=logins.removeLoginAsync;
  logins.modifyLoginAsync=logins.removeLoginAsync=async()=>{throw Error("locked");};
  await assert.rejects(v.put("gpt","same","new"),/保存失败/);
  await assert.rejects(v.remove("api","same"),/删除/);
  assert.equal(v.get("gpt","same"),"account");assert.equal(v.get("api","same"),"api");
  logins.modifyLoginAsync=modify;logins.removeLoginAsync=remove;
  await v.put("gpt","same","new");await v.remove("api","same");
  assert.equal(v.get("gpt","same"),"new");assert.equal(v.get("api","same"),"");
});
test("凭据管理器锁定时不使用空记录覆盖，解锁后可重试",async()=>{
  const {vault:v,logins,db}=modern();
  const read=logins.searchLoginsAsync;
  logins.searchLoginsAsync=async()=>{throw Error("locked");};
  await assert.rejects(v.ready(),/解锁/);await assert.rejects(v.put("api","same","x"),/解锁/);
  assert.equal(db.length,5);logins.searchLoginsAsync=read;
  await v.ready();assert.equal(v.get("api","same"),"api");
});
test("卸载只清除研笺自己的三个分区",async()=>{
  const {vault:v,db}=modern();
  await v.put("api","additional","extra");await v.clear();
  assert.equal(db.length,2);assert(db.every(e=>e.password==="other"));
  assert.deepEqual(v.list("gpt"),[]);assert.equal(v.get("api","additional"),"");
});
