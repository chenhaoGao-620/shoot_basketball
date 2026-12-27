// Intrinsic image coordinates are the only source of truth for the drawing,
// initial detection, follow window and original-resolution landmark export.
const TargetPicker=(()=>{
 'use strict';
 const $=id=>document.getElementById(id);
 const presets={full:{x:0,y:0,width:1,height:1},left:{x:0,y:0,width:.5,height:1},
   center:{x:.25,y:0,width:.5,height:1},right:{x:.5,y:0,width:.5,height:1}};
 const lost={lost:'目标丢失或无法可靠匹配',switch:'位置或外观突变，可能换人',ambiguous:'多人接近或交叉，无法可靠区分目标',cut:'疑似画面切换，无法确认是同一人',occluded:'短时遮挡或等待重新匹配'};
 function audit(raw){
   const events=[];
   for(let i=0;i<raw.length;i++){
     const f=raw[i];
     const boundary=f.identityReview?.boundary;
     if(boundary&&Math.abs(boundary.t-f.t)<1e-6&&['cut','switch','ambiguous','lost'].includes(boundary.kind))
       events.push({t:f.t,kind:boundary.kind,id:null});
     if(f.selectionId)events.push({t:f.t,kind:'selected',id:f.selectionId});
     if(f.track==='occluded'&&raw[i-1]?.track!=='occluded')events.push({t:f.t,kind:'occluded',id:null});
     if(f.reassociated)events.push({t:f.t,kind:'reassociated',source:'automatic-short-gap',id:f.trackId});
     if(lost[f.track]&&f.track!=='occluded')events.push({t:f.t,kind:f.track,id:null});
   }
   const ids=[...new Set(raw.map(f=>f.trackId).filter(Boolean))];
   return {ids,events,...TrackIdentity.history(raw),occluded:raw.filter(f=>f.track==='occluded').length,
     returns:events.filter(e=>e.kind==='reassociated').length};
 }
 function badge(f){
   if(f?.trackId)return f.trackId+(f.reassociated?' · 已重新关联':'');
   return ({occluded:'遮挡或待核对',unselected:'未选中',stopped:'已停止跟踪',ambiguous:'多人交叉',
     switch:'可能换人',cut:'疑似画面切换',lost:'跟踪中断'})[f?.track]||'';
 }
 const limit=(n,min,max)=>Math.min(max,Math.max(min,n));
 function summary(raw){
   const last=raw.findLastIndex(f=>f.track==='tracked');
   const stop=raw.findLast((f,i)=>i>last&&['lost','switch','cut','ambiguous'].includes(f.track));
   const unfinished=raw.at(-1)?.track==='occluded'
     ?raw.find((f,i)=>i>last&&f.track==='occluded'):null;
   const holes=raw.filter((f,i)=>f.track==='occluded'||i<last&&['lost','switch','cut','ambiguous','stopped'].includes(f.track));
   const first=holes[0];
   const at=stop||unfinished||first;
   if(!at)return null;
   const time=at.t.toFixed(2)+' 秒',info=audit(raw);
   const resume=info.returns?'已重新关联 '+info.returns+' 次。':'';
   const note=stop?'。已停止跟踪，请从球员重新清晰可见处框选。':unfinished?'。片尾未能重新确认球员。':
     info.ids.length>1?'。已人工重新框选，前后轨迹分段。':'。';
   return {time:at.t,stopped:!!(stop||unfinished),reason:at.track,returns:info.returns,
     message:time+' · '+lost[at.track]+note+resume+(holes.length?'有 '+holes.length+' 帧未确认球员，关节与速度留空。':'')};
 }
 function mount({file,reference,previous,draw,submit}){
   const cv=$('roiCanvas'),ctx=cv.getContext('2d'),slider=$('regionSeek'),region=$('region'),start=$('start');
   const note=$('targetNote'),check=$('identify'),box=$('regionBox');
   const reviewBox=$('identityReview'),initialText=start.textContent;
   let comparison=null,plan=null,reader=null;
   function resetReview(){
     reader?.abort();reader=null;comparison=null;plan=null;
     reviewBox.hidden=true;reviewBox.replaceChildren();start.textContent=initialText;
   }
   let video,url,rev=0,active=true,anchor,drag,roi,seed,lock=null;
   const abort=new AbortController();
   function show(text,kind=''){note.textContent=text;note.dataset.kind=kind}
   function clear(){
     if(!active)return;
     active=false;rev++;abort.abort();resetReview();
     if(video){video.pause();video.removeAttribute('src');video.load()}
     if(url)URL.revokeObjectURL(url);
     $('dialog').removeEventListener('close',clear);
   }
   $('dialog').addEventListener('close',clear,{once:true});
   function paint(){
     if(!video||!active||video.readyState<2)return;
     const w=cv.width,h=cv.height;
     ctx.drawImage(video,0,0,w,h);
     $('regionTime').textContent=(+slider.value).toFixed(2)+' / '+video.duration.toFixed(2)+' 秒';
     if(!roi)return;
     const x=roi.x*w,y=roi.y*h,rw=roi.width*w,rh=roi.height*h;
     ctx.save();ctx.fillStyle='#08101998';
     ctx.beginPath();ctx.rect(0,0,w,h);ctx.rect(x,y,rw,rh);ctx.fill('evenodd');
     ctx.strokeStyle=seed?'#50efb5':'#ff873c';ctx.lineWidth=Math.max(2,w/275);ctx.strokeRect(x,y,rw,rh);
     ctx.fillStyle='white';const d=Math.max(w,h)/76;
     for(const u of [x,x+rw])for(const v of [y,y+rh])ctx.fillRect(u-d/2,v-d/2,d,d);
     ctx.restore();
     if(seed)draw(ctx,seed.lm,w,h,$('side').value,null,Math.min(h/480,w/480));
   }
   function reset(){
     rev++;seed=null;start.disabled=true;resetReview();
     check.disabled=!video||!roi||video.seeking||!!lock;
     $('redraw').disabled=!roi;
     show(roi?'点击“识别框内球员”，检查骨架是否落在目标身上。':'在画面上拖框，圈住一名球员的全身，避开旁人。');
     paint();
   }
   function choose(){
     roi=presets[region.value]||null;drag=null;reset();
   }
   region.onchange=choose;
   $('redraw').onclick=()=>{region.value='custom';choose()};
   function seek(){
     if(!video)return;
     const hz=+$('hz').value;
     const end=(Math.ceil(video.duration*hz-.00001)-1)/hz;
     slider.max=end;slider.step=1/hz;
     const t=limit(Math.round(+slider.value*hz)/hz,0,end);
     slider.value=t;
     const target=Pose.seekTime(video,t,previous?.source?.raw[Math.round(t*hz)]);
     if(Math.abs(video.currentTime-target)>.000001)video.currentTime=target;
     reset();
   }
   slider.oninput=seek;$('hz').onchange=seek;
   $('side').onchange=()=>{if(previous?.source)reset()};
   $('earlierTarget').onclick=()=>{slider.stepDown();seek()};
   $('laterTarget').onclick=()=>{slider.stepUp();seek()};
   function point(e){
     const b=cv.getBoundingClientRect();
     return {x:limit((e.clientX-b.left)/b.width,0,1),y:limit((e.clientY-b.top)/b.height,0,1)};
   }
   cv.onpointerdown=e=>{
     if(!video||video.seeking||drag||e.button!==0)return;
     cv.setPointerCapture(e.pointerId);
     const p=point(e),radius=12/cv.getBoundingClientRect().width;
     anchor=p;drag={id:e.pointerId};
     if(roi&&region.value==='custom'){
       const {x,y,width:w,height:h}=roi;
       const nx=Math.abs(p.x-x)<radius?x+w:Math.abs(p.x-x-w)<radius?x:null;
       const ny=Math.abs(p.y-y)<radius?y+h:Math.abs(p.y-y-h)<radius?y:null;
       if(nx!==null&&ny!==null)anchor={x:nx,y:ny};
       else if(p.x>x&&p.x<x+w&&p.y>y&&p.y<y+h)drag.move=roi;
     }
     region.value='custom';reset();
   };
   function move(e){
     if(!drag||drag.id!==e.pointerId)return;
     const p=point(e),q=drag.move;
     roi=q?{...q,x:limit(q.x+p.x-anchor.x,0,1-q.width),y:limit(q.y+p.y-anchor.y,0,1-q.height)}:
       {x:Math.min(p.x,anchor.x),y:Math.min(p.y,anchor.y),width:Math.abs(p.x-anchor.x),height:Math.abs(p.y-anchor.y),follow:true};
     paint();
   }
   cv.onpointermove=move;
   cv.onpointerup=e=>{
     if(!drag||drag.id!==e.pointerId)return;
     move(e);drag=null;reset();
     if(roi.width*cv.width<24||roi.height*cv.height<48){
       roi=null;reset();show('框太小，请拖框包括肩、髋和脚。','warn');return;
     }
     show('可拖动框或四角微调，再识别框内球员。');
   };
   cv.onpointercancel=()=>{drag=null;roi=null;reset()};
   check.onclick=async()=>{
     if(!roi||!video||video.seeking||lock||drag)return;
     const id=++rev;
     seed=null;resetReview();start.disabled=check.disabled=true;show('正在本机识别所选画面…');
     try{
       lock=Pose.identify(video,roi);
       const found=await lock;
       if(!active||rev!==id)return;
       seed=found;paint();
       if(!seed){show('没捕捉到清晰的肩和髋。请换一帧或重新框选。','warn');return}
       const hz=+$('hz').value,side=$('side').value;
       seed.t=Math.round(+slider.value*hz)/hz;
       const src=previous?.source;
       const retain=!previous?.group||src?.alert?.stopped&&seed.t>=src.alert.time-.51/hz;
       plan=TrackIdentity.prepare(retain?src:null,seed,hz,side);
       if(plan.review){
         reader=new AbortController();
         comparison=TrackIdentity.picker(reviewBox,video,plan.review,url,reader.signal,reset,initialText);
         await comparison.done;
         if(!active||rev!==id)return;
         $('dialog').scrollTop=0;
       }
       start.disabled=false;
       show(seed.trackId+' · 请确认骨架跟对了人。'+(seed.t>.001?'从 '+seed.t.toFixed(2)+' 秒开始，此前未选中的画面不参与分析。':'确认后从片头开始跟踪。'),'ok');
     }catch(e){if(active&&rev===id)show('识别失败，请重新选择画面。'+e.message,'warn')}
     finally{lock=null;if(active)check.disabled=!video||!roi||video.seeking}
   };
   start.onclick=()=>{
     if(!seed||!active||video.seeking||drag||!plan||start.disabled)return;
     const args=[file,$('side').value,+$('hz').value,reference,region.value,roi,seed,previous,
       {prefix:plan.prefix,record:comparison?.record()??null}];
     clear();submit(...args);
   };
   start.disabled=check.disabled=slider.disabled=true;
   box.hidden=!file;
   if(file){
     url=URL.createObjectURL(file);
     show('正在读取本地视频…');
     Pose.open(url,abort.signal).then(v=>{
       if(!active){v.removeAttribute('src');v.load();return}
       video=v;cv.width=v.videoWidth;cv.height=v.videoHeight;
       slider.disabled=false;slider.max=v.duration;slider.step='any';
       slider.value=previous?.time||0;
       v.onseeked=()=>{if(active)reset()};
       region.value=previous?.region||'custom';roi=previous?.roi||null;seek();
     }).catch(e=>{if(active){$('error').textContent=e.message;show('请更换视频。','warn')}});
   }
   return clear;
 }
 return {mount,summary,lost,audit,badge};
})();
