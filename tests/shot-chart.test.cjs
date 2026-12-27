'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const Motion=require('../analysis.js'),demo=require('../demo.js');
const {build}=require('../shot-chart.js');

const joints=['shoulder','elbow','hip','knee','lean'];
function sample(){
 const raw=structuredClone(demo.raw);
 for(const f of raw)f.track='tracked';
 const session={raw,w:960,h:540,hz:30,side:'right',video:true,sameConditions:false};
 const result=Motion.analyze(raw,session.w,session.h,session.side);
 return {session,result,raw,k:Math.round(result.shots[0].release*session.hz)};
}
function point(chart,step,index=0){
 const pos=chart.steps.indexOf(step);
 assert.notEqual(pos,-1,'missing step '+step);
 return chart.lines[index].points[pos];
}
function blank(p){
 if(p===null)return;
 for(const side of ['left','right'])for(const joint of joints)assert.equal(p[side][joint],null);
}

test('one measured trace per shot before group confirmation, both sides on the same clock',()=>{
 const {session,result,raw}=sample(),chart=build(result,session);
 assert.equal(chart.hz,30);
 assert.equal(chart.lines.length,6);
 assert.deepEqual(chart.lines.map(l=>l.index),result.shots.map((_,i)=>i));
 chart.lines.forEach((line,i)=>{
   assert.equal(line.points.length,chart.steps.length);
   const k=Math.round(result.shots[i].release*chart.hz);
   for(const step of [-1,0,1]){
     const p=point(chart,step,i),f=raw[k+step];
     assert.equal(p.t,f.t);
     for(const [side,offset] of [['left',0],['right',1]]){
       const measured=Motion.frameMetrics(f,session.w,session.h,offset);
       for(const joint of joints){
         assert.ok(Number.isFinite(p[side][joint]));
         assert.ok(Math.abs(p[side][joint]-measured[joint])<1e-6,side+' '+joint);
       }
     }
   }
 });
 assert.notEqual(point(chart,0).left.elbow,point(chart,0).right.elbow);
});

test('a custom reference changes the origin, not the measured angles or original markers',()=>{
 const {session,result,raw}=sample(),before=result.shots.map(s=>s.release);
 const anchors=before.map((t,i)=>(Math.round(t*30)-i-1)/30);
 const chart=build(result,session,anchors);
 chart.lines.forEach((_,i)=>{
   const frame=raw[Math.round(anchors[i]*30)],p=point(chart,0,i);
   assert.equal(p.t,frame.t);
   assert.ok(Math.abs(p.right.elbow-Motion.frameMetrics(frame,960,540,1).elbow)<1e-6);
   assert.equal(point(chart,1,i).t,raw[Math.round(anchors[i]*30)+1].t);
 });
 assert.deepEqual(result.shots.map(s=>s.release),before);
});

test('occluded wrist blanks only that elbow without borrowing from adjacent samples or the opposite arm',()=>{
 const {session,result,raw,k}=sample();
 raw[k-3].lm[16].visibility=.2;
 raw[k-1].lm[15].unreliable=true;
 const chart=build(result,session);
 const a=point(chart,-3),b=point(chart,-1);
 assert.equal(a.right.elbow,null);
 assert.equal(b.left.elbow,null);
 for(const n of [a.left.elbow,a.right.shoulder,a.right.knee,b.right.elbow,b.left.hip,
    point(chart,-4).right.elbow,point(chart,-2).right.elbow,point(chart,0).left.elbow]){
   assert.ok(Number.isFinite(n));
 }
});

test('missing, repeated, distant or untracked samples cannot provide any joint angles',()=>{
 for(const patch of [{repeat:true},{small:true},{lm:null},{track:'switch'}]){
   const {session,result,raw,k}=sample();
   Object.assign(raw[k-2],patch);
   const chart=build(result,session);
   blank(point(chart,-2));
   assert.ok(Number.isFinite(point(chart,0).right.elbow));
 }
});

test('never use observations from another segment on either side of a shot',()=>{
 const {session,result,raw,k}=sample();
 result.shots[0].segment=[raw[k-2].t,raw[k+2].t];
 const chart=build(result,session);
 for(const step of [-4,-3,3,4])blank(point(chart,step));
 for(const step of [-1,0,1])assert.ok(Number.isFinite(point(chart,step).right.knee));
});

test('a clip without a marker has no invented shot or angle trace',()=>{
 const {session,result}=sample();
 assert.deepEqual(build({...result,shots:[]},session).lines,[]);
});
