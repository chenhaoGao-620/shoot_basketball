'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const Demo=require('../demo'),Motion=require('../analysis'),Flow=require('../shot-flow');
const Group=require('../group-analysis'),Velocity=require('../velocity'),Linear=require('../linear');
const Quality=require('../curve-quality');
function clip(id,change=()=>{},manual=null,side='right'){
 const raw=structuredClone(Demo.raw.slice(0,90));
 raw.forEach(f=>Object.assign(f,{track:'tracked',trackId:'A',mediaTime:f.t}));
 change(raw);
 const session={raw,video:true,hz:30,side,w:960,h:540,duration:raw.length/30};
 return {id,name:'trial '+id,session,result:Motion.analyze(raw,960,540,side,manual)};
}
function check(clips,confirm=false){
 const data=Group.build(clips,confirm),v=Velocity.build(data,true),m=Linear.build(data,clips,null,true);
 return {data,v,m,report:Quality.build(data,v,m,clips)};
}
test('a rejected marker keeps the clock, each flank and original manual decision',()=>{
 for(const patch of [{moving:true},{pan:{x:0,y:.1}},{repeat:true},{timingIssue:'off-grid'},{mediaTime:null},{lm:null}]){
   const c=clip(1,r=>Object.assign(r[34],patch),[34/30]);
   const before=structuredClone(c.result.shots);
   const {data,v,m,report}=check([c]),flow=Flow.build(c);
   assert.deepEqual(before,c.result.shots);
   assert.equal(report.trials[0].manual,true);
   assert.equal(report.trials[0].zero,34);
   assert.deepEqual(flow.flow.events.onset,[6,8]);
   assert.equal(flow.flow.action.mark,null);assert.equal(flow.flow.action.durationMs,null);
   const zero=data.chart.steps.indexOf(0),p=data.chart.lines[0].points;
   assert.ok(p[zero-1]&&!p[zero]&&p[zero+1]);
   for(const s of [v,m]){
     const a=s.lines[0].points;
     assert.ok(a[zero-2]&&a[zero+2]);
     assert.deepEqual(a.slice(zero-1,zero+2),[null,null,null]);
   }
   assert.equal(report.group.values.right.elbow.angular,0);
 }
});
test('no onset, movement, timing, a cut and video end stay separate on the local clock',()=>{
 const c=clip(1,r=>{
   r.length=42;
   r.forEach(f=>f.lm[25].visibility=.1);
   for(const i of [12,23,33,34,35])r[i].moving=true;
   r[15].repeat=true;r[38].timingIssue='off-grid';
   r[40].cut=true;
 },[34/30]);
 const {data,v,report}=check([c]),trial=report.trials[0],g=trial.values.right.elbow;
 assert.equal(trial.first,0);assert.equal(trial.last,79);assert.equal(trial.onset,null);
 assert.equal(data.chart.steps[0],-34);
 assert.ok(g.angles>0&&g.angular>0);
 assert.ok(v.lines[0].points[19]);assert.ok(v.lines[0].points.slice(39).every(p=>!p));
 assert.deepEqual(g.gaps,[[12,12,'moving'],[15,15,'repeat'],[23,23,'moving'],[33,35,'moving'],[38,38,'clock'],
    [40,40,'cut'],[41,41,'boundary'],[42,79,'short']]);
 assert.equal(trial.values.left.knee.angles,0);
 assert.equal(trial.values.right.knee.angles,g.angles);
});
test('isolated motion or one obscured joint cannot erase a clean group position',()=>{
 const files=[clip(1),clip(2),clip(3,r=>{
   r[29].moving=true;r[45].lm[16].visibility=.1;
   r[51].track='occluded';r[51].lm=null;r[51].trackId=null;r[51].breakTrack=true;
   r[52].reassociated=true;r[52].breakTrack=true;
 })];
 const {data,v,report}=check(files,true);
 assert.deepEqual(data.indices,[0,1,2]);
 const i=data.chart.steps.indexOf(-5);
 const stats=v.statistics.right.elbow;
 assert.equal(stats[i-2].variance,0);
 for(const j of [i-1,i,i+1]){assert.equal(stats[j].n,2);assert.equal(stats[j].mean,null)}
 assert.equal(stats[i+2].variance,0);
 const j=data.chart.steps.indexOf(11);
 assert.equal(stats[j].mean,null);
 assert.equal(v.statistics.right.knee[j].variance,0);
 const t=report.trials[2];
 assert.deepEqual(t.values.right.elbow.gaps,[[29,29,'moving'],[45,45,'joints'],[51,51,'lost']]);
 assert.equal(t.values.left.elbow.angles,t.values.right.elbow.angles+1);
 assert.equal(report.group.values.right.elbow.angular,stats.filter(s=>Number.isFinite(s.mean)).length);
 assert.ok(report.group.values.right.elbow.angular>0);
 assert.equal(check(files,false).report.group.values.right.elbow.angular,0);
});
test('unknown onset cannot borrow an earlier selection, a different ID or an adjacent throw',()=>{
 for(const patch of [{trackId:'B'},{cut:true},{identityReview:{}},{selectionId:'A'},{breakTrack:true}]){
   const c=clip(1,r=>{Object.assign(r[23],patch);r[34].moving=true},[34/30],'left');
   const d=check([c]),q=d.report.trials[0];
   assert.equal(q.onset,null);assert.ok(q.first>=23);assert.ok(q.values.left.knee.angles>0);
   assert.equal(d.data.chart.lines[0].points[d.data.chart.steps.indexOf(0)],null);
 }
 const c=clip(1,r=>{r[35].moving=true;r[67].moving=true},[35/30,67/30]);
 const {report,data}=check([c]);
 assert.equal(report.trials.length,2);
 const t=report.trials[1];
 assert.ok(t.first>35);
 assert.ok(data.chart.lines[0].points.every(p=>!p||p.t<t.first/30));
});
