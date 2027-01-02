// ChatGPT account access cannot use remote file handles after a reconnect.
// Rebuild context on the device. One ordinary text request, no background model, no file input.
const Continuity=(()=>{
  function available(s,cfg){
    return !!(cfg?.kind==="chatgpt"&&s?.paper&&["paper","mixed"].includes(s.scope)
      &&Reading.active(s).some(p=>p.pdfID));
  }
  const active=(s,cfg)=>available(s,cfg)&&!s.follow&&s.method==="local";
  const truncate=(v,n)=>String(v||"").slice(0,n).replace(/[\uD800-\uDBFF]$/,"");
  const general=/总结|总结一下|概述|概括|通读|全文概览|梳理|总体|综述|各部分|全篇|整篇|共同点|异同|各节|逐章|按章节|主要贡献|overview|summari[sz]|main findings|whole (?:article|paper)/i;
  const sections=[
    /(?:^\s*|\b)(?:abstract|summary|introduction|background)\b|摘要|引言|背景/i,
    /\b(?:methods?|design|theory|proposed|materials|algorithm|framework|participants|protocol)\b|方法|实验设计|算法|理论/i,
    /\b(?:results?|evaluation|experiments?|findings|outcomes?|validation|performance)\b|结果|验证|分析|实验/i,
    /\b(?:discussion|limitations?|conclusions?|future work)\b|讨论|局限|不足|结论|展望/i
  ];
  const generic=/^(?:之前|前面|问题|那个|这个|为何|详细|这里|再说|还有|一下|解释|论文|部分|作者|研究|继续|什么|怎么|我们|相同|第一|文章|时候|其中|一下|以上|那一|到的|怎样|哪些|多少|具体|可以|问过|请问|根据|试验|刚才|这个|第一|提到|再看|如何|进一|一步|继续|上次|问题|然后|讨论|请把|一轮|上一|more|give|also|only|again|continue|answer|turn|earlier|question|previous|please|explain|prior|main|same|tell)$/i;
  function keywords(text,weight=1,map=new Map()){
    const words=new Map();
    PassageSearch.expand(words,text,weight);
    for(const [k,v] of words)if(!generic.test(k)&&map.size<140)map.set(k,Math.max(map.get(k)||0,v));
    return map;
  }
  function stepNumber(v){
    if(/^\d+$/.test(v))return Number(v);
    const d=x=>x==="两"?2:"零一二三四五六七八九".indexOf(x);
    const [a,b]=v.split("十");
    return b===undefined?d(a):(a?d(a):1)*10+(b?d(b):0);
  }
  function ordinal(q){
    const match=String(q).match(/(倒数第|第)\s*([0-9一二三四五六七八九十两]{1,6})\s*(?:个|条)?\s*(轮|次提问|个提问|次问答|问(?:题)?|回答|提问)/);
    if(match)return (match[1]==="第"?1:-1)*stepNumber(match[2]);
    if(/最初(?:的|问|那)|最早(?:的|问|那)|一开始|最开始|开始时|first (?:turn|question|answer)/i.test(q))return 1;
    if(/上上(?:一)?(?:轮|个问题|次)/.test(q))return -2;
    return 0;
  }
  function recallScore(t,terms){
    const q=t.question.toLowerCase(),a=t.answer.toLowerCase();
    let score=0;
    for(const [k,v] of terms){
      const raw=v>=.99;
      const weight=raw?(k.length>=4?2.2:1.2):.26;
      if(q.includes(k))score+=weight;
      else if(a.includes(k))score+=weight*(raw ? .60 : .30);
    }
    return score;
  }
  const same=(a,b)=>a===b||!!(a?.seq&&b?.seq&&a.seq===b.seq);
  function canFocus(s,cfg,t,channel){
    if(!s?.paper||cfg?.kind!=="chatgpt"||!t)return false;
    if(s.paper.multi)return available(s,cfg)&&channel===t.channel;
    if(!s.paper.pdfID)return false;
    return (s.scope==="paper"&&channel===t.channel)||
      (!!t.provider&&t.provider===Archive.provider(cfg)&&t.sources?.some(src=>src.pdfID===s.paper.pdfID));
  }
  async function context(s,channel,question,job,cfg){
    const focus=s.focusTurn;
    if(focus&&(!s.turns.includes(focus)||focus.channel!==channel&&!canFocus(s,cfg,focus,channel)))Leaf.fail("指定的旧问题不属于当前文献范围或模型，请重新选择。");
    const newest=s.turns.filter(t=>t===focus||(!t.interrupted&&t.channel===channel)).slice().reverse();
    const wanted=ordinal(question),terms=keywords(question);
    const policy=Leaf.historyPolicy(cfg,true),depth=policy.rounds;
    const scores=[],recent=[],first=[],pinned=[];
    const keepRecent=depth<=4?2:Math.ceil(depth*2/3);
    let count=0;
    function see(t){
      const index=++count;
      const important=same(focus,t);
      const excerpt=Leaf.fitHistory([{question:t.question,answer:t.answer,interrupted:!!t.interrupted}],cfg,true)[0];
      const item={index,...excerpt,cited:t.cited||[],time:t.time,seq:t.seq,important};
      if(index<=depth)recent.push(item);
      if(important||wanted<0&&index===-wanted)pinned.push(item);
      if(wanted>0){
        first.push(item);
        if(first.length>Math.min(1000,wanted))first.shift();
      }
      if(index>keepRecent&&terms.size){
        const score=recallScore(item,terms);
        if(score>=1.1){
          scores.push({item,score});scores.sort((a,b)=>b.score-a.score||a.item.index-b.item.index);
          if(scores.length>depth)scores.pop();
        }
      }
    }
    for(const turn of newest)see(turn);
    if(s.more)await Archive.visitEarlier(s,channel,job,see);
    if(wanted>0&&wanted<=1000&&first.length>=wanted)pinned.push(first.at(-wanted));
    const selected=new Map();
    const fallback=cfg?.depth?recent.slice(keepRecent):[];
    for(const item of [...pinned,...recent.slice(0,keepRecent),...scores.map(x=>x.item),...fallback]){
      if(selected.size>=depth)break;
      if(pinned.includes(item))item.important=true;
      selected.set(item.index,item);
    }
    const turns=Leaf.fitHistory([...selected.values()].sort((a,b)=>b.index-a.index),cfg,true);
    for(const item of turns)item.number=count+1-item.index;
    return {turns,count,focus:turns.find(t=>t.important),unavailable:!!(wanted&&!pinned.length)};
  }
  function labels(question){
    const hits=[];
    for(const m of String(question).matchAll(/(图|表|公式|方程|式|\b(?:fig(?:ure)?|table|eq(?:uation)?))\s*\.?\s*[(（]?\s*([sS]?\d{1,4})(?:\s*[)）])?/gi)){
      const k=m[1],n=m[2];
      const head=/图|fig/i.test(k)?"(?:图|\\bfig(?:ure)?)":/表|table/i.test(k)?"(?:表|\\btable)":"(?:公式|方程|式|\\beq(?:uation)?)";
      const equation=/公式|式|方程|eq/i.test(k);
      hits.push(new RegExp(head+"\\s*[.:：]?\\s*[(（]?\\s*"+n+"(?!\\d)"+(equation?"|[(（]\\s*"+n+"\\s*[)）]":""),"i"));
    }
    return hits.slice(0,12);
  }
  function roundTerms(context,code){
    const map=new Map(),boost=new Map();
    for(const t of context.turns){
      const w=t.important ? .62 : t.index===1 ? .27 : t.index<=2 ? .11 : .18;
      keywords(t.question.slice(0,350),w,map);
      keywords(t.answer.slice(0,520),w*.33,map);
      for(const src of t.cited||[])if((src.code||"")===(code||"")){
        for(const pg of src.pages||[])if(Number.isInteger(pg)&&pg>0)boost.set(pg,Math.max(boost.get(pg)||0,t.important?7:t.index===1?1.1:.34));
      }
    }
    return {map,boost};
  }
  function rank(pages,query,budget,context,code="",extended=budget>24000){
    const chunks=PassageSearch.index(pages);
    const current=PassageSearch.requestedPages(query,code);
    const total=chunks.reduce((n,c)=>n+c.text.length,0);
    if(!total||budget<1)Leaf.fail("没有可检索的文字，请核对附件。");
    const scanned=new Set(pages.map(x=>x.page).filter(Boolean)).size;
    const prefix=code?"文献 "+code+" ":"";
    const targets=current.size?new Set(chunks.map(c=>c.page)):null;
    for(const p of current)if(!targets.has(p))Leaf.fail(prefix+"第 "+p+" 页没有可提取的文字。请检查 PDF 实际页码或先做 OCR。");
    const broad=general.test(query)||!query.trim();
    // In long-document modes a broad follow-up may reuse the full text
    // budget. Explicit page requests still restrict evidence to those pages.
    if(extended&&!current.size&&total<=budget&&(broad||!context.count)){
      const used=[...new Set(pages.map(p=>p.page).filter(Boolean))].sort((a,b)=>a-b);
      const size=pages.reduce((sum,p)=>sum+p.text.length,0);
      if(size<=budget)return {pages,size,partial:false,scanned,used};
    }
    const primary=keywords(query),patterns=labels(query);
    const {map,boost}=roundTerms(context,code);
    for(const [k,w] of primary)map.set(k,w);
    const candidates=chunks.map(c=>({c,score:0,best:0,at:0,role:-1}));
    for(const [k,w] of map){
      const found=[];
      for(const x of candidates){
        const at=x.c.lower.indexOf(k);
        if(at<0)continue;
        let n=1,pos=at;
        while(n<4&&(pos=x.c.lower.indexOf(k,pos+k.length))>=0)n++;
        found.push({x,at,n});
      }
      const idf=Math.log(1+(chunks.length-found.length+.5)/(found.length+.5));
      for(const {x,at,n} of found){
        const v=w*idf*(2.2*n)/(n+.3+(.9*x.c.text.length/680));
        if(v>x.best){x.best=v;x.at=at;}
        x.score+=v;
      }
    }
    for(const x of candidates){
      const c=x.c;
      x.score+=boost.get(c.page)||0;
      for(const pattern of patterns){
        const i=c.text.search(pattern);
        if(i>=0){x.score+=500;x.at=i;x.best=500;}
      }
      x.role=sections.findIndex(p=>p.test(c.text.slice(0,140)));
      if(!c.i)x.score+=.055;
      if(x.role===3)x.score+=.03;
      if(!/引用|参考文献|references?|bibliograph/i.test(query)&&/^\s*(?:references?|bibliography|参考文献)\b/i.test(c.text))x.score-=3;
    }
    const ranked=candidates.filter(x=>!current.size||current.has(x.c.page)).sort((a,b)=>b.score-a.score||a.c.i-b.c.i);
    const follow=context.count>0;
    const targeted=follow&&!current.size&&!broad&&(ranked[0]?.score||0)>.28;
    const cap=follow&&!extended?Math.min(broad?9800:6800,Math.max(140,Math.floor(total*(broad ? .62 : .43)))):budget;
    const limit=Math.min(budget,current.size?budget:cap);
    const result=[],seen=new Set(),covered=new Set();
    let size=0;
    function take(x,allow=limit){
      if(!x||seen.has(x.c.i)||size>=limit)return;
      const {c,at}=x;
      const room=Math.min(allow,limit-size);
      if(room<20&&result.length)return;
      let begin=Math.max(0,Math.min(c.text.length-room,at-Math.floor(room*.34)));
      if(/[\uDC00-\uDFFF]/.test(c.text[begin]))begin++;
      const text=truncate(c.text.slice(begin),room).trim();
      if(!text)return;
      seen.add(c.i);covered.add(c.page);size+=text.length;
      result.push({i:c.i,page:c.page,text});
    }
    if(current.size){
      if(limit<Math.min(total,48*current.size))Leaf.fail(prefix+"指定页数过多。请缩小页码范围或提高原文上限。");
      const share=Math.max(48,Math.floor(limit/current.size));
      const best=PassageSearch.bestPerPage(ranked);
      for(const page of current)take(best.get(page),share);
    }else if((broad||follow&&!targeted)&&chunks.length>3){
      const slice=Math.max(50,Math.floor(limit/Math.min(7,chunks.length)));
      for(let i=0;i<4;i++)take(ranked.find(x=>x.role===i&&!covered.has(x.c.page))||ranked.find(x=>x.role===i),slice);
      for(const pos of [0,.25,.48,.7,.88,1]){
        if(size>=limit*.72)break;
        const x=candidates[Math.round((chunks.length-1)*pos)];
        if(!covered.has(x.c.page))take(x,slice);
      }
      if(extended)PassageSearch.spread(ranked,covered,limit-size,take);
    }else{
      // Re-check explicit citations from the chosen answer as well as new hits.
      take(ranked[0],context.focus&&patterns.length===0?Math.ceil(limit*.55):limit);
      if(context.focus){
        for(const [pg,w] of boost)if(w>=7&&!covered.has(pg))take(ranked.find(x=>x.c.page===pg),Math.ceil(limit*.40));
      }
    }
    // An upper limit is not a quota. Stop when there are no more useful passages.
    const threshold=targeted?Math.max(.18,Math.min(1.8,ranked[0].score*.09)):0;
    for(const x of ranked){
      if(size>=limit)break;
      if(x.score>threshold&&!covered.has(x.c.page))take(x);
    }
    for(const x of ranked){
      if(size>=limit)break;
      if(!targeted||x.score>=threshold||covered.has(x.c.page)&&x.score>0)take(x);
    }
    // Keep adjacent paragraphs on the best page when the match straddles a chunk.
    if(targeted&&size<Math.min(2100,limit)){
      const first=ranked[0].c;
      for(const i of [first.i+1,first.i-1])if(candidates[i]?.c.page===first.page)take(candidates[i]);
    }
    if(!result.length)Leaf.fail(prefix+"没有找到适合发送的论文文字。");
    const used=[...covered].filter(Boolean).sort((a,b)=>a-b);
    return {pages:result.sort((a,b)=>a.i-b.i).map(({page,text})=>({page,text})),size,partial:size<total,scanned,used};
  }

  const pagesLabel=pages=>!pages.length?"无可核对页码":"第 "+pages.slice(0,14).join("、")+(pages.length>14?" 等":"")+" 页";
  async function packet(s,cfg,question,job,progress,channel){
    const ctx=await context(s,channel,question,job,cfg);
    job.check();
    const active=Reading.active(s);
    const extended=cfg.limit>24000;
    const limit=ctx.count&&!extended?Math.min(cfg.limit,Math.max(general.test(question)?14400:11200,active.length*850)):cfg.limit;
    const gathered=await Reading.collect(s,question,{...cfg,limit},job,progress,ctx.turns,
      (d,budget)=>rank(d.pages,question,budget,ctx,d.paper.code,extended));
    const {docs,sources,size,brief}=gathered;
    const evidence=docs.map((d,i)=>{
      const scanned=d.choice.scanned||0,pages=d.choice.used||[];
      if(d.kind==="PDF")brief[i].kind="检索 "+(scanned?scanned+" 页":"全文");
      return {code:d.paper.code||"",kind:d.kind,scanned,pages};
    });
    const scanned=evidence.reduce((n,e)=>n+e.scanned,0);
    const used=evidence.reduce((n,e)=>n+e.pages.length,0);
    const partial=docs.some(d=>d.choice.partial);
    const messages=s.paper.multi?Reading.bundleMessages(docs,question,[]):Leaf.qaMessages({
      title:s.paper.title,question,source:docs[0].choice.pages,partial,history:[]
    });
    messages[0].content+=" 历史是本机选出的对话片段，可能不连续。按轮号理解追问。若有标为重点的旧问题，优先接续该轮。新证据以本轮材料为准，之前的回答不能作为原文依据。看不到的图片、表格或页码要说明限制。";
    if(ctx.unavailable)messages[0].content+=" 用户提到的那轮历史未能匹配，不要假装记得。";
    if(ctx.focus?.interrupted)messages[0].content+=" 重点接续的回答在生成时中断。先核对本轮原文，纠正可能的错误，再按用户要求接续。";
    if(!used)messages[0].content+=" 本轮没有可验证的 PDF 页码，请勿标注页号。";
    messages.splice(1,0,...ctx.turns.flatMap(t=>[
      {role:"user",content:"【此前第 "+t.number+" 轮"+(t.important?" · 重点接续":"")+(t.interrupted?" · 未完成":"")+"】\n"+t.question},
      {role:"assistant",content:t.answer}
    ]));
    const coverage={scanned,used,history:ctx.turns.length};
    const prefix=scanned?("检索 "+scanned+" 页 · 选取 "+used+" 页"):size.toLocaleString("en-US")+" 字";
    return {channel,sources,size,brief,messages,label:"全文续问 · "+prefix,count:ctx.turns.length,
      signature:"paper",coverage,continuation:{evidence,total:ctx.count,turns:ctx.turns.map(t=>({number:t.number,important:t.important})),unavailable:ctx.unavailable}};
  }
  return {available,active,canFocus,ordinal,context,rank,pagesLabel,packet};
})();

