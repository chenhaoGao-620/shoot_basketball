// Only combine completed observations. Never append raw frames across files:
// each clip keeps its own pixel geometry, clock, motion detector and track boundaries.
(function(root){
 'use strict';
 const node=typeof module!=='undefined'&&module.exports;
 const Stages=node?require('./stages'):root.Stages;
 const Coach=node?require('./coach'):root.Coach;
 const ShotChart=node?require('./shot-chart'):root.ShotChart;
 const finite=Number.isFinite;
 const minimum=3;

 function stats(samples,allowed,allRequired=false){
   const xs=samples.filter(finite),n=xs.length;
   if(!allowed||n<minimum||(allRequired&&n!==samples.length))return {n,mean:null,variance:null};
   const mean=xs.reduce((a,b)=>a+b,0)/n;
   return {n,mean,variance:xs.reduce((sum,x)=>sum+(x-mean)**2,0)/(n-1)};
 }

 // A point at zero is essential. A usable trajectory elsewhere, or the other
 // arm, cannot supply a missing anchor. A cut outside this shot is harmless.
 function rejection(s,e,session,line,zero){
   if(line.discontinuous)return '出手对象不明确或动作跨越跟踪断点，请重新核对球员';
   if(s.side!==session.side)return '投篮侧不一致';
   if(e.conflict)return '手动标记超出姿态回看区间，请复核';
   if(s.moving)return '疑似运镜，视角不可比';
   if(s.small)return '人物过小，关节不清';
   if(s.nearEnd)return '片尾随挥不足';
   if(s.candidate)return '候选出手，需复核';
   if(s.review||!e.eligible)return '标记需复核或关节完整度不足';
   if(!finite(line.points[zero]?.[s.side].elbow))return '标记帧没捕捉到可靠的投篮侧肘角';
   const {raw,hz,video}=session;
   const start=Math.round((s.load??s.release-.1)*hz);
   const end=Math.round((s.follow??s.release+.1)*hz);
   if(!raw[start]||!raw[end]||raw[start].t<s.segment[0]||raw[end].t>s.segment[1])
     return '动作超出连续画面范围';
   for(let i=start;i<=end;i++){
     const f=raw[i];
     if(!f||((video||f.track)&&f.track!=='tracked'))return '动作期间跟踪中断，需重新核对球员';
     if(i>start&&(f.cut||f.breakTrack||f.t-raw[i-1].t>1.55/hz))
       return '动作跨越切镜或跟踪断点';
   }
   return '';
 }

 // Respect Stages' continuity checks and further veto values whose measured
 // landmarks are hidden even if a smoothed angle exists in the single-shot report.
 function observed(e,s,line,session,zero){
   const {hz}=session;
   const v={...e.values};
   // A previously measured phase may be from the far side of a new ID
   // boundary. Only the independent raw trace remains available for review.
   if(line.discontinuous){
     for(const k of Object.keys(v))v[k]=null;
     return v;
   }
   const slot=t=>zero+Math.round(t*hz)-Math.round(s.release*hz);
   const point=t=>{
     if(!finite(t))return null;
     // The detector can find the load up to 0.9 s before the marker.
     // The visible chart starts at -0.8 s; do not erase a genuine earlier load.
     if(slot(t)<0)return ShotChart.build({shots:[s]},session,[t]).lines[0].points[zero]?.[s.side];
     return line.points[slot(t)]?.[s.side];
   };
   const mark=point(s.release),load=point(s.load);
   for(const k of ['elbow','lean'])if(!finite(mark?.[k]))v[k]=null;
   if(!finite(mark?.elbow)||!finite(mark?.lean))v.height=null;
   for(const k of ['hip','knee'])if(!finite(load?.[k]))v[k]=null;
   const start=finite(s.load)?Math.max(0,slot(s.load)):zero+1;
   const rise=line.points.slice(start,zero+1);
   // Stages has already required multiple distinct samples and bounded the
   // maximum gap. A decoder repeat is not a new sample or a missing joint.
   const lostKnee=rise.some((p,i)=>!finite(p?.[s.side].knee)&&
     !session.raw[Math.round(s.release*hz)+start-zero+i]?.repeat);
   if(!finite(v.knee)||lostKnee)
     v.tempo=v.timing=v.coordination=null;
   if(rise.some(p=>!finite(p?.[s.side].elbow)))v.timing=null;
   if(!finite(point(s.follow)?.elbow))v.follow=null;
   return v;
 }

 function summaries(fields,group,reason){
   return fields.map(({key,label,unit})=>{
     const values=group.map(r=>({index:r.index,value:r.values[key]}))
       .filter(o=>finite(o.value)||Array.isArray(o.value));
     const interval=key==='coordination';
     const calc=stats(values.map(o=>o.value),!reason&&!interval);
     const n=values.length;
     const why=reason||(!n?'没捕捉到':n<minimum?'有效投数不足 3 次':
       interval?'仅保留起势时差区间，不取中点':'');
     return {key,label,unit,...calc,n,total:group.length,values,reason:why};
   });
 }

 function consistency(chart,group,allowed){
   const series={},indices=group.map(r=>r.index);
   const ordered=[];
   for(const r of group)ordered[r.index]=r;
   const support=chart.steps.map((step,j)=>new Set(ShotChart.common(chart,ordered,indices,j)));
   for(const side of ['right','left']){
     series[side]={};
     for(const key of Object.keys(ShotChart.names)){
       series[side][key]=chart.steps.map((step,j)=>({
         step,seconds:chart.compacted?null:step/chart.hz,
         ...stats(group.map(({shot,values,index})=>{
           const p=chart.lines[index].points[j];
           if(!p)return null;
           if(!support[j].has(index))return null;
           return p[side][key];
         }),allowed,true)
       }));
     }
   }
   return series;
 }

 function assessment(group,reason,side){
   if(reason)return {state:'unknown',title:'暂时无法判断',reason,count:group.length,
     focus:'先核对画面',drill:'确认出手标记和跟踪对象。在同一位置、相同机位补拍，保留蓄力到随挥的完整画面。'};
   // Coach operates on a vetted cohort. Omit each file's local segment time
   // here only; it is not a meaningful identifier on another video's clock.
   const samples=group.map(({shot,values})=>({
     ...shot,...values,segment:undefined,peaks:finite(values.timing)?shot.peaks:{}
   }));
   const result=Coach.overview(samples,true,side);
   if(Number.isInteger(result.index)){
     result.index=group[result.index].index;
     result.reason=result.reason.replace(/第 (\d+) 投/g,(_,n)=>'第 '+(group[n-1].index+1)+' 投');
   }
   return result;
 }

 // A cross-cut trial must be complete on its own. No missing phase can be
 // supplied by a shot from another run, even when the person was confirmed.
 function crossTrial(s,v,session,line){
   if(!finite(s.load)||!finite(v.tempo)||s.release-s.load<.14||s.release-s.load>.90)
     return '没捕捉到完整的蓄力和起身';
   if(!finite(s.follow)||!finite(v.follow)||s.follow-s.release<.18||s.follow-s.release>.29)
     return '没捕捉到完整随挥';
   const {raw,hz}=session;
   for(let i=Math.round(s.load*hz);i<=Math.round(s.follow*hz);i++){
     const f=raw[i];
     if(!f||f.moving||f.pan||f.small||f.trackId!==line.trackId||f.track!=='tracked')
       return '动作期间疑似运镜或跟踪不可靠';
   }
   return '';
 }
 function build(clips,confirmed=false,excluded=[],options={}){
   confirmed=confirmed===true;
   const ignored=new Set(excluded),rows=[],lines=[];
   const inputs=clips.filter(c=>c.result&&c.session);
   const across=options.across===true;
   const views=across&&(node?require('./compare'):root.ShotCompare);
   const {hz=30,side='right'}=inputs[0]?.session||{};
   let chart=ShotChart.build({shots:[]},{hz,side});
   const zero=chart.steps.indexOf(0);
   let fields;
   for(const {id,session,result} of inputs){
     if(session.hz!==hz||session.side!==side)throw Error('请统一各段的投篮手和采样率后再合组。');
     const local=ShotChart.build(result,session);
     const links=across?(node?require('./identity'):root.TrackIdentity).connections(session,result):null;
     const linkOf=(line,s)=>line&&links?.get(line.trackStart+'@'+s.segment[0]);
     const selectedLink=across&&inputs.length===1?linkOf(local.lines[options.anchor??0],result.shots[options.anchor??0]):null;
     // A file was enrolled for its originally selected player. A second
     // selection cannot silently stand in for that player in other files.
     const compareFiles=inputs.length>1&&session.raw.some(f=>f.identityReview);
     const primary=compareFiles?(node?require('./identity'):root.TrackIdentity)
       .history(session.raw).identityGroups[0]||[]:null;
     const stage=Stages.analyze(result,{...session,sameConditions:false});
     fields=stage.metrics;
     for(const [localIndex,shot] of result.shots.entries()){
       const index=rows.length,line=local.lines[localIndex],e=stage.evidence[localIndex];
       let reason=primary&&!primary.includes(line.trackId)?'与本片原球员未关联，保留单独回看':
         rejection(shot,e,session,line,zero);
       const values=observed(e,shot,line,session,zero);
       const link=linkOf(line,shot);
       let view=null;
       if(across&&!reason){
         if(inputs.length===1&&(!link||link!==selectedLink))reason='该连续片段与所选投篮未人工关联';
         else reason=crossTrial(shot,values,session,line);
         if(!reason){
           view=views.view(session,shot);
           if(!view)reason='肩髋可见度不足，无法核对视角';
           else if(!views.compatibleViews(view,view))reason='身体朝向偏离侧面，暂不跨镜比较';
         }
       }
       const row={index,clipId:id,localIndex,shot,values,reason,eligible:!reason,excluded:ignored.has(index),
         ...(across?{link:link??null,view}: {})};
       rows.push(row);
       lines.push({...line,clipId:id,localIndex,index,group:id+':'+line.group,check:!!reason});
     }
   }
   chart.lines=lines;
   chart.isGroup=true;
   const group=rows.filter(r=>r.eligible&&!r.excluded);
   const indices=group.map(r=>r.index);
   // Never change line.group, trackStart, trackId or raw timestamps.
   // Only the population of independent trials used for statistics changes.
   const segments=new Map();
   let split=false,joined=false;
   for(const r of group){
     const id=r.clipId,start=lines[r.index].group;
     const prev=segments.get(id);
     if(prev&&prev.start!==start){
       if(across&&r.link&&r.link===prev.link)joined=true;
       else split=true;
     }
     segments.set(id,{start,link:r.link});
   }
   let mismatch='';
   if(across)for(let i=0;i<group.length&&!mismatch;i++){
     for(let j=i+1;j<group.length;j++)if(!views.compatibleViews(group[i].view,group[j].view)){
       mismatch='第 '+(group[i].index+1)+' 投与第 '+(group[j].index+1)+' 投的肩髋投影差异过大，视角或身体朝向可能不同。请排除不可比投次。';
       break;
     }
   }
   const reason=!rows.length?'没捕捉到出手标记。':
     split?'这些连续片段缺少人工同人关联或未开启跨镜对比，请分开统计。':
     across&&!confirmed?'请先核对跨镜身份、出手标记和拍摄条件。':
     across&&inputs.length===1&&!joined?'未找到至少两个已关联片段各自的完整投篮，无法跨镜统计。':
     mismatch?mismatch:
     indices.length<minimum?'可比的出手不足 3 次，暂不计算均值和方差。':
     !confirmed?'请先确认同一人、相同投法、距离、机位与播放速度，并核对出手标记。':'';
   if(!fields)fields=Stages.analyze({shots:[]},{}).metrics;
   chart.across=across;
   chart.incompatible=!!mismatch||split;
   // Eligibility and identity remain based on independent local trials.
   // Expand before computing statistics, never by extending a finished line.
   if(!options.legacy&&rows.length&&inputs.every(c=>c.session.simulation||c.session.video&&c.session.raw.some(f=>f&&'trackId' in f))){
     chart=(node?require('./shot-flow'):root.ShotFlow).align(chart,inputs,rows);
   }
   return {chart,rows,indices,confirmed,reason,across,joined:joined&&!split,
     metrics:summaries(fields,group,reason),
     statistics:consistency(chart,group,!reason),
     overview:assessment(group,reason,side),
     units:{time:'s',angles:'°',variance:'°²',varianceDenominator:'n-1'}};
 }
 function onClock(data){
   if(!data.chart.compacted)return data;
   const chart=ShotChart.onClock(data.chart);
   return {...data,chart,statistics:consistency(chart,data.indices.map(i=>data.rows[i]),!data.reason)};
 }
 const api={build,onClock};
 if(node)module.exports=api;
 root.GroupAnalysis=api;
})(globalThis);
