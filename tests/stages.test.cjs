'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const demo=require('../demo.js');
const Motion=require('../analysis.js');
const Stages=require('../stages.js');
const analyze=(raw,side='right',marks=null)=>Motion.analyze(raw,960,540,side,marks);
const observe=(raw,result=analyze(raw),i=0,sameConditions=true)=>
  Stages.analyze(result,{raw,hz:30,w:960,h:540,sameConditions},i);
const metric=(report,key)=>report.metrics.find(m=>m.key===key);

test('stages keep six replay anchors and per-metric validity separate from repetition',()=>{
  const session=observe(demo.raw);
  assert.equal(session.phases.length,6);
  assert.ok(session.phases.every(p=>p.time>=0&&p.time<1.5&&p.valid<=p.total));
  assert.equal(session.total,6);
  assert.equal(metric(session,'knee').valid,6);
  assert.ok(metric(session,'knee').median>110&&metric(session,'knee').iqr>0);
  const c=metric(session,'coordination');
  assert.equal(c.median,null);
  assert.ok(c.valid>0&&c.values.every(v=>v.value[0]<v.value[1]));
  const {legStart,wristStart}=session.evidence[0];
  assert.deepEqual(c.values[0].value,[Math.round((wristStart[0]-legStart[1])*1000),
    Math.round((wristStart[1]-legStart[0])*1000)]);
  assert.match(session.phases[2].observation,/腕相对肩先上升/);
  // Repeating the same observed order is not a fault.
  assert.equal(session.practice,null);
  const single=observe(demo.raw.slice(0,70));
  assert.equal(single.total,1);
  assert.ok(single.metrics.every(m=>m.median===null&&m.iqr===null));
  assert.equal(single.practice,null);
  const none=observe(demo.raw.slice(0,17));
  assert.deepEqual(none.phases,[]);
  assert.equal(none.total,0);
});

test('group summaries require matching segment, fixed camera and confirmed conditions',()=>{
  const raw=structuredClone(demo.raw);
  raw[150].cut=true;
  const result=analyze(raw);
  const first=observe(raw,result);
  assert.equal(first.total,2);
  assert.equal(metric(first,'knee').median,null);
  const second=observe(raw,result,3);
  assert.equal(second.total,4);
  assert.ok(metric(second,'knee').values.every(v=>v.index>=2));
  const mixed=observe(raw,result,3,false);
  assert.equal(metric(mixed,'knee').median,null);
  assert.match(metric(mixed,'knee').reason,/同条件/);
  assert.equal(mixed.practice,null);
  for(const f of raw)f.moving=true;
  const moving=observe(raw);
  assert.equal(moving.total,0);
  assert.equal(moving.evidence[0].values.coordination,null);
  assert.match(moving.phases[2].observation,/机位移动/);
  assert.match(moving.phases[5].detail,/落地偏移未知/);
});

test('occluded shooting elbow remains unknown while other elbow and legs are observable on either side',()=>{
  const rows=structuredClone(demo.raw.slice(0,70));
  for(const f of rows){
    if(f.t>.8){f.lm[14].visibility=.1;f.lm[16].visibility=.2}
  }
  const a=observe(rows,analyze(rows,'right',[1.13]));
  assert.equal(a.evidence[0].values.elbow,null);
  assert.equal(a.total,0);
  assert.match(a.phases[3].observation,/右肘 没捕捉到，左肘 \d+°/);
  assert.match(a.phases[3].detail,/右肘、右腕不清/);
  assert.match(a.phases[1].observation,/右膝 \d+° → \d+°，左膝 \d+° → \d+°/);
  for(const {lm} of rows){
    for(let k=11;k<33;k+=2)[lm[k],lm[k+1]]=[lm[k+1],lm[k]];
    for(const p of lm)p.x=1-p.x;
  }
  const b=observe(rows,analyze(rows,'left',[1.13]));
  assert.match(b.phases[3].observation,/左肘 没捕捉到，右肘 \d+°/);
  assert.match(b.phases[3].detail,/左肘、左腕不清/);
  assert.equal(b.evidence[0].values.elbow,null);
});

test('do not bridge missing, duplicate or cut samples to time coordination',()=>{
  for(const damage of [f=>{f.lm[16].visibility=.1},f=>{f.repeat=true},f=>{f.cut=true}]){
    const raw=structuredClone(demo.raw.slice(0,70));
    for(const f of raw)if(f.t>.42&&f.t<.56)damage(f);
    const a=observe(raw,analyze(raw,'right',[1.13]));
    assert.equal(a.evidence[0].values.coordination,null);
    assert.match(a.phases[2].observation,/未知/);
  }
  const raw=structuredClone(demo.raw);
  for(const f of raw)if(f.t>1.30&&f.t<1.45)f.lm[14].visibility=.1;
  const lost=observe(raw);
  assert.equal(lost.evidence[0].values.follow,null);
  assert.equal(metric(lost,'follow').valid,5);
  assert.equal(metric(lost,'knee').valid,6);
  assert.match(metric(lost,'follow').reason,/1 投/);
  assert.ok(metric(lost,'follow').values.every(o=>o.index!==0));
});

test('manual marks outside the suggested window are preserved and flagged',()=>{
  const raw=demo.raw.slice(0,70),a=observe(raw,analyze(raw,'right',[1.30]));
  assert.equal(a.total,0);
  assert.equal(a.phases[4].time,1.30);
  assert.equal(a.evidence[0].conflict,true);
  assert.match(a.phases[4].detail,/区间外/);
});

test('overlapping onset ranges are ambiguous, disjoint orders allow a reversible experiment',()=>{
  // Construct relative-height curves directly to isolate the event detector.
  const result=analyze(demo.raw);
  function startAt(t){
    for(const f of result.frames)if(f.t<1.3)f.height=Math.max(0,Math.min(1,(f.t-t)*2));
  }
  startAt(.56);
  const ambiguous=observe(demo.raw,result);
  assert.match(ambiguous.phases[2].observation,/先后无法分辨/);
  assert.equal(ambiguous.practice,null);
  startAt(.78);
  const distinct=observe(demo.raw,result);
  assert.match(distinct.phases[2].observation,/先伸膝/);
  assert.match(distinct.practice.drill,/恢复自然动作/);
  assert.match(distinct.practice.reason,/两种顺序都可能/);
  assert.equal(observe(demo.raw,result,0,false).practice,null);
});
