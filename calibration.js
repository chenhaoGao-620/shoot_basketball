// Manual standing-height reference in the original video pixel grid.
// Pose is only a veto / visual check. Neither marker is inferred from a pose or ROI.
(function(root){
 'use strict';
 const node=typeof module!=='undefined'&&module.exports;
 const Motion=node?require('./analysis.js'):root.Motion;
 const finite=Number.isFinite;
 function visible(lm,i){
   return Motion.known(lm,i)&&lm[i].visibility>=.60&&(lm[i].presence??1)>=.60;
 }
 function stance(session,f){
   const {w,h}=session;
   if(!f?.lm||((session.video||f.track)&&f.track!=='tracked')||f.cut||f.breakTrack)
     return {reason:'没捕捉到连续跟踪的球员，请避开遮挡、切镜和换人。'};
   if(f.moving||f.pan)return {reason:'检测到机位移动，请换固定机位的画面。'};
   if(f.small||f.repeat)return {reason:'人物太小或画面重复，请换一帧。'};
   if(![23,24].every(i=>visible(f.lm,i)))
     return {reason:'没捕捉到清晰的双髋，请换一帧。'};
   const sides=[];
   let seen=false;
   for(const offset of [0,1]){
     if(![11,25,27].every(i=>visible(f.lm,i+offset)))continue;
     seen=true;
     const m=Motion.frameMetrics(f,w,h,offset);
     if(!finite(m.lean)||m.lean>18||!(m.knee>=155&&m.hip>=150))continue;
     const [shoulder,hip,knee,ankle]=[11,23,25,27].map(i=>{
       const p=f.lm[i+offset];return {x:p.x*w,y:p.y*h};
     });
     if(shoulder.y<hip.y&&hip.y<knee.y&&knee.y<ankle.y)sides.push({shoulder,hip,ankle});
   }
   if(!sides.length)return {reason:seen?'身体可能在屈膝或前倾，请选双脚落地、自然站直的画面。':
     '没捕捉到同一侧的肩、髋、膝、踝，请换一帧。'};
   return {sides};
 }
 // Prefer several quiet, upright samples over a lone straight leg in midair.
 // This selects a preview only; foot contact still requires visual confirmation.
 function suggestFrame(session){
   const {raw,hz,w,h}=session;
   const radius=Math.max(2,Math.round(.14*hz)),upright=raw.map(f=>!stance(session,f).reason);
   let best=-1,score=Infinity;
   for(let i=radius;i<raw.length-radius;i++){
     if(!upright[i])continue;
     const a=raw[i].lm;
     const trunk=Math.max(...[0,1].map(k=>visible(a,11+k)?
       Math.hypot((a[11+k].x-a[23+k].x)*w,(a[11+k].y-a[23+k].y)*h):0));
     if(!trunk)continue;
     const landmarks=[23,24,27,28].filter(k=>visible(a,k));
     let drift=0,valid=0;
     for(let j=i-radius;j<=i+radius;j++){
       const f=raw[j];
       if(f.repeat&&!f.cut&&!f.breakTrack&&!f.moving&&(!f.track||f.track==='tracked'))continue;
       if(!upright[j]||!landmarks.every(k=>visible(f.lm,k))){drift=Infinity;break}
       valid++;
       for(const k of landmarks)drift=Math.max(drift,Math.hypot((f.lm[k].x-a[k].x)*w,(f.lm[k].y-a[k].y)*h)/trunk);
     }
     // A large heel-to-toe height difference is another reason to prefer a different preview.
     const heel=[0,1].map(k=>visible(a,29+k)&&visible(a,31+k)?Math.abs(a[29+k].y-a[31+k].y)*h/trunk:0);
     drift+=Math.max(0,...heel.map(v=>v-.11));
     if(valid>=3&&drift<score){best=i;score=drift}
   }
   return {index:best<0?upright.indexOf(true):best,quiet:best>=0&&score<=.12};
 }
 // These broad projection gates reject implausible clicks. Passing the gates
 // does not establish ground contact, identity, scale or a stationary lens.
 function check(session,calibration){
   const {raw,w,h,hz}=session||{}, {top,foot,t}=calibration||{};
   if(!raw?.length||![w,h,hz].every(v=>finite(v)&&v>0)||!finite(t))
     return '请先在当前视频中选择标定帧。';
   const f=raw[Math.round(t*hz)];
   if(!f||!finite(f.t)||Math.abs(f.t-t)>1e-6)return '标定帧与视频采样时间不符，请重新选择。';
   if(calibration.trackId!=null&&calibration.trackId!==f.trackId)return '跟踪编号发生变化，请重新标定。';
   const {sides,reason}=stance(session,f);
   if(reason)return reason;
   const inside=p=>p&&finite(p.x)&&finite(p.y)&&p.x>=0&&p.y>=0&&p.x<w&&p.y<h;
   if(!inside(top)||!inside(foot))return '请在原画面内依次点头顶和脚底。';
   const span=foot.y-top.y;
   if(span<Math.max(50,.12*Math.min(w,h))||Math.abs(foot.x-top.x)>.24*span)
     return '两点上下位置或间距异常，请在同一人身上重画。';
   const plausible=sides.some(({shoulder:a,hip:b,ankle:c})=>{
     const trunk=Math.hypot(a.x-b.x,a.y-b.y)/span;
     const above=(a.y-top.y)/span,below=(foot.y-c.y)/span;
     return trunk>=.17&&trunk<=.42&&above>=.07&&above<=.30&&below>=0&&below<=.15&&
       Math.abs(top.x-a.x)<=.18*span&&Math.abs(foot.x-c.x)<=.15*span;
   });
   return plausible?'':'点位与已跟踪球员的肩、髋或脚踝不符，请核对后重画。';
 }

 function pick({file,session,calibration,range,modal,close,onSave}){
   const {raw,w,h,hz}=session;
   const lo=range?.start??0,hi=range?.end??raw.length-1;
   const $=id=>document.getElementById(id);
   modal('标定站立身高'+(range?' · '+range.id+' · '+raw[lo].t.toFixed(2)+'–'+raw[hi].t.toFixed(2)+' 秒':''),
    '<section id="calPicker">'+
    '<div class="calSteps"><b id="calHead">① 点头顶</b><b id="calFoot">② 点脚底</b><span id="calLength"></span><button id="calReset" class="plain" disabled>重画</button></div>'+
    '<div class="calScreen"><canvas id="calCanvas" aria-label="先点画面中球员头顶，再点鞋底与地面接触处"></canvas></div>'+
    '<div class="calControls"><button id="calPlay" disabled>播放</button><button id="calPrev" aria-label="上一采样帧" disabled>‹</button>'+
    '<input id="calSeek" type="range" min="0" value="0" aria-label="标定帧时间（秒）" disabled>'+
    '<button id="calNext" aria-label="下一采样帧" disabled>›</button><output id="calTime" for="calSeek"></output></div>'+
    '<div id="calNote" role="status">正在读取视频…</div>'+
    '<label for="calConfirm"><input id="calConfirm" type="checkbox" disabled><span>已确认是同一球员，全身入镜、双脚着地且站直。标定与投篮在同一位置，机位固定，无变焦。</span></label>'+
    '<div class="calActions"><button id="calClear" class="plain danger" hidden>移除标定</button><button id="calCancel">取消</button><button id="calSave" class="primary" disabled>保存标定</button></div>'+
    '</section>');
   const dialog=$('dialog'),box=$('calPicker'),cv=$('calCanvas'),ctx=cv.getContext('2d');
   const seek=$('calSeek'),confirm=$('calConfirm'),save=$('calSave'),note=$('calNote'),play=$('calPlay');
   const abort=new AbortController(),live=()=>!abort.signal.aborted&&box.isConnected;
   let video,url,request,raf,idx=0,loaded=false,playing=false;
   let top=null,foot=null;
   function dispose(){
     if(abort.signal.aborted)return;
     observer.disconnect();abort.abort();request?.abort();cancelAnimationFrame(raf);
     dialog.removeEventListener('close',onClose);
     if(video){video.pause();video.removeAttribute('src');video.load()}
     if(url)URL.revokeObjectURL(url);
     // The shared dialog keeps its last contents after close. Drop the detached
     // preview's handlers and full-resolution backing store immediately.
     cv.width=cv.height=0;
     box.remove();
   }
   // Another upload may replace the contents of the shared dialog without closing it.
   const observer=new MutationObserver(()=>{if(!box.isConnected)dispose()});
   observer.observe($('body'),{childList:true});
   // A prior dialog's queued close event can arrive after the next dialog opens.
   function onClose(){if(!dialog.open)dispose()}
   dialog.addEventListener('close',onClose);
   const end=()=>{dispose();close()};
   $('calCancel').onclick=end;
   $('calClear').hidden=!calibration;
   $('calClear').onclick=()=>{end();onSave(null)};
   const selected=()=>({top,foot,t:raw[idx].t,trackId:raw[idx].trackId,trackStart:range?.start});
   const ready=()=>live()&&loaded&&!playing&&!video.seeking;
   save.onclick=()=>{
     if(!ready()||!confirm.checked||check(session,selected()))return;
     const value=selected();end();onSave(value);
   };
   function tell(message,warn=false){
     note.textContent=message;note.classList.toggle('calWarn',warn);
   }
   function update(){
     const ok=ready();
     $('calHead').dataset.step=top?'done':'current';
     $('calFoot').dataset.step=foot?'done':top?'current':'';
     $('calLength').textContent=foot?(foot.y-top.y)+' px':'';
     $('calReset').disabled=!top;
     $('calPrev').disabled=!video||idx<=lo;
     $('calNext').disabled=!video||idx>=hi;
     play.textContent=playing?'暂停':'播放';
     play.disabled=!playing&&!ok;
     const why=ok?(foot?check(session,selected()):stance(session,raw[idx]).reason):'';
     confirm.disabled=!ok||!!why||!foot;
     save.disabled=confirm.disabled||!confirm.checked;
     if(!ok)tell(playing?'暂停后可选取标定点。':'正在定位画面…');
     else if(why)tell(why,true);
     else if(foot)tell('竖直距离为 '+(foot.y-top.y)+' 像素。请确认脚底接触地面，未起跳或踮脚。');
     else tell(top?'请点该球员鞋底与地面的接触处。':'青线标出跟踪对象。选站直的画面，先点头顶，再点鞋底。');
   }
   function paint(){
     if(!live()||!video||video.readyState<2)return;
     ctx.drawImage(video,0,0,w,h);
     if(playing||!loaded)return;
     const scale=w/Math.max(1,cv.getBoundingClientRect().width),f=raw[idx];
     ctx.save();
     ctx.lineCap='round';
     function segment(x,y,a,b,color,weight){
       ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(a,b);
       ctx.strokeStyle=color;ctx.lineWidth=weight*scale;ctx.stroke();
     }
     if(f?.track==='tracked'&&f.lm){
       for(const [a,b] of [[11,12],[23,24],[11,23],[12,24],[23,25],[24,26],[25,27],[26,28]]){
         if(!visible(f.lm,a)||!visible(f.lm,b))continue;
         const u=f.lm[a],v=f.lm[b];
         segment(u.x*w,u.y*h,v.x*w,v.y*h,'#37f7e3',1.8);
       }
     }
     if(foot){
       ctx.setLineDash([5*scale,5*scale]);
       segment(top.x,top.y,top.x,foot.y,'#ffb350',1.5);
       ctx.setLineDash([]);
     }
     for(const p of [top,foot]){
       if(!p)continue;
       const x1=Math.min(p.x,top.x)-16*scale,x2=Math.max(p.x,top.x)+16*scale;
       segment(x1,p.y,x2,p.y,'#192227',4);
       segment(x1,p.y,x2,p.y,'#ffb350',2);
       ctx.beginPath();ctx.arc(p.x,p.y,4*scale,0,2*Math.PI);
       ctx.fillStyle='#ff803b';ctx.fill();ctx.strokeStyle='white';ctx.lineWidth=1.5*scale;ctx.stroke();
     }
     ctx.restore();
   }
   const sample=t=>Math.max(lo,Math.min(hi,Math.round(t*hz)));
   function clock(i){
     idx=i;seek.value=raw[i].t;$('calTime').textContent=raw[i].t.toFixed(2)+' 秒';
   }
   function reset(){
     top=foot=null;confirm.checked=false;
   }
   async function show(i,retain=false){
     if(!live()||!video)return;
     i=Math.max(lo,Math.min(hi,i));
     playing=false;cancelAnimationFrame(raf);video.pause();request?.abort();
     if(!retain)reset();
     const current=request=new AbortController();
     loaded=false;clock(i);update();
     try{
       const t=raw[i].t;
       if(video.seeking||Math.abs(video.currentTime-t)>.000001){
         const done=Pose.waitFor(video,'seeked',current.signal);
         video.currentTime=Pose.seekTime(video,t);await done;
       }
       if(!live()||current.signal.aborted)return;
       loaded=true;paint();update();
     }catch{
       if(live()&&!current.signal.aborted)tell('无法读取这一帧，请换一帧。',true);
     }
   }
   function tick(){
     if(!live()||!playing)return;
     if(video.ended||video.currentTime>=raw[hi].t){show(hi);return}
     clock(sample(video.currentTime));paint();
     raf=requestAnimationFrame(tick);
   }
   play.onclick=async()=>{
     if(playing){show(sample(video.currentTime));return}
     if(!ready())return;
     reset();playing=true;loaded=false;update();
     if(idx===hi)video.currentTime=Pose.seekTime(video,raw[lo].t);
     try{await video.play();tick()}catch{if(live()&&playing)show(idx)}
   };
   seek.oninput=()=>show(sample(+seek.value));
   $('calPrev').onclick=()=>show(Math.max(0,idx-1));
   $('calNext').onclick=()=>show(Math.min(raw.length-1,idx+1));
   $('calReset').onclick=()=>{reset();update();paint()};
   confirm.onchange=update;
   cv.onclick=e=>{
     if(!ready()||stance(session,raw[idx]).reason)return;
     const b=cv.getBoundingClientRect();
     const p={x:Math.floor((e.clientX-b.left)*w/b.width),y:Math.floor((e.clientY-b.top)*h/b.height)};
     if(p.x<0||p.x>=w||p.y<0||p.y>=h)return;
     if(!top||foot){top=p;foot=null}else foot=p;
     confirm.checked=false;paint();update();
   };
   async function init(){
     if(!file||!raw?.length){tell('此视频没有可用采样，请先完成球员分析。',true);return}
     try{
       url=URL.createObjectURL(file);
       const v=await Pose.open(url,abort.signal);
       if(!live()){v.removeAttribute('src');v.load();return}
       video=v;
       if(v.videoWidth!==w||v.videoHeight!==h){tell('原视频尺寸与跟踪数据不符，请重新分析。',true);return}
       cv.width=w;cv.height=h;
       seek.min=raw[lo].t;seek.max=raw[hi].t;seek.step=1/hz;seek.disabled=false;
       if(calibration&&calibration.t>=raw[lo].t&&calibration.t<=raw[hi].t&&!check(session,calibration)){
         top={...calibration.top};foot={...calibration.foot};
         await show(sample(calibration.t),true);
       }else{
         // Select a frame for inspection only. The user must locate both landmarks.
         const {index:i,quiet}=suggestFrame({...session,raw:raw.slice(lo,hi+1)});
         await show(i<0?sample(session.seedTime||0):lo+i);
         if(live()&&!quiet&&i>=0)tell('未找到持续站稳的画面。请核对有没有起跳、踮脚或脚底出画，无法确认时不要标定。',true);
       }
     }catch{if(live())tell('无法读取原片，请检查视频后重试。',true)}
   }
   init();
   return dispose;
 }
 const api={check,pick,suggestFrame};
 if(node)module.exports=api;
 root.Calibration=api;
})(globalThis);
