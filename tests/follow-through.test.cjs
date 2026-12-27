'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const Demo=require('../demo'),Motion=require('../analysis'),Flow=require('../shot-flow');
const Group=require('../group-analysis'),Velocity=require('../velocity'),Linear=require('../linear');
function clip(id,n=90,hz=30){
 const raw=structuredClone(Demo.raw.slice(0,n).filter((_,i)=>i%(30/hz)===0));
 raw.forEach((f,i)=>Object.assign(f,{t:i/hz,mediaTime:i/hz,track:'tracked',trackId:'P001'}));
 const session={raw,hz,side:'right',w:960,h:540,video:true,duration:raw.length/hz};
 return {id,session,result:Motion.analyze(raw,960,540)};
}
test('every video has its own planned endpoint, with no invented endpoint at 15 Hz',()=>{
 for(const hz of [15,30]){
   const c=clip(1,85,hz),d=Flow.build(c),f=d.flow,zero=f.events.release;
   assert.equal(f.last-zero,Math.floor(1.5*hz));
   assert.equal(f.post.requestedEndSeconds,c.result.shots[0].release+1.5);
   assert.ok(f.last/hz<=f.post.requestedEndSeconds+1e-8);
   assert.ok((f.last+1)/hz>f.post.requestedEndSeconds);
   assert.equal(d.angular.lines[0].points.at(-1),null);
   assert.equal(d.movement.lines[0].points.at(-1),null);
 }
});
test('three independent local clocks continue past the early checkpoint, missing samples suppress the mean',()=>{
 const files=[clip(1),clip(2),clip(3)];
 files[2].session.raw[63].repeat=true;
 const g=Group.build(files,true);
 assert.equal(g.indices.length,3);
 const j=g.chart.steps.indexOf(25),k=g.chart.steps.indexOf(29);
 assert.equal(g.chart.steps.at(-1),45);
 assert.equal(g.statistics.right.knee[j].n,3);
 assert.equal(g.statistics.right.knee[j].variance,0);
 for(const v of [Velocity.build(g,true),Linear.build(g,files,null,true)]){
   const points=v.statistics.right.knee;
   const verify=index=>{
     const xs=v.lines.map(l=>l.points[index].right.knee);
     const mean=xs.reduce((a,b)=>a+b,0)/3;
     assert.equal(points[index].n,3);assert.equal(points[index].mean,mean);
     assert.equal(points[index].variance,xs.reduce((sum,x)=>sum+(x-mean)**2,0)/2);
   };
   verify(j);
   for(const i of [k-1,k,k+1]){
     assert.equal(points[i].n,2);assert.equal(points[i].mean,null);assert.equal(points[i].variance,null);
   }
   verify(k+2);
   assert.equal(points.at(-1).n,0);
 }
});
test('a cut, manual identity decision or changed player cannot extend a release window across runs',()=>{
 for(const patch of [{trackId:'P002'},{cut:true},{identityReview:{linked:true}},{selectionId:'new'},{breakTrack:true},{reassociated:true}]){
   const c=clip(1);Object.assign(c.session.raw[56],patch);
   const d=Flow.build(c),j=d.chart.steps.indexOf(22);
   assert.ok(d.chart.lines[0].points[j-1]);assert.ok(d.chart.lines[0].points.slice(j).every(x=>x===null));
   for(const series of [d.angular,d.movement])assert.ok(series.lines[0].points.slice(j-1).every(x=>x===null));
   assert.ok(d.flow.action.durationMs);
 }
});
test('only a verified short return resumes measured points, never the velocities next to the hole',()=>{
 const c=clip(1),raw=c.session.raw;
 raw[60]={t:2,mediaTime:2,track:'occluded',trackId:null,lm:null,breakTrack:true};
 raw[61].breakTrack=true;
 assert.equal(Flow.build(c).chart.lines[0].points.at(-1),null);
 raw[61].reassociated=true;
 const d=Flow.build(c),j=d.chart.steps.indexOf(26);
 assert.deepEqual(d.flow.post.resumed,[61]);assert.equal(d.chart.lines[0].points[j],null);
 assert.ok(Number.isFinite(d.chart.lines[0].points[j+1].right.knee));
 for(const v of [d.angular,d.movement]){
   assert.ok(v.lines[0].points.slice(j-1,j+2).every(x=>x===null));
   assert.ok(Number.isFinite(v.lines[0].points[j+2].right.knee));
 }
});
test('in a single multi-shot film each curve stops before the next reliable descent',()=>{
 const c=clip(1,150),raw=c.session.raw;
 raw.splice(71,8);raw.forEach((f,i)=>f.mediaTime=f.t=i/30);
 c.result=Motion.analyze(raw,960,540);
 const g=Group.build([c],false),[one,two]=g.rows;
 const start=two.observation.events.onset[0],zero=one.observation.events.release;
 assert.ok(start<zero+45);
 assert.equal(g.chart.steps.at(-1),45);
 const i=g.chart.steps.indexOf(start-zero);
 assert.ok(g.chart.lines[0].points.slice(i).every(x=>x===null));
 assert.equal(one.observation.post.gaps.at(-1).reason,'相邻投篮');
 assert.ok(g.chart.lines[1].points.some(p=>p?.t===start/30));
});
