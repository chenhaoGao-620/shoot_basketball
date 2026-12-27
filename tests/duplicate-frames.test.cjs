'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const Demo=require('../demo'), Motion=require('../analysis'), Chart=require('../shot-chart');
const Group=require('../group-analysis'), Flow=require('../shot-flow'), Picker=require('../frame-picker');
const Velocity=require('../velocity'),Linear=require('../linear'),Quality=require('../curve-quality');

// Repeat one actual pose after every fifth distinct image, keeping the
// original time grid as a 30 Hz recording would.
function clip(id=1,n=100,period=5){
  const raw=[],source=[];
  const push=(f,repeat=false)=>{
    const i=raw.length;
    raw.push({...structuredClone(f),t:i/30,mediaTime:i/30,track:'tracked',trackId:'A',
      ...(repeat?{repeat:true,duplicateOf:i-1}:{})});
  };
  Demo.raw.slice(0,n).forEach((f,i)=>{
    source.push(raw.length);push(f);
    if((i+1)%period===0)push(f,true);
  });
  const session={raw,video:true,hz:30,w:960,h:540,side:'right',duration:raw.length/30};
  const marks=[34,109].filter(i=>i<n).map(i=>source[i]/30);
  return {id,session,source,result:Motion.analyze(raw,960,540,'right',marks)};
}

test('periodic holds are removed for phases and frame velocities, preserving both clocks',()=>{
  const c=clip(),{source:s}=c,original=structuredClone(c.session.raw);
  const q=Flow.build(c),{flow,chart}=q,z=chart.steps.indexOf(0);
  assert.deepEqual(flow.events,{onset:[s[6],s[8]],bottom:s[17],rise:s[19],release:s[34],takeoff:null});
  assert.deepEqual(flow.action.retainedIntervals,[26,28]);
  assert.deepEqual(flow.action.durationMs,[s[34]-s[8],s[34]-s[6]].map(n=>Math.round(n*1000/30)));
  assert.equal(flow.last,s[34]+45);
  assert.equal(flow.post.retained+flow.removed.filter(i=>i>s[34]).length,45);
  assert.equal(flow.frames.length,flow.action.coverage.total);
  assert.deepEqual(flow.frames.slice(z-1,z+2),[s[33],s[34],s[35]]);
  assert.equal(s[35]-s[34],2);
  const p=chart.lines[0].points;
  assert.equal(q.angular.lines[0].points[z].right.knee,(p[z+1].right.knee-p[z-1].right.knee)/2);
  assert.ok(Number.isFinite(q.movement.lines[0].points[z].right.wrist));
  const d=Group.build([c],false),clock=Group.onClock(d);
  assert.equal(clock.chart.steps.at(-1),45);
  const j=clock.chart.steps.indexOf(0);
  assert.equal(clock.chart.lines[0].points[j+1],null);
  assert.equal(clock.chart.lines[0].points[j+2].t,s[35]/30);
  assert.equal(Velocity.build(d).lines[0].points[j],null);
  assert.deepEqual(c.session.raw,original);
  const picker=Picker.frames(c.session,c.result.shots,0);
  assert.equal(picker.length,21);
  assert.deepEqual(picker.map(f=>f.i),s.slice(24,45));
  assert.ok(picker.every(f=>!f.reason));
});

test('one multi-shot recording and separate clips map every zero and every source independently',()=>{
  for(const files of [[clip(1,161)],[clip(1),clip(2,100,6),clip(3,100,7)]]){
    const data=Group.build(files,true),v=Velocity.build(data,true),m=Linear.build(data,files,null,true);
    const quality=Quality.build(data,v,m,files);
    const zero=data.chart.steps.indexOf(0);
    data.rows.forEach(({shot,observation:f},i)=>{
      const l=data.chart.lines[i],t=quality.trials[i];
      assert.equal(l.sourceFrames[zero],Math.round(shot.release*30));
      assert.equal(l.points[zero].t,shot.release);
      assert.deepEqual(l.sourceFrames.filter(Number.isInteger),f.frames);
      assert.deepEqual(t.removed,f.removed);
      assert.equal(t.values.right.knee.angular,v.lines[i].points.filter(p=>Number.isFinite(p?.right.knee)).length);
      for(const [k,p] of l.points.entries())if(p)assert.equal(p.t,l.sourceFrames[k]/30);
    });
    if(files.length===3){
      assert.equal(v.statistics.right.knee[zero].n,3);
      assert.equal(v.statistics.right.knee[zero].variance,0);
      assert.equal(v.statistics.right.knee[zero].seconds,null);
      assert.equal(m.statistics.right.wrist[zero].n,3);
    }
  }
});

test('holds cannot conceal cuts, identity changes, occlusions, invalid clocks or freezes',()=>{
  for(const patch of [{trackId:'B'},{moving:true},{pan:true},{lm:null},{track:'occluded'},
    {reassociated:true},{selectionId:'B'},{identityReview:{}},{cut:true},{breakTrack:true},
    {timingIssue:'off-grid'},{duplicateOf:undefined},{mediaTime:null},{mediaTime:4/30}]){
    const c=clip(),{raw}=c.session;
    Object.assign(raw[5],patch);
    assert.equal(Chart.duplicateFrames(raw,30,0,12).has(5),false);
  }
  const c=clip(),{raw}=c.session;
  for(let i=5;i<=8;i++)Object.assign(raw[i],{repeat:true,duplicateOf:i-1});
  assert.equal(Chart.duplicateFrames(raw,30,0,10).size,0);
  const mark=c.source[34];
  Object.assign(raw[mark],{repeat:true,duplicateOf:mark-1});
  const q=Flow.build(c);
  assert.equal(q.flow.events.release,mark);
  assert.equal(q.flow.action.mark,null);
  assert.equal(q.flow.action.durationMs,null);
});

test('a hold beyond the trial boundary cannot shorten another trial or its missing tail',()=>{
  const c=clip(),{raw}=c.session,mark=c.source[34];
  const cut=mark+3;
  for(let i=cut;i<raw.length;i++)raw[i].trackId='B';
  raw[cut].cut=true;
  const {flow,chart}=Flow.build(c);
  assert.ok(flow.removed.every(i=>i<cut));
  assert.deepEqual(flow.frames.slice(-4),[mark+42,mark+43,mark+44,mark+45]);
  assert.ok(chart.lines[0].points.slice(flow.frames.indexOf(cut)).every(p=>!p));
  assert.deepEqual(flow.post.gaps.at(-1),{start:cut,end:mark+45,reason:'切镜或跟踪分段'});
});
