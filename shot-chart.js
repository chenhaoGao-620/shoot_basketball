// Keep the analysis grid (t) separate from the decoded image clock (mediaTime).
(function(root){
 'use strict';
 const node=typeof module!=='undefined'&&module.exports;
 const Motion=node?require('./analysis'):root.Motion;
 const keys={shoulder:[23,11,13],elbow:[11,13,15],wrist:[13,15,19],lean:[11,23],hip:[11,23,25],knee:[23,25,27],ankle:[25,27,31]};
 const names={shoulder:'肩角',elbow:'肘角',wrist:'腕部投影',lean:'躯干倾角',hip:'髋角',knee:'膝角',ankle:'踝部投影'};
 const finite=Number.isFinite;
 // Demand three distinct, ordered observations on adjacent grid positions.
 // Legacy imports and the built-in fixture have no decoded clock. An explicit
 // missing media timestamp on a new recording must not turn into a time estimate.
 function interval(a,b,c,hz,perFrame=false){
   if(!a||!b||!c||![a,b,c].every(q=>finite(q.t)))return null;
   // A longer edge is allowed only on the validated, de-duplicated frame grid.
   const stride=p=>perFrame&&p.skippedBefore?1+p.skippedBefore:1;
   const ab=stride(b),bc=stride(c);
   if(Math.abs((b.t-a.t)*hz-ab)>.01||Math.abs((c.t-b.t)*hz-bc)>.01)return null;
   const decoded='mediaTime' in a||'mediaTime' in b||'mediaTime' in c;
   if(!decoded)return perFrame?2:c.t-a.t;
   const x=a.mediaTime,y=b.mediaTime,z=c.mediaTime;
   if(![x,y,z].every(finite))return null;
   // A repeated picture, skipped period or backwards timestamp cannot
   // support a measurement, even if the requested sample numbers look fine.
   if(Math.abs((y-x)*hz-ab)>.5001||Math.abs((z-y)*hz-bc)>.5001)return null;
   return perFrame?2:z-x;
 }
 // Identity and continuity are different. The same ID returning after an
 // occlusion starts a new run. Old recordings and the demo have no ID field.
 function trackRuns({raw=[],video,hz}){
   if(!raw.some(f=>f&&'trackId' in f))return null;
   const starts=new Int32Array(raw.length).fill(-1);
   for(let i=0;i<raw.length;i++){
     const f=raw[i],prev=raw[i-1];
     if(!f||typeof f.trackId!=='string'||!f.trackId.trim()||!finite(f.t)||
       !f.lm?.some(p=>finite(p?.x)&&finite(p?.y))||((video||f.track)&&f.track!=='tracked'))continue;
     const same=i>0&&starts[i-1]>=0&&prev.trackId===f.trackId&&!f.breakTrack&&!f.cut&&!f.reassociated&&!f.selectionId&&!f.identityReview&&
       Math.abs((f.t-prev.t)*hz-1)<.01;
     starts[i]=same?starts[i-1]:i;
   }
   return starts;
 }
 // Manual review can shift an alignment anchor, but must not move a shot
 // to another athlete or to the other side of a tracking interruption.
 function trackWindow({raw,hz},shot,runs,anchor=shot.release){
   if(!runs)return null;
   const mark=Math.round(shot.release*hz),start=runs[mark],id=raw[mark]?.trackId;
   const valid=start>=0&&runs[Math.round(anchor*hz)]===start&&
     (shot.trackId===undefined||shot.trackId===id);
   const from=shot.load??shot.release-.10,to=shot.follow??shot.release+.10;
   const broken=!valid||runs[Math.round(from*hz)]!==start||runs[Math.round(to*hz)]!==start;
   return {trackId:valid?id:null,trackStart:valid?start:-1,discontinuous:broken};
 }
 // Wrist and ankle are projected segment angles only. Short projected bones
 // make the direction unstable even if landmark visibility is high.
 function projected([a,b,c],w,h){
   const x=(a.x-b.x)*w,y=(a.y-b.y)*h,u=(c.x-b.x)*w,v=(c.y-b.y)*h;
   if(Math.min(Math.hypot(x,y),Math.hypot(u,v))<Math.max(4,.012*Math.min(w,h)))return null;
   return Math.atan2(Math.abs(x*v-y*u),x*u+y*v)*180/Math.PI;
 }
 // Only the right elbow channel has a different visibility floor.
 // The same landmark still needs 0.60 when defining shoulder/wrist angles.
 const minVisibility=(id,key)=>id===14&&key==='elbow' ? .50 : .60;
 function elbowEvidence(f){
   const p=f.lm?.[14];
   return !f.small&&Motion.known(f.lm,14)&&p.visibility<.60&&(p.presence??1)>=.60?
     {rightElbowCaution:true}:{};
 }
 function measure(f,w,h,offset){
   const m=Motion.frameMetrics(f,w,h,offset),values={};
   for(const [k,ids] of Object.entries(keys)){
     const ix=ids.map(i=>i+offset);
     const valid=ix.every(i=>Motion.known(f.lm,i)&&f.lm[i].visibility>=minVisibility(i,k)&&(f.lm[i].presence??1)>=.6);
     values[k]=valid?(k==='wrist'||k==='ankle'?projected(ix.map(i=>f.lm[i]),w,h):m[k]):null;
   }
   return values;
 }
 // Keep the original movement warning for tracking, scale and group
 // eligibility. Only the independently checked projected joints can pass.
 function observation(f,w,h){
   const checked=!!(f?.moving&&f.translation&&f.angleReview&&!f.pan&&!f.small&&
     !f.breakTrack&&!f.reassociated&&f.track==='tracked'&&f.trackId&&
     finite(f.mediaTime)&&Motion.measurementIssue(f)==='moving');
   if(Motion.unavailable(f)&&!checked)return null;
   const point={t:f.t,...('mediaTime'in f?{mediaTime:f.mediaTime}:{}),...elbowEvidence(f),
     right:measure(f,w,h,1),left:measure(f,w,h,0)};
   if(checked){
     point.motionChecked=true;
     point.angleReview=f.angleReview;
     let any=false;
     for(const side of ['left','right'])for(const k of Object.keys(keys)){
       const value=point[side][k],proof=f.angleReview[side]?.[k];
       if(!finite(value)||proof?.length!==3||!proof.every(finite)||Math.abs(value-proof[0])>.001)point[side][k]=null;
       else any=true;
     }
     if(!any)return null;
   }
   return point;
 }
 function rejectSpikes(points){
   for(const side of ['right','left'])for(const k of Object.keys(keys)){
     const values=points.map(p=>p?.[side][k]);
     for(let j=1;j<points.length-1;j++){
       const a=values[j-1],b=values[j],c=values[j+1];
       if([a,b,c].every(finite)&&(b>Math.max(a,c)+17||b<Math.min(a,c)-17))points[j][side][k]=null;
     }
   }
 }
 function build(result,session,anchors){
   const {raw,w,h,hz}=session,pre=Math.round(.8*hz),post=Math.round(.4*hz);
   const steps=Array.from({length:pre+post+1},(_,i)=>i-pre);
   const times=result.shots.map((s,i)=>finite(anchors?.[i])?anchors[i]:s.release);
   const runs=trackRuns(session);
   const lines=result.shots.map((s,index)=>{
     const target=times[index],zero=Math.round(target*hz);
     const identity=trackWindow(session,s,runs,target);
     const seg=s.segment||[0,raw.at(-1)?.t];
     const prev=index?(times[index-1]+target)/2:-Infinity;
     const next=index+1<times.length?(times[index+1]+target)/2:Infinity;
     const validTrack=f=>f&&(!session.video&&!f.track||f.track==='tracked');
     // A track break is a hard boundary, including when a new pose is visible beyond it.
     const continuous=i=>validTrack(raw[i-1])&&validTrack(raw[i])&&!raw[i].breakTrack&&!raw[i].cut&&
       raw[i].t-raw[i-1].t<=1.55/hz;
     let lo=zero,hi=zero;
     if(validTrack(raw[zero])){
       while(lo>zero-pre&&continuous(lo))lo--;
       while(hi<zero+post&&continuous(hi+1))hi++;
     }
     const points=steps.map(step=>{
       const i=zero+step,f=raw[i];
       if(identity&&(identity.trackStart<0||runs[i]!==identity.trackStart))return null;
       if(!validTrack(f)||i<lo||i>hi||f.small||
          f.t<seg[0]-1e-6||f.t>seg[1]+1e-6||f.t<=prev||f.t>next||Math.abs(f.t-target-step/hz)>.501/hz)return null;
       return observation(f,w,h);
     });
     rejectSpikes(points);
     const group=identity?seg[0]+'@'+identity.trackStart:seg[0];
     const timingGaps=steps.filter(step=>{
       const f=raw[zero+step];
       return f&&(f.timingIssue||'mediaTime' in f&&!finite(f.mediaTime));
     }).length;
     return {index,mark:s.release,anchor:raw[zero]?.t??null,group,...identity,timingGaps,
       check:!!(identity?.discontinuous||s.review||s.moving||s.candidate||s.small||s.nearEnd),points};
   });
   return {hz,steps,lines,side:session.side||'right',manualWindow:!!anchors};
 }
 // A clock offset is comparable only inside the same observed phase. The
 // 0.23 s follow reading remains a separate early checkpoint. Later reliable
 // observations can be compared at their own offset without filling that gap.
 function phase(row,line,step,j){
   const p=line.points[j];
   if(!p||p.motionChecked)return null;
   const {shot,values}=row,flow=line.observation;
   if(step===0)return 'mark';
   if(!flow){
     if(step<0)return finite(values.tempo)&&finite(shot.load)&&p.t>=shot.load?'rise':null;
     return finite(values.follow)&&finite(shot.follow)&&p.t<=shot.follow?'follow':null;
   }
   const {events:e,post}=flow,i=line.sourceFrames?.[j]??e.release+step;
   if(step>0)return i<=post.last?'post':null;
   if(e.onset&&finite(e.bottom)&&finite(e.rise)){
     if(i<e.onset[1])return null;
     return i<e.bottom?'dip':'rise';
   }
   // Before zero an unknown phase permits inspection only.
   return null;
 }
 function common(chart,rows,indices,j,radius=0){
   const sampleIds=indices.filter(i=>{
     for(let k=j-radius;k<=j+radius;k++)if(!phase(rows[i],chart.lines[i],chart.steps[k],k))return false;
     return true;
   });
   for(let k=j-radius;k<=j+radius;k++){
     if(new Set(sampleIds.map(i=>phase(rows[i],chart.lines[i],chart.steps[k],k))).size>1)return [];
   }
   return sampleIds;
 }
 // Identify only short sequences of image-confirmed duplicates. A decoder
 // stall, a missing observation or a new identity must retain a real gap.
 function duplicateFrames(raw,hz,first,last,observations){
   const removed=new Set();
   for(let i=first;i<=last;i++){
     if(!raw[i]?.repeat)continue;
     const start=i;
     while(i<last&&raw[i+1]?.repeat)i++;
     const prev=raw[start-1],n=i-start+1;
     // A later track can have its own holds. They are outside this shot
     // when its tail has already stopped at an interruption or next throw.
     if(observations&&(!observations[start-1]||!observations[i+1]))continue;
     let safe=start>first&&i<last&&n<=Math.max(1,Math.floor(.1*hz))&&!!prev?.trackId;
     for(let j=start-1;safe&&j<=i+1;j++){
       const f=raw[j],p=raw[j-1];
       safe=f?.track==='tracked'&&f.trackId===prev.trackId&&!!f.lm&&
         !f.moving&&!f.pan&&!f.cut&&!f.timingIssue&&finite(f.mediaTime)&&
         finite(f.t)&&Math.abs(f.t*hz-j)<.01&&
         (j===start-1||(!f.breakTrack&&!f.reassociated&&!f.identityReview&&!f.selectionId&&
           Math.abs((f.mediaTime-p.mediaTime)*hz-1)<=.5001))&&
         (j<start||j>i||f.duplicateOf===j-1);
     }
     if(safe)for(let j=start;j<=i;j++)removed.add(j);
   }
   return removed;
 }
 // Restore the original grid for comparisons in seconds, without filling holes.
 function onClock(chart){
   if(!chart.compacted)return chart;
   const {lines,hz}=chart;
   const first=chart.flow?chart.flow.first-chart.flow.events.release:
     Math.min(0,...lines.map(l=>l.observation?l.observation.first-l.observation.events.release:0));
   const steps=Array.from({length:Math.floor(hz*1.5+1e-8)-first+1},(_,i)=>i+first);
   return {...chart,steps,compacted:false,perFrame:false,lines:lines.map(l=>{
     const points=steps.map(()=>null),zero=Math.round(l.anchor*hz);
     l.sourceFrames.forEach((i,j)=>{if(finite(i))points[i-zero-first]=l.points[j]});
     return {...l,points,sourceFrames:steps.map(k=>zero+k)};
   })};
 }
 const api={build,names,trackRuns,trackWindow,interval,measure,observation,rejectSpikes,minVisibility,elbowEvidence,common,onClock,duplicateFrames};
 if(node)module.exports=api;
 root.ShotChart=api;
})(globalThis);
