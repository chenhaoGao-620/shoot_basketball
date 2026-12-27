'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {smallTranslation,checkAngles,frameAt,seekTime}=require('../pose');
const chart=require('../shot-chart'),velocity=require('../velocity'),demo=require('../demo');
test('translation needs texture on both sides and agreement in all quadrants',()=>{
 const w=320,h=180;
 let seed=43;
 const a=Uint8Array.from({length:w*h},()=>((seed=(1664525*seed+1013904223)>>>0)>>>24));
 const shift=(x,y)=>Uint8Array.from(a,(_,i)=>a[i-x-y*w]??0);
 const b=shift(3,2);
 assert.equal(smallTranslation(a,b,w,h).support,12);
 for(const other of [a,new Uint8Array(w*h),shift(0,6),Uint8Array.from(a,(v,i)=>i%w<160?v:b[i]),
   Uint8Array.from(a,(v,i)=>i%w<160?a[i-3]:a[i+3])]){
   assert.equal(smallTranslation(a,other,w,h),null);
 }
});
test('same-frame checks can retain a joint but cannot fill a missing joint or override a hard veto',()=>{
 const lm=structuredClone(demo.raw[33].lm),a=structuredClone(lm),b=structuredClone(lm);
 a[16].visibility=.25;
 const review=checkAngles(lm,a,b,960,540);
 assert.ok(review.left.elbow);assert.equal(review.right.elbow,undefined);
 const f={lm,t:1,mediaTime:1,trackId:'T',track:'tracked',moving:true,angleReview:review,translation:{support:10}};
 const p=chart.observation(f,960,540);
 assert.ok(Number.isFinite(p.left.elbow));assert.equal(p.right.elbow,null);assert.equal(p.right.lean,null);
 for(const patch of [{repeat:true},{timingIssue:'off-grid'},{pan:{x:0,y:1}},{track:'lost'},{trackId:null},
   {cut:true},{small:true},{reassociated:true},{breakTrack:true},{translation:null},{angleReview:null}]){
    assert.equal(chart.observation({...f,...patch},960,540),null);
 }
 b[12].x+=.3;assert.equal(checkAngles(lm,a,b,960,540),null);
});
test('only a direction robust to the independent measurements can be counted',()=>{
 const sample=(i,angle)=>({t:i/30,mediaTime:i/30,left:{},right:{elbow:angle}});
 const points=[sample(0,120),sample(1,121),sample(2,122)];
 const input={chart:{hz:30,steps:[-1,0,1],lines:[{points}]},indices:[],rows:[]};
 const run=()=>velocity.build(input,true).lines[0].points[1];
 points[2].motionChecked=true;points[2].angleReview={right:{elbow:[122,118,119]}};
 assert.equal(run().right.elbow,null);assert.deepEqual(run().unsupported,['right.elbow']);
 points[2].angleReview.right.elbow=[122,121,123];
 assert.equal(run().right.elbow,1);
});
test('retry an off-grid last seek, leave an unsuccessful retry invalid',async()=>{
 const t=49/30;
 for(const recover of [true,false]){
   const video=new EventTarget();video.duration=1.642646;
   let now=0;
   Object.defineProperty(video,'currentTime',{get:()=>now,set:v=>{
     now=v;queueMicrotask(()=>{video.cb(0,{mediaTime:recover&&v<t?1.607:1.273667});video.dispatchEvent(new Event('seeked'))});
   }});
   video.requestVideoFrameCallback=cb=>{video.cb=cb;return 1};video.cancelVideoFrameCallback=()=>{};
   const r=await frameAt(video,t,30);
   if(recover){
     assert.equal(r.mediaTime,1.607);assert.equal(r.timingIssue,undefined);
     assert.equal(seekTime(video,t,{...r,t}),now);
   }else assert.equal(r.timingIssue,'off-grid');
 }
});
