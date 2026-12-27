const {test}=require('node:test'),assert=require('node:assert/strict');
const Demo=require('../demo'),{analyze}=require('../analysis'),{overview}=require('../coach');
const {shots}=analyze(Demo.raw,960,540,'right');
test('only comparable shots can support a stability judgment',()=>{
 for(const sample of [[],shots.slice(0,2),...['moving','small','review','candidate','nearEnd'].map(key=>shots.map(s=>({...s,[key]:true}))),
    shots.map(s=>({...s,elbow:null})),shots.map((s,i)=>({...s,segment:[i,100]}))]){
   assert.equal(overview(sample).state,'unknown');
 }
 assert.equal(overview(shots,false).state,'unknown');
 assert.match(overview([{...shots[0],side:'left',missing:['肘','腕'],review:true}],true,'left').reason,/左肘、左腕/);
});
test('flags a visible deviation with the original playback index and one practice cue',()=>{
 const mixed=[{...shots[1],candidate:true},...shots];
 const result=overview(mixed);
 assert.equal(result.count,6);assert.equal(result.index,4);
 assert.equal(result.key,'elbow');assert.match(result.reason,/第 5 投/);
 assert.match(result.drill,/比较命中数/);
 assert.equal(overview(shots.filter((_,i)=>i!==3)).state,'steady');
});
