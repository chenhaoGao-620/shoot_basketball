// Export-only diagnostics. Read the full, aligned series rather than the
// visible panel, cursor, selected units or the optional short replay window.
(function(root){
 'use strict';
 const node=typeof module!=='undefined'&&module.exports;
 const Motion=node?require('./analysis'):root.Motion;
 const Chart=node?require('./shot-chart'):root.ShotChart;
 const finite=Number.isFinite;
 const sides=['right','left'],joints=Object.keys(Chart.names);
 const blocks=(reasons,frames)=>{
   const ranges=[];
   reasons.forEach((reason,j)=>{
     if(!reason)return;
     const end=frames[j],prev=ranges.at(-1);
     if(prev&&prev[2]===reason&&prev[1]+1===end)prev[1]=end;
     else ranges.push([end,end,reason]);
   });
   return ranges;
 };
 function missing(f,flow,i,point,side,key,s){
   if(finite(point?.[side]?.[key]))return '';
   const gap=flow?.post.gaps.find(g=>i>=g.start&&i<=g.end);
   if(gap?.reason==='相邻投篮')return 'adjacent';
   if(gap?.reason==='视频不足'||!f)return 'short';
   if(gap?.reason==='切镜或跟踪分段')return f.cut||f.track==='cut'?'cut':'boundary';
   if(['球员未确认','跟踪中断','跟踪分段'].includes(gap?.reason))return 'lost';
   const issue=Motion.measurementIssue(f);
   if(issue)return issue;
   if(f.small)return 'small';
   if(!point)return 'boundary';
   // A supported projection removed after measurement was a spike.
   return finite(Chart.measure(f,s.w,s.h,+(side==='right'))[key])?'spike':'joints';
 }
 function trial(row,line,rates,moves,chart,clip){
   const {session:s}=clip,{hz,steps}=chart,flow=row.observation;
   const zero=Math.round(row.shot.release*hz);
   const first=flow?.first??zero+steps[0],last=flow?.last??zero+steps.at(-1);
   const frames=flow?.frames??Array.from({length:last-first+1},(_,i)=>first+i);
   const offset=flow?.frames?line.sourceFrames.indexOf(first):first-zero-steps[0],length=frames.length,values={};
   const points=line.points.slice(offset,offset+length);
   for(const side of sides){
     values[side]={};
     for(const k of joints){
       const gaps=points.map((p,j)=>missing(s.raw[frames[j]],flow,frames[j],p,side,k,s));
       const speedGaps=points.map((p,j)=>{
         if(finite(rates.points[offset+j]?.[side][k]))return '';
         if(!j||j===length-1)return 'edge';
         if(gaps[j-1]||gaps[j]||gaps[j+1])return 'triple';
         if(!Chart.interval(points[j-1],p,points[j+1],hz,true))return 'clock';
         if(rates.points[offset+j]?.unsupported?.includes(side+'.'+k))return 'unstable';
         return 'jump';
       });
       values[side][k]={
         angles:gaps.filter(x=>!x).length,angular:speedGaps.filter(x=>!x).length,
         movement:k==='lean'?null:points.filter((_,j)=>finite(moves.points[offset+j]?.[side][k])).length,
         reviewed:points.flatMap((p,j)=>p?.motionChecked&&!gaps[j]?[frames[j]]:[]),
         reviewedRates:points.flatMap((p,j)=>rates.points[offset+j]?.motionChecked&&!speedGaps[j]?[frames[j]]:[]),
         gaps:blocks(gaps,frames),speedGaps:blocks(speedGaps,frames)
       };
     }
   }
   return {index:row.index,clip:clip.name||s.name||String(clip.id),local:row.localIndex,side:s.side,
     track:line.trackId,zero,first,last,onset:flow?.events.onset??null,manual:!!row.shot.manual,
     estimate:row.shot.estimate??null,release:row.shot.release,reason:row.reason|| (row.excluded?'未勾选':''),
     removed:flow?.removed??[],retained:length,bottom:flow?.events.bottom??null,rise:flow?.events.rise??null,values};
 }
 function build(data,angular,movement,clips){
   const {chart,rows,indices}=data;
   const byId=new Map(clips.map(c=>[c.id,c]));
   const trials=rows.map((r,i)=>trial(r,chart.lines[i],angular.lines[i],movement.lines[i],chart,byId.get(r.clipId)));
   const jointStats={};
   for(const side of sides){
     jointStats[side]={};
     for(const k of joints){
       const count=series=>series.filter(p=>finite(p.mean)&&finite(p.variance)).length;
       jointStats[side][k]={angles:count(data.statistics[side][k]),angular:count(angular.statistics[side][k]),
         movement:k==='lean'?null:count(movement.statistics[side][k])};
     }
   }
   return {version:1,hz:chart.hz,steps:[chart.steps[0],chart.steps.at(-1)],trials,
     group:{selected:indices,confirmed:data.confirmed,reason:data.reason,values:jointStats},
     sources:clips.map(c=>({name:c.name||c.session.name||String(c.id),shots:c.result.shots.length}))};
 }
 const api={build};
 if(node)module.exports=api;
 root.CurveQuality=api;
})(globalThis);
