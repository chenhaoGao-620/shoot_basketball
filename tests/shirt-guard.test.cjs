'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {trackGuard}=require('../pose');
const seed={x:170,y:320,size:100,confidence:.96,trackId:'P011',width:.58,pelvis:.31,
 color:[27,38,56],kit:[135,137,145],hem:[138,140,145]};
const changed=[126,89,75];
const frame={...seed,x:173,y:321,color:changed,patches:[
 seed.color,seed.color,seed.color,seed.color,seed.color,seed.color,seed.color,changed,changed,
 changed,changed,changed,seed.color,seed.color,seed.color]};
const proof={observations:[{...frame,x:174,color:[111,87,73]}]};
const warm=(n=3)=>{
 const g=trackGuard(seed,30);
 for(let i=0;i<n;i++)assert.equal(g({...seed,x:seed.x+i}),'tracked');
 return g;
};
test('partial shirt requires a new corroborating observation on each affected frame and never changes the colour reference',()=>{
 const g=warm();
 for(let i=0;i<2;i++){
   assert.equal(g(frame,false,null,proof),'tracked');
   assert.deepEqual(g.shirtCheck,{patches:10,verified:10,total:15,referenceFrames:3});
   assert.equal(g.trackId,seed.trackId);assert.equal(g.reassociated,false);
 }
 assert.equal(g(seed),'tracked');assert.equal(g.shirtCheck,null);
 const missing=warm();missing(frame,false,null,proof);
 assert.equal(missing(frame,false,null,{observations:[]}),'occluded');
});
test('a small or one-sided patch match, wrong kit, weak verifier or jump cannot override a colour veto',()=>{
 const upper={...frame,patches:Array.from({length:15},(_,i)=>i<9?seed.color:changed)};
 for(const [v,p] of [
   [frame,{}],[frame,{...proof,repeat:true}],[frame,{...proof,unsafe:true}],
   [upper,{observations:[upper]}],[frame,{observations:[upper]}],
   [frame,{observations:[{...frame,x:200}]}],[frame,{observations:[{...frame,confidence:.5}]}],
   [{...frame,kit:[40,50,70]},proof],[{...frame,x:215},proof],
   [{...frame,patches:Array(15).fill(changed)},proof],[{...frame,hem:null},proof]
 ]){
   const g=warm();assert.notEqual(g(v,false,null,p),'tracked');assert.equal(g.shirtCheck,null);
 }
 const g=warm(2);assert.equal(g(frame,false,null,proof),'occluded');
});
test('never bridge cuts, gaps, ambiguity or indefinite cover by sampling more patches',()=>{
 assert.equal(warm()(frame,true,null,proof),'cut');
 assert.equal(warm()(frame,false,{x:0,y:2},proof),'switch');
 assert.equal(warm()(frame,false,null,{observations:[frame,{...frame,x:210}]}),'ambiguous');
 const g=warm();assert.equal(g(null),'occluded');
 assert.equal(g(frame,false,null,proof),'occluded');assert.equal(g.shirtCheck,null);
 const hold=warm();for(let i=0;i<3;i++)assert.equal(hold(frame,false,null,proof),'tracked');
 assert.equal(hold(frame,false,null,proof),'occluded');
});
