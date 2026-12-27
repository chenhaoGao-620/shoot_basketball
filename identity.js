// Human comparisons are annotations on the new selection, never input to pose tracking.
(function(root){
 'use strict';
 const node=typeof module!=='undefined'&&module.exports;
 const motion=node?require('./analysis'):root.Motion;
 // Session-only crops. Neither the cache nor the two reviewed pictures
 // goes into JSON. Keep only the latest reliable sample for each scan.
 const latest=new WeakMap(),pictures=new WeakMap();
 const names={same:'同一人',different:'不同人',unknown:'无法判断',unconfirmed:'未确认'};
 const reasons={cut:'疑似切镜',switch:'可能换人',ambiguous:'多人交叉',lost:'跟踪中断',occluded:'短时失配',reselect:'重新框选'};
 const stamp=t=>t.toFixed(2)+' 秒';
 const reliable=f=>f?.track==='tracked'&&f.trackId&&!f.repeat&&!f.small&&
   [11,12,23,24].every(i=>motion.known(f.lm,i)&&f.lm[i].visibility>=.60&&(f.lm[i].presence??1)>=.60);
 // Retain the framing for review, without retaining a photograph or clothing signature.
 function target(id,t,lm,w,h){
   const center=(i,k)=>(lm[i][k]+lm[i+1][k])/2;
   const sx=center(11,'x')*w,sy=center(11,'y')*h,hx=center(23,'x')*w,hy=center(23,'y')*h;
   const span=Math.hypot(hx-sx,hy-sy);
   const width=Math.min(w,Math.max(span*2.8,Math.abs(lm[11].x-lm[12].x)*w*1.8));
   const height=Math.min(h,span*3.25);
   return {id,t,box:{x:Math.max(0,Math.min(w-width,(sx+hx-width)/2)),
     y:Math.max(0,Math.min(h-height,sy-span*1.3)),width,height}};
 }
 function prepare(source,seed,hz,side){
   const empty={prefix:[],review:null};
   if(!source||source.hz!==hz||source.side!==side||!source.raw?.length)return empty;
   const {raw,w,h}=source,start=Math.round(seed.t*hz);
   if(start<=0||start>=raw.length)return empty;
   const old=raw.slice(0,start),last=old.findLast(f=>f.track==='tracked'&&f.trackId);
   const prior=raw[start].identityReview;
   const boundary=raw.slice(0,start+1).findLast(f=>f.t>(last?.t??-1)&&
     ['cut','switch','ambiguous','lost'].includes(f.track));
   const stop=boundary?{kind:boundary.track,t:boundary.t}:
     prior?.boundary??{kind:raw[start].track==='occluded'?'occluded':'reselect',t:raw[start].t};
   const from=last&&old.findLast(f=>f.trackId===last.trackId&&reliable(f));
   if(!last&&!boundary&&!prior)return {prefix:raw,review:null};
   const review={boundary:stop,
     from:from?target(from.trackId,from.t,from.lm,w,h):null,
     to:target(seed.trackId,raw[start].t,seed.lm,w,h)};
   const cache=latest.get(raw);
   if(from&&cache?.frame===from)pictures.set(review,[cache.image]);
   return {prefix:raw,review};
 }
 function decide(draft,choice,ready){
   if(!draft)return null;
   let decision=Object.hasOwn(names,choice)?choice:'unconfirmed';
   if((!ready||!draft.from)&&['same','different'].includes(decision))decision='unconfirmed';
   const record={...draft,decision,source:decision==='unconfirmed'?'unconfirmed':'manual',
     imagesAvailable:!!ready,recordedAt:new Date().toISOString()};
   if(pictures.has(draft))pictures.set(record,pictures.get(draft));
   return record;
 }
 // Commit only after a successful scan. The prefix belongs to the previous
 // result and must remain untouched on cancellation or a failed scan.
 function commit(raw,hz,record){
   if(!record)return;
   const i=Math.round(record.to.t*hz),f=raw[i];
   if(!f||f.selectionId!==record.to.id)throw Error('新框选画面与跟踪起点不同，请重新核对。');
   f.breakTrack=true;
   if(record.boundary.kind==='cut'&&Math.round(record.boundary.t*hz)===i)f.cut=true;
   const active=f.track==='tracked'&&f.trackId===record.to.id&&!!f.lm;
   const previous=record.from&&raw[Math.round(record.from.t*hz)];
   const linked=!!(active&&record.source==='manual'&&record.decision==='same'&&record.imagesAvailable&&
     previous?.trackId===record.from?.id&&reliable(previous)&&previous.t<f.t);
   f.identityReview={...record,active,linked};
   if(pictures.has(record))pictures.set(f.identityReview,pictures.get(record));
 }
 function history(raw){
   const reviews=[],groups=new Map(),member=new Map();
   for(const f of raw){
     const r=f.identityReview;
     if(r)reviews.push(r);
     if(!f.trackId||f.track!=='tracked'||member.has(f.trackId))continue;
     const parent=r?.linked&&r.source==='manual'&&r.decision==='same'&&r.to.id===f.trackId&&member.get(r.from?.id);
     const key=parent||f.trackId;
     if(!groups.has(key))groups.set(key,[]);
     groups.get(key).push(f.trackId);member.set(f.trackId,key);
   }
   return {identityReviews:reviews,identityGroups:[...groups.values()]};
 }
 // Only the two specific continuous runs reviewed by the user can share
 // trials. An ID reappearing after a gap does not authorize a new run.
 function connections(session,result){
   const {raw,hz}=session,links=new Map();
   if(!raw.some(f=>f.identityReview?.linked))return links;
   const runs=(node?require('./shot-chart'):root.ShotChart).trackRuns(session);
   if(!runs)return links;
   const key=(i,start)=>runs[i]+'@'+start;
   const segmentAt=i=>result.segments.find(s=>s.start<=raw[i].t&&s.end>=raw[i].t)?.start;
   for(const [i,f] of raw.entries()){
     const r=f.identityReview;
     if(!r?.linked||r.source!=='manual'||r.decision!=='same'||!r.active||!r.imagesAvailable||
        !r.from||!r.to||r.from.id===r.to.id||r.to.id!==f.trackId||r.to.id!==f.selectionId||
        !f.breakTrack||runs[i]!==i||Math.abs(f.t-r.to.t)>1e-6)continue;
     const j=Math.round(r.from.t*hz),prev=raw[j];
     if(!(j>=0&&j<i&&runs[j]>=0)||prev.trackId!==r.from.id||!reliable(prev)||
       Math.abs(prev.t-r.from.t)>1e-6||raw.slice(j+1,i).some(g=>g.trackId&&g.trackId!==prev.trackId))continue;
     const before=segmentAt(j),after=segmentAt(i);
     if(before==null||after!==f.t||before===after)continue;
     const a=key(j,before),b=key(i,after),parent=links.get(a)||a;
     links.set(a,parent);links.set(b,parent);
   }
   return links;
 }
 function caption(r){
   const label=r.source==='manual'?'人工判断 · '+names[r.decision]:'未确认';
   return (r.from?r.from.id:'前段没捕捉到')+' → '+r.to.id+'　'+label+' · '+
     (!r.active?'新起点未跟稳，未关联':r.linked?'身份已关联，轨迹分段':'独立轨迹，未关联');
 }
 const $=id=>document.getElementById(id);
 function showFrames(host,r){
   host.innerHTML='<div class="id-boundary"></div><div class="id-frames"></div>';
   host.firstChild.textContent=stamp(r.boundary.t)+' · '+reasons[r.boundary.kind];
   for(const [p,title] of [[r.from,'前段最后可靠画面'],[r.to,'新框选画面']]){
     const card=document.createElement('figure'),c=document.createElement('figcaption');
     const detail=document.createElement('strong');
     c.textContent=title;detail.textContent=p?p.id+' · '+stamp(p.t):'没捕捉到';
     c.appendChild(detail);card.appendChild(c);
     card.appendChild(document.createElement('canvas'));
     const hint=document.createElement('span');hint.textContent=p?'正在读取画面…':'前段缺少可靠的肩髋定位';
     card.appendChild(hint);host.lastChild.appendChild(card);
   }
 }
 function crop(cv,video,p){
   const {x,y,width,height}=p.box,scale=Math.min(1,512/Math.max(width,height));
   cv.width=Math.max(1,Math.round(width*scale));cv.height=Math.max(1,Math.round(height*scale));
   cv.getContext('2d').drawImage(video,x,y,width,height,0,0,cv.width,cv.height);
 }
 function capture(raw,video){
   const frame=raw.at(-1);
   if(!reliable(frame))return;
   const image=latest.get(raw)?.image||document.createElement('canvas');
   crop(image,video,target(frame.trackId,frame.t,frame.lm,video.videoWidth,video.videoHeight));
   latest.set(raw,{frame,image});
 }
 function paint(card,video,p){
   crop(card.querySelector('canvas'),video,p);
   card.querySelector('span').hidden=true;
 }
 async function load(card,p,url,signal,image){
   if(!p)return false;
   if(image){
     const cv=card.querySelector('canvas');cv.width=image.width;cv.height=image.height;
     cv.getContext('2d').drawImage(image,0,0);card.querySelector('span').hidden=true;return true;
   }
   let v;
   try{
     v=await Pose.open(url,signal);
     if(p.t>0){const done=Pose.waitFor(v,'seeked',signal);v.currentTime=Pose.seekTime(v,p.t);await done}
     signal.throwIfAborted();
     if(Math.abs(v.currentTime-p.t)>.001)throw Error('无法定位');
     paint(card,v,p);return true;
   }catch{card.querySelector('span').textContent='画面读取失败，无法确认';return false}
   finally{if(v){v.removeAttribute('src');v.load()}}
 }
 function picker(host,seedVideo,draft,url,signal,back,initialText){
   host.hidden=false;
   host.innerHTML='<div class="heading"><h3>人工核对球员身份</h3><button type="button" class="plain" id="identityBack">返回重选</button></div>'+
     '<div class="id-comparison"></div><p>编号只标识本次跟踪。请根据画面判断，无法确认时可分开保留。即使是同一人，关节和速度也会分段计算。</p>'+
     '<div class="id-choices" role="group" aria-label="人工判断两段是否为同一人"></div>'+
     '<div class="id-bottom"><span id="identityStatus" role="status"></span><button class="plain" id="identityCancel">取消</button></div>';
   const start=$('start'),status=$('identityStatus'),choices=host.querySelector('.id-choices');
   let choice='unconfirmed',ready=false;
   const caption=()=>{start.textContent=(choice==='unconfirmed'?'暂不确认，独立分析':'保存人工判断，分段分析')+
     (initialText.includes('待分析列表')?' · 加入待分析列表':'')};
   const change=key=>{
     choice=choice===key?'unconfirmed':key;
     for(const b of choices.children)b.setAttribute('aria-pressed',String(b.dataset.decision===choice));
     status.textContent=choice==='same'?'仅关联人物身份，保留两个轨迹编号。':
       choice==='unconfirmed'?'未确认，不关联两段身份。':'两段身份独立保留。';
     caption();
   };
   $('identityBack').onclick=back;
   $('identityCancel').onclick=()=>$('dialog').close();
   for(const key of ['same','different','unknown']){
     const b=document.createElement('button');b.type='button';b.dataset.decision=key;
     b.textContent=names[key];b.disabled=true;b.onclick=()=>change(key);choices.appendChild(b);
   }
   change(choice);
   showFrames(host.querySelector('.id-comparison'),draft);
   const [a,b]=host.querySelectorAll('figure');
   paint(b,seedVideo,draft.to);
   const done=load(a,draft.from,url,signal,pictures.get(draft)?.[0]).then(ok=>{
     if(signal.aborted)return;
     ready=ok;
     if(ok)pictures.set(draft,[a,b].map(card=>{
       const c=card.querySelector('canvas'),copy=c.cloneNode();
       copy.getContext('2d').drawImage(c,0,0);return copy;
     }));
     for(const btn of choices.children)btn.disabled=!ready&&btn.dataset.decision!=='unknown';
     if(!ready)status.textContent='画面证据不足，只能分开保留。';
   });
   return {done,record:()=>decide(draft,choice,ready)};
 }
 // Replay from the original local file. No frames are embedded in a report.
 function inspect(modal,file,records){
   if(!records.length||!file)return;
   modal('人工身份核对记录','<div id="identityLog"></div>');
   const log=$('identityLog'),url=URL.createObjectURL(file),ctrl=new AbortController();
   $('dialog').addEventListener('close',()=>{ctrl.abort();URL.revokeObjectURL(url)},{once:true});
   for(const r of records){
     const item=document.createElement('details'),title=document.createElement('summary'),frames=document.createElement('div');
     title.textContent=caption(r);item.append(title,frames);log.appendChild(item);
     item.ontoggle=()=>{
       if(!item.open||frames.childElementCount||ctrl.signal.aborted)return;
       showFrames(frames,r);
       const [a,b]=frames.querySelectorAll('figure');
       const images=pictures.get(r);
       load(a,r.from,url,ctrl.signal,images?.[0]);load(b,r.to,url,ctrl.signal,images?.[1]);
     };
   }
   log.lastChild.open=true;
 }
 const api={prepare,decide,commit,history,connections,caption,picker,inspect,capture};
 if(node)module.exports=api;
 root.TrackIdentity=api;
})(globalThis);
