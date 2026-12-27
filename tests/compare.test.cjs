'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {width:w,height:h,raw}=require('../demo');
const {analyze}=require('../analysis');
const {compare}=require('../compare');
const right={w,h,raw,side:'right',hz:30};
const {shots}=analyze(raw,w,h);
const a=shots[0],b=shots[3];
function blocked(result,reason){
  assert.equal(result.state,'blocked');
  assert.match(result.reason,reason);
  assert.deepEqual(result.rows,[]);
  assert.equal(result.cue,null);
}
function altered(change){
  // Keep the original shot summaries. The comparison must independently
  // check raw observations, even if an angle is already present.
  const copy=structuredClone(raw.slice(0,65));
  copy.forEach((frame,i)=>change(frame,i));
  return {...right,raw:copy};
}

test('the same action needs an explicit view check and generates no corrective cue',()=>{
  const unchecked=compare(right,a,right,a);
  assert.equal(unchecked.state,'unconfirmed');
  assert.deepEqual(unchecked.rows,[]);
  assert.equal(unchecked.cue,null);
  const result=compare(right,a,right,a,true);
  assert.equal(result.state,'close');
  assert.equal(result.usable,5);
  assert.equal(result.cue,null);
  assert.ok(result.rows.every(row=>row.delta===0));
});

test('swapping reference and own shot reverses the differences and the adjustment',()=>{
  const own=compare(right,b,right,a,true);
  const reverse=compare(right,a,right,b,true);
  assert.equal(own.state,'different');
  assert.equal(own.cue.key,'elbow');
  assert.equal(own.cue.phase,'release');
  assert.match(own.reason,/更弯/);
  assert.match(reverse.reason,/更直/);
  assert.notEqual(reverse.cue.drill,own.cue.drill);
  for(const row of own.rows){
    assert.equal(row.delta,b[row.key]-a[row.key]);
    assert.equal(row.delta,-reverse.rows.find(r=>r.key===row.key).delta);
  }
  assert.match(own.rows.find(r=>r.key==='knee').description,/更浅/);
  assert.match(reverse.rows.find(r=>r.key==='tempo').description,/更慢/);
});

test('left and right use corresponding shooting arms at separate sampling rates',()=>{
  const left={...right,side:'left',hz:15,raw:raw.filter((_,i)=>i%2===0).map(({lm,t})=>{
    const mirrored=lm.map((p,i)=>{
      if(i<11)return p;
      const other=lm[i%2?i+1:i-1];
      return {...other,x:1-other.x};
    });
    return {t,lm:mirrored};
  })};
  const ls=analyze(left.raw,w,h,'left').shots;
  const match=compare(left,ls[0],right,a,true);
  assert.equal(match.state,'close');
  assert.equal(match.usable,5);
  assert.equal(compare(right,a,left,ls[3],true).state,'different');
  const i=Math.round(ls[0].release*left.hz);
  left.raw[i].lm[15].visibility=.2;
  blocked(compare(left,ls[0],right,a,true),/我的视频.*可见性/);
});

test('user confirmation cannot override suspect views, missing trunk or movement',()=>{
  const changed=altered(f=>{f.lm[11].x+=.03;f.lm[23].x+=.03});
  const wide=altered(f=>{f.lm[11].x+=.09;f.lm[23].x+=.09});
  const masked=altered(f=>{f.lm[23].visibility=.1});
  blocked(compare(right,a,changed,a,true),/视角/);
  blocked(compare(wide,a,wide,a,true),/视角/);
  blocked(compare(right,a,masked,a,true),/参考视频.*双髋/);
  blocked(compare(right,{...a,moving:true},right,b,true),/我的视频.*移动/);
});

test('an unreviewed, absent, truncated or implausible mark never yields corrections',()=>{
  for(const patch of [{review:true},{candidate:true},{quality:.59},{small:true},{nearEnd:true},
                      {manual:true,height:.04},{manual:true,elbow:null,missing:['肘','腕']}]){
    blocked(compare(right,a,right,{...b,...patch},true),/参考视频/);
  }
  blocked(compare(right,null,right,b,true),/我的视频.*出手/);
});

test('a single good release frame without adjacent support cannot license an elbow comparison',()=>{
  const i=Math.round(a.release*right.hz);
  const masked=altered((f,k)=>{if(Math.abs(i-k)===1)f.lm[14].visibility=.55});
  const repeated=altered((f,k)=>{if(Math.abs(i-k)===1)f.repeat=true});
  blocked(compare(right,b,masked,a,true),/参考视频.*可见性/);
  blocked(compare(repeated,a,right,b,true),/我的视频.*可见性/);
});

test('missing load evidence suppresses derived knee, hip and tempo rows only',()=>{
  const i=Math.round(a.load*right.hz);
  const missing=altered((f,k)=>{if(i===k)f.lm[28].unreliable=true});
  const result=compare(missing,a,right,b,true);
  assert.equal(result.usable,2);
  assert.equal(result.cue.key,'elbow');
  for(const key of ['hip','knee','tempo']){
    const row=result.rows.find(r=>r.key===key);
    assert.ok(row.unknown);
    assert.equal(row.delta,undefined);
    assert.equal(row.description,undefined);
  }
});

test('timing differences below the combined sampling interval do not trigger a cue',()=>{
  const src={...right,hz:15,raw:raw.filter((_,i)=>i%2===0)};
  const shot=analyze(src.raw,w,h).shots[0];
  const result=compare(src,shot,src,{...shot,tempo:shot.tempo+120},true);
  assert.equal(result.state,'close');
  assert.equal(result.cue,null);
  assert.ok(result.rows.find(r=>r.key==='tempo').limit>=133);
});
test('a gap between clear endpoints leaves the temporal comparison unknown',()=>{
  const gap=altered((f,i)=>{if(i===26)f.lm[28].visibility=.2});
  const rows=compare(gap,a,right,a,true).rows;
  assert.match(rows.find(r=>r.key==='tempo').unknown,/连续/);
  assert.equal(rows.find(r=>r.key==='knee').delta,0);
  blocked(compare(right,a,right,{...a,manual:true,window:[.4,.8]},true),/标记/);
});
