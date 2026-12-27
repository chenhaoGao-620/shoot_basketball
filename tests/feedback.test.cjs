const {test}=require('node:test'),assert=require('node:assert/strict');
const demo=require('../demo'),{analyze}=require('../analysis'),{build}=require('../feedback');
const r=analyze(demo.raw,960,540),session={raw:demo.raw,side:'right',sameConditions:true};
test('a human must confirm comparable conditions before aggregate advice',()=>{
 const x=build(r,{...session,sameConditions:false});
 assert.equal(x.overview.state,'unknown');
 assert.equal(x.allowed,false);
 assert.match(x.tips[0].title,/条件/);
 assert.ok(x.stages.metrics.every(m=>m.median===null));
 const y=build(r,session);
 assert.ok(y.allowed);
 assert.equal(y.overview.index,3);
 assert.equal(y.tips[0].index,3);
 assert.match(y.overview.drill,/恢复自然动作/);
});
test('compare within the selected continuous shot group and keep correct video indices',()=>{
 const raw=structuredClone(demo.raw);raw[222].cut=true;
 const result=analyze(raw,960,540);
 assert.equal(result.shots.length,6);
 const y=build(result,{...session,raw},4);
 assert.deepEqual(y.members,[3,4,5]);
 assert.equal(y.overview.index,3);
 assert.match(y.overview.reason,/第 4 投/);
 assert.match(y.tips[0].evidence,/第 4 投/);
 assert.equal(build(result,{...session,raw},0).overview.state,'steady');
});
test('manual conflict and camera motion cannot make a stable set',()=>{
 const result=structuredClone(r);
 result.shots=result.shots.slice(0,4);
 result.shots[0].moving=true;result.shots[1].manual=true;result.shots[1].window=[2.99,3.22];
 const x=build(result,session);
 assert.equal(x.stages.total,2);
 assert.equal(x.overview.state,'unknown');
 assert.ok(x.stages.evidence[1].conflict);
});
test('no mark still yields nine explicit unavailable counts without a false observation',()=>{
 const x=build({...r,shots:[]},session);
 assert.equal(x.overview.state,'unknown');
 assert.equal(x.stages.phases.length,0);
 assert.equal(x.stages.metrics.length,9);
 assert.ok(x.stages.metrics.every(m=>m.valid===0&&m.reason));
});
