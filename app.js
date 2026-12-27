(()=>{
'use strict';
const $=id=>document.getElementById(id), num=Number.isFinite, clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const paths={
  compare:'M3 5h7v14H3zM14 5h7v14h-7z',shield:'M12 2 3 6v5c0 5 4 9 9 11 5-2 9-6 9-11V6z M8 12l3 3 5-6',
  book:'M12 6Q8 3 2 5v15q6-2 10 1 4-3 10-1V5q-6-2-10 1v15',
  download:'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',upload:'M12 16V3m-5 5 5-5 5 5M4 15v5h16v-5',
  next:'M9 5l7 7-7 7',back:'M15 5l-7 7 7 7',pose:'M10 4a2 2 0 1 0 4 0 2 2 0 1 0-4 0M3 7l9 2 9-2M12 9v5l-5 8m5-8 5 8',
  play:'M6 3v18l14-9z',pause:'M6 4h4v16H6zM14 4h4v16h-4z',leftFrame:'M6 5v14M18 5v14L8 12z',rightFrame:'M18 5v14M6 5v14l10-7z',
  expand:'M4 9V4h5m6 0h5v5m0 6v5h-5M9 20H4v-5',pin:'M4 20l4-1L21 6l-3-3L5 16zM15 6l3 3M12 20h9',
  info:'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M12 11v5m0-9v.3',bulb:'M9 18h6c0-4 4-4 4-9a7 7 0 1 0-14 0c0 5 4 5 4 9ZM10 22h4M12 18v-6l-2-2m2 2 2-2',
  reset:'M4 11a8 8 0 1 1 1 6M4 5v6h6',close:'M5 5l14 14M19 5 5 19'
};
function icon(k){return '<svg viewBox="0 0 24 24" fill="'+(['play','pause'].includes(k)?'currentColor':'none')+'" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+paths[k]+'"/></svg>'}
document.querySelectorAll('i[data-i]').forEach(i=>i.outerHTML=icon(i.dataset.i));
const on=(id,fn)=>$(id).onclick=fn, escapeText=text=>String(text).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const fmt=(v,unit='°',digits=0)=>num(v)?v.toFixed(digits)+unit:'没捕捉到', stamp=t=>Math.floor(Math.round(t*100)/6000).toString().padStart(2,'0')+':'+(Math.round(t*100)%6000/100).toFixed(2).padStart(5,'0');
const median=vs=>{const a=vs.filter(num).sort((a,b)=>a-b),n=a.length;return n?(a[n>>1]+a[(n-1)>>1])/2:null};
let session,result,selected=0,t=0,joint='elbow',manual=null,tips=[],tipN=0,playing=false,previous=0,raf=0,bones=true,chartRange,toastID,pending=null,scanning=false;
const ctx=$('stage').getContext('2d');
const shot=()=>result.shots[selected],sampleAt=time=>clamp(Math.round(time*session.hz),0,session.raw.length-1);
const usable=s=>!s.review&&!s.candidate&&!s.nearEnd&&!s.moving&&!s.small&&s.quality>=.6&&
 !(s.manual&&s.window&&(s.release<s.window[0]||s.release>s.window[1]));
const confirmedSegments=new Set();
let stages,members=[],allowed=false,hasPose=false;
const shotLabel=s=>s.candidate?'出手候选':s.manual?'手动标记':'自动估计';
const demo=()=>({simulation:true,raw:Demo.raw,duration:Demo.duration,w:960,h:540,side:'right',hz:30,name:'模拟投篮',video:null,url:null});
function notify(message){
 $('toast').textContent=message;$('toast').hidden=false;clearTimeout(toastID);toastID=setTimeout(()=>$('toast').hidden=true,3200);
}
const edits=new Set();
let fullSkeleton=true,whole=false,lastBody='';
const skeleton=[
  ['肩',11,'shoulder'],['肘',13,'elbow'],['腕',15],['拇指',21],['食指',19],['小指',17],
  ['髋',23,'hip'],['膝',25,'knee'],['踝',27],['脚跟',29],['前脚掌',31]
];
const core=[11,12,13,14,15,16,23,24,25,26,27,28];
// A visible skeleton is useful for review even on a rejected measurement.
// Overlay and joint matrix must agree with the inspected trajectory.
function measuredFrame(index,side){
  const line=chartResult===result&&shotChartData?.lines?.[selected];
  const obs=singleFlow?.flow||line?.observation;
  if(obs&&index>=obs.first&&index<=obs.last){
    if(line?.sourceFrames)return line.points[line.sourceFrames.indexOf(index)]?.[side];
    if(singleFlow)return singleFlow.chart.lines[0].points[obs.frames.indexOf(index)]?.[side];
    return line.points[index-obs.events.release-shotChartData.steps[0]]?.[side];
  }
  if(Motion.unavailable(session.raw[index]))return null;
  return (side===session.side?result.frames:result.otherFrames)[index];
}
function bodyView(){
  const index=sampleAt(t),token=[whole,whole?0:index,session.side,selected].join('/');
  if(lastBody===token)return;lastBody=token;
  const sample=session.raw[index],lm=sample.lm;
  const at=id=>Motion.known(lm,id);
  const both=(a,b)=>at(a)&&at(b)?'已定位':'没捕捉到';
  const count=core.filter(at).length;
  const missing=core.filter(k=>!at(k)).map(k=>(k%2?'左':'右')+skeleton.find(([_,id])=>id===k||id===k-1)[0]);
  $('bodyTime').textContent=whole?session.raw.length+' 个采样点':sample.t.toFixed(2)+' 秒';
  $('bodyStatus').textContent=whole?
    '覆盖率为可用采样数占全片采样数的比例，包含切镜和重复画面。数值不能代表测量准确率。':
    '主要关节 '+count+' / 12　·　肩线'+both(11,12)+'　·　髋线'+both(23,24)+
    (missing.length?'　·　没捕捉到'+missing.join('、'):'')+(sample.small?'　·　远景，注意复核':'');
  let html='';
  for(let side=0;side<=1;side++){
    const selectedSide=side===+(session.side==='right');
    const frame=measuredFrame(index,side?'right':'left');
    const name=side?'右':'左';
    html+='<div class="sideRow '+(side?'right':'left')+'"><b>'+name+'侧<small>'+(selectedSide?'投篮侧':'')+'</small></b>';
    for(const [title,k,key] of skeleton){
      const id=k+side,known=at(id),cov=result.jointCoverage[id-11],angle=key?frame?.[key]:null;
      const low=whole?cov.ratio<.5:!known;
      const value=whole?fmt(cov.ratio*100,'%'):!known?'没捕捉到':num(angle)?fmt(angle):key?'角度没捕捉到':'定位';
      const desc=whole?cov.tracked+' / '+cov.total+' 帧':!known?(lm?.[id]?.unreliable?'远景细节不足':'遮挡、出画或可见性不足'):
        '模型可见度 '+lm[id].visibility.toFixed(2)+(lm[id].recovered?' · 局部复查':'')+
        (key&&!num(angle)?' · 角度没捕捉到':'');
      html+='<div data-point="'+id+'" class="cell'+(low?' unknown':'')+'" title="'+name+title+' · '+desc+'"><span>'+title+'</span><strong>'+value+'</strong></div>';
    }
    html+='</div>';
  }
  $('bodyMatrix').innerHTML=html;
  $('bodyCaption').textContent=whole?'左右按球员自身区分。肩、肘、腕、髋、膝、踝共 12 个主要关节，另有 10 个手足参考点。':
   '左右按球员自身区分。数字是当前帧的二维角度。“定位”表示点可用，未计算角度。没捕捉到的点不画线，肩线、髋线和身体两侧连线表示躯干。';
}
function layerState(){
 $('scope').textContent=fullSkeleton?'全身':'投篮侧';
 $('scope').setAttribute('aria-pressed',fullSkeleton);
 $('bones').setAttribute('aria-pressed',bones);
 $('key').hidden=!fullSkeleton||!bones;
}
on('scope',()=>{fullSkeleton=!fullSkeleton;bones=true;layerState();draw()});
on('viewMode',e=>{
 if(!e.target.dataset.whole)return;
 whole=e.target.dataset.whole==='1';
 for(const b of $('viewMode').children)b.classList.toggle('selected',b===e.target);
 bodyView()
});
function renderPose(c,lm,w,h,side,frame,scale){
 if(!lm)return;
 const offset=side==='right'?1:0,all=fullSkeleton||!frame;
 const point=id=>Motion.known(lm,id)?[lm[id].x*w,lm[id].y*h]:null;
 const points=[15,13,11,23,25,27].map(k=>point(k+offset));
 const accent=offset?'#ff7d39':'#43dcf6';
 c.save();c.lineJoin=c.lineCap='round';
 const stroke=(pts,col,lw)=>{
  c.beginPath();pts.forEach(([x,y],i)=>i?c.lineTo(x,y):c.moveTo(x,y));c.strokeStyle=col;c.lineWidth=lw*scale;c.stroke();
 };
 function bone(a,b,color,weight){
   const p=point(a),q=point(b);
   if(p&&q){stroke([p,q],'#10212b99',weight+2);stroke([p,q],color,weight)}
 }
 if(all){
   bone(11,12,'#f4f6ff',2.7);bone(23,24,'#f4f6ff',2.7)
 }
 for(const s of all?[1-offset,offset]:[offset]){
   const color=s?'#ff7d39':'#43dcf6';
   for(const [a,b] of [[11,13],[13,15],[11,23],[23,25],[25,27]]){
     bone(a+s,b+s,color,s===offset?3.6:2.9)
   }
   for(const [a,b] of [[15,17],[15,19],[15,21],[27,29],[27,31],[29,31]])bone(a+s,b+s,color,1.9);
 }
 for(const s of all?[1-offset,offset]:[offset]){
   for(const [,k] of skeleton){
     const id=k+s,p=point(id);if(!p)continue;
     const large=core.includes(id);
     c.beginPath();c.arc(...p,scale*(large?5.1:2.7),0,Math.PI*2);
     c.fillStyle=s?'#ff672b':'#0faaca';c.fill();c.lineWidth=(large?2:1.2)*scale;c.strokeStyle='#fff';c.stroke()
   }
 }
 if(frame&&!$('report').hidden)for(const [index,label,value] of [[1,'肘',frame.elbow],[4,'膝',frame.knee]]){
   if(!points[index]||!num(value))continue;
   const [x,y]=points[index],dir=x+190*scale<w?1:-1;
   const ty=clamp(y+(index===1?29:-22)*scale,36*scale,h-37*scale);
   const x0=x+dir*88*scale,bx=x0+(dir>0?0:-88*scale);
   stroke([[x+dir*8*scale,y],[x+dir*43*scale,ty],[x0,ty]],accent,1.5);
   c.beginPath();c.roundRect(bx,ty-17*scale,88*scale,34*scale,7*scale);
   c.fillStyle='rgba(12,17,20,.83)';c.fill();c.strokeStyle='#ffffff4a';c.lineWidth=1;c.stroke();
   c.fillStyle=accent;c.font='bold '+16*scale+'px Microsoft YaHei';c.fillText(label,bx+10*scale,ty+5.5*scale);
   c.fillStyle='#fff';c.font='bold '+20*scale+'px Arial';c.fillText(fmt(value),bx+33*scale,ty+7*scale);
 }
 c.restore();
}
function draw(){
 const c=ctx,canvas=c.canvas,{video,w,h}=session;
 const ratio=Math.min(canvas.width/w,canvas.height/h),sw=w*ratio,sh=h*ratio;
 c.fillStyle='#111415';c.fillRect(0,0,canvas.width,canvas.height);
 c.save();c.translate((canvas.width-sw)/2,(canvas.height-sh)/2);c.scale(ratio,ratio);
 if(video)c.drawImage(video,0,0,w,h);else Demo.draw(c,t);
 const idx=sampleAt(t);
 if(bones)renderPose(c,session.raw[idx].lm,w,h,session.side,measuredFrame(idx,session.side),Math.min(h/540,w/520));
 c.restore();
}
function chooseClosest(time){
 const shots=result.shots;
 if(!shots.length)return 0;
 let best=0;
 for(let i=1;i<shots.length;i++){if(time<(shots[i-1].release+shots[i].release)/2)break;best=i}
 return best;
}
function chartPoint(i){
 const line=shotChartData?.lines?.[selected],obs=singleFlow?.flow??line?.observation;
 if(line?.sourceFrames)return line.points[line.sourceFrames.indexOf(i)]?.[session.side];
 if(singleFlow)return singleFlow.chart.lines[0].points[obs.frames.indexOf(i)]?.[session.side];
 if(line&&shotChartData.extended)return line.points[i-Math.round(line.anchor*session.hz)-shotChartData.steps[0]]?.[session.side];
 return result.frames[i];
}
function refreshTime(){
 bodyView();
 const status=TargetPicker.badge(session.raw[sampleAt(t)]);
 $('trackBadge').hidden=!status;
 $('trackBadge').textContent=status;
 $('seek').value=t;$('seek').style.setProperty('--played',t/session.duration*100+'%');
 $('clock').innerHTML=stamp(t)+' <span>/ '+stamp(session.duration)+'</span>';
 $('clock').title='采样帧 #'+sampleAt(t)+'（从 0 起）';
 const current=shot();
 for(const el of $('phases').children)el.classList.toggle('picked',num(current?.[el.dataset.phase])&&Math.abs(t-current[el.dataset.phase])<.55/session.hz);
 const f=chartPoint(sampleAt(t));
 $('jointRead').textContent=(current?(current.candidate?'候选 '+(selected+1):'第 '+(selected+1)+' 投'):'当前帧')+'  '+fmt(f?.[joint]);
 if($('cursor')&&chartRange){
  const {start,end,X,Y}=chartRange,show=t>=start&&t<=end;
  $('cursor').setAttribute('visibility',show?'visible':'hidden');
  $('cursor').setAttribute('transform','translate('+X(t)+' 0)');
  $('cursorDot').setAttribute('cy',num(f?.[joint])?Y(f[joint]):-500);
 }
}
function seek(time,pin=false){
 t=clamp(time,0,session.duration);
 // Paused scrubbing and frame stepping must show the image corresponding
 // to the selected pose, even between two positions on the slider.
 if(session.video&&!playing&&t<session.duration)t=session.raw[sampleAt(t)].t;
 const i=chooseClosest(t);if(!pin&&i!==selected){selected=i;currentPanels()}
 const target=session.video&&Pose.seekTime(session.video,t,session.raw[sampleAt(t)]);
 if(session.video&&!playing&&Math.abs(session.video.currentTime-target)>.00001)session.video.currentTime=target;
 else draw();
 refreshTime();
}
function stop(){
 playing=false;cancelAnimationFrame(raf);session?.video?.pause();
 $('play').innerHTML=icon('play');$('play').setAttribute('aria-label','播放')
}
function jump(index,phase='release',scroll=false){
 if(!result.shots[index])return;stop();selected=index;
 currentPanels();seek(shot()[phase]??shot().release,true);
 if(scroll)$('player').scrollIntoView({block:'center',behavior:'smooth'})
}
function playback(now){
 if(!playing)return;
 // currentTime can be half a frame or more ahead of the displayed image.
 const video=session.video,pts=video&&Pose.presentedTime(video);
 const target=video?(num(pts)&&Math.abs(pts-video.currentTime)<1/session.hz?pts:video.currentTime):
   t+(now-previous)*.001*Number($('rate').value);previous=now;
 seek(target);
 if(target>=session.duration||session.video?.ended){stop();return}
 raf=requestAnimationFrame(playback);
}
async function play(){
 if(playing){stop();return}if(t>=session.duration-.01)seek(0);
 if(session.video){
   session.video.playbackRate=Number($('rate').value);
   try{await session.video.play()}catch{notify('播放失败，请重新打开视频。');return}
 }
 playing=true;previous=performance.now();$('play').setAttribute('aria-label','暂停');$('play').innerHTML=icon('pause');
 raf=requestAnimationFrame(playback)
}
function step(n){stop();seek((Math.round(t*session.hz)+n)/session.hz)}
on('play',play);on('stage',play);on('prev',()=>jump(selected-1));on('next',()=>jump(selected+1));
on('stepBack',()=>step(-1));on('stepNext',()=>step(1));
$('seek').oninput=e=>{stop();seek(Number(e.target.value))};
$('rate').onchange=e=>{if(session.video)session.video.playbackRate=Number(e.target.value)};
on('bones',()=>{bones=!bones;layerState();draw()});
on('expand',async()=>{try{if(document.fullscreenElement)await document.exitFullscreen();else await $('view').requestFullscreen()}catch{notify('当前窗口不支持全屏，请在 Edge 中打开。')}});
document.addEventListener('keydown',e=>{
 if(!$('groupWorkspace').hidden||pair.active()||$('dialog').open||['INPUT','SELECT'].includes(e.target.tagName)||e.ctrlKey||e.metaKey||e.altKey)return;
 if(e.code==='Space'&&e.target.tagName==='BUTTON')return;
 if(e.code==='Space')play();else if(e.key==='ArrowRight')step(1);else if(e.key==='ArrowLeft')step(-1);else return;
 e.preventDefault()
});
document.addEventListener('visibilitychange',()=>{if(document.hidden)stop()});
function spark(values){
 const good=values.filter(num);
 if(good.length<2)return '样本不足';
 let lo=Math.min(...good),hi=Math.max(...good);
 const points=values.map((v,i)=>num(v)?[4+88*i/(values.length-1),hi===lo?13:22-(v-lo)*17/(hi-lo)]:null);
 let d='',circles='';
 for(let i=0;i<points.length;i++){
  const p=points[i];if(!p)continue;
  d+=(points[i-1]?'L':'M')+p.join(' ');
  if(values.length<35||i===selected)circles+='<circle cx="'+p[0]+'" cy="'+p[1]+'" r="'+(i===selected?3.6:2.3)+'" fill="'+(i===selected?'#fb652f':'#98a4ac')+'" stroke="white" stroke-width="1"/>';
 }
 return '<svg viewBox="0 0 96 28" aria-label="按出手次序排列的变化"><path d="'+d+'" stroke="#a5b0b9" stroke-width="1.7" fill="none"/>'+circles+'</svg>'
}
const fields=[['elbow','出手肘角','°'],['knee','蓄力膝角','°'],['hip','蓄力髋角','°'],['tempo','低点至标记','ms']];
const durationText=a=>a.durationMs?a.durationMs.join('–')+' ms':'没捕捉到';
function metrics(){
 const group=allowed;
 const s=shot(),review=session.video&&s&&(!usable(s));
 $('summaryHeading').textContent=review?'本次动作复核':group?'本组稳定性':'单次动作';
 $('metrics').classList.toggle('review',!!review||!!s?.action);
 if(s?.action){
   const a=s.action,c=a.coverage;
   $('metrics').innerHTML='<div class="reviewHead"><div><b>'+shotLabel(s)+' · '+fmt(s.release,' 秒',2)+'</b><small>'+(a.startFrames?'下蹲至标记 · '+durationText(a):'下蹲起点没捕捉到')+(c?'　含随挥 · 五项角度齐全 '+c.complete+' / '+c.total+' 帧':'')+'</small></div><button id="sequence">逐帧核对</button></div>'+
     '<div class="readings"><div>标记肘角<b>'+fmt(a.mark?.elbow)+'</b></div><div>低点膝角<b>'+fmt(a.low?.knee)+'</b></div><div>持续伸膝<b>'+fmt(a.rise,' s',3)+'</b></div></div>';
   on('sequence',sequence);return;
 }
 if(review){
  const dir=s.side==='right'?'右':'左';
  const a=s.visibility;
  const certainty=[['肩',a.shoulder],['肘',a.elbow],['腕',a.wrist]].map(([name,v])=>
    '<div class="'+(v>=.5&&!s.missing.includes(name)?'good':'low')+'">'+dir+name+' <b>'+fmt(v,'',2)+'</b><i style="--v:'+Math.round((v||0)*100)+'%"></i></div>').join('');
  const estimate=s.window?'建议回看 '+s.window[0].toFixed(2)+'–'+s.window[1].toFixed(2)+' 秒':'请核对球离手的画面';
  $('metrics').innerHTML='<div class="reviewHead"><div><b>'+shotLabel(s)+' · '+s.release.toFixed(2)+' 秒</b><small>'+estimate+'</small></div><button id="sequence">逐帧核对</button></div>'+
    '<p class="armHelp">'+(s.assist?'依据伸膝和另一侧手臂动作定位。投篮侧缺失的角度标为“没捕捉到”。':s.method==='coordination'?'依据伸膝、抬臂和伸肘定位。':'请先确认球员、关节位置和出手标记。')+'</p>'+
    '<small>标记帧可见度 · 低于 0.50 的点不计算角度</small><div class="visibility">'+certainty+'</div>'+
    '<div class="readings"><div>出手肘角<b>'+(num(s.elbow)?fmt(s.elbow):'没捕捉到')+'</b></div><div>蓄力膝角<b>'+fmt(s.knee)+'</b></div><div>低点至标记<b>'+fmt(s.tempo,' ms')+'</b></div></div>';
  on('sequence',sequence);return;
 }
 let html='<div class="metric head"><span>动作指标</span><span>逐投趋势</span><span>'+(group?'中位数':'当前投')+'</span><span>极差</span></div>';
 for(const [key,label,unit] of fields){
  const m=stages.metrics.find(m=>m.key===key);
  const values=group?m.values.map(v=>v.value):[shot()?.[key]??null],good=values.filter(num);
  const main=group?m.median:shot()?.[key],diff=good.length>=3?Math.max(...good)-Math.min(...good):null;
  html+='<div class="metric"><span>'+label+'</span><span>'+spark(values)+'</span><span><b>'+fmt(main,'')+'</b>'+(num(main)?'<em>'+unit+'</em>':'')+'</span><span class="diff">'+fmt(diff,'')+(num(diff)?'<em>'+unit+'</em>':'')+'</span></div>'
 }
 $('metrics').innerHTML=html
}
function coaching(){
 const tip=tips[tipN];
 $('tipnav').hidden=tips.length<2;$('tipIndex').textContent=(tipN+1)+' / '+tips.length;
 $('tipCopy').innerHTML='<strong>'+tip.title+'</strong>。'+tip.evidence+'<p>'+tip.drill+'</p>';
 $('replay').hidden=!num(tip.index);$('replay').textContent=result.shots[tip.index]?.review?(tip.key==='knee'?'回看蓄力帧 →':'回看标记帧 →'):'回看第 '+(tip.index+1)+' 投 →';
}
on('tipPrev',()=>{tipN=(tipN+tips.length-1)%tips.length;coaching()});
on('tipNext',()=>{tipN=(tipN+1)%tips.length;coaching()});
on('replay',()=>{const tip=tips[tipN];if(['elbow','knee','hip'].includes(tip.key))joint=tip.key;jump(tip.index,['knee','hip','tempo'].includes(tip.key)?'load':'release',true)});

function plot(){
 const cur=shot(),W=$('graph').clientWidth||600,H=W>480?190:162,margin=37,right=W-12,bottom=H-25;
 const center=cur?.release??Math.min(t+.1,session.duration);
 const obs=singleFlow?.flow??shotChartData?.lines?.[selected]?.observation;
 const start=obs?obs.first/session.hz:(cur?Math.max(cur.segment[0],Math.min(center-.84,cur.load==null?center-.84:cur.load-.08)):0);
 const end=obs?obs.last/session.hz:cur?Math.max(start+.001,Math.min(cur.segment[1],center+.4)):session.duration;
 const X=x=>margin+(right-margin)*(x-start)/(end-start),Y=y=>bottom-(bottom-18)*y/180;
 chartRange={start,end,X,Y};
 let body='',line='',before=false;
 for(const k of [0,45,90,135,180])body+='<path stroke="#e8e9e9" stroke-dasharray="4 4" d="M'+margin+' '+Y(k)+'H'+right+'"/><text x="'+(margin-8)+'" y="'+(Y(k)+4)+'" text-anchor="end">'+k+'°</text>';
 const marks=cur?(obs?[-2,-1.5,-1,-.5,0,.5,1,1.5]:[-.8,-.6,-.4,-.2,0,.2,.4]).map(x=>center+x):[0,end/4,end/2,end*.75,end];
 for(const mark of marks){
  if(mark<start-.001||mark>end+.001)continue;
  const release=cur&&mark===center;
  body+='<text text-anchor="middle" x="'+X(mark)+'" y="'+(H-4)+'" '+(release?'fill="#e2541a"':'')+'>'+(release?(cur.review?'标记':'出手'):(cur?mark-center:mark).toFixed(1)+'s')+'</text>'
 }
 if(cur)body+='<path stroke="#ff9f70" stroke-dasharray="4 4" d="M'+X(center)+' 12V'+bottom+'"/>';
 const first=sampleAt(start),last=sampleAt(end);
 for(let i=first;i<=last;i++){
  const f=result.frames[i],x=X(f.t),y=chartPoint(i)?.[joint];
  if(num(y))line+=(before&&!session.raw[i].cut&&!session.raw[i].breakTrack?'L':'M')+x+' '+Y(y);
  before=num(y);
 }
 for(const btn of $('joints').children)btn.classList.toggle('selected',btn.dataset.joint===joint);
 $('graph').innerHTML='<svg viewBox="0 0 '+W+' '+H+'" fill="#757c81" font-family="Arial,Microsoft YaHei" font-size="11" role="img" aria-label="单投关节角度变化">'+body+
 '<path d="'+line+'" stroke="#fa6426" stroke-linecap="round" stroke-linejoin="round" stroke-width="2.6" fill="none"/>'+
 '<g id="cursor"><path d="M0 10V'+bottom+'" stroke="#263238"/><circle id="cursorDot" r="5.5" cx="0" cy="-500" stroke="white" stroke-width="2" fill="#ff6326"/></g></svg>';
 refreshTime()
}
on('graph',e=>{
 const rect=$('graph').getBoundingClientRect(),{start,end,X}=chartRange;
 stop();seek(start+(end-start)*clamp((e.clientX-rect.left-X(start))/(X(end)-X(start)),0,1),true)
});
on('joints',e=>{if(!e.target.dataset.joint)return;joint=e.target.dataset.joint;plot()});
window.addEventListener('resize',()=>{if(session)plot()});
function chain(){
 const s=shot(),p=(s?.action?s.action.peaks:s?.peaks)??{},limit=Math.max(400,...Object.values(p).filter(num).map(v=>Math.abs(v)));
 $('chainNo').textContent=s?(s.review?'仅供复核':'第 '+(selected+1)+' 投'):'暂无标记';
 document.querySelector('.chain .explain').textContent=s?.action?'段内可见的角速度峰值相对标记的时间 · 点按回看':'角速度峰值相对'+(s?.review?'标记':'出手')+'的时间 · 点按可回看';
 $('peaks').innerHTML=[['knee','伸膝'],['hip','伸髋'],['shoulder','抬臂'],['elbow','伸肘']].map(([key,label])=>{
  const val=p[key],pct=num(val)?80+val/limit*80:80;
  return '<button class="peak" data-j="'+key+'" '+(num(val)?'':'disabled')+'>'+label+'<span>'+(num(val)?'<i class="'+(val>0?'after':'')+'" style="left:'+Math.min(pct,80)+'%;width:'+Math.abs(80-pct)+'%"></i>':'')+'</span><strong>'+(val>0?'+':'')+fmt(val,' ms')+'</strong></button>'
 }).join('');
 if(s?.action){
   $('chainText').textContent='只取段内可见的正向峰值，最大值两侧也要有读数。缺失区间的峰值未知，不能推断起势顺序或受力。';
   return;
 }
 const ms=stages.evidence[selected]?.values.timing;
 $('chainText').innerHTML=(!s?.moving&&num(ms)?'<b>伸肘峰值'+(ms===0?'与伸膝在同一采样帧':'比伸膝'+(ms>0?'晚 ':'早 ')+Math.abs(ms)+' 毫秒')+'。</b>':'<b>伸膝与伸肘的先后证据不足。</b>')+'这里显示动作先后，单机位无法直接测出传力大小。'
}
on('peaks',e=>{
 const btn=e.target.closest('button');if(!btn||btn.disabled)return;stop();
 joint=btn.dataset.j;plot();seek(shot().release+(shot().action?.peaks??shot().peaks)[joint]/1000,true);
 $('player').scrollIntoView({block:'center',behavior:'smooth'})
});
function visitCurveFrame(index,time){
 stop();selected=index;currentPanels();seek(time,true);
 $('player').scrollIntoView({block:'center',behavior:'smooth'});
}
const curveView=createCurveView(visitCurveFrame);
let singleFlow=null;
const shotChartView=createMotionView({mode:'single',host:$('shotChart'),visit:visitCurveFrame,modal,close,stop});
let shotChartData,chartResult,chartSegment,chartConfirmed,chartClip;
const omitAcross=new Set();
let linkedRuns=new Map(),poolKey=null;
function crossOptions(d){
 const active=d.across;
 $('crossDetails').hidden=!active;
 $('crossCount').textContent=active?d.indices.length+' / '+d.rows.length+' 投入选':'逐段计算速度';
 $('crossNote').textContent=active?(d.reason||'只汇总共同有效的时点，详细读数见下方曲线。')+
   ' 下方稳定性和分阶段报告仍按当前连续片段展示。':
   '仅对比人工确认为同一人的连续片段。每投在本段计算速度，按出手标记对齐。可比投次不足 3 次不计算均值和方差。';
 $('crossTrials').replaceChildren();
 if(!active)return;
 for(const r of d.rows){
   const label=document.createElement('label'),cb=document.createElement('input');
   cb.type='checkbox';cb.dataset.trial=r.index;cb.disabled=!r.eligible;cb.checked=r.eligible&&!r.excluded;
   label.append(cb,'第 '+(r.index+1)+' 投 · '+(r.shot.trackId||'没捕捉到')+' · '+r.shot.release.toFixed(2)+' 秒');
   if(r.reason){const why=document.createElement('small');why.textContent=r.reason;label.append(why)}
   $('crossTrials').append(label);
 }
}
function refreshPool(){
 chartResult=null;
 updateShotChart(shot()?.segment[0]);
}
on('acrossConfirm',()=>{omitAcross.clear();refreshPool()});
$('crossTrials').onchange=e=>{
 const i=+e.target.dataset.trial;if(!Number.isInteger(i))return;
 if(e.target.checked)omitAcross.delete(i);else omitAcross.add(i);
 refreshPool();
};
function updateShotChart(segment){
 if(chartResult===result&&chartSegment===segment&&chartConfirmed===session.sameConditions)return;
 const fresh=chartClip?.session!==session;
 if(fresh)chartClip={id:1,file:session.file,name:session.name,session};
 chartClip.result=result;chartClip.singleFlow=singleFlow;chartSegment=segment;chartConfirmed=session.sameConditions;chartResult=result;
 const key=linkedRuns.get(segment);
 if(poolKey!==key){$('acrossConfirm').checked=false;omitAcross.clear();poolKey=key}
 $('singleAcross').hidden=key==null;
 const across=key!=null&&$('acrossConfirm').checked;
 const offSegment=result.shots.flatMap((s,i)=>s.segment[0]===segment?[]:[i]);
 const d=GroupAnalysis.build([chartClip],across||session.sameConditions,across?[...omitAcross]:offSegment,{across,anchor:selected});
 d.chart.isGroup=false;shotChartData=d.chart;
 for(const row of d.rows)if(!row.shot.action)row.shot.followWindow=row.observation?.action.follow??null;
 if(key!=null)crossOptions(d);
 $('overview').querySelector('h2').textContent=across?'当前片段稳定性':'本组稳定性';
 shotChartView.update(d,[chartClip],fresh);
}
function renderEvidence(){
 const s=shot(),segment=s?.segment[0];
 session.sameConditions=!session.video||confirmedSegments.has(segment);
 updateShotChart(segment);
 ({overview,tips,stages,members,allowed}=Feedback.build(result,session,selected,hasPose));
 $('confirmGroup').hidden=!session.video||stages.total<3;
 $('sameConditions').checked=session.sameConditions;
 curveView.update(result,session,selected);
 tipN=0;renderOverview();coaching();
 $('printTips').innerHTML='<h2>本组训练建议</h2>'+tips.map(tip=>'<h3>'+tip.title+'</h3><p>'+tip.evidence+tip.drill+'</p>').join('')+
  '<p>提示依据为同组个人中位数和经验阈值。请结合原画面复核出手时刻与关节跟踪。二维姿态无法直接测量受力、传力效率或命中率。</p>';
 const count=result.shots.length;
 $('stageNo').textContent=s?shotLabel(s)+' · '+(selected+1)+' / '+count:'没有出手标记';
 $('stageList').innerHTML=stages.phases.length?stages.phases.map((p,i)=>
   '<article><div class="heading"><h3><span>0'+(i+1)+'</span>'+p.title+'</h3><button class="plain" data-stage="'+i+'" '+(num(p.time)?'':'disabled')+'>'+
   (num(p.time)?'▷ '+fmt(p.time,' 秒',2):'无法定位')+'</button></div><p>'+p.observation+'</p><small>'+p.detail+'</small></article>').join(''):
   '<p>先在回放区标记一投，再按阶段核对画面。</p>';
 $('stageNote').textContent='采样间隔约 '+Math.round(1000/session.hz)+' 毫秒。阶段可重叠或缺失，时间为回看位置。未检测球、篮筐或地面接触。';
 $('cohort').textContent=(s?'当前片段 '+s.segment.map(x=>x.toFixed(2)).join('–')+' 秒':'当前片段')+' · '+stages.total+' 投可用';
 $('countNote').textContent='全片 '+result.segments.length+' 个连续片段，'+count+' 个标记，其中 '+result.shots.filter(x=>x.candidate).length+
   ' 个候选。分阶段报告仅统计当前连续片段。'+(stages.total>=3&&!stages.confirmed?'尚未确认条件一致，暂不汇总。':'每项至少 3 投且条件一致才汇总，缺失值不算作零。');
 $('sampleCounts').innerHTML=stages.metrics.map(m=>{
   const show=value=>value==null?(m.valid?'未汇总':'没捕捉到'):Array.isArray(value)?value[0]+' 至 '+value[1]+' 毫秒':fmt(value,m.unit,m.key==='height'?2:0);
   const values=m.values.map(v=>'<button class="plain" data-idx="'+v.index+'" data-at="'+
     (m.key==='tempo'&&s?.action?'squat':s?.action&&['knee','hip'].includes(m.key)?'lowPoint':['knee','hip','tempo','coordination'].includes(m.key)?'load':m.key==='follow'?'follow':'release')+'">第 '+(v.index+1)+' 投 · '+show(v.value)+'</button>').join('');
   return '<tr data-metric="'+m.key+'"><td>'+m.label+'</td><td>'+m.valid+' / '+m.total+'</td><td>'+show(m.median)+'</td><td>'+show(m.iqr)+'</td><td>'+
    (values?'<details><summary>逐投回看</summary>'+values+'</details>':'')+(m.reason?'<small>'+m.reason+'</small>':'')+'</td></tr>';
 }).join('');
}
on('stageList',e=>{
 const btn=e.target.closest('button[data-stage]');if(!btn)return;
 const target=stages.phases[Number(btn.dataset.stage)]?.time;
 if(num(target)){stop();seek(target,true);$('player').scrollIntoView({block:'center',behavior:'smooth'})}
});
on('sampleCounts',e=>{
 const btn=e.target.closest('button[data-idx]');if(btn)jump(+btn.dataset.idx,btn.dataset.at,true);
});
$('sameConditions').onchange=e=>{
 const segment=shot()?.segment[0];
 if(e.target.checked)confirmedSegments.add(segment);else confirmedSegments.delete(segment);
 currentPanels();
};
function currentPanels(){
 renderEvidence();
 const s=shot();
 $('prev').disabled=!selected;$('next').disabled=selected+1>=result.shots.length;
 $('position').textContent=s?(s.candidate?'候选 ':'第 ')+(selected+1)+' / '+result.shots.length+(s.candidate?'':' 投'):'未检出';
 $('phases').innerHTML=[...(s?.action?[['squat','下蹲'],['lowPoint','低点']]:[['load','蓄力']]),['release',s?.candidate?'候选':s?.manual?'标记':'出手'],['follow','早期随挥']].map(([phase,label])=>'<button data-phase="'+phase+'" '+(num(s?.[phase])?'':'disabled')+'>'+label+'<small>'+fmt(s?.[phase],'s',2)+'</small></button>').join('');
 $('pickRelease').hidden=!s||!session.video||!session.file;
 $('correct').lastChild.textContent=s?'校正出手':'添加出手';
 $('table').querySelector('tr.current')?.classList.remove('current');
 $('row'+selected)?.classList.add('current');
 metrics();plot();chain();
}
on('phases',e=>{const btn=e.target.closest('button');if(btn&&!btn.disabled)jump(selected,btn.dataset.phase)});
function table(){
 const {shots}=result;
 $('usable').textContent=shots.filter(usable).length+' / '+shots.length+' 个标记可比较';
 $('reset').hidden=manual===null;
 if(shots[0]?.action){
   const a=shots[0].action,c=a.coverage;
   const columns=['投篮','下蹲起点（秒）','屈膝低点','出手标记','标记肘角','低点膝角','低点髋角','下蹲至标记','随挥观察至','含随挥五项角度齐全'];
   const row=['第 1 投 ▷',a.startSeconds?.map(t=>t.toFixed(3)).join('–')??'没捕捉到',fmt(a.bottom,' 秒',3),fmt(a.release,' 秒',3),
     fmt(a.mark?.elbow),fmt(a.low?.knee),fmt(a.low?.hip),durationText(a),fmt(a.follow.requestedEndSeconds,' 秒',3),c?c.complete+' / '+c.total+' 帧':'没捕捉到'];
   $('table').innerHTML='<table><thead><tr>'+columns.map(x=>'<th>'+x+'</th>').join('')+'</tr></thead><tbody><tr id="row0" data-idx="0">'+row.map(x=>'<td>'+x+'</td>').join('')+'</tr></tbody></table>';
   return;
 }
 const html=shots.map((s,i)=>'<tr id="row'+i+'" data-idx="'+i+'"><td><button class="plain">'+(s.candidate?'候选 '+(i+1):'第 '+(i+1)+' 投')+'　▷</button></td><td>'+stamp(s.release)+'</td><td>'+fmt(s.elbow)+'</td><td>'+fmt(s.knee)+'</td><td>'+fmt(s.hip)+'</td><td>'+fmt(s.lean)+'</td><td>'+fmt(s.height,'×',2)+'</td><td>'+fmt(s.tempo,' ms')+'</td><td>'+(usable(s)?'可用':'需复核')+' · '+fmt(s.quality*100,'%')+'</td></tr>').join('');
 $('table').innerHTML=html?'<table><thead><tr>'+['投篮','出手时间','出手肘角','蓄力膝角','蓄力髋角','躯干倾角','腕高 / 躯干长','低点至标记','关节完整度'].map(x=>'<th>'+x+'</th>').join('')+'</tr></thead><tbody>'+html+'</tbody></table>':'<p>未标记出手。可在回放中暂停，点击“添加出手”。</p>'
}
on('table',e=>{const tr=e.target.closest('tr[data-idx]');if(tr)jump(Number(tr.dataset.idx),'release',true)});
let overview;
function renderOverview(){
 const {state,title,reason,focus,drill,count,action,index,phase,key}=overview;
 $('overview').dataset.state=state;
 $('overviewCount').textContent=(result.segments.length>1?'本段 ':'')+stages.total+
   (session.video&&stages.total>=3&&!stages.confirmed?' 投待分组':' 投通过初筛');
 $('verdict').textContent=title;
 $('why').textContent=reason;
 $('focus').textContent=focus;
 $('drill').textContent=drill;
 $('quickReview').hidden=!action;
 $('quickReview').innerHTML=icon('play')+(action==='check'?'逐帧核对出手':'回看第 '+(index+1)+' 投');
 on('quickReview',()=>{
  if(['elbow','hip','knee'].includes(key))joint=key;
  jump(index,phase,action!=='check');
  if(action==='check')sequence();
 });
}
function showReport(open){
 $('report').hidden=!open;
 document.body.classList.toggle('reportOpen',open);
 $('reportToggle').setAttribute('aria-expanded',String(open));
 $('reportToggle').querySelector('span').textContent=open?'收起详细分析报告':'展开详细分析报告';
 if(open){plot();bodyView();refreshTime();curveView.redraw()}
 if(session)draw();
}
on('reportToggle',()=>showReport($('report').hidden));
on('reportClose',()=>{showReport(false);$('reportToggle').focus()});
function calculate(focus=null,origins=null){
 pair.invalidate();stop();const {raw,w,h,side,name,video,hz,duration}=session;
 if(manual===null)edits.clear();lastBody='';
 result=Motion.analyze(raw,w,h,side,manual,edits,origins);
 singleFlow=video&&session.file?ShotFlow.build({id:1,session,result}):null;
 if(singleFlow){
   const s=result.shots[0];
   s.action=singleFlow.flow.action;s.lowPoint=s.action.bottom;s.squat=s.action.startSeconds?.[0]??null;
 }
 poolKey=null;omitAcross.clear();$('acrossConfirm').checked=false;$('crossDetails').open=false;
 linkedRuns=new Map();
 if(video&&raw.some(f=>f.identityReview?.linked)){
   const links=TrackIdentity.connections(session,result);
   for(const [key,value] of links)linkedRuns.set(+key.split('@')[1],value);
 }
 // Start in the longest usable group. Never combine tracks after a cut or a lost subject.
 const countsBySegment=new Map();
 for(const s of result.shots.filter(usable))countsBySegment.set(s.segment[0],(countsBySegment.get(s.segment[0])||0)+1);
 const best=[...countsBySegment.entries()].sort((a,b)=>b[1]-a[1])[0];
 selected=num(focus)?chooseClosest(focus):best&&best[1]>=3?result.shots.findIndex(s=>s.segment[0]===best[0]&&usable(s)):0;
 if(shot()?.elbow==null&&num(shot()?.knee))joint='knee';
 const info=video?'<span title="'+escapeText(name)+'">'+escapeText(name)+'</span> · ':'';
 $('source').textContent=video?'本地视频':'模拟示例';$('source').classList.toggle('real',!!video);
 const candidates=result.shots.filter(s=>s.candidate).length;
 const handMarked=result.shots.filter(s=>s.manual).length;
 const confirmed=result.shots.length-handMarked-candidates;
 const counts=[confirmed||!result.shots.length?confirmed+' 次自动估计':'',handMarked?handMarked+' 个手动标记':'',candidates?candidates+' 个出手候选':''].filter(Boolean).join(' · ');
 $('meta').innerHTML=info+(video?'<button id="switch" class="plain" title="切换投篮手">':'')+(side==='right'?'右手':'左手')+'投篮'+(video?' ⇄</button>':'')+' · '+counts;
 if(video){
   const area=document.createElement('button');area.className='plain';area.id='changeRegion';
   area.textContent=({custom:'重新框选',full:'全画面',left:'左半边',right:'右半边',center:'中间区域'})[session.region]+' ⇄';
   area.title='多人或跟错人物时，重新选择跟踪范围';
   area.onclick=()=>reselect(session);
   on('reselect',()=>reselect(session));
   on('trackJump',()=>{stop();seek(session.alert?.time??0);$('player').scrollIntoView({block:'center'})});
   $('meta').append(' · ',area);
 }
 $('trackingWarning').hidden=!session.alert;
 $('trackingWarning').querySelector('span').textContent=session.alert?.message||'';
 $('trackHistory').hidden=!video;
 $('identitySummary').hidden=true;
 if(video){
   const log=TargetPicker.audit(raw);
   if(log.identityReviews.length){
     $('identitySummary').hidden=false;
     $('identitySummary').querySelector('span').textContent=TrackIdentity.caption(log.identityReviews.at(-1));
     on('identityInspect',()=>TrackIdentity.inspect(modal,session.file,log.identityReviews));
   }
   $('trackHistory').innerHTML='<h2>人物跟踪记录</h2><p>编号只代表本次框选。重新框选会分配新编号。短暂遮挡后重新关联保留原编号，前后分段计算。</p>'+
     '<div class="traceLog">'+log.events.map(e=>'<button data-seek="'+e.t+'">'+e.t.toFixed(2)+' 秒　'+
       (e.id?escapeText(e.id)+' · ':'')+(e.kind==='selected'?'确认球员':e.kind==='reassociated'?'重新关联':TargetPicker.lost[e.kind])+'</button>').join('')+'</div>';
   $('trackHistory').onclick=e=>{const b=e.target.closest('[data-seek]');if(!b)return;stop();seek(+b.dataset.seek);$('player').scrollIntoView({block:'center'})};
 }
 $('sampling').textContent=duration.toFixed(1)+' 秒 · '+hz+' Hz 采样 · '+raw.length+' 帧';
 if(video)on('switch',()=>confirmChange('切换投篮手',()=>{confirmedSegments.clear();session.side=side==='right'?'left':'right';manual=null;calculate()}));
 hasPose=result.frames.some(f=>num(f.elbow)||num(f.knee));
 let msg='';
 if(!hasPose)msg='没有找到清晰的投篮侧关节。请检查左右手、人物大小和遮挡，多人视频可切换跟踪范围。';
 else if(!result.shots.length)msg='当前没有出手标记。可在球刚离手时暂停，点击“添加出手”，也可切换投篮手重新识别。';
 else if(result.shots.some(s=>s.review))msg='待复核的标记不计入稳定性统计。'+(result.shots.filter(usable).length<3?'不足 3 次有效出手，暂不判断稳定性。':'');
 else if(result.shots.filter(usable).length<3)msg='少于 3 次有效出手，仅供单次动作复核。可在同一位置连续拍 5 到 10 投。';
 else if(result.coverage<.45)msg='完整关节仅在 '+Math.round(result.coverage*100)+'% 的采样画面中可见，建议核对骨架有无跟丢。';
 const cuts=result.segments.filter(s=>s.cut);
 const notes=[];
 if(cuts.length)notes.push(cuts.length+' 处切镜，已分段');
 if(result.segments.some(s=>s.moving))notes.push('疑似运镜，角度仅供参考');
 if(result.segments.at(-1).partial)notes.push('片尾有举臂，未能确认离手');
 $('notice').hidden=!msg&&!notes.length;
 $('notice').textContent=(notes.length?notes.join(' · ')+'。':'')+msg;
 $('seek').max=duration;
 $('marks').innerHTML=result.shots.map(s=>'<b style="left:'+100*s.release/duration+'%"></b>').join('')+
  cuts.map(s=>'<b class="cut" style="left:'+100*s.start/duration+'%"></b>').join('');
 table();currentPanels();
 const start=num(focus)?focus:shot()?.release??session.seedTime??0;
 seek(start,true);
}
function assign(next){
 stop();showReport(false);if(session?.url){session.video.onseeked=null;session.video.removeAttribute('src');session.video.load();URL.revokeObjectURL(session.url)}
 confirmedSegments.clear();session=next;manual=null;joint='elbow';bones=true;fullSkeleton=true;whole=false;layerState();
 for(const btn of $('viewMode').children)btn.classList.toggle('selected',btn.dataset.whole==='0');
 const size=session.video?Math.min(1,1920/session.w,1280/session.h):1.5;
 $('stage').width=Math.round(session.w*size);$('stage').height=Math.round(session.h*size);
 $('view').classList.toggle('vertical',session.h>session.w);
 if(session.video)session.video.onseeked=()=>{if(!playing)draw()};
 calculate();pair.changed()
}
function modal(title,html){
 stop();$('title').textContent=title;$('body').innerHTML=html;
 if(!$('dialog').open)$('dialog').showModal();
}
function close(){$('dialog').close()}
function sequence(){
 const s=shot(),index=selected,shots=result.shots;
 if(!s||!session.video||!session.file)return;
 ShotPicker.open({session,file:session.file,shots,index,modal,close,label:'第 '+(index+1)+' 投',onApply:(chosen,restore)=>{
   const times=shots.map(o=>o.release);
   edits.delete(s.release);if(!restore)edits.add(chosen);
   times[index]=chosen;manual=times;
   confirmedSegments.delete(s.segment[0]);
   calculate(chosen,ShotPicker.origins(shots,index,chosen));
   notify(restore?'已恢复本投的自动标记。':'已按所选画面重新计算。缺失的关节仍保留为空。');
 }});
}
on('pickRelease',sequence);
on('close',()=>{if(!scanning)close()});
$('dialog').addEventListener('cancel',e=>{if(scanning)e.preventDefault()});
function confirmChange(name,fn){
 if(manual===null){fn();return}
 modal(name,'<p>这会清除本次手动标记，是否继续？</p><div class="actions"><button id="keep">取消</button><button class="primary" id="yes">继续</button></div>');
 on('keep',close);on('yes',()=>{close();fn()})
}
on('reset',()=>confirmChange('恢复自动标记',()=>{manual=null;calculate()}));
on('example',()=>confirmChange('重新载入示例',()=>assign(demo())));
on('correct',()=>{
 const s=shot(),ks=result.shots.map(s=>s.release),mark=session.raw[sampleAt(t)].t;
 modal('校正出手时刻','<p>当前采样时间为 <b>'+stamp(mark)+'</b>。先在回放里用左右箭头找到球刚离手的画面，再把这一帧设为出手。</p>'+
 (s?'<button class="primary full" id="replace">更新第 '+(selected+1)+' 投　'+stamp(s.release)+' → '+stamp(mark)+'</button>':'')+
 '<button class="full" id="insert">在此处新增一投</button>'+(s?'<button class="plain full danger" id="remove">移除第 '+(selected+1)+' 投的标记</button>':'')+'<p class="error" id="conflict"></p>');
 function save(times,focus,replace=false){manual=times.sort((a,b)=>a-b);close();calculate(focus,ShotPicker.origins(result.shots,replace?selected:-1,focus));notify('出手标记已更新，相关指标已重新计算')}
 function put(replace){
  if(!session.raw[sampleAt(mark)].lm){$('conflict').textContent='没捕捉到球员，请换一帧或重新框选。';return}
  const rest=ks.filter((_,i)=>!replace||i!==selected);
  if(rest.some(k=>Math.abs(k-mark)<.35)){$('conflict').textContent='附近已有标记，请直接更新该投或换一个时间。';return}
  if(replace)edits.delete(ks[selected]);edits.add(mark);save([...rest,mark],mark,replace);
 }
 on('insert',()=>put(false));if(s){on('replace',()=>put(true));on('remove',()=>{edits.delete(ks[selected]);ks.splice(selected,1);save(ks,ks[Math.min(selected,ks.length-1)]??mark)})}
});

on('guide',()=>modal('怎样拍更容易看清动作',
 '<h3>01　从投篮手一侧拍</h3><p>右手投篮就从右侧拍，左手反过来。固定相机，镜头大致与髋部齐平，尽量正对身体侧面。关闭自拍镜像。</p>'+
 '<h3>02　留出球和脚的空间</h3><p>只拍一位球员，确保手举到最高时仍在画面里，脚踝也清晰可见。无需拍到篮筐。用正常速度、充足光线，建议每秒 30 帧或以上。</p>'+
 '<h3>03　站在同一位置连续投</h3><p>先拍 5 到 10 投，保留蓄力前和随挥后的动作。不同距离和投篮方式分组拍，避免剪辑、慢动作和运镜。</p>'+
 '<h3>04　核对标记</h3><p>选择视频后指定投篮手。暂停并用左右箭头逐个采样点查看，必要时校正球离手的时刻。</p><button class="full primary" id="goUpload">选择视频</button>')||on('goUpload',()=>upload()));
on('methods',()=>modal('分析原理与指标',
 '<h3>关节识别与角度</h3><p>每秒采样 '+session.hz+' 次。'+(session.video?'本机 MediaPipe 模型估计 33 个人体关键点。':'当前示例使用预设的 33 个人体关键点，导入视频后由本机 MediaPipe 模型识别。')+'显示双侧 22 个肢体点，包含 12 个主要关节。躯干由肩、髋围成，不推测脊柱位置。其余 11 个面部点不参与关节分析。可见度低于 0.5 或出画的点标为“没捕捉到”。按原画面像素计算三点夹角，平滑短时抖动。</p>'+
 '<h3>二维角度与腕高</h3><p>肩、肘、腕构成肘角，髋、膝、踝构成膝角。越接近 180° 越直。单投全程从下蹲起点范围首帧开始统计，到出手标记为止。低点是屈膝最深处，多投另列低点至标记的用时。躯干倾角为肩髋连线与画面竖直线的夹角。腕高指手腕高出肩的距离除以肩髋距离。</p>'+
 '<h3>出手与时序</h3><p>根据抬臂、腕高和伸肘估算出手，随挥观察至标记后 1.5 秒。约 0.23 秒处另留一个早期随挥读数。未跟踪球，不能精确判断离手或命中。时序图虚线表示标记时刻，负值表示更早。采样间隔约 '+Math.round(1000/session.hz)+' 毫秒，重复帧或模糊会降低时间精度。</p>'+
 '<h3>候选与遮挡</h3><p>出手证据有限时，用连续伸膝、举臂、伸肘和高位保持寻找候选。蓝色为球员左侧，橙色为右侧。另一侧手臂只辅助定位，不会代替投篮侧测量。候选附近的建议回看区间方便逐帧对照，不代表统计置信区间。校正时间无法恢复被遮挡的关节。</p>'+
 '<p>进度条上的蓝色短线表示疑似切镜，跨镜头不会拼接动作。机位变化和转身会影响二维角度。远景会尝试局部放大，未必能正确追踪关节。</p>'+
 '<h3>稳定性与训练建议</h3><p>极差是本组最大值减去最小值，越小代表这组动作越接近。完整度按关键点可见情况和指标缺失计算，低于 60%、存在运镜或标记冲突的投篮不计入组内统计。按当前镜头分组，核对拍摄和练习条件一致后，各指标至少 3 投才汇总。四分位距表示中间一半数据的跨度。趋势图橙点代表当前投，每项独立缩放。</p>'+
 '<p>建议优先复核明显偏离个人中位数的投篮。角度差约 8°、躯干差 6°、腕高差 0.12 倍躯干长或时间差 100 毫秒会触发提示。这些是回看用的经验值，不能直接判断动作好坏。单机位无法可靠测量关节力矩或能量传递。</p>'));
const pair=createPairView({main:()=>({session,result,selected}),openFile:upload,reselect,modal,close,jump,stop,drawPose:renderPose});
let clearPreview=()=>{};
function reselect(src,reference=false){
 const time=src.alert?.stopped?src.alert.time:TrackIdentity.history(src.raw).identityReviews.at(-1)?.to.t??src.alert?.time??0;
 upload(src.file,reference,{time,region:src.region,roi:src.roi,side:src.side,hz:src.hz,source:src});
}
function upload(file,reference=false,previous=null,group=null){
 if(scanning)return;
 clearPreview();$('file').value='';pending=file||null;
 modal(reference?'选择参考球员':'选择投篮球员','<button id="choose" class="drop">'+icon('upload')+'<b id="filename"></b><span>点击选择或将视频拖到这里</span></button>'+
 '<section id="regionBox" hidden><div class="heading"><b>① 在预览中框选球员</b><div class="row"><select aria-label="跟踪范围" id="region"><option value="custom">手动画框 ROI</option><option value="full">全画面 · 单人</option><option value="left">画面左半边</option><option value="center">画面中间一半</option><option value="right">画面右半边</option></select><button id="redraw" class="plain">重画</button></div></div>'+
 '<div class="targetPreview"><canvas id="roiCanvas" aria-label="拖动框选一位球员。也可以使用跟踪范围菜单。"></canvas></div>'+
 '<div id="targetTransport" class="row"><button id="earlierTarget" aria-label="前一帧">'+icon('leftFrame')+'</button><input id="regionSeek" aria-label="选择跟踪起始画面" type="range" min="0" value="0"><button id="laterTarget" aria-label="后一帧">'+icon('rightFrame')+'</button><small id="regionTime"></small></div>'+
 '<div class="heading targetCheck"><button id="identify">② 识别框内球员</button><span id="targetNote" role="status"></span></div></section>'+
 '<div id="targetOptions"><label>投篮手<select id="side"><option value="right">右手</option><option value="left">左手</option></select></label>'+
 '<label>采样率<select id="hz"><option value="30">30 Hz 精细</option><option value="15">15 Hz 快速</option></select></label></div>'+
 '<section id="identityReview" hidden></section>'+
 '<small id="fileHelp">选择本机视频，拖框圈住球员全身。可拖动时间条选择跟踪起点。'+(reference?'参考动作仅作个人对照。':session.video?'重新分析将替换本组标记。':'视频仅在本机处理。')+'</small>'+
 '<p id="error" class="error"></p><button class="primary full" id="start" disabled>③ 确认是这名球员，开始分析</button>');
 $('dialog').dataset.role=group?'group':reference?'ref':'own';
 $('file').multiple=!reference&&!group;
 if(previous){$('side').value=previous.side;$('hz').value=previous.hz}
 if(group){
   $('title').textContent=group.title;
   $('choose').disabled=true;$('choose').querySelector('span').textContent='当前视频';
   $('side').disabled=$('hz').disabled=true;
   $('fileHelp').textContent='每段独立跟踪。请确认骨架落在同一位球员身上，投篮手和采样率使用本组设置。';
   $('start').textContent=group.caption;
 }
 function describe(prev){
   $('filename').textContent=pending?pending.name+' · '+(pending.size/1e6).toFixed(1)+' MB':'选择一段投篮视频';
   $('error').textContent='';
   $('start').hidden=!pending;
   clearPreview=TargetPicker.mount({file:pending,reference,previous:prev,draw:renderPose,submit:group?group.submit:run});
 }
 describe(previous);
 on('choose',()=>{$('file').value='';$('file').click()});
 $('file').onchange=()=>{
   const files=Array.from($('file').files);
   if(files.length>1&&!reference&&!group){clearPreview();close();groupView.open(files);return}
   if(files[0]){clearPreview();pending=files[0];describe(null)}
 };
}
const groupView=createGroupView({upload,stop,modal,close,drawPose:renderPose});
on('groupOpen',()=>groupView.open());
on('upload',()=>upload());
window.addEventListener('dragover',e=>{e.preventDefault();document.body.classList.add('drag')});
window.addEventListener('dragleave',()=>document.body.classList.remove('drag'));
window.addEventListener('drop',e=>{
 e.preventDefault();document.body.classList.remove('drag');
 const files=Array.from(e.dataTransfer.files);
 if(!files.length||scanning)return;
 if(!$('groupWorkspace').hidden){if(!$('dialog').open)groupView.open(files);return}
 const reference=!!$('choose')&&$('dialog').open&&$('dialog').dataset.role==='ref';
 if(!reference&&files.length>1){clearPreview();if($('dialog').open)close();groupView.open(files);return}
 upload(files[0],reference)
});
async function run(file,side,hz,reference,region,roi,seed,previous,{prefix,record}){
 if(!file||scanning)return;
 const ctrl=new AbortController(),url=URL.createObjectURL(file);let done=false,video;
 scanning=true;
 modal(reference?'正在分析参考动作':'正在本机分析','<canvas id="scan"></canvas><progress id="meter" max="1" value="0"></progress><p id="job">正在读取视频…</p><button id="cancel" class="full">取消分析</button>');
 $('close').disabled=true;on('cancel',()=>{ctrl.abort();$('cancel').textContent='正在取消…'});
 try{
  video=await Pose.open(url,ctrl.signal);
  const w=video.videoWidth,h=video.videoHeight,duration=video.duration;
  $('job').textContent='正在载入本地姿态模型…';
  const preview=$('scan'),r=Math.min(1,600/Math.max(w,h));preview.width=Math.round(w*r);preview.height=Math.round(h*r);
  const c=preview.getContext('2d');let visible=0,firstSample=0;
  const raw=await Pose.scan(video,hz,ctrl.signal,(i,n,image,lm,status,box)=>{
   c.drawImage(image,0,0,preview.width,preview.height);renderPose(c,lm,preview.width,preview.height,side,null,preview.height/540);
   if(box&&roi.follow){
     c.strokeStyle='#52e9b8';c.lineWidth=1.5;
     c.strokeRect(box.x*preview.width,box.y*preview.height,box.width*preview.width,box.height*preview.height);
   }
   if(lm)visible++;
   if(!firstSample)firstSample=performance.now();
   const remain=Math.ceil((performance.now()-firstSample)*(n-i)/(Math.max(i-1,1)*1000));
   const eta=i>10&&remain>2?'　·　约剩 '+(remain>90?Math.ceil(remain/60)+' 分钟':remain+' 秒'):'';
   $('meter').value=i/n;$('job').textContent='分析进度 '+Math.round(i/n*100)+'%　·　'+i+' / '+n+' 个采样点'+eta+'　·　'+(TargetPicker.lost[status]||(lm?'正在跟踪已选球员':'没捕捉到'))
  },roi,seed,prefix);
  ctrl.signal.throwIfAborted();
  if(!raw.length)throw new Error('视频过短，未能读取画面。');
  TrackIdentity.commit(raw,hz,record);
  const next={raw,w,h,side,hz,duration,video,url,name:file.name,file,region,roi,seedTime:seed.t,alert:TargetPicker.summary(raw)};
  if(reference)pair.set(next);else assign(next);
  done=true;
  close();pending=null;window.scrollTo({top:0,behavior:'smooth'});
 }catch(e){
  if(e.name==='AbortError'){close();notify('已取消，本次分析未保存。')}
  else{
    console.warn(e);scanning=false;upload(file,reference,{...previous,region,roi,time:seed.t,side,hz});
    $('error').textContent=/[\u4e00-\u9fff]/.test(e.message)?e.message:'无法运行姿态模型。请使用支持 WebGL 2 的 Edge 或 Chrome，确认 vendor 文件夹完整。'+String(e.message).slice(0,100);
  }
 }finally{
  if(!done){if(video){video.removeAttribute('src');video.load()}URL.revokeObjectURL(url)}
  $('close').disabled=false;scanning=false
 }
}
function saveFile(data,name,mime){
 const url=URL.createObjectURL(new Blob([data],{type:mime}));const a=document.createElement('a');
 a.href=url;a.download=(session.video?'投篮分析':'模拟示例')+'-'+name;a.click();setTimeout(()=>URL.revokeObjectURL(url),30000)
}
function csv(name,rows){
 const value=x=>num(x)?Math.round(x*10000)/10000:x??'';
 saveFile('\uFEFF'+rows.map(row=>row.map(value).join(',')).join('\r\n'),name+'.csv','text/csv;charset=utf-8')
}
on('export',()=>{
 modal('导出本次分析','<p>'+(session.video?'包含当前视频的分析结果，不包含原视频。':'当前为模拟投篮示例。上传自己的视频后再导出个人结果。')+'</p>'+
 '<button class="full" id="shotsCsv">逐投对比 · CSV</button><button class="full" id="bodyCsv">左右关节坐标与可见度 · CSV</button><button class="full" id="frameCsv">逐帧关节角度 · CSV</button><button class="full" id="json">关键点、标记与建议 · JSON</button><button class="full" id="print">打印或保存为 PDF</button>');
 $('shotsCsv').disabled=!result.shots.length;
 const stageExport=i=>{
   const f=shotChartData?.lines[i]?.observation;
   return [...(f?.action.startSeconds??[null,null]),f?.action.bottom,f?.action.rise,f?.removed.join('、')];
 };
 if(singleFlow)on('shotsCsv',()=>{
   const s=shot(),a=s.action,c=a.coverage;
   csv('逐投对比',[['投次','投篮手','下蹲最早帧','下蹲最晚帧','起点最早秒','起点最晚秒','屈膝低点秒','持续伸膝秒','标记秒','标记肘角度','低点膝角度','低点髋角度','下蹲至标记最短毫秒','下蹲至标记最长毫秒','五项角度齐全帧数','窗口总帧数','膝角速度有效数','肘角速度有效数','速度可计算位置数','来源','自动参考秒','随挥观察终点秒','出手后采样位置','出手后投篮侧肘角有效数','出手后投篮侧膝角有效数','出手后投篮侧肘角速度有效数','出手后投篮侧膝角速度有效数','去重原帧号','出手后保留位置数'],
     [1,s.side,...(a.startFrames||[null,null]),...(a.startSeconds||[null,null]),a.bottom,a.rise,a.release,a.mark?.elbow,a.low?.knee,a.low?.hip,...(a.durationMs||[null,null]),c?.complete,c?.total,c?.angular.knee,c?.angular.elbow,c?.speedPositions,shotLabel(s),s.estimate,a.follow.requestedEndSeconds,a.follow.planned,a.follow.angles.elbow,a.follow.angles.knee,a.follow.angular.elbow,a.follow.angular.knee,singleFlow.flow.removed.join('、'),a.follow.retained]]);
 });
 else on('shotsCsv',()=>csv('逐投对比',[['投次','投篮手','蓄力秒','标记秒','随挥秒','出手肘角度','蓄力膝角度','蓄力髋角度','出手躯干倾角度','出手腕高比','低点至标记毫秒','伸膝峰毫秒','伸髋峰毫秒','抬臂峰毫秒','伸肘峰毫秒','关节完整度','计入组内比较','来源','定位依据','自动参考秒','缺失关节','疑似运镜','远景','下蹲最早秒','下蹲最晚秒','屈膝低点秒（双膝）','持续伸膝秒','去重原帧号'],...result.shots.map((s,i)=>[i+1,session.side,s.load,s.release,s.follow,s.elbow,s.knee,s.hip,s.lean,s.height,s.tempo,s.peaks.knee,s.peaks.hip,s.peaks.shoulder,s.peaks.elbow,s.quality,allowed&&members.includes(i)?'是':'否',shotLabel(s),s.method,s.estimate,s.missing.join('、'),s.moving?'是':'否',s.small?'是':'否',...stageExport(i)])]));
 on('bodyCsv',()=>{
   const cols=skeleton.flatMap(([label,k])=>[0,1].map(delta=>({name:(delta?'右':'左')+label,id:k+delta})));
   csv('全身关节',[['视频秒',...cols.flatMap(({name})=>[name+'横坐标像素',name+'纵坐标像素',name+'可见度',name+'状态'])],
    ...session.raw.map(({t,lm})=>[t,...cols.flatMap(({id})=>{
      const p=lm?.[id];return Motion.known(lm,id)?[p.x*session.w,p.y*session.h,p.visibility,p.recovered?'局部复核':'定位']:[null,null,p?.visibility??null,'没捕捉到']
    })])])
 });
 if(singleFlow)on('frameCsv',()=>{
   const {flow,chart}=singleFlow;
   csv('角度曲线',[['视频秒','投篮手','肘角度','肩角度','髋角度','膝角度','躯干倾角度','采样帧','范围'],
     ...chart.lines[0].points.map((p,j)=>{
       const i=flow.frames[j],a=p?.[session.side],c=flow.action.coverage;
       return [session.raw[i]?.t,session.side,a?.elbow,a?.shoulder,a?.hip,a?.knee,a?.lean,session.raw[i]?i:null,
         !session.raw[i]?'视频不足':i>flow.events.release?flow.post.gaps.find(g=>g.start<=i&&i<=g.end)?.reason||'随挥观察':!c?'起点未知':'下蹲至标记'];
     })]);
 });
 if(singleFlow){
   const rawExport=document.createElement('button');
   rawExport.className='full';rawExport.id='rawFrameCsv';
   rawExport.textContent='全片检测用角度（平滑）· CSV';
   $('frameCsv').textContent='本投曲线角度 · CSV';
   $('frameCsv').after(rawExport);
 }
 on(singleFlow?'rawFrameCsv':'frameCsv',()=>csv(singleFlow?'全片检测用角度':'角度曲线',[['视频秒','投篮手','肘角度','肩角度','髋角度','膝角度','躯干倾角度','腕高比'],...result.frames.map(f=>[f.t,session.side,f.elbow,f.shoulder,f.hip,f.knee,f.lean,f.height])]));
 on('json',()=>{const {raw,w,h,side,hz,duration}=session;
  const checked=raw.map(f=>({...f,lm:f.lm?.map((p,i)=>i<11?null:Motion.known(f.lm,i)?{...p,status:'定位'}:
    {x:null,y:null,visibility:p?.visibility??null,status:'没捕捉到'})??null}));
  const shots=result.shots.map(s=>{
    if(!s.action)return s;
    const a=s.action,c=a.coverage;
    return {...s,load:a.bottom,tempo:null,tempoRangeMs:a.durationMs,quality:c?c.complete/c.total:null,peaks:a.peaks??{},
      knee:a.low?.knee??null,hip:a.low?.hip??null,elbow:a.mark?.elbow??null,lean:a.mark?.lean??null,
      windowDefinition:'下蹲起点范围首帧至标记后 1.5 秒，含两端。load 为屈膝低点，tempoRangeMs 为下蹲至标记用时范围，quality 为五项角度同时可读比例。'};
  });
  saveFile(JSON.stringify({example:!session.video,w,h,side,hz,duration,manual,region:session.region,roi:session.roi,seedTime:session.seedTime,trackingWarning:session.alert,trackHistory:TargetPicker.audit(raw),units:'t/load/release/follow in s, tempo and relative peaks in ms, angles in degrees, height in trunk lengths, frames=shooting side, otherFrames=opposite side, lm x/y=normalized image, shotChart.steps relative to anchor on the retained grid when compacted. lines[].sourceFrames are the original 0-based samples. observation.removed lists verified holds. Seconds always use original time',raw:checked,...result,shots,
    ...(singleFlow?{frameScope:'frames 和 otherFrames 保留全片平滑检测值。单投报告使用 shotFlow.chart 的逐帧观测值，统计范围见 action.coverage。'}:{}),tips,overview,stages,selected,shotChart:shotChartData,...shotChartView.report(),alignedCurves:curveView.report(),comparison:pair.report()}),'报告.json','application/json')});
 on('print',()=>{close();setTimeout(()=>window.print(),50)})
});
assign(demo());
})();
