// Each tile belongs to one actual sample in this clip and this track run.
(function(root){
 'use strict';
 const Chart=typeof module!=='undefined'?require('./shot-chart'):root.ShotChart;
 const finite=Number.isFinite;
 const offsets=Array.from({length:21},(_,i)=>i-10);
 function frames(session,shots,index){
   const {raw,hz}=session,s=shots[index],center=Math.round((s.estimate??s.release)*hz);
   const runs=Chart.trackRuns(session),current=Math.round(s.release*hz);
   const skip=Chart.duplicateFrames(raw,hz,Math.max(0,Math.round(s.segment[0]*hz)),
     Math.min(raw.length-1,Math.round(s.segment[1]*hz)));
   skip.delete(center);skip.delete(current);
   const source=new Map([[0,center]]);
   for(const direction of [-1,1]){
     let i=center;
     for(let n=1;n<=10;n++){
       do{i+=direction}while(skip.has(i));
       source.set(n*direction,i);
     }
   }
   return offsets.map(offset=>{
     const i=source.get(offset),f=raw[i],item={i,offset,current:i===current,t:f?.t};
     let reason='';
     if(!f)reason=i<0?'片头之外':'片尾之外';
     else if(!runs||runs[i]<0||!f.lm||f.track!=='tracked')reason='没捕捉到球员';
     else if(runs[i]!==runs[current]||runs[center]!==runs[current]||f.cut||
       s.trackId&&f.trackId!==s.trackId||f.t<s.segment[0]-1e-6||f.t>s.segment[1]+1e-6)reason='跟踪已分段';
     else if(f.repeat||finite(f.mediaTime)&&f.mediaTime===raw[i-1]?.mediaTime)reason='重复画面';
     else if(f.timingIssue||!finite(f.mediaTime)||Math.abs(f.t*hz-i)>.01)reason='时间未核实';
     else if(shots.some((o,j)=>j<index?f.t-o.release<.35:j>index&&o.release-f.t<.35))reason='邻近其他投次';
     return {...item,reason};
   });
 }
 // Keep the exact original detection even after moving by more than 0.30 s.
 // Motion rechecks this mapping against detections in the same segment.
 function origins(shots,index,t){
   return new Map(shots.map((s,i)=>[i===index?t:s.release,s.estimate??null]));
 }
 function crop(session,center){
   const {w,h}=session,lm=session.raw[center]?.lm;
   if(![11,12,23,24].every(i=>lm?.[i]?.visibility>=.5))return [0,0,w,h];
   const sx=(lm[11].x+lm[12].x)*w/2,sy=(lm[11].y+lm[12].y)*h/2;
   const length=Math.min(w,h,Math.max(3.5*((lm[23].y+lm[24].y)*h/2-sy),.52*Math.min(w,h)));
   return [Math.max(0,Math.min(w-length,sx-length*.5)),Math.max(0,Math.min(h-length,sy-length*.67)),length,length];
 }
 async function open({session,file,shots,index,modal,close,onApply,label}){
   const s=shots[index],{raw,hz}=session;
   if(!s||!file)return;
   const list=frames(session,shots,index),center=list[10].i,auto=finite(s.estimate);
   const $=id=>document.getElementById(id);
   modal('选择出手帧','<div class="pick-meta"></div>'+
     '<div id="strip" aria-label="出手标记前后各十个采样帧"></div>'+
     '<p id="frameHint" role="status">点选画面后确认。手球接触看不清时可保留原标记。</p>'+
     '<div class="actions"><button id="unchanged">取消</button><button id="restoreFrame" hidden>恢复本投自动标记</button>'+
     '<button id="applyFrame" class="primary" disabled>用选中帧重算</button></div>');
   const dialog=$('dialog'),strip=$('strip'),abort=new AbortController(),hint=$('frameHint');
   const source=auto?'自动':'手动',stamp=t=>t.toFixed(3)+' 秒';
   const compressed=list.some(item=>item.i!==center+item.offset);
   dialog.querySelector('.pick-meta').textContent=label+' · '+source+'中心 #'+center+' · 当前 #'+
     Math.round(s.release*hz)+' · 前后各 10 个采样帧（'+hz+' Hz，从 0 编号）'+
     (compressed?' · 已跳过确认的重复画面，# 为原采样帧号，± 为去重后帧序。':'');
   dialog.classList.add('sequence');
   const url=URL.createObjectURL(file),box=crop(session,center);
   let video,chosen=null;
   const cleanup=()=>{
     abort.abort();dialog.classList.remove('sequence');
     if(video){video.removeAttribute('src');video.load()}
     URL.revokeObjectURL(url);
   };
   dialog.addEventListener('close',cleanup,{once:true});
   $('unchanged').onclick=close;
   $('applyFrame').onclick=()=>{if(chosen){close();onApply(chosen.t,false)}};
   $('restoreFrame').onclick=()=>{close();onApply(s.estimate,true)};
   const show=item=>{
     chosen=item;
     for(const b of strip.children)b.setAttribute('aria-pressed',b===item.btn?'true':'false');
     const k=item.offset;
     hint.textContent='选中 #'+item.i+' · '+stamp(item.t)+' · '+(!k?'与'+source+'标记相同':(k<0?'提前 ':'推后 ')+Math.abs(k)+(compressed?' 个去重帧':' 帧'))+
       (s.window&&(item.t<s.window[0]||item.t>s.window[1])?'，超出姿态估计范围，请核对。':'');
     $('applyFrame').disabled=false;
   };
   for(const item of list){
     const b=item.btn=document.createElement('button');
     b.type='button';b.disabled=true;b.dataset.offset=item.offset;
     b.className=(item.current?'current ':'')+(item.offset===0?'origin':'');
     const unavailable=item.reason&&!finite(item.t);
     const tag=document.createElement('b'),sub=document.createElement('small');
     tag.textContent=(unavailable?'':('#'+item.i+' · '))+
       (item.offset===0?source:(item.offset>0?'+':'')+item.offset)+(item.current?' · 当前':'');
     sub.textContent=unavailable?'':stamp(item.t);
     const placeholder=document.createElement('span');
     placeholder.textContent=item.reason||'读取中';
     b.append(placeholder,tag,sub);strip.append(b);
   }
   try{
     video=await Pose.open(url,abort.signal);
     for(const item of list){
       if(abort.signal.aborted||!strip.isConnected)return;
       if(item.reason)continue;
       const b=item.btn,ph=b.firstElementChild;
       try{
         const d=await Pose.frameAt(video,item.t,hz,abort.signal);
         if(abort.signal.aborted||!strip.isConnected)return;
         if(d.timingIssue||!finite(d.mediaTime)||Math.abs(d.mediaTime-raw[item.i].mediaTime)>.001){
           ph.textContent='画面时间不符';continue;
         }
         const cv=document.createElement('canvas');
         cv.width=380;cv.height=Math.round(380*box[3]/box[2]);cv.dataset.decoded=d.mediaTime;
         cv.getContext('2d').drawImage(video,...box,0,0,cv.width,cv.height);
         ph.replaceWith(cv);b.dataset.i=item.i;b.disabled=false;b.onclick=()=>show(item);
         b.setAttribute('aria-pressed','false');
         if(!item.offset&&auto&&s.manual)$('restoreFrame').hidden=false;
       }catch{ph.textContent='没捕捉到'}
     }
   }catch{
     if(!abort.signal.aborted)hint.textContent='原视频暂时无法读取，已保留原标记。';
   }finally{
     if(strip.isConnected){
       for(const ph of strip.querySelectorAll('span'))if(ph.textContent==='读取中')ph.textContent='没捕捉到';
       strip.dataset.ready='true';
     }
   }
 }
 const api={open,frames,origins};
 if(typeof module!=='undefined')module.exports=api;
 root.ShotPicker=api;
})(globalThis);
