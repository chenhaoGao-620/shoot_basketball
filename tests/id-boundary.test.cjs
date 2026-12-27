'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const Demo=require('../demo'),Motion=require('../analysis'),ShotChart=require('../shot-chart');
const Curves=require('../curves'),Group=require('../group-analysis'),Velocity=require('../velocity'),Linear=require('../linear');

// Intentionally retain the previous detection after changing the raw track.
// The consumers must be safe even if a stale segment spans a new boundary.
function clip(id=1,trackId='player-A'){
  const raw=structuredClone(Demo.raw);
  raw.forEach(f=>{f.track='tracked';f.trackId=trackId});
  const session={raw,w:960,h:540,hz:30,side:'right',video:true,sameConditions:true};
  const result=Motion.analyze(raw,960,540);
  const calibration={t:0,top:{x:425,y:155},foot:{x:410,y:470},trackId};
  return {id,session,result,calibration};
}

test('an ID change alone truncates the raw trace and every three-frame derivative at that boundary',()=>{
  const c=clip(),{result,session:s}=c;
  const mark=Math.round(result.shots[0].release*s.hz);
  s.raw[mark-4].trackId='another-player';
  const d=Group.build([c],true),line=d.chart.lines[0],zero=d.chart.steps.indexOf(0);
  assert.equal(line.trackStart,mark-3);
  assert.equal(line.trackId,'player-A');
  assert.equal(line.discontinuous,true);
  assert.ok(line.points.slice(0,zero-3).every(p=>p===null));
  assert.ok(Number.isFinite(line.points[zero-3].right.elbow));
  assert.equal(Velocity.build(d).lines[0].points[zero-3],null);
  assert.equal(d.rows[0].eligible,false);
  assert.ok(Object.values(d.rows[0].values).every(v=>v===null));
  assert.ok(!Curves.analyze(result,s,0,'rise').indices.includes(0));
  assert.ok(!Curves.analyze(result,s,0,'finish').indices.includes(0));
  const manual=ShotChart.build(result,s,[(mark-5)/s.hz]);
  assert.ok(manual.lines[0].points.every(p=>p===null));
});

test('missing observations and same-ID reassociation both start a fresh run, even with incomplete flags',()=>{
  for(const patch of [
    {trackId:null,track:'occluded',lm:null},
    {trackId:' '},{trackId:undefined},{lm:null},{track:'lost'},
    {reassociated:true,breakTrack:true},{reassociated:true},{breakTrack:true}
  ]){
    const c=clip(),s=c.session;
    Object.assign(s.raw[30],patch);
    const d=Group.build([c],true);
    assert.ok(ShotChart.trackRuns(s)[34]>=30);
    assert.equal(d.chart.lines[0].points[d.chart.steps.indexOf(-5)],null);
    assert.ok(!d.indices.includes(0));
    assert.ok(Linear.build(d,[c],189).lines[0].points.every(p=>p===null));
  }
});

test('invalid release ID or stale shot identity suppresses all timestamps of that trial',()=>{
  for(const stale of [true,false]){
    const c=clip(),s=c.session;
    if(stale)c.result.shots[0].trackId='someone-else';
    else s.raw[34].trackId=null;
    const d=Group.build([c],true);
    assert.equal(d.chart.lines[0].trackId,null);
    assert.ok(d.chart.lines[0].points.every(p=>p===null));
    assert.ok(Velocity.build(d).lines[0].points.every(p=>p===null));
    assert.ok(!d.indices.includes(0));
    assert.ok(!Curves.analyze(c.result,s,0).indices.length);
  }
});

test('a missing load marker cannot hide an ID transition adjacent to the release',()=>{
  const c=clip();
  c.result.shots[0].load=null;
  c.session.raw[33].trackId='other';
  const d=Group.build([c],true);
  assert.equal(d.rows[0].eligible,false);
  assert.equal(d.chart.lines[0].discontinuous,true);
  assert.equal(d.rows[0].values.elbow,null);
});

test('a stale segment cannot silently pool two actors or bridge interrupted runs of the same actor',()=>{
  for(const actorChanged of [true,false]){
    const c=clip(),s=c.session;
    if(actorChanged){
      s.raw.slice(65).forEach(f=>{f.trackId='B'});
      // The old shots still carry A's ID. Reject all mismatched observations.
      assert.deepEqual(Curves.analyze(c.result,s,1).indices,[]);
      // Next consider correct shot IDs but stale, overly long segment bounds.
      c.result.shots.slice(1).forEach(shot=>{shot.trackId='B'});
    }
    else Object.assign(s.raw[65],{breakTrack:true,reassociated:true});
    assert.deepEqual(Curves.analyze(c.result,s,0).indices,[0]);
    assert.deepEqual(Curves.analyze(c.result,s,1).indices,[1,2,3,4,5]);
    const d=Group.build([c],true);
    assert.match(d.reason,/连续片段/);
    assert.equal(d.statistics.right.elbow[24].mean,null);
    assert.equal(Velocity.build(d).allowed,false);
    const selected=Group.build([c],true,[0]);
    assert.equal(selected.reason,'');
    assert.ok(Number.isFinite(selected.statistics.right.elbow[24].mean));
    const linear=Linear.build(selected,[c],189);
    assert.equal(linear.allowed,false);
    assert.ok(linear.lines[0].points.some(Boolean));
    assert.ok(linear.lines.slice(1).every(l=>l.points.every(p=>p===null)));
  }
});

test('calibration cannot cross an ID gap outside the shot, or be reused after reselection',()=>{
  for(const scenario of ['gap','new-id','old-calibration','changed-since-analysis']){
    const c=clip(),s=c.session;
    if(scenario==='gap')s.raw[7].lm=null;
    if(scenario==='new-id')s.raw[7].trackId='B';
    if(scenario==='old-calibration')c.calibration.trackId='old-id';
    const d=Group.build([c],true);
    if(scenario==='changed-since-analysis'){
      s.raw.forEach(f=>{f.trackId='replacement'});
      c.calibration.trackId='replacement';
    }
    const v=Linear.build(d,[c],189);
    assert.equal(v.allowed,false);
    assert.ok(v.lines.every(l=>l.points.every(p=>p===null)));
    assert.ok(v.issues.length);
  }
});

test('IDs are local to each file, not global identity credentials; no-ID legacy samples still work',()=>{
  const clips=[clip(17,'A'),clip(23,'B')];
  const d=Group.build(clips,true);
  assert.equal(d.reason,'');
  assert.equal(d.indices.length,12);
  assert.equal(Linear.build(d,clips,189).allowed,true);
  const session={raw:Demo.raw,w:960,h:540,hz:30,side:'right',sameConditions:true};
  const r=Motion.analyze(Demo.raw,960,540);
  assert.equal(ShotChart.trackRuns(session),null);
  assert.equal(ShotChart.build(r,session).lines.length,6);
  assert.equal(Curves.analyze(r,session).indices.length,6);
});

test('browser globals resolve even though curves.js precedes shot-chart.js in the offline page',()=>{
  const ctx=vm.createContext({});
  for(const module of ['analysis','coach','stages','curves','shot-chart','group-analysis','velocity','shot-flow','calibration','linear']){
    vm.runInContext(fs.readFileSync(path.join(__dirname,'..',module+'.js'),'utf8'),ctx);
  }
  const c=clip();
  c.session.raw[30].trackId='foreign';
  assert.ok(!ctx.Curves.analyze(c.result,c.session,0).indices.includes(0));
  const d=ctx.GroupAnalysis.build([c],true);
  assert.equal(ctx.Velocity.build(d).lines[0].points[d.chart.steps.indexOf(-3)],null);
  assert.ok(ctx.Linear.build(d,[c],189).lines[0].points.every(p=>p===null));
});
