'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const motion=require('../analysis.js'),demo=require('../demo.js'),coach=require('../coach.js');
const run=(rows,side='right',marks=null,edits=null)=>motion.analyze(rows,960,540,side,marks,edits);
function hidden(){
 const rows=structuredClone(demo.raw.slice(0,70));
 for(const f of rows){
   for(const k of [12,14,16,24,26,28])f.lm[k-1]={...f.lm[k]};
   if(f.t>.84)f.lm[14].visibility=.2;
 }
 return rows;
}
test('Occluded elbow uses the other arm only for time, even at >60% completeness',()=>{
 const samples=hidden(),r=run(samples);
 assert.equal(r.shots.length,1);
 const s=r.shots[0],i=Math.round(s.release*30);
 assert.equal(s.candidate,true);assert.equal(s.elbow,null);assert.equal(s.assist,true);
 assert.equal(r.frames[i].elbow,null);assert.ok(r.otherFrames[i].elbow>120);
 assert.ok(s.quality>.60);assert.equal(s.review,true);
 assert.match(coach.review(r.shots)[0].evidence,/右肘/);
 const mirrored=samples.map(f=>{
   const lm=f.lm.map(p=>({...p,x:1-p.x}));
   for(let k=11;k<33;k+=2)[lm[k],lm[k+1]]=[lm[k+1],lm[k]];
   return {t:f.t,lm}
 });
 const left=run(mirrored,'left').shots[0];assert.equal(left.elbow,null);
 assert.equal(left.release,s.release);assert.match(coach.review([left])[0].evidence,/左肘/);
});
test('An arm raise alone, a cut during the lift or a truncated ending cannot validate this motion',()=>{
 const samples=hidden();
 assert.equal(run(samples.slice(0,33)).shots.length,0);
 const interrupted=structuredClone(samples);interrupted[30].cut=true;
 assert.equal(run(interrupted).shots.length,0);
 assert.equal(run(interrupted,'right',[1.08]).shots[0].load,null);
 for(const f of samples)for(const k of [24,26,28])f.lm[k]=samples[0].lm[k];
 assert.equal(run(samples).shots.length,0);
});
test('Body coverage handles out-of-frame, missing, low visibility, and unknown parent positions',()=>{
 const samples=structuredClone(demo.raw.slice(0,2));
 samples[0].lm[15].visibility=.2;samples[0].lm[28].x=2;samples[0].lm[11].presence=.1;
 samples[1].lm=null;
 const r=run(samples);
 assert.equal(r.jointCoverage.length,22);
 for(const id of [11,15,17,19,21,28,30,32])assert.equal(r.jointCoverage.find(c=>c.id===id).tracked,0);
 assert.equal(r.jointCoverage.find(c=>c.id===16).ratio,.5);
 assert.equal(motion.known([{x:.5,y:.5}],0),false);
});
test('Manually editing one mark never confirms other automatic candidates',()=>{
 const samples=[...hidden(),...demo.raw.slice(75,145)];
 const auto=run(samples).shots;
 assert.equal(auto.length,2);
 const other=auto[1].release+.05;
 const updated=run(samples,'right',[auto[0].release,other],new Set([other])).shots;
 assert.ok(updated[0].candidate&&!updated[0].manual&&updated[0].review);
 assert.ok(updated[1].manual&&!updated[1].candidate);
});
