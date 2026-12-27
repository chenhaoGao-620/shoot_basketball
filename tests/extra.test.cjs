'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {selection}=require('../pose');
const {known,analyze}=require('../analysis');
const demo=require('../demo');

test('a horizontal crop preserves pixel geometry and both arm tracks in original coordinates',()=>{
 const region=selection(2*demo.width,{x:.5,width:.5});
 const mapped=demo.raw.map(f=>({...f,lm:f.lm.map(region.project)}));
 const {shots,frames,otherFrames}=analyze(mapped,2*demo.width,demo.height);
 const base=analyze(demo.raw,demo.width,demo.height);
 assert.deepEqual(shots.map(s=>s.release),base.shots.map(s=>s.release));
 for(const [framesA,framesB] of [[frames,base.frames],[otherFrames,base.otherFrames]]){
   for(let i=0;i<framesA.length;i++){
     assert.ok(Math.abs(framesA[i].elbow-framesB[i].elbow)<1e-8);
   }
 }
});
test('projections outside the selected area remain unknown even inside the full image',()=>{
 const {project}=selection(1204,{x:.5,width:.5});
 const p={x:-.1,y:.5,visibility:1},lm=[];
 lm[16]=project(p);
 assert.ok(Math.abs(lm[16].x-.45)<1e-9);
 assert.equal(known(lm,16),false);
 assert.equal(p.unreliable,undefined);
 assert.equal(known([project({...p,x:.2})],0),true);
});
test('region edges round consistently and invalid areas fail before model initialization',()=>{
 const left=selection(901,{x:0,width:.5}),right=selection(901,{x:.5,width:.5});
 assert.equal(left.w,right.x0);
 assert.equal(left.w+right.w,901);
 assert.equal(selection(901,null).w,901);
 for(const r of [{x:0,width:0},{x:-.1,width:.5},{x:.8,width:.3},{x:0,width:NaN}])
   assert.throws(()=>selection(901,r),RangeError);
});
