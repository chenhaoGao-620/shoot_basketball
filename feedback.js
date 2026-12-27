// One group definition for the verdict, advice, plots and exports.
(function(root){
 'use strict';
 const node=typeof module!=='undefined'&&module.exports;
 const Stages=node?require('./stages'):root.Stages,Coach=node?require('./coach'):root.Coach;
 function build(result,session,selected=0,hasPose=true){
   const stages=Stages.analyze(result,session,selected);
   const focus=result.shots[selected],pos=focus?.segment[0];
   const indices=[],rows=[],members=[];
   for(const e of stages.evidence){
     if(e.segment[0]!==pos||e.side!==focus.side)continue;
     indices.push(e.index);
     const s=result.shots[e.index];
     rows.push({...s,...e.values,review:s.review||e.conflict,
       peaks:e.values.timing==null?{}:s.peaks});
     if(e.eligible)members.push(e.index);
   }
   const localIndex=indices.indexOf(selected);
   const active=rows[localIndex];
   const mapNumber=text=>text.replace(/第 (\d+) 投/g,(_,n)=>'第 '+(indices[n-1]+1)+' 投');
   const allowed=stages.confirmed&&members.length>=3;
   const usableRows=rows.filter((s,i)=>members.includes(indices[i]));
   const tips=allowed&&!active.review?
     Coach.review(usableRows).map(t=>({...t,index:Number.isInteger(t.index)?members[t.index]:null,
       evidence:t.evidence.replace(/第 (\d+) 投/g,(_,n)=>'第 '+(members[n-1]+1)+' 投')})):
     Coach.review(active?[active]:[]).map(t=>({...t,index:Number.isInteger(t.index)?selected:null,
       evidence:t.evidence.replace(/第 1 投/g,'第 '+(selected+1)+' 投')}));
   let overview=Coach.overview(rows,hasPose,session.side);
   overview.reason=mapNumber(overview.reason);
   if(Number.isInteger(overview.index))overview.index=indices[overview.index];
   if(!stages.confirmed&&members.length>=3){
     overview={state:'unknown',title:'暂时无法判断',reason:'请先核对这组投篮的拍摄和练习条件。不同距离或投法会影响比较。',
       count:members.length,focus:'分组再比较',drill:'把罚球、接球投和运球急停分别拍摄。条件不同或不确定时，先逐投回看。'};
   }else if(allowed&&stages.practice&&overview.state==='steady'){
     overview={...overview,...stages.practice,action:'replay',state:'varying',title:'起身与举腕的顺序有变化'};
   }
   if(allowed&&overview.state==='unknown'){
     overview.reason='本段 '+members.length+' 投中，仅 '+overview.count+' 投能同时看清伸肘、屈膝和起身节奏。整体判断至少需要 3 投。';
     const visible=stages.metrics.filter(m=>m.median!=null&&['knee','elbow','hip'].includes(m.key));
     if(visible.length){
       const sample=visible[0];
       overview.focus='先核对可见动作';
       overview.drill=sample.label+'有 '+sample.valid+' 投可复核。请在同一位置复拍，保留从蓄力前到落地的全身画面，再比较衔接和逐球进失。';
     }
   }
   if(overview.state==='unknown'&&members.length<3&&active&&!active.review&&stages.total>0){
     const k=active.side==='left'?'左':'右';
     if(Number.isFinite(active.knee)&&Number.isFinite(active.kneeRise)&&active.kneeRise>=12&&!active.moving){
       overview.focus='回看起身与伸膝';
       overview.drill='从 '+active.load.toFixed(2)+' 秒起，'+k+'膝在伸展。慢放看起身和举腕如何衔接，再在同一点用相同脚步拍 5 投，逐球记录进失。';
       overview.action='replay';overview.index=selected;overview.phase='load';
     }
   }
   if(overview.state==='unknown'&&active?.review&&overview.index===selected&&
      Number.isFinite(active.kneeRise)&&active.kneeRise>=12&&!active.small&&active.tempo>0){
     overview.focus='先回看起身与伸膝';
     overview.drill='从 '+active.load.toFixed(2)+' 秒起能看到'+(active.side==='left'?'左':'右')+'膝伸展。'+
      (active.moving?'镜头在移动，先不判断举腕和伸膝的先后。':'')+'从投篮手一侧固定拍全身，同一点用相同脚步连投 5 次，保留落地画面。';
   }
   if(!allowed&&active&&!active.review&&members.length>=3){
     tips[0]={title:'先核对同组条件',evidence:overview.reason,drill:overview.drill,index:selected,key:'quality'};
   }else if(!allowed&&active&&!active.review&&tips[0]?.key!=='quality'){
     tips[0].evidence=tips[0].evidence.replace(/只有 1 投可用/,'本镜头可比较的完整动作有 '+stages.total+' 投');
   }
   if(result.shots.length>indices.length){
     overview.reason='只比较当前连续片段。'+overview.reason;
   }
   if(active?.action&&overview.phase==='load'){
     const a=active.action;
     overview.phase=a.startSeconds?'squat':'release';
     overview.drill=(Number.isFinite(a.rise)?a.rise.toFixed(3)+' 秒可见持续伸膝。':'持续伸膝没捕捉到。')+
       '从下蹲起点回看起身和举腕，衔接时差未知。同机位拍摄 5 投，再对照实际进失。';
   }
   return {overview,tips,stages,members,allowed};
 }
 root.Feedback={build};
 if(node)module.exports=root.Feedback;
})(globalThis);
