'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const Motion=require('../analysis'),Demo=require('../demo'),Group=require('../group-analysis');
const Linear=require('../linear');

function clip(id,start=0,count=1,scale=1){
  const raw=structuredClone(Demo.raw.slice(75*start,75*(start+count)));
  raw.forEach((f,i)=>{f.t=i/30;f.track='tracked'});
  const session={raw,w:960*scale,h:540*scale,hz:30,video:true,side:'right'};
  const calibration={top:{x:425*scale,y:155*scale},foot:{x:410*scale,y:470*scale},t:0};
  return {id,session,calibration,result:Motion.analyze(raw,session.w,session.h)};
}
const sample=n=>Array.from({length:n},(_,i)=>clip(15+i,i));
const close=(a,b)=>assert.ok(Number.isFinite(a)&&Math.abs(a-b)<1e-8,a+' != '+b);

// Controlled trajectories in a three-frame window of an already located shot.
// Body + background can translate; only the right wrist has relative motion.
function shift(c,k){
  const {raw,w,h,hz}=c.session;
  const mid=Math.round(c.result.shots[0].release*hz);
  const pose=structuredClone(raw[mid].lm);
  for(let dt=-1;dt<=1;dt++){
    raw[mid+dt].lm=pose.map((p,i)=>({...p,
      x:p.x+(21+(i===16?k*3:0))*dt/w,
      y:p.y+(-8+(i===16?k*4:0))*dt/h
    }));
  }
}

test('a common image translation cancels; relative speed uses the two-dimensional difference and fixed pixel scale',()=>{
  const c=clip(1),d=Group.build([c],true);
  shift(c,0);
  const still=Linear.build(d,[c],189);
  assert.equal(still.velocity,false);
  assert.equal(still.linear,true);
  assert.equal(still.units.value,'m/s');
  assert.equal(still.units.variance,'(m/s)²');
  assert.equal(still.calibrations[0].heightPixels,315);
  close(still.calibrations[0].metresPerPixel,.006);
  for(const side of ['left','right'])for(const key of Object.keys(still.names)){
    assert.equal(still.lines[0].points[24][side][key],0);
  }
  shift(c,1);
  const rel=Linear.build(d,[c],189);
  close(rel.lines[0].points[24].right.wrist,.9); // 5 px per sample × 30 Hz × 0.006 m/px.
  close(rel.lines[0].points[24].left.wrist,0);
  close(rel.lines[0].points[24].right.elbow,0);
  assert.equal(rel.lines[0].points[0],null);
  assert.equal(rel.lines[0].points.at(-1),null);
  shift(c,-1);
  close(Linear.build(d,[c],189).lines[0].points[24].right.wrist,.9);
  close(Linear.build(d,[c],168).lines[0].points[24].right.wrist,.8);
});

test('one file and three separately calibrated local clocks, including a different image resolution, agree',()=>{
  const single=[clip(1,0,3)],multi=[clip(13),clip(26,1,1,2),clip(37,2)];
  const d=Group.build(single,true);d.chart.isGroup=false;
  const a=Linear.build(d,single,189),b=Linear.build(Group.build(multi,true),multi,189);
  assert.deepEqual(a.issues,[]);assert.deepEqual(b.issues,[]);
  assert.equal(a.isGroup,false);assert.equal(b.isGroup,true);
  assert.equal(b.selectedCount,3);assert.equal(b.allowed,true);
  assert.deepEqual(b.lines.map(l=>l.clipId),[13,26,37]);
  assert.ok(a.lines[1].anchor>b.lines[1].anchor);
  close(b.calibrations[1].metresPerPixel,.003);
  for(let i=0;i<3;i++){
    for(const side of ['left','right'])for(const key of Object.keys(b.names)){
      close(a.lines[i].points[24][side][key],b.lines[i].points[24][side][key]);
    }
  }
  close(a.statistics.left.shoulder[24].mean,b.statistics.left.shoulder[24].mean);
});

test('relative speed summaries and deviations require all selected shots in a shared phase',()=>{
  const files=sample(4),data=Group.build(files,true,[3]);
  files.forEach((c,i)=>shift(c,i+1));
  const v=Linear.build(data,files,189),p=v.statistics.right.wrist[24];
  assert.equal(p.n,3);
  close(p.mean,1.8);close(p.variance,.81);close(p.range,1.8);
  close(p.deviations[0],-.9);close(p.deviations[1],0);close(p.deviations[2],.9);
  assert.equal(p.deviations[3],undefined);
  assert.equal(p.minIndex,0);assert.equal(p.maxIndex,2);
  assert.ok(v.summary.right.wrist.valid>0);
  assert.equal(v.statistics.right.wrist[1].mean,null);
  assert.equal(v.statistics.left.knee[31].mean,null);
  for(const g of [{...data,confirmed:false},Group.build(files,true,[0,1])]){
    const unknown=Linear.build(g,files,189);
    assert.equal(unknown.allowed,false);
    assert.equal(unknown.statistics.right.wrist[24].mean,null);
    assert.equal(unknown.summary.left.shoulder.averageVariance,null);
  }
});

test('no fabricated height or missing calibration; one uncalibrated video cannot borrow another video scale',()=>{
  const files=sample(4),d=Group.build(files,true);
  for(const height of [null,0,-20,undefined,Infinity]){
    const missing=Linear.build(d,files,height);
    assert.equal(missing.allowed,false);
    assert.ok(missing.lines.every(l=>l.points.every(p=>p===null)));
    assert.match(missing.issues[0],/身高/);
  }
  delete files[1].calibration;
  const v=Linear.build(d,files,189);
  assert.equal(v.allowed,false);
  assert.equal(v.statistics.right.knee[24].n,3);
  assert.equal(v.statistics.right.knee[24].mean,null);
  assert.ok(v.lines[1].points.every(p=>p===null));
  assert.ok(Number.isFinite(v.lines[2].points[24].right.knee));
  assert.match(v.issues.join(),/第 2 段.*标定/);
  const selected=Linear.build(Group.build(files,true,[1]),files,189);
  assert.ok(Number.isFinite(selected.statistics.right.knee[24].mean));
  files[1].calibration={top:{x:400,y:420},foot:{x:400,y:420},t:0};
  assert.equal(Linear.build(d,files,189).calibrations[1].valid,false);
});

test('wrist occlusion is local to that wrist; either hip missing suppresses every relative speed for this window',()=>{
  const files=sample(4),data=Group.build(files,true);
  const frame=files[0].session.raw[30];
  frame.lm[16].visibility=.4;
  const limb=Linear.build(data,files,189);
  for(const j of [19,20,21]){
    assert.equal(limb.lines[0].points[j].right.wrist,null);
    assert.equal(limb.statistics.right.wrist[j].mean,null);
    assert.equal(limb.statistics.right.wrist[j].n,3);
    assert.ok(Number.isFinite(limb.statistics.left.wrist[j].mean));
    assert.ok(Number.isFinite(limb.lines[0].points[j].right.elbow));
  }
  frame.lm[23].visibility=.4;
  const hip=Linear.build(data,files,189);
  for(const j of [19,20,21])assert.equal(hip.lines[0].points[j],null);
  assert.match(hip.issues.join(),/双髋/);
});

test('do not transfer a scale through cuts, camera movement or a track break; reject repeats, zoom jumps and spikes',()=>{
  for(const issue of [{moving:true},{pan:{x:3,y:2}},{cut:true},{breakTrack:true},{track:'switch'}]){
    const files=sample(1),d=Group.build(files,true);
    Object.assign(files[0].session.raw[12],issue);
    const blocked=Linear.build(d,files,189);
    assert.ok(blocked.lines[0].points.every(p=>p===null));
    assert.match(blocked.issues.join(),/切镜|中断|运镜/);
  }
  const files=sample(1),d=Group.build(files,true);
  const f=files[0].session.raw[31];
  f.repeat=true;
  assert.equal(Linear.build(d,files,189).lines[0].points[22],null);
  delete f.repeat;
  f.lm[16].x+=.22;
  assert.equal(Linear.build(d,files,189).lines[0].points[22].right.wrist,null);
  for(const id of [11,12])f.lm[id].y-=.12;
  const zoom=Linear.build(d,files,189);
  assert.equal(zoom.lines[0].points[22],null);
  assert.match(zoom.issues.join(),/焦距/);
});
