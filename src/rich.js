// Both the sidebar and native Zotero notes share this tokenizer. No user HTML,
// external image, remote stylesheet or model-supplied hyperlink gets rendered.
const Rich=(()=>{
  const md=new Markdown({html:false,linkify:false,typographer:false,breaks:true,maxNesting:32});
  const esc=Leaf.escape;
  const env=/^\\begin\{(equation\*?|align\*?|aligned|alignedat|split|cases|gather\*?|gathered|[pbBvV]?matrix|array|multline\*?)\}/;
  function delimiter(src,pos=0) {
    if(src.startsWith("$$",pos)) return ["$$","$$",true];
    if(src[pos]==="$") return ["$","$",false];
    if(src[pos]!=="\\") return null;
    if(src.startsWith("\\(",pos)) return ["\\(","\\)",false];
    if(src.startsWith("\\[",pos)) return ["\\[","\\]",true];
    if(src.startsWith("\\begin{",pos)) {
      const m=src.slice(pos,pos+32).match(env);
      if(m) return [m[0],"\\end{"+m[1]+"}",true,true];
    }
    return null;
  }
  function normalize(tex) {
    return tex.trim().replace(/^\\begin\{equation\*?\}([\s\S]*)\\end\{equation\*?\}$/, "$1")
      .replace(/\\(begin|end)\{(?:align\*?|split)\}/g,"\\$1{aligned}")
      .replace(/\\(RR|CC|EE)(?![A-Za-z])/g,(_,name)=>"\\mathbb{"+name[0]+"}")
      .replace(/\\arg(min|max)(?![A-Za-z])/g,(_,op)=>"\\operatorname*{arg\\,"+op+"}")
      .replace(/\\(begin|end)\{(?:gather\*?|multline\*?)\}/g,"\\$1{gathered}").trim();
  }
  // Translation protects the same math spans as Markdown, before splitting a request.
  function readFormula(s,start=0,max=s.length) {
    const pair=delimiter(s,start);
    if(!pair) return false;
    const [open,close,display,keep]=pair;
    const body=start+open.length;
    if(open==="$"&&s[start-1]==="$") return false;
    let end=body-1;
    while(true) {
      end=s.indexOf(close,end+1);
      if(end<0||end+close.length>max||end-body>14000) return false;
      let slashes=0;
      for(let i=end-1;i>=body&&s[i]==="\\";i--) slashes++;
      if(slashes%2===0) break;
    }
    if(open==="$"&&(/\d/.test(s[end+1]||"")||s[end+1]==="$"||/\n/.test(s.slice(body,end)))) return false;
    if(open==="$"&&/^\s*\d[\d,.]*(?:[，。；：、！？\u3400-\u9fff]|\s+(?:[a-zA-Z]{2,}|[\u3400-\u9fff]))/.test(s.slice(body,end)))return false;
    const tex=normalize(keep?s.slice(start,end+close.length):s.slice(body,end));
    if(!tex) return false;
    return {tex,display,end:end+close.length};
  }
  function inlineMath(state,silent) {
    if(state.src[state.pos]==="\\"){
      const next=state.src[state.pos+1];
      if(next==="("||next==="["){
        // Avoid rescanning the entire remaining string for every unmatched opener.
        const last=state.paperleafEnds??={
          "(":state.src.lastIndexOf("\\)"),"[":state.src.lastIndexOf("\\]")
        };
        if(last[next]<=state.pos)return false;
      }
    }
    const found=readFormula(state.src,state.pos,state.posMax);
    if(!found)return false;
    const {tex,display,end}=found;
    if(!silent){
      const token=state.push("leaf_math","math",0);
      token.content=tex;token.meta={display};
    }
    state.pos=end;
    return true;
  }
  function displayMath(state,start,last,silent) {
    if(state.sCount[start]-state.blkIndent>=4) return false;
    const first=state.src.slice(state.bMarks[start]+state.tShift[start],state.eMarks[start]).trim();
    const pair=delimiter(first);
    if(!pair||!pair[2]) return false;
    const [open,close,,keep]=pair;
    let line=start;
    for(;line<last&&line-start<220;line++) {
      const row=state.src.slice(state.bMarks[line]+state.tShift[line],state.eMarks[line]).trim();
      if(row.endsWith(close)&&(line>start||row.length>open.length+close.length)) break;
    }
    if(line>=last||line-start>=220) return false;
    const raw=state.getLines(start,line+1,state.blkIndent,false).trim();
    if(raw.length>14000) return false;
    const tex=normalize(keep?raw:raw.slice(open.length,-close.length));
    if(!tex||(!keep&&tex.includes(close))) return false;
    if(silent) return true;
    const token=state.push("leaf_display","math",0);
    token.block=true;token.content=tex;token.map=[start,line+1];state.line=line+1;
    return true;
  }
  md.inline.ruler.before("escape","paperleaf-math",inlineMath);
  md.block.ruler.before("fence","paperleaf-display",displayMath,{alt:["paragraph","reference","blockquote","list"]});
  // Markdown tables split before inline parsing. Preserve TeX absolute values,
  // matrix separators and norm bars, then restore them before the inline pass.
  md.core.ruler.before("block","paperleaf-protect-bars",state=>{
    const marker="\uE0A6";
    if(!state.src.includes("|")||state.src.includes(marker)||!/\|[ :\t-]*-/.test(state.src)) return;
    state.env.leafBar=marker;
    const rows=state.src.split("\n");
    let table=false;
    const divider=row=>row?.includes("|")&&/^\s*\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?\s*$/.test(row);
    for(let i=0;i<rows.length;i++){
      const line=rows[i];
      if(!line.trim()||!line.includes("|")){table=false;continue;}
      if(!table&&!divider(rows[i+1])) continue;
      table=true;
      if(!line.includes("$")&&!line.includes("\\")) continue;
      rows[i]=line.replace(/\x60+[^\x60]*\x60+|\\\((?:[^\\]|\\(?!\)))*\\\)|\$\$?(?:[^$\\]|\\.)+\$\$?/g,part=>{
        if(part.charCodeAt(0)===96||/^\$\d[\d,.]*\s*\|/.test(part))return part;
        return part.replaceAll("|",marker);
      });
    }
    state.src=rows.join("\n");
  });
  md.core.ruler.after("block","paperleaf-restore-bars",state=>{
    const mark=state.env.leafBar;
    if(mark) for(const t of state.tokens) if(t.content) t.content=t.content.replaceAll(mark,"|");
  });
  function formula(tex,block,display,note) {
    const mark=display?"$$":"$";
    const tag=block?"div":"span";
    const style=display?"math-row":"math-inline";
    try {
      if(tex.length>14000||/\\(?:href|url|includegraphics|htmlClass|htmlStyle|htmlId|htmlData)\b/.test(tex)) throw Error("unsupported");
      const out=Typesetter.renderToString(tex,{output:"mathml",displayMode:display,throwOnError:true,trust:false,
        strict:"ignore",maxExpand:500,maxSize:20});
      if(note) {
        const tag=block?"pre":"span";
        const wrap=block?"$$":"$";
        return "<"+tag+' class="math">'+wrap+esc(tex)+wrap+"</"+tag+">";
      }
      const a=out.indexOf("<math "),b=out.indexOf("</math>");
      if(a<0||b<a) throw Error("empty");
      const math=out.slice(a,b+7);
      return "<"+tag+' class="'+style+'" title="'+esc(tex)+'">'+math+"</"+tag+">";
    }catch{
      return '<code class="tex-fallback" title="此公式无法排版，已保留 LaTeX 原文">'+esc(mark+tex+mark)+"</code>";
    }
  }
  function linkFor(info,page) {
    const href=page&&info.link?info.link+"?page="+page:(info.itemLink||info.link||"");
    return /^zotero:\/\/(?:open-pdf|select)\/(?:library|groups\/\d+)\/items\/[A-Za-z0-9]+(?:\?page=\d+)?$/.test(href)?href:"";
  }
  function markers(value,sources,note) {
    const pattern=/[\[【［]([^【】［］[\]\n]{1,70})[\]】］]/g;
    let out="",cursor=0;
    for(const m of value.matchAll(pattern)){
      let code="";
      const parts=m[1].split(/\s*(?:[;；、]|,(?=\s*[A-Z]\s+))\s*/);
      const bits=parts.map(piece=>{
        const item=piece.trim().match(/^(?:(?:文献|论文)?([A-Z]{1,4})(?![a-z])(?:\s*[·:,，：-]?\s*))?(?:(?:[pP]{1,2}\.?\s*|第\s*)([0-9]{1,6})(?:\s*页)?|摘要|abstract)?$/);
        if(!item||(!item[1]&&!item[2]&&!code)) return "";
        if(item[1]) code=item[1];
        const page=Number(item[2]||0);
        const i=sources.findIndex(x=>x.code===code);
        const src=sources[i];
        if(!src||(!page&&item[2])||(page&&(!src.pdfID||!src.pages.has(page)))) return "";
        const tag=(code?code+(page?" · ":""):"")+(page?"第 "+page+" 页":src.kind==="摘要"?" · 摘要":"");
        const original="["+piece.trim()+"]";
        const url=linkFor(src,page);
        if(note) return url?'<a href="'+esc(url)+'">'+esc(original)+'</a>':esc(original);
        return '<button type="button" class="ref" data-ref="'+i+'" data-page="'+page+'" title="'+esc(src.title)+'">'+esc(tag)+'</button>';
      });
      if(bits.some(v=>!v)) continue;
      out+=esc(value.slice(cursor,m.index))+bits.join(" ");cursor=m.index+m[0].length;
    }
    return out+esc(value.slice(cursor));
  }
  const tags=new Set(["p","h1","h2","h3","h4","h5","h6","b","strong","s","em","del","blockquote","ol","ul","li","table","thead","tbody","tr","th","td"]);
  function markup(value,sources=[],note=false) {
    const source=Leaf.clean(value);
    const visit=tokens=>tokens.map(t=>{
      if(t.hidden) return "";
      switch(t.type) {
        case "inline":return visit(t.children||[]);
        case "text":case "text_special":return markers(t.content,sources,note);
        case "softbreak":case "hardbreak":return "<br/>";
        case "hr":return "<hr/>";
        case "leaf_display":return formula(t.content,true,true,note);
        case "leaf_math":return formula(t.content,false,t.meta.display,note);
        case "code_inline":return "<code>"+esc(t.content)+"</code>";
        case "fence":case "code_block":{
          const lang=t.info?.trim().toLowerCase();
          if(["math","latex","tex","katex"].includes(lang)) {
            const raw=t.content.trim().replace(/^\$\$([\s\S]+)\$\$$/,"$1").replace(/^\\\[([\s\S]+)\\\]$/,"$1");
            return formula(normalize(raw),true,true,note);
          }
          return "<pre><code>"+esc(t.content.replace(/\n$/,""))+"</code></pre>";
        }
        case "image":return esc(t.content||"");
        case "link_open":case "link_close":return "";
      }
      if(!tags.has(t.tag)) return esc(t.content||"");
      let tag=t.tag;
      if(/^h[1-6]$/.test(tag)) tag="h"+Math.min(5,Number(tag[1])+1);
      if(t.nesting===1){
        if(tag==="table"&&!note) return '<div class="table-clip" tabindex="0"><table>';
        const start=tag==="ol"?Number(t.attrGet("start")):0;
        return "<"+tag+(start>1?' start="'+start+'"':"")+">";
      }
      if(t.nesting===-1) return "</"+tag+">"+(tag==="table"&&!note?"</div>":"");
      return "";
    }).join("");
    try{return visit(md.parse(source,{}));}
    catch{return "<p>"+esc(source).replace(/\n/g,"<br/>")+"</p>";}
  }
  function noteHTML(title,body,sources,multi) {
    const name=Leaf.clean(title)||(multi?"多篇研读笔记":"阅读笔记");
    const items=sources.map(src=>{
      const label=esc((src.code?src.code+" · ":"")+src.title);
      const url=linkFor({...src,itemLink:src.link||src.itemLink},0);
      return "<p>"+(url?'<a href="'+esc(url)+'">'+label+"</a>":label)+"</p>";
    });
    return "<h2>"+esc(name)+"</h2>"+markup(body,sources,true)+(items.length?"<h3>来源</h3>"+items.join(""):"");
  }
  function render(node,body,sources=[],navigate) {
    const doc=node.ownerDocument;
    try{
      const parser=new doc.defaultView.DOMParser();
      const html=parser.parseFromString(markup(body,sources),"text/html");
      // Only the tags emitted by the token renderer or KaTeX MathML may cross
      // into the privileged Zotero document. No URLs or handlers are copied.
      const mathNS="http://www.w3.org/1998/Math/MathML";
      const allowedMath=/^(?:math|semantics|annotation|mrow|mn|mi|mo|mtext|ms|mspace|mfrac|msqrt|mroot|mstyle|mpadded|mphantom|mfenced|menclose|msub|msup|msubsup|munder|mover|munderover|mmultiscripts|mprescripts|none|mtable|mtr|mtd|mlabeledtr)$/;
      const allowedAttributes=/^(?:display|displaystyle|scriptlevel|mathvariant|mathsize|accent|accentunder|stretchy|symmetric|fence|separator|lspace|rspace|largeop|movablelimits|form|minsize|maxsize|rowalign|columnalign|rowspacing|columnspacing|columnlines|rowlines|rowspan|columnspan|width|height|depth|voffset|notation|linethickness|encoding|side|frame|framespacing|align)$/;
      for(const e of html.body.querySelectorAll("*")){
        const math=e.namespaceURI===mathNS;
        if(math?!allowedMath.test(e.localName):(!tags.has(e.localName)&&!["hr","br","div","span","pre","code","button"].includes(e.localName))){
          e.replaceWith(html.createTextNode(e.textContent||""));continue;
        }
        for(const attr of Array.from(e.attributes)){
          if(math?allowedAttributes.test(attr.name):/^(?:class|title|data-ref|data-page|type|tabindex|start)$/.test(attr.name)) continue;
          e.removeAttribute(attr.name);
        }
      }
      const frag=doc.createDocumentFragment();
      for(const child of html.body.childNodes) frag.append(doc.importNode(child,true));
      node.replaceChildren(frag);node.classList.add("rich");
      for(const b of node.querySelectorAll("button.ref")){
        const src=sources[Number(b.dataset.ref)],page=Number(b.dataset.page);
        if(!src||!navigate||(page&&!src.pages.has(page))) {b.replaceWith(doc.createTextNode(b.textContent));continue;}
        b.onclick=()=>navigate(src,page);
      }
    }catch{node.textContent=body;}
  }
  return {markup,noteHTML,render,normalize,markers,linkFor,readFormula};
})();
