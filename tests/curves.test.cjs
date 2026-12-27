const {test}=require('node:test'),assert=require('node:assert/strict');
const Motion=require('../analysis'),demo=require('../demo'),C=require('../curves');
const sess={raw:demo.raw,w:960,h:540,side:'right',sameConditions:true,hz:30};
const base=Motion.analyze(sess.raw,sess.w,sess.h);
test('arithmetic mean in degrees and unbiased sample variance in square degrees',()=>{
 assert.deepEqual(C.statistics([80,90,100],3),{n:3,mean:90,variance:100});
 assert.deepEqual(C.statistics([50,50,50],3),{n:3,mean:50,variance:0});
 assert.deepEqual(C.statistics([80,90,null,100],4),{n:3,mean:null,variance:null});
 assert.deepEqual(C.statistics([0,0],2),{n:2,mean:null,variance:null});
});
test('only aligned measured time samples, no interpolation or extra trials',()=>{
 const a=C.analyze(base,sess);
 assert.equal(a.indices.length,6);assert.equal(a.peak,'elbow');
 const s=a.series.elbow;
 for(const line of s.lines){
   const shot=base.shots[line.index];
   assert.equal(line.observations[0].time,shot.load);
   assert.equal(line.observations.at(-1).time,shot.release);
   assert.equal(new Set(line.observations.map(o=>o.time)).size,line.observations.length);
   for(const point of line.observations)assert.equal(point.value,Motion.frameMetrics(demo.raw[Math.round(point.time*30)],960,540,1).elbow);
 }
 for(const node of s.nodes)assert.equal(node.n,6);
 const b=C.analyze(base,sess,0,'finish','left');
 assert.equal(b.series.knee.lines[0].observations[0].time,base.shots[0].release);
 assert.equal(b.series.knee.lines[0].observations.at(-1).time,base.shots[0].follow);
 const right=C.analyze(base,sess,0,'finish','right');
 assert.notEqual(b.series.elbow.nodes[2].mean,right.series.elbow.nodes[2].mean);
});
test('masked and repeated observations create gaps in both statistics even with enough other shots',()=>{
 for(const kind of ['repeat','mask','unreliable']){
   const raw=structuredClone(demo.raw);
   if(kind==='repeat')raw[26].repeat=true;
   if(kind==='mask')raw[26].lm[16].visibility=.36;
   if(kind==='unreliable')raw[26].lm[16].unreliable=true;
   const obs=C.analyze(base,{...sess,raw});
   const missing=obs.series.elbow.nodes.find(n=>n.n===5);
   assert.ok(missing);assert.equal(missing.mean,null);assert.equal(missing.variance,null);
   assert.ok(obs.series.elbow.ranges.length>0);
   assert.ok(obs.series.elbow.lines[0].observations.some(p=>p.value===null));
   if(kind!=='repeat')assert.ok(obs.series.knee.nodes.every(n=>n.n===6));
   const without=C.analyze(base,{...sess,raw},0,'rise','right',[0]);
   assert.ok(without.series.elbow.nodes.every(n=>n.n===5&&n.mean!==null));
 }
});
test('no summary when under three, unconfirmed, cut, disputed, or tracking uncertain',()=>{
 const invalid=[C.analyze(base,{...sess,sameConditions:false}),C.analyze(base,sess,0,'rise','right',[0,1,2,3]),
   C.analyze(base,{...sess,video:true})];
 for(const v of invalid){assert.deepEqual(v.series,{});assert.equal(v.peak,null)}
 const r=structuredClone(base);
 r.shots[0].candidate=true;r.shots[1].moving=true;r.shots[2].segment=[5,6.5];r.shots[3].load=null;
 const a=C.analyze(r,sess);assert.deepEqual(a.eligible,[4,5]);assert.deepEqual(a.series,{});
 const raw=structuredClone(demo.raw);
 for(const i of [26,99,175,254])raw[i].track='switch';
 assert.deepEqual(C.analyze(base,{...sess,raw}).series,{});
});
test('missing angle anchors exclude a trial and sparse common coverage prevents cross-joint ranking',()=>{
 const raw=structuredClone(demo.raw);
 raw[34].lm[14].visibility=.12;
 const r=C.analyze(base,{...sess,raw});
 assert.equal(r.indices.includes(0),false);
 const left=raw.map(o=>({...o,lm:o.lm.map((p,i)=>i===15?{...p,visibility:0}:p)}));
 const gap=C.analyze(base,{...sess,raw:left},0,'rise','left');
 assert.equal(gap.peak,null);assert.equal(gap.commonNodes,0);
 assert.equal(gap.series.knee.averageVariance,null);
 assert.ok(gap.series.knee.nodes.every(n=>n.n===5&&n.mean!==null));
});
