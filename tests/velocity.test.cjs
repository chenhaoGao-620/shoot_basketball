'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const Motion=require('../analysis'),Demo=require('../demo'),Group=require('../group-analysis');
const Velocity=require('../velocity');

function clip(id,start,count=1){
  const raw=structuredClone(Demo.raw.slice(75*start,75*(start+count)));
  raw.forEach((f,i)=>{f.t=i/30;f.track='tracked'});
  const session={raw,w:960,h:540,side:'right',hz:30,video:true};
  return {id,session,result:Motion.analyze(raw,960,540)};
}
const clips=n=>Array.from({length:n},(_,i)=>clip(i+1,i));
const at=(v,step,key='elbow',side='right')=>v.statistics[side][key][v.steps.indexOf(step)];
const check=(x,y)=>assert.ok(Number.isFinite(x)&&Math.abs(x-y)<1e-8,x+' != '+y);

test('the same shots recorded as one take and as separate files give signed differences on local clocks',()=>{
  const single=Group.build([clip(13,0,3)],true);
  single.chart.isGroup=false;
  const multi=Group.build(clips(3),true);
  const a=Velocity.build(single),b=Velocity.build(multi);
  assert.equal(a.isGroup,false);assert.equal(b.isGroup,true);
  assert.equal(a.velocity,true);assert.equal(a.hz,30);
  assert.equal(b.lines.length,3);assert.equal(b.allowed,true);
  assert.equal(b.selectedCount,3);
  assert.equal(b.units.variance,'(°/s)²');
  assert.ok(a.lines[1].anchor>b.lines[1].anchor);
  for(const [index,line] of b.lines.entries()){
    assert.equal(line.index,index);
    assert.equal(line.clipId,index+1);
    assert.equal(line.points[0],null);assert.equal(line.points.at(-1),null);
    for(const side of ['left','right']){
      for(const key of Object.keys(b.statistics[side])){
        const q=multi.chart.lines[index].points;
        const v=line.points[24][side][key];
        if(!Number.isFinite(v))continue;
        check(v,(q[25][side][key]-q[23][side][key])/(q[25].t-q[23].t));
        check(v,a.lines[index].points[24][side][key]);
      }
    }
  }
});

test('positive, negative and zero slopes, mean, unbiased variance, spread and deviations use the same shots',()=>{
  const data=Group.build(clips(4),true,[1]);
  const {lines,steps,hz}=data.chart;
  for(const [i,l] of lines.entries()){
    const slope=[120,0,-60,30][i];
    for(let j=0;j<steps.length;j++){
      l.points[j].right.elbow=100+slope*steps[j]/hz;
      l.points[j].left.elbow=90;
    }
  }
  const snapshot=structuredClone(data.chart);
  const v=Velocity.build(data),p=at(v,0);
  assert.deepEqual(snapshot,data.chart);
  assert.equal(p.n,3);
  check(p.mean,30);check(p.variance,8100);check(p.range,180);
  assert.deepEqual(Object.keys(p.deviations),['0','2','3']);
  check(p.deviations[0],90);check(p.deviations[2],-90);check(p.deviations[3],0);
  assert.equal(p.maxIndex,0);assert.equal(p.minIndex,2);
  assert.equal(at(v,0,'elbow','left').variance,0);
  assert.equal(at(v,0,'elbow','left').range,0);
  const summary=v.summary.right.elbow;
  assert.ok(summary.valid>=3&&summary.valid<summary.total);
  check(summary.peakRange,180);check(summary.averageVariance,8100);
  assert.equal(summary.peakMinIndex,2);assert.equal(summary.peakMaxIndex,0);
  assert.equal(v.lines[1].points[24].right.elbow,0);
});

test('a missing joint invalidates its entire three-sample stencil only, even with three other visible shots',()=>{
  const files=clips(4);
  files[0].session.raw[30].lm[16].visibility=.18;
  const data=Group.build(files,true),v=Velocity.build(data);
  for(const step of [-5,-4,-3]){
    const j=v.steps.indexOf(step);
    assert.equal(v.lines[0].points[j].right.elbow,null);
    const p=at(v,step);
    assert.equal(p.n,3);
    assert.equal(p.mean,null);assert.equal(p.variance,null);assert.equal(p.range,null);
    assert.deepEqual(p.deviations,{});
    assert.ok(Number.isFinite(at(v,step,'knee').mean));
    assert.ok(Number.isFinite(at(v,step,'elbow','left').mean));
  }
  assert.ok(Number.isFinite(at(v,-2).mean));
  assert.ok(Number.isFinite(at(Velocity.build(Group.build(files,true,[0])),-4).mean));
});

test('never bridge missing, repeated, small, moving or untracked frames, cuts or a discontinuous clock',()=>{
  for(const change of [{repeat:true},{moving:true},{small:true},{track:'switch'},{breakTrack:true},{cut:true},{lm:null}]){
    const files=clips(1);
    Object.assign(files[0].session.raw[30],change);
    const chart=Velocity.build(Group.build(files,true));
    // A cut marks the first frame of a new segment. The next centre may
    // already have three samples entirely on the new side of the cut.
    const invalid=change.cut||change.breakTrack?[19,20]:[19,20,21];
    for(const i of invalid)assert.equal(chart.lines[0].points[i],null);
  }
  const data=Group.build(clips(3),true);
  data.chart.lines[0].points[20].t+=1/30;
  const v=Velocity.build(data);
  for(const i of [19,20,21])assert.equal(v.lines[0].points[i],null);
});

test('reject one-sided jumps at either end, central spikes and out-of-range angles',()=>{
  const data=Group.build(clips(3),true);
  for(const values of [[5,100,110],[100,110,170],[100,129,102],[-1,2,4],[175,177,181]]){
    values.forEach((x,i)=>{data.chart.lines[1].points[23+i].right.elbow=x});
    const v=Velocity.build(data);
    assert.equal(v.lines[1].points[24].right.elbow,null);
    assert.equal(at(v,0).variance,null);
  }
});

test('unconfirmed, small, unaligned and cross-cut groups preserve isolated curves but do not pool them',()=>{
  const long=clip(1,0,4);
  long.session.raw[151].breakTrack=true;
  long.result=Motion.analyze(long.session.raw,960,540);
  for(const group of [Group.build([],true),Group.build(clips(3),false),Group.build(clips(2),true),Group.build([long],true)]){
    const v=Velocity.build(group);
    assert.equal(v.allowed,false);
    assert.equal(v.lines.length,group.rows.length);
    assert.ok(v.statistics.right.elbow.every(p=>p.mean===null&&p.variance===null));
    assert.equal(v.summary.right.elbow.valid,0);
    assert.equal(v.summary.right.elbow.averageVariance,null);
    assert.equal(v.summary.right.elbow.peakRange,null);
  }
  const group=Group.build(clips(4),true);
  const v=Velocity.build(group);
  assert.equal(at(v,-13).mean,null); // one rise starts exactly here
  assert.equal(at(v,7).mean,null);   // next frame is beyond follow-through
  assert.ok(Number.isFinite(at(v,0).mean));
  group.rows[3].values.follow=null;
  assert.equal(at(Velocity.build(group),0).mean,null);
});
