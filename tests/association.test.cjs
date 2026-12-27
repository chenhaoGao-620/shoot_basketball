'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {trackGuard}=require('../pose');
const seed={x:170,y:320,size:104,confidence:.96,trackId:'P015',
  width:.58,pelvis:.31,color:[50,50,52],kit:[20,85,20],hem:[20,90,23]};
const observed=(g,o=[seed],repeat=false)=>g(seed,false,null,{observations:o,repeat});
test('a prediction alone, stale frames or no independent torso cannot restore an ID',()=>{
  const g=trackGuard(seed,30);
  assert.equal(g(null),'occluded');
  assert.equal(g(seed),'occluded');
  assert.equal(observed(g,[]),'occluded');
  assert.equal(observed(g),'occluded');
  assert.equal(observed(g,[seed],true),'occluded');
  assert.equal(g.reassociated,false);
  assert.equal(observed(g),'tracked');
  assert.equal(g.reassociated,true);
  assert.equal(g.trackId,seed.trackId);
  assert.equal(observed(g),'tracked');
  assert.equal(g.reassociated,false);
});
test('a nearby second candidate blocks the lock before or after a gap, duplicate detections do not',()=>{
  for(const gap of [false,true]){
    const check=trackGuard(seed,30);
    if(gap)check(null);
    assert.equal(observed(check,[seed,{...seed,x:202}]),'ambiguous');
    assert.equal(observed(check),'ambiguous');
    assert.equal(check.reassociated,false);
  }
  const g=trackGuard(seed,15);
  const duplicate=[seed,{...seed,x:174}];
  assert.equal(observed(g,duplicate),'tracked');
  assert.equal(g(null),'occluded');
  assert.equal(observed(g,duplicate),'occluded');
  assert.equal(observed(g,duplicate),'tracked');
  assert.equal(g.reassociated,true);
});
test('a matching shirt and position are insufficient after a gap if the shorts change',()=>{
  const g=trackGuard(seed,15),other={...seed,hem:[180,20,20]};
  g(null);
  assert.equal(g(other,false,null,{observations:[other]}),'switch');
  assert.equal(observed(g),'switch');
});
test('isolated detections cannot extend the recovery window indefinitely',()=>{
  const check=trackGuard(seed,15);
  for(let i=0;i<2;i++){
    assert.equal(check(null),'occluded');
    assert.equal(observed(check),'occluded');
  }
  assert.equal(check(null),'lost');
  assert.equal(observed(check),'lost');
});
