'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const Picker=require('../frame-picker'),Chart=require('../shot-chart'),demo=require('../demo'),Motion=require('../analysis');
function setup(){
 const hz=30,raw=Array.from({length:26},(_,i)=>({t:i/hz,mediaTime:i/hz,trackId:'P001',track:'tracked',lm:[{x:.4,y:.4}]}));
 const session={hz,raw,video:true};
 const shot={estimate:12/hz,release:12/hz,trackId:'P001',segment:[0,25/hz]};
 return {raw,shot,read:()=>Picker.frames(session,[shot],0)};
}
test('picker preserves missing positions, never crosses a cut or reuses a repeated image',()=>{
 const {raw,read}=setup();
 assert.equal(read().filter(x=>!x.reason).length,21);
 raw[4].mediaTime=null;raw[5].timingIssue='off-grid';raw[8].repeat=true;raw[9].mediaTime=raw[8].mediaTime;
 raw[16].cut=true;
 assert.deepEqual(read().filter(x=>!x.reason).map(x=>x.i),[2,3,6,7,10,11,12,13,14,15]);
});
test('picker does not jump to a different person or to a second run of the same person',()=>{
 for(const alter of [f=>f.trackId='P002',f=>f.reassociated=true,f=>f.breakTrack=true,f=>f.lm=null]){
   const {raw,read}=setup();alter(raw[14]);
   assert.equal(read().filter(e=>!e.reason).at(-1).i,13);
 }
});
test('picker keeps real offsets at either edge and excludes an adjacent trial',()=>{
 const {raw,shot,read}=setup();shot.estimate=shot.release=2/30;
 assert.equal(read().filter(x=>x.reason==='片头之外').length,8);
 shot.estimate=shot.release=24/30;
 assert.equal(read().filter(x=>x.reason==='片尾之外').length,9);
 const trials=[{...shot,release:10/30,estimate:10/30},shot];
 const tiles=Picker.frames({raw,hz:30,video:true},trials,0);
 assert.ok(tiles.filter(x=>x.i>=14).every(x=>x.reason));
});
test('one multi-shot film retains every detector anchor at both extremes after sequential edits',()=>{
 const {raw}=demo,shots=Motion.analyze(raw,960,540,'right').shots;
 let list=shots,edited=new Set();
 for(const [index,off] of [[1,10],[3,-10],[1,-9]]){
   const t=shots[index].estimate+off/30;
   const times=list.map((s,i)=>i===index?t:s.release);
   edited.delete(list[index].release);edited.add(t);
   const next=Motion.analyze(raw,960,540,'right',times,edited,Picker.origins(list,index,t)).shots;
   assert.deepEqual(next.map(s=>s.release),times);
   assert.deepEqual(next.map(s=>s.estimate),shots.map(s=>s.estimate));
   assert.deepEqual(next.map(s=>s.manual),times.map(v=>edited.has(v)));
   list=next;
 }
});
test('0.50 is inclusive only for the right elbow angle, never the adjacent wrist, shoulder or left arm',()=>{
 const f=structuredClone(demo.raw[30]);
 for(const id of [11,12,13,14,15,16,17,18,19,20,23,24])Object.assign(f.lm[id],{presence:1,visibility:.95});
 const measure=()=>Chart.measure(f,960,540,1);
 f.lm[14].visibility=.499;assert.equal(measure().elbow,null);
 for(const v of [.5,.599]){
   f.lm[14].visibility=v;
   assert.ok(Number.isFinite(measure().elbow));assert.equal(measure().shoulder,null);
   assert.equal(measure().wrist,null);assert.ok(Chart.elbowEvidence(f).rightElbowCaution);
   f.lm[13].visibility=v;assert.equal(Chart.measure(f,960,540,0).elbow,null);
 }
 f.lm[16].visibility=.599;assert.equal(measure().elbow,null);
 f.lm[16].visibility=.6;f.lm[14].presence=.59;assert.equal(measure().elbow,null);
});
