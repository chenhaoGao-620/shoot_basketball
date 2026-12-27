// Per-trial observation from the estimated squat to 1.5 seconds after
// the active mark. Keep the original segments, tracking history and clock.
(function(root){
 'use strict';
 const node=typeof module!=='undefined'&&module.exports;
 const Chart=node?require('./shot-chart'):root.ShotChart;
 const Motion=node?require('./analysis'):root.Motion;
 const finite=Number.isFinite;
 const both=['left','right'];
 function observe(f,w,h){
   if(f?.track!=='tracked')return null;
   const p=Chart.observation(f,w,h);
   if(!p||p.motionChecked)return p;
   const lm=f.lm;
   const distance=(i,j)=>Math.hypot((lm[i].x-lm[j].x)*w,(lm[i].y-lm[j].y)*h);
   if(f.small)p.lowerOnly={};
   for(const [k,side] of both.entries()){
     const q=p[side];
     if(!f.small)continue;
     // A view too small for hand/foot details can still resolve the long
     // segments. Require all four joints on this side and actual pixel spans.
     const leg=p.lowerOnly[side]=finite(q.knee)&&finite(q.hip)&&
       [11,23,25,27].every(id=>lm[id+k].visibility>=.70&&(lm[id+k].presence??1)>=.70)&&
       distance(11+k,23+k)>=48&&distance(23+k,25+k)>=24&&distance(25+k,27+k)>=24;
     for(const key of Object.keys(q))if(!leg||!['knee','hip'].includes(key))q[key]=null;
   }
   if(p.lowerOnly&&!p.lowerOnly.left&&!p.lowerOnly.right)return null;
   if(both.every(side=>finite(p[side].hip)&&finite(p[side].knee))){
     p.pelvisY=(lm[23].y+lm[24].y)*h/2;
     p.trunk=(distance(11,23)+distance(12,24))/2;
   }
   return p;
 }
 // The pre-gap observations can be displayed separately only after the
 // tracker explicitly re-associated the same ID. No lost frame is restored.
 function bounds(s,shot,zero,segments,first){
   const {raw,hz}=s,id=shot.trackId||raw[zero]?.trackId;
   // An anchor identifies a time and a run. Only observe() decides whether
   // that particular image can supply a joint measurement.
   const anchor=raw[zero];
   if(typeof id!=='string'||!id.trim()||anchor?.trackId!==id||anchor.track!=='tracked'||!shot.segment||
      anchor.t<shot.segment[0]-1e-6||anchor.t>shot.segment[1]+1e-6)return null;
   const same=f=>f?.track==='tracked'&&f.trackId===id&&!!f.lm;
   let lo=zero,gap=null;
   while(lo>first){
     const f=raw[lo],prev=raw[lo-1];
     if(f.cut||f.selectionId||f.identityReview)break;
     if(f.reassociated){
       if(gap)break;
       let j=lo-1;
       while(j>=first&&raw[j].track==='occluded'&&!raw[j].lm&&!raw[j].cut&&
          !raw[j].moving&&!raw[j].pan&&!raw[j].timingIssue&&!raw[j].selectionId&&!raw[j].identityReview)j--;
       if(j<first||!same(raw[j])||j===lo-1||lo-j-1>Math.ceil(.15*hz)||
          f.t-raw[j].t>.21||Math.abs(f.t-shot.segment[0])>1e-5)break;
       const previous=segments?.find(segment=>Math.abs(segment.end-raw[j].t)<1e-5);
       if(!previous||f.moving||f.pan||raw[j].moving||raw[j].pan)break;
       first=Math.max(first,Math.round(previous.start*hz));
       gap=[j+1,lo-1];lo=j;continue;
     }
     if(!same(prev)||f.breakTrack||(!gap&&prev.t<shot.segment[0]-1e-6)||
        Math.abs(hz*(f.t-prev.t)-1)>.01)break;
     lo--;
   }
   return {lo,gap,id};
 }
 // Work on a separate list of source indices. Remove only brief, image-
 // verified holds between two trustworthy samples of the same continuous
 // track. Long freezes, identical decoder timestamps and missing poses
 // remain explicit holes. Never move a release or cross a trial boundary.
 function retained(raw,points,first,last,hz){
   const removed=Chart.duplicateFrames(raw,hz,first,last,points),indices=[];
   for(let i=first;i<=last;i++){
     if(removed.has(i))continue;
     const n=i-indices.at(-1)-1;
     if(n>0&&points[i])points[i].skippedBefore=n;
     indices.push(i);
   }
   return indices;
 }
 function phases(points,lo,zero,hz,gap,source){
   const knee=i=>{
     const p=points[i];
     return p&&finite(p.pelvisY)&&both.every(k=>finite(p[k].knee)&&finite(p[k].hip))?
       (p.left.knee+p.right.knee)/2:null;
   };
   const span=(a,b)=>{
     if(a<lo||b>zero)return false;
     for(let i=a;i<=b;i++){
       if(!finite(knee(i)))return false;
       if(i>=a+2&&!Chart.interval(points[i-2],points[i-1],points[i],hz,true))return false;
     }
     return true;
   };
   // Locate the supported knee minimum separately from the beginning of
   // descent. Require a visible reversal of both knees and of hip height.
   const n=Math.max(2,Math.round(.1*hz));
   let bottom=null,rise=null,onset=null;
   for(let i=lo+n;i<=zero-n;i++){
     if(source[zero]-source[i]>Math.round(1.3*hz))continue;
     if(!span(i-n,i+n)||knee(i)>knee(i-1)||knee(i)>knee(i+1)||
        knee(i-n)-knee(i)<3||knee(i+n)-knee(i)<3)continue;
     if(bottom!==null&&knee(bottom)<=knee(i))continue;
     for(let j=i+n;j<=zero&&source[j]-source[i]<=Math.round(.7*hz);j++){
       if(!span(i,j))break;
       if(points[i].pelvisY-points[j].pelvisY>=.10*points[i].trunk&&
           both.every(k=>points[j][k].knee-points[i][k].knee>=12)){
         bottom=i;break;
       }
     }
   }
   if(bottom!==null){
     for(let i=bottom+1;i<=zero-n;i++){
       if(!span(bottom,i+n))break;
       if(knee(i)-knee(bottom)>=4&&knee(i+n)-knee(i)>=6&&
          points[bottom].pelvisY-points[i+n].pelvisY>.08*points[i].trunk){rise=i;break}
     }
     // A quiet baseline followed by sustained flexion AND downward travel.
     // Compare only contiguous observations within each independent run.
     for(let i=lo+n;i+n<=bottom;i++){
       if(!span(i-n,i+n))continue;
       const base=Array.from({length:n},(_,j)=>i-n+j);
       const avg=fn=>base.reduce((sum,j)=>sum+fn(j),0)/n;
       const range=fn=>Math.max(...base.map(fn))-Math.min(...base.map(fn));
       const y=j=>points[j].pelvisY;
       if(range(knee)>5||range(y)>.05*points[i].trunk||avg(knee)-knee(i)<3||
          avg(knee)-knee(bottom)<18||avg(knee)-knee(i+n)<11||
          y(i+n)-avg(y)<.05*points[i].trunk||
          !both.every(side=>avg(j=>points[j][side].knee)-points[i+n][side].knee>=8))continue;
       let ok=true;
       for(let j=i;j<=bottom;j++){
         if(gap&&j>=gap[0]&&j<=gap[1])continue;
         if(!finite(knee(j))||j>i&&(!gap||j!==gap[1]+1)&&knee(j)>knee(j-1)+4){ok=false;break}
       }
       if(ok&&gap&&i<gap[0]&&bottom>gap[1]&&(knee(gap[1]+1)>knee(gap[0]-1)+4||
          y(gap[1]+1)<y(gap[0]-1)-.05*points[i].trunk))ok=false;
       if(ok)onset=[i-Math.max(1,Math.round(.06*hz)),i];
     }
   }
   return {onset:onset?.map(j=>source[j])??null,bottom:source[bottom]??null,
     rise:source[rise]??null,takeoff:null,release:source[zero]};
 }
 // Use the inclusive interval from the first plausible descent to the mark.
 function actionWindow(flow,chart,angular,movement){
   const {events:e,first,gap}=flow,{hz,side}=chart;
   const time=i=>finite(i)?i/hz:null;
   const indices=flow.frames,slot=new Map(indices.map((i,j)=>[i,j]));
   const get=(series,i)=>series.lines[0].points[slot.get(i)]?.[side];
   const core=['shoulder','elbow','lean','hip','knee'];
   const a={side,hz,startFrames:e.onset,startSeconds:e.onset?.map(time)??null,
     bottom:time(e.bottom),rise:time(e.rise),release:time(e.release),
     low:finite(e.bottom)?get(chart,e.bottom)??null:null,mark:get(chart,e.release)??null,
     durationFrames:null,durationMs:null,coverage:null};
   const postFrames=indices.slice(slot.get(e.release)+1);
   const after=(series,key)=>postFrames.filter(i=>finite(get(series,i)?.[key])).length;
   const follow=a.follow={...flow.post,hz,speedPositions:Math.max(0,postFrames.length-1),
     angles:{},angular:{},movement:{}};
   for(const k of Object.keys(Chart.names)){
     follow.angles[k]=after(chart,k);follow.angular[k]=after(angular,k);
   }
   for(const k of Object.keys(movement.names))follow.movement[k]=after(movement,k);
   follow.samples=[.5,1,1.5].map(seconds=>{
     const i=e.release+Math.floor(seconds*hz+1e-8);
     const q=get(chart,i);
     return {frame:i,offsetSeconds:(i-e.release)/hz,elbow:q?.elbow??null,knee:q?.knee??null};
   });
   if(!e.onset)return a;
   const [start,latest]=e.onset,end=e.release;
   const broken=!!(gap&&gap[0]<=end&&gap[1]>=start)||
     chart.lines[0].points.slice(0,slot.get(end)+1).some((p,j,pts)=>!p||p.motionChecked||j>=2&&!Chart.interval(pts[j-2],pts[j-1],p,hz,true));
   if(!broken&&finite(e.bottom)&&finite(e.rise)&&e.bottom>latest&&e.rise<=end){
     a.durationFrames=[end-latest,end-start];
     a.retainedIntervals=[slot.get(end)-slot.get(latest),slot.get(end)];
     a.durationMs=a.durationFrames.map(n=>Math.round(n*1000/hz));
   }
   const total=indices.length;
   const counts=(series,keys,frames)=>Object.fromEntries(keys.map(key=>[
     key,frames.filter(i=>finite(get(series,i)?.[key])).length]));
   const interior=indices.slice(1,-1);
   a.coverage={start,end:flow.last,release:end,total,core,broken:broken||!!flow.post.gaps.length,preBroken:broken,
     complete:indices.filter(i=>core.every(k=>finite(get(chart,i)?.[k]))).length,
     angles:counts(chart,Object.keys(Chart.names),indices),speedPositions:interior.length,
     angular:counts(angular,Object.keys(Chart.names),interior),
     movement:counts(movement,Object.keys(movement.names),interior)};
   a.windowDurationMs=[flow.last-latest,flow.last-start].map(n=>Math.round(n*1000/hz));
   a.knee=[start,e.bottom,end].map(i=>finite(i)?get(chart,i)?.knee??null:null);
   // Observed maxima only. A peak at the edge of a gap is not a
   // supported local maximum and must not be used to order the joints.
   a.peaks={};
   for(const k of ['knee','hip','shoulder','elbow']){
     const rate=i=>get(angular,i)?.[k];
     const peak=interior.filter(i=>i<end&&finite(rate(i))).sort((i,j)=>rate(j)-rate(i))[0];
     a.peaks[k]=!broken&&finite(peak)&&rate(peak)>0&&finite(rate(indices[slot.get(peak)-1]))&&finite(rate(indices[slot.get(peak)+1]))?
       Math.round((peak-end)*1000/hz):null;
   }
   return a;
 }
 // The start is estimated independently of the tail. No post-release
 // observation is allowed to create or erase a squat, low point or rise.
 const tailSteps=hz=>Math.floor(1.5*hz+1e-8);
 function descent(clip,index){
   const {session:s,result}=clip,{raw,w,h,hz}=s,shot=result.shots[index];
   const zero=Math.round(shot.release*hz);
   const prev=result.shots[index-1];
   const earliest=prev?Math.min(zero,Math.round((prev.release+.24)*hz)):0;
   const limit=bounds(s,shot,zero,result.segments,earliest);
   if(!limit)return null;
   const lo=limit.lo;
   const points=[];
   for(let i=lo;i<=zero;i++)points[i]=observe(raw[i],w,h);
   const source=retained(raw,points,lo,zero,hz),visible=source.map(i=>points[i]);
   Chart.rejectSpikes(visible);
   const gap=limit.gap&&limit.gap[1]>=lo?limit.gap:null;
   // Keep the phase detector local. When onset is unknown, allow inspection
   // of earlier observations without presenting the first one as an onset.
   const start=source.findIndex(i=>i>=zero-Math.round(hz*2.4));
   const events=phases(visible,start,source.length-1,hz,gap?.map(i=>source.indexOf(i)),source);
   const first=events.onset?.[0]??Math.min(zero,Math.max(lo,prev?Math.floor((zero+Math.round(prev.release*hz))/2)+1:0));
   return {first,zero,events,gap,id:limit.id,points,pre:source.filter(i=>i>=first)};
 }
 // Identity may resume after explicit short-gap re-association. Require
 // an actual hole and leave it empty, including the neighbouring rates.
 function tail(clip,index,trace,next){
   const {session:s,result}=clip,{raw,w,h,hz}=s,{zero,points,id}=trace;
   const last=zero+tailSteps(hz),shot=result.shots[index],other=result.shots[index+1];
   const boundary=other?(next?.events.onset?.[0]??Math.min(
     Math.floor((zero+Math.round(other.release*hz))/2)+1,
     finite(other.load)?Math.round(other.load*hz):Infinity)):Infinity;
   const gaps=[],resumed=[];
   let stop='',lost=0,observed=0,lastObserved=null;
   for(let i=zero+1;i<=last;i++){
     const f=raw[i],prev=raw[i-1];
     let reason='';
     if(!f||finite(s.duration)&&f.t>s.duration+1e-6)reason='视频不足';
     else if(i>=boundary)reason='相邻投篮';
     else if(stop)reason=stop;
     else if(f.cut||f.selectionId||f.identityReview||f.trackId&&f.trackId!==id||
       Math.abs((f.t-prev.t)*hz-1)>.01)reason=stop='切镜或跟踪分段';
     else if(f.track==='occluded'&&!f.lm&&!f.moving&&!f.pan&&!f.timingIssue){
       lost++;
       reason='球员未确认';
       if(lost>Math.ceil(.15*hz))stop='跟踪中断';
     }else if(f.track!=='tracked'||f.trackId!==id||!f.lm)reason=stop='跟踪中断';
     else if(lost||f.reassociated||f.breakTrack){
       if(lost&&f.reassociated&&!f.moving&&!f.pan&&!f.timingIssue&&!f.repeat&&
          raw[i-lost-1]?.trackId===id&&f.t-raw[i-lost-1].t<=.21){
         resumed.push(i);lost=0;
       }else reason=stop='跟踪分段';
     }else if(!resumed.length&&f.t>shot.segment[1]+1e-6)reason=stop='跟踪分段';
     points[i]=reason?null:observe(f,w,h);
     if(points[i]){observed++;lastObserved=i;continue}
     reason||=({repeat:'重复画面',moving:'疑似运镜',clock:'时间未核实'})[Motion.measurementIssue(f)]||'姿态没捕捉到';
     const prevGap=gaps.at(-1);
     if(prevGap?.reason===reason&&prevGap.end===i-1)prevGap.end=i;
     else gaps.push({start:i,end:i,reason});
   }
   return {requestedEndSeconds:shot.release+1.5,seconds:1.5,first:zero+1,last,
     planned:last-zero,observed,lastObserved,gaps,resumed};
 }
 function traces(clip){
   const {session:s,result}=clip;
   if(!result?.shots.length)return [];
   if(s.simulation){
     const raw=s.raw.map(f=>({...f,track:'tracked',trackId:'示例'}));
     return traces({...clip,session:{...s,raw,simulation:false,video:true}});
   }
   if(!s.video)return [];
   const arr=result.shots.map((_,i)=>descent(clip,i));
   return arr.map((trace,i)=>{
     if(!trace)return null;
     const {first,zero,id,events,points}=trace;
     const gap=trace.gap&&trace.gap[1]>=first?trace.gap:null;
     const post=tail(clip,i,trace,arr[i+1]),last=post.last;
     const shot=result.shots[i],{raw,hz,side}=s;
     const after=retained(raw,points,zero,last,hz).slice(1);
     const frames=trace.pre.concat(after),kept=new Set(frames),removed=[];
     for(let i=first;i<=last;i++)if(!kept.has(i))removed.push(i);
     // Only filtered duplicates disappear. Preserve all unrelated missing
     // positions and keep the +1.5 s limit on the original clock.
     post.retained=after.length;
     post.gaps=post.gaps.filter(g=>kept.has(g.start));
     const values=frames.map(i=>points[i]),origin=trace.pre.length-1;
     Chart.rejectSpikes(values.slice(Math.max(0,origin-1)));
     const steps=frames.map((_,j)=>j-origin);
     const flow={events,first,last,frames,removed,post,gap,partial:!!gap||!events.onset||!events.rise||!!post.gaps.length,
       manual:!!shot.manual,lowerOnly:frames.filter(i=>points[i]?.lowerOnly)};
     const line={index:0,localIndex:i,clipId:clip.id,anchor:raw[zero].t,mark:shot.release,
       trackId:id,check:!!(flow.partial||shot.review||shot.moving),
       points:values,sourceFrames:frames,timingGaps:frames.filter(i=>raw[i]?.timingIssue).length};
     const chart={steps,hz,side,lines:[line],flow,extended:true,perFrame:true,compacted:removed.length>0};
     const analysis={chart,confirmed:false,indices:[],rows:[{shot,clipId:clip.id}],reason:'单投全程只显示观察值，不参与组内统计。'};
     const angular=(node?require('./velocity'):root.Velocity).build(analysis,true);
     const movement=(node?require('./linear'):root.Linear).build(analysis,[clip],null,true);
     flow.action=actionWindow(flow,chart,angular,movement);
     if(flow.action.coverage?.broken)flow.partial=line.check=true;
     return {flow,chart,angular,movement};
   });
 }
 function build(clip){
   return clip.result?.shots.length===1?traces(clip)[0]??null:null;
 }
 // Pad to a common grid only after each trial has been measured on its
 // own clock. Samples before another trial's onset cannot be reused.
 function align(chart,clips,rows){
   const {hz}=chart;
   const sources=new Map(clips.map(c=>[c.id,c.singleFlow?[c.singleFlow]:traces(c)]));
   const trials=rows.map(r=>sources.get(r.clipId)?.[r.localIndex]);
   const first=trials.reduce((start,trial)=>Math.min(start,trial?.chart.steps[0]??0),0);
   const last=trials.reduce((end,t)=>Math.max(end,t?.chart.steps.at(-1)??0),0)||tailSteps(hz);
   const steps=Array.from({length:last-first+1},(_,j)=>first+j);
   const lines=chart.lines.map((old,i)=>{
     const trial=trials[i],src=trial?.chart.lines[0];
     const alignField=key=>steps.map(step=>src?.[key][step-trial.chart.steps[0]]??null);
     const points=alignField('points'),sourceFrames=alignField('sourceFrames');
     const flow=trial?.flow??null;
     rows[i].observation=flow;
     if(flow&&!old.discontinuous){
       const v=rows[i].values,mark=flow.action.mark;
       for(const k of ['elbow','lean'])if(finite(v[k]))v[k]=mark?.[k]??null;
     }
     return {...old,points,sourceFrames,observation:flow,check:old.check||!src||src.check,
       timingGaps:src?.timingGaps??old.timingGaps};
   });
   return {...chart,steps,lines,extended:true,compacted:trials.some(t=>t?.chart.compacted)};
 }
 const api={build,traces,align};
 if(node)module.exports=api;
 root.ShotFlow=api;
})(globalThis);
