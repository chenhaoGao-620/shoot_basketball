// Reference and personal recordings keep separate analysis and media state.
'use strict';
function createPairView({main,openFile,reselect,modal,close,jump,stop,drawPose}){
 const $=id=>document.getElementById(id),on=(id,fn)=>$(id).onclick=fn;
 let ref=null,ri=0,phase='release',outcome=null,manual=false;
 const hand=s=>s.side==='right'?'右手':'左手';
 const selectedRef=()=>ref.result.shots[ri];
 const own=()=>main().session.video?main().session:null;
 const ownShot=()=>own()?main().result.shots[main().selected]:null;
 const isOpen=()=>!$('pair').hidden;
 const shotText=(s,i)=>(s.candidate?'候选 ':s.manual?'手动 ':'第 ')+(i+1)+(s.candidate||s.manual?'':' 投')+' · '+s.release.toFixed(2)+'s';
 function choose(id,shots,index){
   const select=$(id);
   select.replaceChildren(...shots.map((s,i)=>new Option(shotText(s,i),i)));
   if(!shots.length)select.add(new Option('未检出',''));
   select.disabled=shots.length<2;
   select.selectedIndex=index;
 }
 // Separate paused decoders leave the player's position and playback rate intact.
 const readers=new Map();
 function releaseReader(id){
   const entry=readers.get(id);if(!entry)return;
   entry.abort.abort();
   if(entry.video){entry.video.removeAttribute('src');entry.video.load()}
   readers.delete(id);
 }
 async function paint(id,src,time){
   const cv=$(id+'Canvas'),caption=$(id+'Time');
   releaseReader(id);
   cv.hidden=true;caption.textContent=src?'正在定位…':'';
   if(!src)return;
   if(!Number.isFinite(time)){caption.textContent='此阶段没捕捉到';return}
   const entry={abort:new AbortController()};readers.set(id,entry);
   const {signal}=entry.abort;
   try{
     const v=entry.video=await Pose.open(src.url,signal);
     signal.throwIfAborted();
     if(Math.abs(time-v.currentTime)>.0001){
       const ready=Pose.waitFor(v,'seeked',signal);v.currentTime=Pose.seekTime(v,time);await ready;
     }
     signal.throwIfAborted();
     const scale=Math.min(1,1152/src.w,800/src.h);
     cv.width=Math.round(src.w*scale);cv.height=Math.round(src.h*scale);
     const c=cv.getContext('2d');
     c.drawImage(v,0,0,cv.width,cv.height);
     const f=src.raw[Math.round(time*src.hz)];
     if(f?.lm)drawPose(c,f.lm,cv.width,cv.height,src.side,null,Math.min(cv.height/540,cv.width/520));
     cv.hidden=false;caption.textContent=time.toFixed(2)+' 秒 '+TargetPicker.badge(f);
   }catch(e){
     if(!signal.aborted)caption.textContent='画面读取失败';
   }finally{if(readers.get(id)===entry)releaseReader(id)}
 }
 function stills(){
   const a=ownShot(),b=selectedRef();
   for(const btn of $('pairPhases').children){
     const k=btn.dataset.phase;
     btn.classList.toggle('selected',k===phase);btn.setAttribute('aria-pressed',String(k===phase));
     btn.disabled=k!=='release'&&(!Number.isFinite(b?.[k])||!!own()&&!Number.isFinite(a?.[k]));
   }
   paint('ref',ref,b?.[phase]);paint('own',own(),a?.[phase]);
 }
 function evaluate(){
   const a=ownShot(),b=selectedRef();
   const r=outcome=own()?ShotCompare.compare(own(),a,ref,b,$('sameView').checked):
     {state:'waiting',reason:b?(b.review?'参考出手需要复核，可先校正或换一段视频。':'请上传自己的视频，选择要对照的两投。'):'请先在参考画面中标记出手，或更换参考视频。',rows:[]};
   $('verifyView').hidden=['waiting','blocked'].includes(r.state);
   $('pairSummary').dataset.state=r.state;
   $('pairTitle').textContent={blocked:'暂时无法可靠对照',unconfirmed:'请先确认拍摄条件',waiting:'已载入参考视频',different:'可以先试一个调整',close:'可比动作接近'}[r.state];
   $('pairReason').textContent=r.reason;
   $('pairCue').textContent=r.cue?'如果想靠近参考动作，'+r.cue.drill:'';
   $('pairJump').hidden=!r.cue;
   if(r.cue){
     $('pairJump').textContent='并排查看'+(r.cue.phase==='load'?'蓄力':'出手')+'画面 ↑';
     on('pairJump',()=>{phase=r.cue.phase;stills();$('pair').scrollIntoView({block:'start'})});
   }
   $('pairDetails').hidden=!r.rows.length;
   const unknown=r.rows.filter(x=>x.unknown);
   if(unknown.length)$('pairReason').textContent+=' '+unknown.map(x=>x.label).join('、')+'所需的连续关节数据没捕捉到，未比较。';
   const table=$('compareData');table.replaceChildren();
   const row=(items,cls)=>{
     const line=document.createElement('div');line.className=cls;
     for(const item of items){const cell=document.createElement('span');cell.textContent=item;line.appendChild(cell)}
     table.appendChild(line);
   };
   if(r.rows.length)row(['观察项','参考','我的','差值','说明'],'diffHead');
   for(const x of r.rows){
     const fmt=v=>Number.isFinite(v)?Math.round(v)+x.unit:'没捕捉到';
     row(x.unknown?[x.label,fmt(x.reference),fmt(x.own),'无法比较',x.unknown]:
       [x.label,fmt(x.reference),fmt(x.own),(Math.round(x.delta)>0?'+':'')+fmt(x.delta),x.description],'diffRow');
   }
 }
 function refresh(){
   if(!ref)return;
   $('sameView').checked=false;$('pairDetails').open=false;phase='release';outcome=null;
   const src=own(),{result,selected}=main();
   const reviews=TrackIdentity.history(ref.raw).identityReviews;
   $('refIdentity').hidden=!reviews.length;
   if(reviews.length){
     $('refIdentity').querySelector('span').textContent=TrackIdentity.caption(reviews.at(-1));
     on('refIdentityInspect',()=>TrackIdentity.inspect(modal,ref.file,reviews));
   }
   $('pairWarning').hidden=!ref.alert&&!src?.alert;
   $('pairWarning').querySelector('span').textContent=(ref.alert?'参考 · '+ref.alert.message:'')+(src?.alert?' 我的 · '+src.alert.message:'');
   $('refSelect').hidden=!ref.alert;$('ownSelect').hidden=!src?.alert;
   on('refSelect',()=>reselect(ref,true));on('ownSelect',()=>reselect(src));
   $('solo').disabled=!src;
   $('ownEdit').hidden=$('ownPick').hidden=!src;$('pairUpload').hidden=!!src;
   $('refEdit').textContent=selectedRef()?'校正出手':'手动标记';
   $('refName').textContent=hand(ref)+' · '+ref.name;
   $('ownName').textContent=src?hand(src)+' · '+src.name:'仅在本机处理';
   choose('refPick',ref.result.shots,ri);choose('ownPick',src?result.shots:[],src?selected:0);
   stills();evaluate();
 }
 function open(show){
   stop();
   $('modeBar').hidden=!ref;
   $('single').hidden=show;$('pair').hidden=!show;
   $('pairMode').classList.toggle('selected',show);$('solo').classList.toggle('selected',!show);
   $('source').hidden=$('meta').hidden=show;
   $('addRef').querySelector('span').textContent=ref?'更换参考动作':'添加参考动作';
   if(show)refresh();
   else{releaseReader('own');releaseReader('ref');window.dispatchEvent(new Event('resize'))}
 }
 function set(src){
   const next=src?{...src,result:Motion.analyze(src.raw,src.w,src.h,src.side)}:null;
   if(ref){
     ref.video.removeAttribute('src');ref.video.load();URL.revokeObjectURL(ref.url);
   }
   ref=next;manual=false;outcome=null;edits.clear();
   ri=ref?Math.max(0,ref.result.shots.findIndex(s=>!s.review&&!s.moving)):0;
   if(!ref){
     $('refName').textContent='';$('refCanvas').width=$('ownCanvas').width=1;
     $('compareData').replaceChildren();$('sameView').checked=false;
   }
   open(!!ref);
 }
 on('addRef',()=>openFile(null,true));on('removeRef',()=>set(null));
 on('pairMode',()=>open(true));on('solo',()=>open(false));on('pairUpload',()=>openFile());
 on('ownEdit',()=>{open(false);$('player').scrollIntoView({block:'center'})});
 $('ownPick').onchange=()=>{jump(Number($('ownPick').value));refresh()};
 $('refPick').onchange=()=>{ri=Number($('refPick').value);refresh()};
 $('sameView').onchange=e=>{
   if(!e.target.checked)$('pairDetails').open=false;
   evaluate();
 };
 on('pairPhases',e=>{
   const k=e.target.dataset.phase;if(!k||e.target.disabled)return;
   phase=k;stills();
 });
 // The reference can also be a missed shot. Scrub the complete clip and
 // replace only the selected mark. Preserve candidates for the other shots.
 const edits=new Set();
 on('refEdit',()=>{
   const s=selectedRef(),v=ref.video,raw=ref.raw;
   modal('核对参考出手','<video muted playsinline id="editImage"></video><div class="row" id="refTools"><button id="earlier" aria-label="上一帧">−</button><input aria-label="参考视频时间" type="range" min="0" step="1" id="refSeek"><button id="later" aria-label="下一帧">+</button><b id="editTime"></b></div><p>请选择球刚离开指尖的画面。画面不清楚时请保留未确认状态。</p><button class="primary full" id="saveRef">用这一帧标记参考出手</button><button class="plain full" id="resetRef">恢复自动标记</button><p id="refError" class="error"></p>');
   const video=$('editImage'),slider=$('refSeek');
   video.src=v.src;slider.max=raw.length-1;
   $('resetRef').hidden=!manual;
   let i;
   function move(n){
     i=Math.min(raw.length-1,Math.max(n,0));slider.value=i;
     $('editTime').textContent=raw[i].t.toFixed(2)+' 秒';
     video.currentTime=Pose.seekTime(video,raw[i].t);$('earlier').disabled=!i;$('later').disabled=i===raw.length-1;
   }
   slider.oninput=()=>move(+slider.value);
   on('earlier',()=>move(i-1));on('later',()=>move(i+1));
   move(Math.round((s?.release||0)*ref.hz));
   $('dialog').addEventListener('close',()=>{video.removeAttribute('src');video.load()},{once:true});
   function apply(times,t){
     ref.result=Motion.analyze(raw,ref.w,ref.h,ref.side,times,edits);
     manual=!!times;ri=Math.max(0,ref.result.shots.findIndex(x=>x.release===t));
     close();refresh();
   }
   on('resetRef',()=>{edits.clear();apply(null,null)});
   on('saveRef',()=>{
     if(!raw[i].lm){$('refError').textContent='没捕捉到球员，请换一帧或重新框选。';return}
     const t=raw[i].t,others=ref.result.shots.filter(o=>o!==s).map(o=>o.release);
     if(others.some(time=>Math.abs(time-t)<.35)){$('refError').textContent='与其他标记过近，请先选中对应的一投。';return}
     edits.delete(s?.release);edits.add(t);apply([...others,t],t);
   });
 });
 return {set,has:()=>!!ref,active:isOpen,invalidate:()=>{outcome=null},changed:()=>{outcome=null;if(ref)open(true)},
   report:()=>ref&&own()&&outcome&&+$('ownPick').value===main().selected?
    {reference:ref.name,trackHistory:TargetPicker.audit(ref.raw),side:ref.side,referenceIndex:ri,ownIndex:main().selected,referenceTime:selectedRef()?.release,ownTime:ownShot()?.release,confirmed:$('sameView').checked,...outcome}:null};
}
