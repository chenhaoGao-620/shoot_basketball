// One real observation per trial per normalized phase position. The clock is
// rescaled, not the angles. No interpolation / imputation / time warping.
(function(root){
 'use strict';
 const node=typeof module!=='undefined'&&module.exports;
 const Motion=node?require('./analysis'):root.Motion;
 const finite=Number.isFinite;
 const ids={elbow:[11,13,15],shoulder:[23,11,13],hip:[11,23,25],knee:[23,25,27]};
 const reliable=(frame,keys,offset)=>frame&&!frame.repeat&&!frame.small&&!frame.moving&&
   (!frame.track||frame.track==='tracked')&&keys.every(k=>{
     const i=k+offset,p=frame.lm?.[i];return Motion.known(frame.lm,i)&&p.visibility>=.60&&(p.presence??1)>=.60;
   });
 const average=xs=>xs.reduce((sum,x)=>sum+x,0)/xs.length;
 function statistics(xs,total){
   const values=xs.filter(finite),n=values.length;
   if(n<3||n!==total)return {n,mean:null,variance:null};
   const mean=average(values);
   return {n,mean,variance:values.reduce((sum,v)=>sum+(v-mean)**2,0)/(n-1)};
 }
 function trial(result,session,index,phase,segment){
   const s=result.shots[index],{raw,hz,side}=session;
   if(!s||!segment||s.side!==side||s.segment[0]!==segment[0]||s.segment[1]!==segment[1]||
     s.review||s.candidate||s.nearEnd||s.moving||s.small||!(s.quality>=.6)||
     (s.manual&&s.window&&(s.release<s.window[0]||s.release>s.window[1])))return null;
   const from=phase==='rise'?s.load:s.release,to=phase==='rise'?s.release:s.follow;
   if(!finite(from)||!finite(to)||from<segment[0]||to>segment[1]||to-from<.14)return null;
   if(phase==='finish'&&(to-from<.18||to-from>.29))return null;
   const start=Math.round(from*hz),end=Math.round(to*hz);
   if(end-start<3||!raw[start]||!raw[end])return null;
   const offset=+(side==='right');
   for(let i=start;i<=end;i++){
     const frame=raw[i];
     if(!frame||frame.moving||frame.small||frame.track&&frame.track!=='tracked'||
        session.video&&frame.track!=='tracked'||(i>start&&(frame.cut||frame.breakTrack||frame.t-raw[i-1].t>.105)))return null;
   }
   // Both ends of the comparison must be supported, independently of the
   // joint being plotted. The post-marker sample is only a follow-up proxy.
   if(!reliable(raw[start],phase==='rise'?ids.knee:ids.elbow,offset)||
      !reliable(raw[end],ids.elbow,offset))return null;
   return {index,start,end};
 }
 function analyze(result,session,selected=0,phase='rise',side=session.side,exclude=[]){
   const segment=result.shots[selected]?.segment;
   const base={phase,side,confirmed:session.sameConditions===true,segment,indices:[],eligible:[],unavailable:[],series:{},peak:null,
     units:{time:'s',progress:'fraction',value:'°',mean:'°',variance:'°²',averageVariance:'°²'},varianceDenominator:'n-1'};
   if(!base.confirmed)return {...base,reason:'请先确认同一人和相同拍摄、练习条件。'};
   // Resolve at call time: the offline page loads curves.js before shot-chart.js.
   const chart=node?require('./shot-chart'):root.ShotChart;
   const runs=chart?.trackRuns(session);
   if(!chart&&session.raw.some(f=>f&&'trackId' in f))
     return {...base,reason:'无法核对跟踪对象，暂不比较。'};
   const current=segment?chart?.trackWindow(session,result.shots[selected],runs):null;
   const eligible=result.shots.map((s,i)=>{
     const id=chart?.trackWindow(session,s,runs);
     if(id&&(id.discontinuous||id.trackStart!==current?.trackStart))return null;
     return trial(result,session,i,phase,segment);
   }).filter(Boolean);
   base.eligible=eligible.map(r=>r.index);
   base.unavailable=result.shots.flatMap((s,i)=>s.segment[0]===segment?.[0]&&!base.eligible.includes(i)?[i]:[]);
   const trials=eligible.filter(t=>!exclude.includes(t.index));
   base.indices=trials.map(t=>t.index);
   if(trials.length<3)return {...base,reason:'可对齐的投篮不足 3 次，均值和方差不计算。'};
   const steps=Math.min(24,...trials.map(t=>t.end-t.start));
   const {raw,w,h}=session,offset=+(side==='right');
   const sequences=trials.map(({start,end,index})=>{
     const points=[];
     for(let i=start;i<=end;i++){
       const f=raw[i],angles=Motion.frameMetrics(f,w,h,offset);
       const values={};
       for(const [key,keys] of Object.entries(ids)){
         values[key]=reliable(f,keys,offset)&&finite(angles[key])?angles[key]:null;
       }
       points.push({t:f.t,values});
     }
     // A single-frame spike is excluded instead of replacing it by a guessed angle.
     for(const key of Object.keys(ids)){
       const original=points.map(p=>p.values[key]);
       for(let i=1;i<points.length-1;i++){
         const a=original[i-1],b=original[i],c=original[i+1];
         if([a,b,c].every(finite)&&(b>Math.max(a,c)+17||b<Math.min(a,c)-17))points[i].values[key]=null;
       }
     }
     const samples=Array.from({length:steps+1},(_,i)=>Math.round(i*(end-start)/steps));
     return {index,points,samples};
   });
   for(const key of Object.keys(ids)){
     const lines=sequences.map(({index,points,samples})=>{
       const observations=samples.map((k,i)=>{
         const from=i?samples[i-1]+1:0;
         const gap=points.slice(from,k+1).some(p=>p.values[key]===null);
         return {time:points[k].t,value:gap?null:points[k].values[key]};
       });
       return {index,observations};
     });
     const nodes=Array.from({length:steps+1},(_,i)=>({
       progress:i/steps,...statistics(lines.map(l=>l.observations[i].value),trials.length)
     }));
     const ranges=[];
     for(let i=0;i<nodes.length;i++){
       if(nodes[i].mean!==null)continue;
       let end=i;while(end<steps&&nodes[end+1].mean===null)end++;
       ranges.push([nodes[i].progress,nodes[end].progress]);i=end;
     }
     base.series[key]={lines,nodes,ranges,averageVariance:null};
   }
   const common=Array.from({length:steps+1},(_,i)=>i).filter(i=>Object.values(base.series).every(s=>s.nodes[i].mean!==null));
   base.commonNodes=common.length;base.totalNodes=steps+1;
   // Cross-joint ordering only uses the very same people, shots and phase
   // positions. Require enough overlap to avoid ranking isolated fragments.
   if(common.length>=Math.max(3,Math.ceil(.6*(steps+1)))){
     for(const s of Object.values(base.series))s.averageVariance=average(common.map(i=>s.nodes[i].variance));
     const order=Object.keys(ids).sort((a,b)=>base.series[b].averageVariance-base.series[a].averageVariance);
     if(base.series[order[0]].averageVariance-base.series[order[1]].averageVariance>.1)base.peak=order[0];
   }
   return base;
 }
 root.Curves={analyze,statistics};
 if(node)module.exports=root.Curves;
})(globalThis);
