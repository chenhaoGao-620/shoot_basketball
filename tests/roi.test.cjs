const {test}=require('node:test'),assert=require('node:assert/strict');
const {trackGuard,selection}=require('../pose');
const seed={x:800,y:340,size:100,color:[220,221,218]};
test('two-dimensional ROI projection and off-screen invalidation',()=>{
 const {project}=selection(1200,{x:.5,y:.25,width:.25,height:.5},800);
 assert.deepEqual(project({x:.5,y:.25}),{x:.625,y:.375});
 assert.equal(project({x:.1,y:1.1}).unreliable,true);
 assert.throws(()=>selection(1200,{x:.1,y:.1,width:.5,height:.96},800));
});
test('abrupt transfer, scale change and a new scene break the lock permanently',()=>{
 for(const [target,cut] of [[{...seed,x:500},false],[{...seed,size:170},false],[seed,true]]){
   const check=trackGuard(seed,30);
   assert.equal(check(target,cut),cut?'cut':'switch');
   assert.equal(check(seed),cut?'cut':'switch');
 }
});
test('missing pose never supplies an observation, short gaps can recover, sustained loss cannot',()=>{
 const check=trackGuard(seed,15);
 assert.equal(check(null),'occluded');
 assert.equal(check(seed,false,null,{observations:[seed]}),'occluded');
 assert.equal(check(seed,false,null,{observations:[seed]}),'tracked');
 assert.equal(check.reassociated,true);
 for(let j=0;j<4;j++)assert.equal(check(null),'occluded');
 assert.equal(check(null),'lost');
 assert.equal(check(seed),'lost');
});
test('a different shirt at a similar position cannot silently become the target',()=>{
 const check=trackGuard(seed,30);
 const other={...seed,color:[25,30,28]};
 assert.equal(check(other),'occluded');
 assert.equal(check({...other,x:840}),'switch');
});
