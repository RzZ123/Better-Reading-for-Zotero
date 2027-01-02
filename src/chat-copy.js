// Only the visible question/answer text owns a copy action. Do not redirect
// shortcuts from the PDF viewer, editors, another window, or another topic.
const ChatCopy=(()=>{
  const body=".bubble,.prose,.pending";
  const element=n=>n?.nodeType===1?n:n?.parentElement;
  const closest=(n,query)=>element(n)?.closest(query);
  const block=/^(p|h[1-6]|div|ul|ol|li|pre|blockquote|tr|table|hr)$/;
  const shortcut=e=>(e.ctrlKey||e.metaKey)&&!e.shiftKey&&!e.altKey&&!e.isComposing&&e.keyCode!==229&&
    (e.key?.toLowerCase()==="c"||e.code==="KeyC");

  // Convert the selected fragment, never the source of an entire answer.
  // MathML includes both presentation nodes and a hidden duplicate annotation.
  function plain(fragment){
    let out="",breakBefore="";
    function write(text){
      if(!text)return;
      if(out&&breakBefore&&!out.endsWith("\n"))out+=breakBefore;
      breakBefore="";out+=text;
    }
    function walk(node){
      if(node.nodeType===3){write(node.data);return;}
      const tag=node.localName;
      if(node.hidden||tag==="annotation"||node.getAttribute?.("aria-hidden")==="true")return;
      if(tag==="br"){out+="\n";breakBefore="";return;}
      const row=node.classList?.contains("math-row");
      const math=row||node.classList?.contains("math-inline");
      const section=block.test(tag);
      if(section)breakBefore="\n";
      if(math&&node.title){
        const mark=row?"$$":"$";
        write(mark+node.title+mark);
      }else for(const child of node.childNodes)walk(child);
      if(tag==="td"||tag==="th")breakBefore="\t";
      if(section)breakBefore="\n";
    }
    walk(fragment);
    return out;
  }
  function read(list,ranges,turn=null){
    if(turn&&!ranges.some(r=>r.intersectsNode(turn)))return "";
    const values=[];
    for(const range of ranges){
      const single=closest(range.startContainer,body);
      const targets=single&&single.contains(range.endContainer)?[single]:list.querySelectorAll(body);
      for(const node of targets){
        if(!list.contains(node)||!range.intersectsNode(node))continue;
        const part=range.cloneRange();
        // Trim away timestamps, status labels, action buttons, and other UI.
        if(!node.contains(range.startContainer))part.setStart(node,0);
        if(!node.contains(range.endContainer))part.setEnd(node,node.childNodes.length);
        if(part.collapsed)continue;
        const a=closest(part.startContainer,".math-inline,.math-row");
        const b=closest(part.endContainer,".math-inline,.math-row");
        if(a)part.setStartBefore(a);
        if(b)part.setEndAfter(b);
        const text=plain(part.cloneContents());
        if(text)values.push(text);
      }
    }
    return values.join("\n\n");
  }
  function selection(win,root,list){
    try{
      const sel=root.getSelection?.()||win.getSelection();
      if(!sel||sel.isCollapsed||!sel.rangeCount)return [];
      const ranges=[];
      for(let i=0;i<sel.rangeCount;i++){
        const r=sel.getRangeAt(i);
        if(!list.contains(r.startContainer)||!list.contains(r.endContainer))return [];
        if(!r.collapsed)ranges.push(r);
      }
      return ranges;
    }catch{return [];}
  }

  // Streaming reparses Markdown. Map each endpoint to a text offset in
  // its own message and restore it only if the selected text still matches.
  function bookmark(list,range){
    const point=(node,offset)=>{
      const part=closest(node,body);
      if(!part)return null;
      const prefix=range.cloneRange();
      prefix.selectNodeContents(part);prefix.setEnd(node,offset);
      const live=!!part.closest(".turn.current");
      const pos=prefix.toString().length;
      return (shift=0)=>{
        const next=list.contains(part)?part:live&&list.lastElementChild?.querySelector(
          part.classList.contains("bubble")?".bubble":".prose,.pending");
        if(!next)return null;
        const walker=next.ownerDocument.createTreeWalker(next,4);
        let n,left=pos+shift;
        while((n=walker.nextNode())){
          if(left<=n.length)return [n,left];
          left-=n.length;
        }
        return null;
      };
    };
    const start=point(range.startContainer,range.startOffset),end=point(range.endContainer,range.endOffset);
    if(!start||!end)return null;
    const before=range.toString();
    const message=closest(range.commonAncestorContainer,".pending");
    const prefix=range.cloneRange();
    if(message){prefix.selectNodeContents(message);prefix.setEnd(range.startContainer,range.startOffset);}
    const offset=message?prefix.toString().length:0;
    const at=shift=>{
      const a=start(shift),b=end(shift);
      if(!a||!b)return null;
      const next=list.ownerDocument.createRange();
      next.setStart(...a);next.setEnd(...b);
      return !next.collapsed&&next.toString()===before?next:null;
    };
    return ()=>{
      const exact=at(0);
      if(exact||!message||!before)return exact;
      // A closing **, for example, removes two visible characters. Only
      // relocate an unambiguous selection within this same streaming message.
      const current=list.contains(message)?message:list.lastElementChild?.querySelector(".pending,.prose");
      const text=current?.textContent||"",pos=text.indexOf(before);
      return pos!==-1&&pos===text.lastIndexOf(before)?at(pos-offset):null;
    };
  }
  function bind(panel){
    const {win,doc,$,root,host}=panel,list=$("conversation"),popup=$("copy-selection"),scroll=$("history");
    const remove=[];
    let dragging=false,frame=null,copied=null,owner=null,finished=false;
    const on=(node,type,fn,capture=false)=>{
      node.addEventListener(type,fn,capture);
      remove.push(()=>node.removeEventListener(type,fn,capture));
    };
    const active=()=>panel.visible&&!panel.closed&&panel.s&&panel.s===owner&&panel.s.tab==="chat"&&
      !panel.s.choosing&&!panel.archiving&&!panel.previewData&&!panel.setup&&!panel.picker&&$("welcome").hidden;
    const chosen=()=>active()?selection(win,root,list):[];
    const uncopied=()=>{
      if(copied===null)return;
      clearTimeout(copied);copied=null;
      label(popup,"copy","复制选中");
    };
    const hide=()=>{popup.hidden=true;uncopied();};
    const reset=()=>{
      if(selection(win,root,list).length){
        try{(root.getSelection?.()||win.getSelection()).removeAllRanges();}catch{}
      }
      hide();dragging=false;finished=false;owner=null;
    };
    const place=()=>{
      frame=null;
      if(dragging||!active())return hide();
      if(root.activeElement&&root.activeElement!==popup&&!list.contains(root.activeElement))return hide();
      const ranges=chosen();
      if(!ranges.length)return hide();
      const last=ranges.at(-1);
      if(!closest(last.commonAncestorContainer,body)&&!Array.from(list.querySelectorAll(body)).some(n=>last.intersectsNode(n)))return hide();
      const vp=scroll.getBoundingClientRect(),box=$("leaf").getBoundingClientRect();
      const rects=Array.from(last.getClientRects()).filter(r=>r.width&&r.height&&r.top<vp.bottom&&r.bottom>vp.top&&r.right>vp.left&&r.left<vp.right);
      if(!vp.width||!rects.length)return hide();
      const end=rects.at(-1),first=rects[0];
      popup.hidden=false;
      const w=popup.offsetWidth,h=popup.offsetHeight;
      let x=end.right-w/2,y=end.bottom+6;
      if(first.top-h-6>=vp.top){x=first.left+Math.min(32,first.width/2)-w/2;y=first.top-h-6;}
      if(y+h>vp.bottom-2){x=vp.right-w-10;y=vp.bottom-h-5;}
      popup.style.left=(Math.max(vp.left+6,Math.min(x,vp.right-w-9))-box.left)+"px";
      popup.style.top=(Math.max(vp.top+2,y)-box.top)+"px";
    };
    const schedule=()=>{
      if(frame===null&&!panel.closed&&(active()||!popup.hidden))frame=win.requestAnimationFrame(place);
    };
    const copy=(turn=null,event=null)=>{
      const ranges=chosen();
      if(!ranges.length)return false;
      const text=read(list,ranges,turn);
      if(!text)return false;
      if(event?.type==="copy"&&event.clipboardData){
        event.clipboardData.setData("text/plain",text);
      }else Bridge.copy(text);
      event?.preventDefault();event?.stopImmediatePropagation();
      clearTimeout(copied);label(popup,"check","已复制");
      copied=setTimeout(()=>{label(popup,"copy","复制选中");copied=null;schedule();},1100);
      schedule();
      return true;
    };
    const keyboard=e=>{
      if(e.defaultPrevented||!active()||e.type==="keydown"&&!shortcut(e))return;
      const origin=e.composedPath?.()[0]||e.target;
      const editable=n=>n?.isContentEditable||/^(input|textarea|select|textbox|browser|iframe)$/.test(n?.localName);
      if(editable(origin)||editable(root.activeElement)||editable(doc.activeElement))return;
      const inChat=node=>node===popup||!!node?.nodeType&&list.contains(node);
      if(!inChat(origin)&&!inChat(root.activeElement))return;
      if(origin!==win&&origin!==doc&&origin!==doc.documentElement&&origin!==doc.body&&origin!==host&&
          !inChat(origin))return;
      panel.safely(()=>copy(null,e));
    };
    const release=()=>{
      if(!dragging)return;
      dragging=false;
      if(active()&&finished){finished=false;panel.drawTurns();}
      else if(active()&&owner?.job?.partialText)panel.drawPartial(owner.job);
      schedule();
    };
    on(list,"mousedown",e=>{
      if(e.button!==0)return;
      if(closest(e.target,".copy-answer")){e.preventDefault();return;}
      if(closest(e.target,body)){dragging=true;hide();}
    });
    on(win,"mouseup",release,true);
    on(list,"mousemove",e=>{if(dragging&&!e.buttons)release();});
    on(win,"pointercancel",release,true);
    on(win,"blur",release);
    on(popup,"mousedown",e=>e.preventDefault());
    on(popup,"click",()=>panel.safely(()=>copy()));
    on(doc,"selectionchange",schedule);
    on(root,"focusin",e=>{if(e.target!==popup&&!list.contains(e.target))hide();});
    on(scroll,"scroll",schedule,true);
    on(win,"resize",schedule);
    on(win,"keydown",keyboard,true);
    on(win,"copy",keyboard,true);
    return {
      copy,
      get dragging(){return dragging;},
      defer(s){
        if(dragging&&owner===s&&active()){finished=true;return true;}
        if(owner!==s){reset();owner=s;}
        return false;
      },
      preserve(node){
        try{
          const ranges=chosen();
          if(!ranges.length||node&&!ranges.some(r=>r.intersectsNode(node)))return;
          const bookmarks=ranges.map(r=>bookmark(list,r));
          if(bookmarks.some(b=>!b))return;
          return ()=>{
            try{
              const next=bookmarks.map(get=>get());
              if(next.every(Boolean)){
                const sel=root.getSelection?.()||win.getSelection();
                sel.removeAllRanges();
                for(const r of next)sel.addRange(r);
              }
            }catch{}
            schedule();
          };
        }catch{}
      },
      reset,
      destroy(){
        for(const off of remove)off();
        if(frame!==null)win.cancelAnimationFrame(frame);
        clearTimeout(copied);hide();
      }
    };
  }
  return {bind,plain,read,selection,shortcut};
})();
