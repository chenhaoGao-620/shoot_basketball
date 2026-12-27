'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const Demo=require('../demo'),Motion=require('../analysis'),{build}=require('../group-analysis');

// Six different demo shots, cut before detection and re-clocked as local files.
function clip(id,start,count=1){
  const raw=structuredClone(Demo.raw.slice(start*75,(start+count)*75));
  raw.forEach((f,i)=>{f.t=i/30;f.track='tracked'});
  const session={raw,hz:30,w:960,h:540,side:'right',video:true};
  return {id,name:'片段'+id,session,result:Motion.analyze(raw,960,540)};
}
const clips=n=>Array.from({length:n},(_,i)=>clip(21+i,i));
const metric=(d,k)=>d.metrics.find(m=>m.key===k);
const at=(d,key,step,side='right')=>d.statistics[side][key][d.chart.steps.indexOf(step)];

test('local clocks, original pixel geometry and indexes survive pooling multiple shots per video',()=>{
  const files=[clip(9,0,2),{id:14,error:'解码失败'},clip(31,2),clip(51,3)];
  const last=files[3];
  // Same pixel geometry exported to a wider canvas with black bars.
  for(const f of last.session.raw)for(const p of f.lm)p.x=.25+p.x*.5;
  last.session.w*=2;
  last.result=Motion.analyze(last.session.raw,last.session.w,last.session.h);
  const d=build(files,true),zero=d.chart.steps.indexOf(0);
  assert.equal(d.reason,'');
  assert.equal(d.chart.isGroup,true);
  assert.deepEqual(d.rows.map(r=>[r.index,r.clipId,r.localIndex]),[[0,9,0],[1,9,1],[2,31,0],[3,51,0]]);
  assert.deepEqual(d.indices,[0,1,2,3]);
  assert.equal(new Set(d.chart.lines.map(l=>l.group)).size,3);
  for(const [i,l] of d.chart.lines.entries()){
    const row=d.rows[i],{w,h,raw}=files.find(f=>f.id===row.clipId).session;
    const f=raw[Math.round(30*row.shot.release)];
    assert.equal(l.index,i);
    assert.equal(l.anchor,f.t);
    assert.equal(l.points[zero].t,f.t);
    assert.equal(l.points[zero].right.elbow,Motion.frameMetrics(f,w,h,1).elbow);
  }
  assert.equal(d.chart.lines[0].anchor,d.chart.lines[2].anchor);
  assert.ok(d.chart.lines[1].anchor>d.chart.lines[2].anchor);
  assert.equal(d.overview.index,3);
  assert.match(d.overview.reason,/第 4 投/);
});

test('unconfirmed conditions, under three shots and failed clips never imply a verdict',()=>{
  const files=clips(3);
  const empty=clip(38,1);
  empty.result=Motion.analyze(empty.session.raw,960,540,'right',[]);
  for(const d of [build(files),build(files,true,[1]),build([files[0],{id:28},empty],true),build([],true)]){
    assert.ok(d.reason);
    assert.equal(d.overview.state,'unknown');
    assert.equal(d.metrics.length,9);
    assert.ok(d.metrics.every(m=>m.mean===null&&m.variance===null));
    assert.equal(at(d,'elbow',0).mean,null);
    assert.equal(at(d,'knee',0).variance,null);
  }
  assert.equal(at(build(files),'elbow',0).n,3);
  assert.equal(build([empty],true).chart.lines.length,0);
});

test('sample variance uses n-1; metrics and time-resolved curves have independent coverage',()=>{
  const files=clips(4);
  for(let i=0;i<4;i++)files[i].result.shots[0].elbow=80+10*i;
  files[3].result.shots[0].hip=null;
  const d=build(files,true,[3]),elbow=metric(d,'elbow');
  assert.equal(elbow.n,3);assert.equal(elbow.mean,90);assert.equal(elbow.variance,100);
  assert.equal(d.rows.length,4);
  assert.equal(d.rows[3].excluded,true);
  assert.equal(d.chart.lines.length,4);
  const point=at(d,'elbow',0);
  const values=d.indices.map(i=>d.chart.lines[i].points[24].right.elbow);
  const mean=values.reduce((a,b)=>a+b)/3;
  assert.equal(point.mean,mean);
  assert.equal(point.variance,values.reduce((s,v)=>s+(v-mean)**2,0)/2);
  const all=build(files,true);
  assert.equal(metric(all,'hip').n,3);
  assert.equal(metric(all,'elbow').n,4);
  assert.equal(metric(all,'coordination').mean,null);
  assert.equal(at(all,'knee',-24).mean,null);
  assert.equal(at(all,'knee',12).mean,null);
  assert.equal(at(all,'knee',-6).n,4);
});

test('a missing point blocks that angle only, with no borrowing from other files or sides',()=>{
  const files=clips(4);
  files[0].session.raw[31].lm[16].visibility=.53;
  const d=build(files,true);
  const gap=at(d,'elbow',-3);
  assert.equal(gap.n,3);assert.equal(gap.mean,null);assert.equal(gap.variance,null);
  assert.ok(Number.isFinite(at(d,'elbow',-3,'left').variance));
  assert.ok(Number.isFinite(at(d,'knee',-3).mean));
  assert.ok(Number.isFinite(at(d,'elbow',-4).mean));
  assert.ok(Number.isFinite(at(build(files,true,[0]),'elbow',-3).mean));
});

test('manual conflict, moving camera, disputed identity and repeated anchor cannot be confirmed away',()=>{
  const files=clips(6);
  Object.assign(files[1].result.shots[0],{manual:true,window:[0,.6]});
  files[2].result.shots[0].moving=true;
  files[3].session.raw[28].track='switch';
  files[4].session.raw[34].repeat=true;
  files[5].session.raw[33].cut=true;
  const d=build(files,true);
  assert.deepEqual(d.indices,[0]);
  assert.ok(d.rows.slice(1).every(r=>!r.eligible&&r.reason));
  assert.ok(d.chart.lines.slice(1).every(l=>l.check));
  assert.equal(d.chart.lines[4].points[24],null);
  assert.equal(d.overview.state,'unknown');
});

test('cannot silently combine different continuous tracks in one file',()=>{
  const a=clip(100,0,4);
  a.session.raw[151].breakTrack=true;
  a.result=Motion.analyze(a.session.raw,960,540);
  const files=[a,clip(42,4)];
  const all=build(files,true);
  assert.match(all.reason,/连续片段/);
  assert.equal(metric(all,'elbow').mean,null);
  const matched=build(files,true,[0,1]);
  assert.deepEqual(matched.indices,[2,3,4]);
  assert.equal(matched.reason,'');
  assert.ok(Number.isFinite(metric(matched,'elbow').mean));
  assert.equal(matched.overview.index,3);
});

test('a weakly visible knee reduces tempo coverage without removing the reliable upper-body marker',()=>{
  const files=clips(4);
  files[1].session.raw[30].lm[26].visibility=.54;
  const d=build(files,true);
  assert.equal(metric(d,'tempo').n,3);
  assert.equal(metric(d,'elbow').n,4);
  assert.equal(at(d,'knee',-4).mean,null);
  assert.equal(at(d,'elbow',0).n,4);
  assert.ok(Number.isFinite(at(d,'elbow',0).variance));
  assert.equal(d.overview.count,3);
});

test('different sampling rates or shooting sides must be resolved before pooling',()=>{
  for(const patch of [{hz:15},{side:'left'}]){
    const files=clips(3);
    Object.assign(files[2].session,patch);
    assert.throws(()=>build(files,true),/统一/);
  }
});
