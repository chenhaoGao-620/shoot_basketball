// Signed angular velocities in the image plane, on each shot's own video clock.
// Input: GroupAnalysis.build(...). No interpolation, resampling or smoothing.
(function(root){
 'use strict';
 const node=typeof module!=='undefined'&&module.exports;
 const {names,interval,common:shared}=node?require('./shot-chart'):root.ShotChart;
 const keys=Object.keys(names);
 const sides=['right','left'];
 const finite=Number.isFinite;
 const usable=p=>p&&finite(p.t)&&!p.repeat&&!p.moving&&!p.small&&!p.cut&&!p.breakTrack&&
   (!p.track||p.track==='tracked');

 function derivative(a,b,c,dt,limit){
   if(![a,b,c].every(v=>finite(v)&&v>=0&&v<=180))return null;
   // Reject an isolated spike or a discontinuity in either half of the stencil.
   // These bounds screen tracking jumps; they are not coaching targets.
   if(b>Math.max(a,c)+17||b<Math.min(a,c)-17||
      Math.abs(b-a)>limit||Math.abs(c-b)>limit)return null;
   return (c-a)/dt;
 }

 function differentiate(line,hz,steps,perFrame){
   const limit=Math.min(80,45*30/hz);
   const points=line.points.map((b,i,src)=>{
     const a=src[i-1],c=src[i+1];
     if(steps[i]-steps[i-1]!==1||steps[i+1]-steps[i]!==1||
        !usable(a)||!usable(b)||!usable(c))return null;
     const dt=interval(a,b,c,hz,perFrame);
     if(!dt)return null;
     const out={t:b.t,...('mediaTime' in b?{mediaTime:b.mediaTime}:{})};
     if(a.motionChecked||b.motionChecked||c.motionChecked)out.motionChecked=true;
     for(const side of sides){
       const values=out[side]={};
       for(const k of keys){
         const v=values[k]=derivative(a[side]?.[k],b[side]?.[k],c[side]?.[k],dt,limit);
         if(!finite(v)||!out.motionChecked)continue;
         // The two same-frame checks can veto a derivative, never supply it.
         // Check both endpoints and the spike rule at the centre.
         const choices=p=>[p[side][k],...(p.angleReview?.[side]?.[k]?.slice(1)??[])];
         const bad=choices(a).some(x=>choices(b).some(y=>choices(c).some(z=>{
           const q=derivative(x,y,z,dt,limit);
           return !finite(q)||Math.sign(q)!==Math.sign(v);
         })));
         if(bad){
           values[k]=null;
           (out.unsupported??=[]).push(side+'.'+k);
         }
       }
     }
     if(finite(out.right.elbow)&&[a,b,c].some(q=>q.rightElbowCaution))out.rightElbowCaution=true;
     return out;
   });
   return {...line,points};
 }

 function statistics(samples,seconds,count,allowed){
   const n=samples.length;
   const out={seconds,n,mean:null,variance:null,range:null,deviations:{},minIndex:null,maxIndex:null};
   if(!allowed||n<3||n!==count)return out;
   const mean=out.mean=samples.reduce((sum,p)=>sum+p.value,0)/n;
   let min=samples[0],max=samples[0],squares=0;
   for(const p of samples){
     const d=out.deviations[p.index]=p.value-mean;
     squares+=d*d;
     if(p.value<min.value)min=p;
     if(p.value>max.value)max=p;
   }
   out.variance=squares/(n-1);
   out.range=max.value-min.value;
   out.minIndex=min.index;out.maxIndex=max.index;
   return out;
 }

 function summarize(series){
   const valid=series.filter(p=>finite(p.variance));
   const peak=valid.reduce((best,p)=>!best||p.range>best.range?p:best,null);
   return {valid:valid.length,total:series.length,
     averageVariance:valid.length?valid.reduce((sum,p)=>sum+p.variance,0)/valid.length:null,
     peakRange:peak?.range??null,peakSeconds:peak?.seconds??null,peakStep:peak?.step??null,
     peakMinIndex:peak?.minIndex??null,peakMaxIndex:peak?.maxIndex??null};
 }

 function build(data,perFrame=false){
   const {rows,indices}=data;
   const chart=perFrame?data.chart:(node?require('./shot-chart'):root.ShotChart).onClock(data.chart);
   const {hz,steps}=chart;
   const lines=chart.lines.map(l=>differentiate(l,hz,steps,perFrame));
   const selectedCount=indices.length;
   const allowed=data.confirmed===true&&!data.reason&&selectedCount>=3;
   const stats={},summary={};
   const common=steps.map((_,j)=>shared(chart,rows,indices,j,1).filter(i=>lines[i].points[j]));
   for(const side of sides){
     stats[side]={};summary[side]={};
     for(const key of keys){
       const series=stats[side][key]=steps.map((step,j)=>{
         const samples=[];
         for(const index of common[j]){
           const value=lines[index].points[j][side][key];
           if(finite(value))samples.push({index,value});
         }
         return {step,...statistics(samples,chart.compacted?null:step/hz,selectedCount,allowed)};
       });
       summary[side][key]=summarize(series);
     }
   }
   const unit=perFrame?'°/帧':'°/s';
   return {...chart,velocity:true,perFrame,lines,statistics:stats,summary,selectedCount,allowed,
     indices:[...indices],reason:data.reason,
     units:{time:'s',value:unit,mean:unit,range:unit,deviations:unit,variance:'('+unit+')²',
       varianceDenominator:'n-1'}};
 }
 const api={build};
 if(node)module.exports=api;
 root.Velocity=api;
})(globalThis);
