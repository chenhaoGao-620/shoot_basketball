const {test}=require('node:test'),assert=require('node:assert/strict');
const {trackGuard,backgroundShift}=require('../pose');
const w=48,h=64;
function court(seed){
 let v=seed;
 const data=Uint8Array.from({length:12*16},()=>{v=(1664525*v+1013904223)>>>0;return v>>>24});
 return Uint8Array.from({length:w*h},(_,i)=>data[Math.floor(i%w/4)+12*Math.floor(i/(w*4))]);
}
test('a large coherent camera shift needs support from separate, textured regions',()=>{
 const a=court(2984),b=court(3168);
 const dx=-2,dy=10,pan=Uint8Array.from(b);
 for(let y=dy;y<h;y++)for(let x=0;x<w+dx;x++)pan[y*w+x]=a[(y-dy)*w+x-dx];
 assert.deepEqual(backgroundShift(a,pan,w,h),{x:dx/w,y:dy/h});
 assert.equal(backgroundShift(a,b,w,h),null);
 const half=Uint8Array.from(b,(v,i)=>i%w<w/2?pan[i]:v);
 assert.equal(backgroundShift(a,half,w,h),null);
 assert.equal(backgroundShift(a,a,w,h),null);
 assert.equal(backgroundShift(a,new Uint8Array(w*h).fill(90),w,h),null);
});
test('a pan does not excuse a switch, missed frame or definite cut',()=>{
 const seed={x:500,y:350,color:[53,57,44],size:120};
 const pan={x:-12,y:135},next={...seed,x:488,y:485};
 assert.equal(trackGuard(seed,30)(next),'switch');
 assert.equal(trackGuard(seed,30)(next,false,pan),'tracked');
 for(const other of [{...next,x:688},{...next,size:58},{...next,color:[200,200,200]}]){
  const guard=trackGuard(seed,30);
  assert.equal(guard(other,false,pan),'switch');
  assert.equal(guard(next,false,pan),'switch');
 }
 assert.equal(trackGuard(seed,30)(next,true,pan),'cut');
 const guard=trackGuard(seed,30);
 assert.equal(guard(null),'occluded');
 assert.equal(guard(next,false,pan),'lost');
});

test('a tracked pan may veto only a pose jump with consistent torso geometry',()=>{
 const {analyze}=require('../analysis');
 const make=(t,dy)=>{
  const lm=Array(33).fill(null);
  function set(id,x,y){lm[id]={x,y:y+dy,visibility:.96}}
  set(11,.47,.40);set(12,.52,.40);set(23,.47,.65);set(24,.52,.65);
  if(!dy){set(14,.59,.43);set(16,.56,.35)}
  else{set(14,.54,.27);set(16,.56,.14)}
  return {t,lm,track:'tracked',moving:true,...(dy?{pan:{x:0,y:dy}}:{})};
 };
 const check=(patch,expected=2)=>{
  const a=make(0,0),b=make(1/30,.12);
  patch(a,b);
  const d=analyze([a,b],1000,800,'right');
  assert.equal(d.segments.length,expected);
  assert.equal(d.segments[0].moving,true);
  assert.equal(d.shots.length,0);
 };
 check(()=>{},1);
 check((a,b)=>delete b.pan);
 check((a,b)=>b.cut=true);
 check((a,b)=>b.breakTrack=true);
 check((a,b)=>b.track='switch');
 check((a,b)=>b.lm[23].x+=.15);
 check((a,b)=>b.lm[11].visibility=.4);
 check((a,b)=>b.pan.y=-.12);
 check((a,b)=>b.t=.28);
});
