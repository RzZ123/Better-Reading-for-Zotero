// Keep recognized equations intact across translation engines. The only durable
// representation is ordinary Markdown and LaTeX, also used by the notes editor.
const TranslationMath=(()=>{
  const supers="⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁼⁽⁾ⁿⁱ",subs="₀₁₂₃₄₅₆₇₈₉₊₋₌₍₎ₙᵢ";
  const plain="0123456789+-=()ni";
  const script=(s,chars,mark)=>mark+"{"+[...s].map(c=>plain[chars.indexOf(c)]).join("")+"}";
  function cleanTeX(text){
    // Decode a second layer of JSON escaping only when it is unambiguous.
    // A normal \\ row separator must survive a matrix or aligned environment.
    let tex=text.trim().replace(/[＼﹨]/g,"\\").replace(/[\u200b\ufeff]/g,"");
    if(/\\\\[a-zA-Z]/.test(tex)&&!/(^|[^\\])\\[a-zA-Z]/.test(tex)&&
       (!/\\(?:begin|end)\b/.test(tex)||/\\\\begin\{/.test(tex)))tex=tex.replace(/\\\\/g,"\\");
    return tex.replace(/(\d)%(?![a-zA-Z])/g,"$1\\%");
  }
  const subSup=s=>s.replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁼⁽⁾ⁿⁱ]+/g,v=>script(v,supers,"^"))
    .replace(/[₀₁₂₃₄₅₆₇₈₉₊₋₌₍₎ₙᵢ]+/g,v=>script(v,subs,"_"));
  function bareTex(s){
    return subSup(s).replace(/−/g,"-").replace(/×/g,"\\times ").replace(/⋅/g,"\\cdot ")
      .replace(/±/g,"\\pm ").replace(/≤/g,"\\le ").replace(/≥/g,"\\ge ")
      .replace(/≈/g,"\\approx ").replace(/≠/g,"\\ne ").replace(/∞/g,"\\infty ")
      .replace(/∑/g,"\\sum ").replace(/∫/g,"\\int ").replace(/∈/g,"\\in ")
      .replace(/(?<!\\)\b(sin|cos|tan|exp|ln|log|lim|max|min|det)(?![a-zA-Z])/g,"\\$1 ")
      .replace(/%/g,"\\%").trim();
  }
  const mark=(tex,block)=>block?"$$"+tex+"$$":"$"+tex+"$";
  const opener={"(":")","[":"]","{":"}"};
  function group(s,i,limit) {
    const stack=[opener[s[i]]];
    if(!stack[0])return -1;
    for(let j=i+1;j<limit;j++){
      const c=s[j];
      if(c==="\n"||c==="$"||c==="\x60")return -1;
      if(c==="\\"){j++;continue;}
      if(opener[c]){if(stack.length>20)return -1;stack.push(opener[c]);}
      else if(")]}".includes(c)){
        if(stack.pop()!==c)return -1;
        if(!stack.length)return j+1;
      }
    }
    return -1;
  }
  const atom=/\\(?:[dt]?frac|sqrt|sum|prod|int|iint|partial|nabla|infty|math(?:bb|cal|scr|rm|bf|it)|boldsymbol|operatorname|vec|hat|widehat|bar|overline|tilde|dot|ddot|text|exp|log|sin|cos|tan|lim|ln|max|min|argmin|argmax|norm|[aA]lpha|[bB]eta|[gG]amma|[dD]elta|[eE]psilon|varepsilon|zeta|eta|[tT]heta|vartheta|iota|kappa|[lL]ambda|mu|nu|[xX]i|[pP]i|rho|[sS]igma|tau|[uU]psilon|[pP]hi|varphi|chi|[pP]si|[oO]mega)(?![A-Za-z])|(?:sin|cos|tan|exp|log|ln|lim|max|min|det)(?=[(_^])|(?:[A-Za-z]|[a-zA-Z]{2,3}(?=[_^⁰¹²³⁴⁵⁶⁷⁸⁹]))(?![A-Za-z])|[α-ωΑ-Ωϵϕϑ∑∫∞∇∂]|\d+(?:\.\d+)?%?/y;
  const product=/(?:[A-Z][a-z]|[A-Z]{2,3})(?![a-zA-Z])/y;
  const suffix=/[_^](?:\\[a-zA-Z]+|\d+|[a-zA-Zα-ωΑ-Ω*])|[⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁼⁽⁾ⁿⁱ₀₁₂₃₄₅₆₇₈₉₊₋₌₍₎ₙᵢ]+/y;
  const op=/[ \t]*(?:[=+×⋅±≤≥≈≠−<>∈*/-]|\\(?:pm|mp|cdot|times|leq?|geq?|ne[q]?|approx|in|to|sim|propto)(?![A-Za-z]))[ \t]*/y;
  const gap=(s,i)=>{while(s[i]===" "||s[i]==="\t")i++;return i;};
  function match(rule,s,i){rule.lastIndex=i;return rule.exec(s)?.[0]||"";}
  // This is intentionally a small grammar. Running text, citations, identifiers,
  // prices and missing PDF glyphs should not be rewritten as mathematics.
  function bare(s,i) {
    if(i&&/[A-Za-z0-9_$\\@.]/.test(s[i-1]))return;
    const limit=Math.min(s.length,i+560);
    let at=i,end=i,strong=false,relation=false,hasVar=false,operators=0,prior=false;
    for(let steps=0;at<limit&&steps<70;steps++){
      const a=match(atom,s,at)||(relation?match(product,s,at):"");
      let next=at+a.length;
      if(!a){
        if(s[at]!=="("||(!prior&&!operators))break;
        next=group(s,at,limit);
        if(next<0||/[a-zA-Z]{5,}|[\u3400-\u9fff]/.test(s.slice(at,next).replace(/\\[a-zA-Z]+/g,"")))break;
      }else{
        if(!/^\d/.test(a))hasVar=true;
        if(/^[α-ωΑ-Ωϵϕϑ]$/.test(a)&&!/[α-ωΑ-Ω]/.test(s[next]||"")&&!/[α-ωΑ-Ω]/.test(s[at-1]||""))strong=true;
        if(a[0]==="\\"){
          const arity=/^\\[dt]?frac$/.test(a)?2:/^\\(?:sqrt|math\w+|boldsymbol|operatorname|vec|hat|widehat|bar|overline|tilde|dot|ddot|text)$/.test(a)?1:0;
          if(a==="\\sqrt"&&s[next]==="["){next=group(s,next,limit);if(next<0)break;}
          for(let n=0;n<arity;n++){
            const start=gap(s,next);
            next=s[start]==="{"?group(s,start,limit):-1;
            if(next<0)break;
          }
          if(next<0||a==="\\text"&&!prior)break;
          strong=true;
        }
      }
      for(let n=0;n<2;n++){
        if((s[next]==="_"||s[next]==="^")&&(s[next+1]==="{"||s[next+1]==="(")){
          const j=group(s,next+1,limit);
          if(j<0)break;
          next=j;strong=true;
        }else{
          const z=match(suffix,s,next);
          if(!z)break;
          if(z[0]==="_"&&/[a-zA-Z]/.test(s[next+z.length]||""))break;
          next+=z.length;strong=true;
        }
      }
      if(next>limit||next<=at)break;
      end=next;
      const sign=match(op,s,end);
      if(sign){
        const rhs=end+sign.length;
        let look=rhs;
        if(s[look]==="-"||s[look]==="−")look++;
        if(s[look]!=="("&&!match(atom,s,look)&&!(/[=≈]/.test(sign)&&match(product,s,look)))break;
        if(/[=≤≥≈≠<>∈]|\\(?:le|ge|ne|in|approx|to)/.test(sign))relation=true;
        operators++;at=look;prior=true;continue;
      }
      // Adjacent factors and functions, e.g. A_i x and f(x).
      if(s[end]==="("||s[end]==="\\"||/[α-ωΑ-Ω]/.test(s[end]||"")||
        (/[0-9}]/.test(s[end-1])&&/[a-zA-Z]/.test(s[end]||""))) {
        at=end;prior=true;continue;
      }
      if(strong&&/[ \t]/.test(s[end]||"")&&match(atom,s,gap(s,end))&&/^[\\α-ωΑ-Ωa-zA-Z∑∫]/.test(s[gap(s,end)])&&
          !/^[aI]\s+[a-zA-Z]{2}/.test(s.slice(gap(s,end),gap(s,end)+12))) {
        at=gap(s,end);prior=true;continue;
      }
      break;
    }
    if(!hasVar||!(strong||relation)||end<=i||/[a-zA-Z0-9_\\^]/.test(s[end]||""))return;
    const raw=s.slice(i,end);
    if(raw.startsWith("\\")&&s[i-1]===":"||/\\(?:href|url|includegraphics|html|def|newcommand)/.test(raw))return;
    const tex=bareTex(raw).replace(/([_^])\(([^()\n]{1,64})\)/g,"$1{($2)}");
    return {tex,end,display:false};
  }

  // Only undo common escaping at the boundaries of a complete expression.
  function unescapePair(text,left,right){
    const open="\\\\"+left,close="\\\\"+right;
    if(!text.includes(open))return text;
    let start=0,out="";
    for(;;){
      const i=text.indexOf(open,start);
      if(i<0)break;
      const j=text.indexOf(close,i+open.length);
      if(j<0)break;
      const content=text.slice(i+open.length,j);
      out+=text.slice(start,i);
      out+=content.length>14000?text.slice(i,j+close.length):"\\"+left+cleanTeX(content)+"\\"+right;
      start=j+close.length;
    }
    return out+text.slice(start);
  }
  function boundaries(s){
    const v=s.replace(/[＄﹩]/g,"$").replace(/[＼﹨](?=[()（）[\]a-zA-Z])/g,"\\")
      .replace(/\\（/g,"\\(").replace(/\\）/g,"\\)")
      .replace(/\\\$\\\$([^$]{1,14000})\\\$\\\$/g,(_,v)=>"$$"+v+"$$")
      .replace(/\\\$([^\d\s$][^$\n]{0,1500}?)\\\$/g,(_,v)=>"$"+v+"$");
    return unescapePair(unescapePair(v,"(",")"),"[","]");
  }
  function wrapped(raw){
    const v=raw.trim(),f=Rich.readFormula(v)||bare(v,0);
    return f&&f.end===v.length?f:null;
  }
  // Preserve code fences except a labelled math block or a complete equation.
  const specials=/(?:https?:\/\/|zotero:\/\/|www\.)[^\s\u3400-\u9fff]+|[\w.+-]{1,96}@[\w.-]+\.\w+|(?:[a-zA-Z]:\\|\/(?:home|Users|usr)\/)[^\s]+/y;
  function special(s,i){
    if(s[i]!=="\x60"&&s[i]!=="~"){
      const raw=match(specials,s,i);
      return raw?{end:i+raw.length}:null;
    }
    let start=i+1;
    while(s[start]===s[i])start++;
    const ticks=s.slice(i,start);
    if(s[i]==="~"&&ticks.length<3)return {end:start};
    const close=s.indexOf(ticks,start);
    if(close<0)return {end:ticks.length>=3?s.length:start};
    const end=close+ticks.length,body=s.slice(start,close);
    if(ticks.length>=3&&body.includes("\n")){
      const line=body.indexOf("\n"),type=body.slice(0,line).trim().toLowerCase();
      const v=body.slice(line+1).trim();
      const parsed=wrapped(v);
      if(v&&(/^(math|latex|tex|katex)$/.test(type)||!type&&parsed))return {end,math:{tex:parsed?.tex||v,display:true}};
      return {end};
    }
    if(body.includes("\n"))return {end:start};
    return {end,math:wrapped(body)};
  }
  function scan(text,replace){
    const s=boundaries(text);
    if(!/[$\\_^=≤≥≈≠<>∈α-ωΑ-Ωϵϕϑ⁰¹²³⁴⁵⁶⁷⁸⁹₀-₉\x60~]/.test(s))return s;
    const lastPar=s.lastIndexOf("\\)"),lastSquare=s.lastIndexOf("\\]");
    let out="",start=0;
    const next=/[a-zA-Z0-9α-ωΑ-Ωϵϕϑ∇∑∂∫∞\x60~$\\/]/g;
    while(start<s.length){
      next.lastIndex=start;
      const m=next.exec(s);
      if(!m){out+=s.slice(start);break;}
      const i=m.index;
      out+=s.slice(start,i);
      const x=(s[i]==="\x60"||s[i]==="~"||!/[a-zA-Z0-9]/.test(s[i-1]||""))?special(s,i):null;
      if(x&&!x.math){out+=s.slice(i,x.end);start=x.end;continue;}
      if(s[i]==="\\"&&s[i+1]==="$"){out+="\\$";start=i+2;continue;}
      const unclosed=s[i]==="\\"&&(s[i+1]==="("&&i>lastPar||s[i+1]==="["&&i>lastSquare);
      const term=x?.math||!unclosed&&(Rich.readFormula(s,i)||bare(s,i));
      if(!term){
        let n=i+1;
        if(/[a-zA-Z0-9]/.test(s[i]))while(/[a-zA-Z0-9]/.test(s[n]||""))n++;
        out+=s.slice(i,n);start=n;continue;
      }
      const end=x?.end||term.end;
      const display=term.display;
      const tex=cleanTeX(display?term.tex:term.tex.replace(/\s*\n\s*/g," "));
      const formula=mark(tex,display);
      const value=replace(formula,display,i,end,s);
      if(out.endsWith("$")&&value.startsWith("$"))out+=" ";
      out+=value;start=end;
    }
    return out;
  }
  // Put a display equation on its own line for both the HTML view and the
  // native Zotero note schema, even when a service collapsed the line breaks.
  function canonical(text) {
    return scan(Leaf.clean(text),(formula,display,i,end,s)=>{
      if(!display)return /\d/.test(s[end]||"")?"\\("+formula.slice(1,-1)+"\\)":formula;
      const after=s.slice(end,end+30);
      if(s[i-1]==="|"||after.startsWith("|"))return formula;
      const lead=i&&s[i-1]!=="\n"?"\n":"";
      const tail=after&&!/^[ \t]*(?:\n|[。，、；：:;,.!?！？])/.test(after)?"\n":"";
      return lead+formula+tail;
    });
  }
  function splitAt(chunk,proposed){
    // Return the preceding boundary if a service length limit cuts a marker.
    const cut=chunk.slice(Math.max(0,proposed-34),proposed);
    const pos=cut.lastIndexOf("P");
    if(pos<0)return proposed;
    const i=proposed-cut.length+pos;
    const token=chunk.slice(i,i+40).match(/^PL(?:\d{1,7})?X\d{1,7}XLP/);
    return token&&i+token[0].length>proposed?i:proposed;
  }
  const board=/[０-９Ａ-Ｚａ-ｚ]/g;
  const latin=s=>s.replace(board,ch=>String.fromCharCode(ch.charCodeAt(0)-65248));
  function preview(text){
    // A delta may stop between the opening delimiter and its closing partner.
    // While streaming, keep that unfinished suffix out of the Markdown parser.
    const marker=/\\[(\[]|\$\$?/g;
    for(let m;(m=marker.exec(text));){
      if(text[m.index-1]==="\\")continue;
      const math=Rich.readFormula(text,m.index);
      if(math){marker.lastIndex=math.end;continue;}
      if(m[0]==="$"&&/\d/.test(text[marker.lastIndex]||""))continue;
      if(text.length-m.index<=14000)return text.slice(0,m.index);
      return text;
    }
    return text;
  }
  function prepare(input){
    const text=Leaf.clean(input),equations=[];
    let prefix="PLX";
    const flat=latin(text).replace(/[\s_\u200b-]/g,"").toUpperCase();
    if(flat.includes(prefix)){
      const taken=new Set(flat.match(/PL\d{0,7}X/g));
      for(let n=1;taken.has(prefix);n++)prefix="PL"+n+"X";
    }
    const encoded=scan(text,(formula,display)=>{
      const token=prefix+(equations.length+1)+"XLP";
      equations.push({token,formula,display});
      return token;
    });
    if(!equations.length)return {input:text,local:false,count:0,decode:(v,_job,partial)=>canonical(partial?preview(v):v)};
    // Some translators lowercase or add odd spaces/hyphens to alphanumerics.
    // Match only the tag chosen for this input and convert bounded decimal IDs.
    const sep="[ \\t\\u200b\\u00a0_-]{0,3}";
    const letters=str=>[...str].map(c=>"["+c+String.fromCharCode(c.charCodeAt(0)+65248)+"]").join(sep);
    const id=letters(prefix)+sep+"((?:[0-9０-９]"+sep+"){1,7})"+letters("XLP");
    const token=new RegExp(id,"gi");
    const pattern=new RegExp("(?:\\\\\\(|\\\\\\[|[$]{1,2}|\x60{1,3})[ \\t]*("+id+")[ \\t]*(?:\\\\\\)|\\\\\\]|[$]{1,2}|\x60{1,3})","gi");
    const strip=v=>v.replace(pattern,(_,key)=>key);
    const local=!encoded.replace(token,"").replace(/[\s,.?!:;，。：、！？；]/g,"");
    function decode(value,job,partial=false){
      const used=new Set();
      let mismatch=false;
      let raw=strip(boundaries(Leaf.clean(value)));
      if(partial){
        // Do not flash half a marker back to the reader as the stream arrives.
        raw=raw.replace(/P(?:L(?:X+[\d０-９]*X*L?)?)?$/i,"");
      }
      const restored=raw.replace(token,(key,num)=>{
        const index=Number(latin(num).replace(/\D/g,""))-1;
        const e=equations[index];
        if(!e){mismatch=true;return "〔公式待核对〕";}
        if(used.has(index))mismatch=true;
        used.add(index);
        // Use bracket delimiters as an intermediate form. Neighboring tags may
        // touch after translation and must not become a single $$ delimiter.
        return e.display?"\\["+e.formula.slice(2,-2)+"\\]":"\\("+e.formula.slice(1,-1)+"\\)";
      });
      let result=canonical(partial?preview(restored):restored);
      if(!partial){
        const missing=equations.filter((v,i)=>!used.has(i));
        if(missing.length){
          const hint="以下原式在译文中的位置未确认";
          result+="\n\n**"+hint+"**\n\n"+missing.map(item=>item.formula).join("\n\n");
          mismatch=true;
        }
        if(job&&mismatch)job.mathWarning="翻译引擎改变了公式标记，请对照原文核对。";
      }
      return result.trim();
    }
    return {input:encoded,local,count:equations.length,decode,example:equations[0].token};
  }
  return {prepare,canonical,splitAt};
})();
