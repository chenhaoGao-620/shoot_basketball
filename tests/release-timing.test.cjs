'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const Motion=require('../analysis');
// Analytic projected arms in a square image. Vary elbow extension during
// wrist descent while keeping the actual high-wrist observation fixed.
function lift({side='right',peak=177,repeat=true}={}){
 const values=[
   [74,46,.06],[68,51,.14],[66,56,.18],[63,61,.2],[65,67,.25],
   [88,87,.42],[99,111,.53],[157,135,.8],[163,147,.81],
   [163,147,.81],[peak,151,.59],[161,153,.56]
 ];
 const off=+(side==='right');
 return values.map(([e,s,h],i)=>{
   const lm=[],a=s*Math.PI/180,b=(s+180-e)*Math.PI/180;
   const l=-.2*h/(Math.cos(a)+Math.cos(b));
   const point=(x,y)=>({x,y,visibility:1});
   const shoulder=lm[11+off]=point(.45,.50);
   lm[23+off]=point(.45,.70);
   const elbow=lm[13+off]=point(shoulder.x+l*Math.sin(a),shoulder.y+l*Math.cos(a));
   lm[15+off]=point(elbow.x+l*Math.sin(b),elbow.y+l*Math.cos(b));
   return {t:i/30,lm,track:'tracked',trackId:'A',repeat:repeat&&i===9};
 });
}
const run=(raw,side)=>Motion.analyze(raw,800,800,side);
test('first high extension is stable across late elbow variation and is never anchored to the duplicate',()=>{
 for(const side of ['left','right'])for(const peak of [162,177]){
   const raw=lift({side,peak}),r=run(raw,side);
   assert.equal(r.shots.length,1);
   const mark=r.shots[0];
   assert.equal(mark.release,raw[8].t);
   assert.equal(mark.method,'extension');
   assert.ok(!raw[8].repeat&&raw[9].repeat);
   assert.equal(mark.trackId,'A');
 }
});
test('duplicate, missing wrist, insufficient time, new ID, cut or loss cannot supply follow-through evidence',()=>{
 for(const patch of [
   raw=>raw.pop(),
   raw=>{raw[10].repeat=true;raw[10].lm=raw[9].lm},
   raw=>{raw[10].lm[16].visibility=.1},
   raw=>{raw[9].repeat=false;raw[11].t=raw[8].t+.074},
   raw=>{raw[11].trackId='B'},
   raw=>{raw[11].cut=true},
   raw=>{Object.assign(raw[11],{track:'lost',trackId:null,lm:null,breakTrack:true})}
 ]){
   const raw=lift();patch(raw);
   assert.equal(run(raw).shots.length,0,String(patch));
 }
});
test('a high-arm hold composed of duplicate frames cannot establish a release',()=>{
 const raw=lift();
 for(const f of raw.slice(7)){f.lm=raw[7].lm;f.repeat=f!==raw[7]}
 assert.equal(run(raw).shots.length,0);
});
