// Lightweight local retrieval. Rank the whole document, then send just matching passages.
// We don't put a second copy of the article into the conversation database.
const PassageSearch=(()=>{
  const cache=new WeakMap(),chunkLength=840;
  const mappings=[
    [/研究背景|引言|背景|动机/,"introduction background motivation objective"],
    [/贡献|新颖|创新|目的|概括|概述|总结/,"abstract contribution propose novel conclusion summary"],
    [/方法|步骤|设计|方案|算法|模型/,"method proposed architecture algorithm framework design procedure"],
    [/研究对象|病例|样本|数据集|队列|受试者|患者|入组|人群/,"cohort patient participant subject dataset population inclusion enrolled"],
    [/训练|学习率|损失|优化器|迭代/,"training learning rate epochs loss optimizer iteration batch"],
    [/验证|测试|实验|参数|设置/,"validation test experiment parameter settings implementation"],
    [/对照|比较|基线|消融/,"comparison baseline ablation compared reference"],
    [/指标|结果|性能|准确|数值|结论|提高/,"results performance accuracy improvement outcome metrics conclusion"],
    [/图表|图\s*\d|图像/,"figure fig images"],[/表格|表\s*\d/,"table"],
    [/公式|推导|方程|证明/,"equation theorem proof derivation"],[/统计|显著/,"statistical significant confidence interval"],
    [/局限|不足|缺点|未来|偏倚|争议/,"limitations limitation bias discussion future"],
    [/重建|采样|加速/,"reconstruction sampling acceleration"],[/空间|分辨率|时间/,"resolution temporal spatial"],
    [/磁共振|序列|扫描/,"mri sequence acquisition scans"],[/噪声|伪影/,"noise artifacts artefacts"],
    [/误差|精度|信噪比|相似度|均方/,"error rmse nrmse accuracy signal noise ratio psnr ssim similarity"],
    [/验证集|测试集|泛化|外部|临床/,"held-out validation external generalization testing clinical"],
    [/样本量|例数|参与者|人数/,"enrolled patients subjects participants cohort sample size"],
    [/相位|心动|心脏|运动|呼吸/,"phase cardiac motion respiratory temporal heart"],
    [/频域|梯度|傅里叶|轨迹|空间采样/,"k-space fourier transform trajectory frequency gradient"],
    [/推理|速度|耗时|运行|复杂度/,"inference time runtime complexity speed seconds computational"],
    [/消融|对比|优势|改善/,"ablation comparison baseline improvement performance better"],
    [/超参数|正则|权重|损失函数/,"regularization hyperparameters lambda parameter objective loss weights"],
    [/公式|式子|推导|证明/,"equation proof formulation derivation expression"],
    [/使用的是|参数值|取值|分别是|单位|阈值/,"parameters values setting threshold units"],
    [/参考文献|引用/,"references citation"],[/附录|补充/,"appendix supplementary"]
  ];
  const skip=new Set("are and the what with from this using was did how why can tell for their has its have not you they does show which most will one each paper study please about article explain more would this".split(" "));
  const tokens=value=>String(value).toLowerCase().match(/[a-z0-9][a-z0-9_+-]{1,}|[\u3400-\u9fff]+/g)||[];
  function expand(terms,text,weight){
    const add=(k,w)=>{if(k.length>1&&!skip.has(k)&&terms.size<96)terms.set(k,Math.max(terms.get(k)||0,w));};
    for(const t of tokens(text).slice(0,50)) {
      if(/^[\u3400-\u9fff]/.test(t)){
        for(let i=0;i<t.length-1;i++)add(t.slice(i,i+2),weight);
      }else add(t,weight);
    }
    for(const [pattern,words] of mappings)if(pattern.test(text))
      for(const k of words.split(" "))add(k,weight*.6);
  }
  function requestedPages(text,code){
    const out=new Set();
    text=String(text).replace(/第\s*([一二三四五六七八九十两]{1,3})\s*页/g,(m,v)=>{
      const digit=c=>c==="两"?2:"零一二三四五六七八九".indexOf(c);
      const [t,u]=v.split("十");
      const n=u===undefined?digit(t):(t?digit(t):1)*10+(u?digit(u):0);
      return n>0?"第"+n+"页":m;
    });
    const pattern=/(?:(?:文献|论文)?([A-Z]{1,3})\s*[·:：]?\s*)?(?:第\s*(\d{1,5})(?:\s*[-–—至到]\s*(\d{1,5}))?\s*页|(?:\b[Pp](?:ages?|[pP])?\.?\s*|[Pp]\.)(\d{1,5})(?:\s*[-–—]\s*(\d{1,5}))?)/g;
    const ranges=[];
    for(const m of text.matchAll(pattern)){
      if(code&&m[1]&&m[1]!==code)continue;
      const a=+(m[2]||m[4]),b=+(m[3]||m[5]||a);
      if(!a||b<a)Leaf.fail("请从第 1 页起，按从小到大的顺序填写页码范围。");
      ranges.push([a,b]);
    }
    // Merge overlaps before expanding. A long range must never silently lose
    // everything after its first 31 pages, even for a small text budget.
    let last=0;
    for(const [a,b] of ranges.sort((x,y)=>x[0]-y[0])){
      for(let page=Math.max(a,last+1);page<=b;page++)out.add(page);
      last=Math.max(last,b);
    }
    return out;
  }
  function index(pages){
    if(cache.has(pages))return cache.get(pages);
    const chunks=[];
    for(const p of pages){
      const t=p.text;
      for(let start=0;start<t.length;){
        let stop=Math.min(t.length,start+chunkLength);
        if(stop<t.length){
          const at=Math.max(t.lastIndexOf("\n",stop-1),t.lastIndexOf(". ",stop-1),t.lastIndexOf("。",stop-1));
          if(at>start+460)stop=at+1;
          if(/[\uD800-\uDBFF]/.test(t[stop-1]))stop--;
        }
        const text=t.slice(start,stop).trim();
        if(text)chunks.push({page:p.page,text,lower:text.toLowerCase(),i:chunks.length});
        start=stop;
      }
    }
    cache.set(pages,chunks);
    return chunks;
  }
  function bestPerPage(ranked){
    const best=new Map();
    for(const x of ranked)if(x.c.page&&!best.has(x.c.page))best.set(x.c.page,x);
    return best;
  }
  // Cover the whole document before spending the rest on highly ranked
  // passages. Keep complete chunks and leave room for specific matches.
  function spread(ranked,covered,room,take){
    const choices=[...bestPerPage(ranked).values()].filter(x=>!covered.has(x.c.page))
      .sort((a,b)=>a.c.i-b.c.i);
    const count=Math.min(choices.length,Math.floor(room*.58/chunkLength));
    for(let i=0;i<count;i++)take(choices[Math.floor((i+.5)*choices.length/count)]);
  }
  function rank(pages,question,budget,history=[],code="",extended=budget>24000){
    const chunks=index(pages),current=requestedPages(question,code);
    if(!chunks.length||budget<1)Leaf.fail("没有可检索的文字，请核对材料。");
    const terms=new Map();expand(terms,question,1);
    const prior=history.at(-1);
    if(prior){
      expand(terms,prior.question.slice(0,300),.27);
      expand(terms,prior.answer.slice(0,400),.11);
    }
    const ranked=chunks.map(c=>({c,score:current.has(c.page)?1000000:0,hit:-1}));
    for(const [key,w] of terms){
      const found=[];
      for(const item of ranked){
        const text=item.c.lower;
        let at=text.indexOf(key);if(at<0)continue;
        let n=1;
        const first=at;
        while(n<5&&(at=text.indexOf(key,at+key.length))>=0)n++;
        found.push({item,first,n});
      }
      const idf=Math.log(1+(chunks.length-found.length+.5)/(found.length+.5));
      for(const {item,first,n} of found){
        const amount=w*idf*(2.2*n)/(n+.3+.9*item.c.text.length/650);
        if(amount>(item.best||0)){item.best=amount;item.hit=first;}
        item.score+=amount;
      }
    }
    const oldPages=new Set((prior?.cited||[]).filter(s=>s.code===code).flatMap(s=>Array.from(s.pages)));
    for(const x of ranked){
      if(oldPages.has(x.c.page))x.score+=.32;
      if(!x.c.i)x.score+=.025;
      if(x.c.i===chunks.length-1)x.score+=.014;
    }
    ranked.sort((a,b)=>b.score-a.score||a.c.i-b.c.i);
    const picked=[],seen=new Set();
    let size=0;
    const total=chunks.reduce((n,c)=>n+c.text.length,0);
    const limit=Math.min(budget,history.length>0&&!extended&&!current.size?Math.max(240,Math.min(4800,Math.floor(total*.45))):budget);
    function take({c,hit},allow=limit){
      if(size>=limit||seen.has(c.i)||!c.text.length)return;
      const room=Math.min(allow,limit-size);
      if(room<20&&picked.length)return;
      let start=Math.max(0,Math.min(c.text.length-room,hit-Math.floor(room*.37)));
      if(/[\uDC00-\uDFFF]/.test(c.text[start]))start++;
      let text=c.text.slice(start,start+room).replace(/[\uD800-\uDBFF]$/,"").trim();
      if(!text)return;
      seen.add(c.i);size+=text.length;picked.push({page:c.page,text,i:c.i});
    }
    if(current.size){
      const best=bestPerPage(ranked),share=Math.floor(limit/current.size);
      if(limit<Math.min(total,48*current.size))Leaf.fail("指定页数过多。请缩小页码范围或提高原文上限。");
      for(const pg of current){
        if(!best.has(pg))Leaf.fail((code?"文献 "+code+" ":"")+"指定页中，第 "+pg+" 页没有可提取文字。请检查 PDF 实际页码。");
        take(best.get(pg),Math.max(48,share));
      }
    }
    // Reserve some space across the paper for broad comparisons.
    if(!current.size&&(!history.length||extended)&&chunks.length>4){
      take(ranked[0]);
      for(const k of [0,.35,.67,.9])if(size<limit*.42)take({c:chunks[Math.round(k*(chunks.length-1))],hit:0});
      if(extended)spread(ranked,new Set(picked.map(x=>x.page)),limit-size,take);
    }
    for(const x of ranked){
      if(current.size&&!current.has(x.c.page))continue;
      take(x);
    }
    if(!picked.length)Leaf.fail("检索没有找到可用段落。");
    return {pages:picked.sort((a,b)=>a.i-b.i).map(({page,text})=>({page,text})),size,partial:total>size};
  }
  return {rank,requestedPages,index,expand,spread,bestPerPage};
})();
