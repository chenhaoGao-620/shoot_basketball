/* Original procedural example. Every landmark, frame, and shot is synthetic. */
(function (root) {
  'use strict';
  const W = 960, H = 540, cycle = 2.5;
  const settings = [
    // Knee at load, body tilt, elbow at release, arm elevation, load time, jump
    [112, 21, 161, 47, .54, 29],
    [115, 19, 158, 48, .51, 30],
    [111, 20, 163, 46, .55, 28],
    [129, 16, 146, 40, .42, 24],
    [110, 22, 160, 47, .56, 30],
    [114, 21, 158, 48, .53, 29]
  ];
  const duration = cycle * settings.length;
  const releases = settings.map((_,i) => 1.1 + cycle*i);
  const rad = Math.PI / 180;
  const clamp = u => Math.max(0, Math.min(1, u));
  const ease = x => (x=clamp(x), x*x*(3-2*x));
  const interp = (x,y,u) => x + u*(y-x);
  const plus = (a,x,y) => ({x:a.x+x,y:a.y+y});
  const segment = (a,len,deg) => plus(a,len*Math.cos(deg*rad),len*Math.sin(deg*rad));
  const mix = (a,b,t) => ({x:interp(a.x,b.x,t),y:interp(a.y,b.y,t)});
  const dist = (a,b) => Math.hypot(a.x-b.x,a.y-b.y);
  const dir = (a,b) => Math.atan2(b.y-a.y,b.x-a.x)/rad;
  function ik(shoulder, target, len=54, fore=47) {
    const d=Math.min(len+fore,Math.max(Math.abs(len-fore),dist(shoulder,target)));
    const theta=Math.acos(Math.max(-1,Math.min(1,(len*len+d*d-fore*fore)/(2*len*d))));
    return segment(shoulder,len,dir(shoulder,target)+theta/rad);
  }
  function shotAt(seconds) {
    const k=Math.min(settings.length-1,Math.max(0,Math.floor(seconds/cycle)));
    const t=seconds-releases[k];
    const [knees,body,elbow,lift,load,h]=settings[k];
    const smooth=(from,to)=>ease((t-from)/(to-from));
    const dip=smooth(-.93,-load), liftLeg=smooth(-load,-.085), up=smooth(-load+.042,-.08);
    const absorb=smooth(.20,.395)-smooth(.395,.92);
    const flex=interp(interp(14,180-knees,dip),6,liftLeg)+8*smooth(.16,.30)+23*absorb;
    const back=interp(interp(6,body,dip),-2,up)+8*smooth(.18,.33)+6*absorb;
    const jump=h*Math.max(0,1-((t-.063)/.21)**2);
    const push=smooth(-.265,-.128)-smooth(.235,.355);
    const lean=flex*.377 - 3*up + 3*smooth(.2,.35);
    function leg(ankle,adj){
      const knee=segment(ankle,72,-90+lean+adj);
      return {ankle,knee,hip:segment(knee,74,-90+lean+adj-flex)};
    }
    const offset=4*smooth(-.147,.27)-4*smooth(.5,1);
    const ankle={x:411+9*push+offset,y:452-12*push-jump};
    const near=leg(ankle,0);
    const hip=near.hip;
    const farAnkle=plus(ankle,-33,-10);
    const farHip=plus(hip,-3,-5);
    const far={ankle:farAnkle,knee:ik(farAnkle,farHip,73,73),hip:farHip};
    const shoulder=segment(hip,84,-90+back);
    const farShoulder=plus(shoulder,17,-4);
    const head=plus(mix(shoulder,farShoulder,.5),4+back*.45,-33);
    const gather=smooth(-load-.04,-.19), fire=smooth(-.26,.048);
    const reach=smooth(-.289,.077);
    const pause=smooth(.34,.88);
    const finalFlex=180-elbow;
    const upperA=57-18*dip-50*gather-(lift-11+4.9)*reach+(lift+61.9)*pause;
    const curl=interp(interp(76,97,gather),finalFlex-6,fire)+8*smooth(.14,.38)+(74-finalFlex)*pause;
    const e=segment(shoulder,55,upperA);
    const wrist=segment(e,48,upperA-curl);
    const flick=smooth(-.058,.11);
    const ball=plus(wrist,22-10*gather+3*flick,-11-13*gather+3*flick);
    const touch=plus(ball,4,14);
    const lower=segment(farShoulder,88,56);
    const farWrist=mix(touch,lower,smooth(-.059,.46));
    const farElbow=ik(farShoulder,farWrist);
    const hand=interp(13-13*gather,66,flick)-53*pause;
    return {k,t,near,far,shoulder,farShoulder,head,e,wrist,hand,farElbow,farWrist,ball,push,back,curl,jump};
  }
  function sample(t){
    const {near:n,far:f,shoulder:s,farShoulder:z,head:h,e,wrist:w,hand,farElbow:g,farWrist:j,push}=shotAt(t);
    const pts=[
      plus(h,16,2),plus(h,11,-2),plus(h,12,-2),plus(h,12,-2),plus(h,8,-2),plus(h,10,-2),plus(h,10,-2),
      plus(h,1,1),plus(h,-7,1),plus(h,13,6),plus(h,12,6),
      z,s,g,e,j,w,plus(j,12,-5),segment(w,19,hand+10),plus(j,13,-10),segment(w,24,hand),
      plus(j,6,-3),segment(w,13,hand-15),
      f.hip,n.hip,f.knee,n.knee,f.ankle,n.ankle,
      plus(f.ankle,-7,12-4*push),plus(n.ankle,-7,12-4*push),
      plus(f.ankle,28-8*push,17+11*push),plus(n.ankle,28-8*push,17+11*push)
    ];
    return {t,lm:pts.map(({x,y},i)=>({x:x/W,y:y/H,visibility:i>10&&i%2===1?.82:.99}))};
  }
  const raw=Array.from({length:Math.round(duration*30)},(_,i)=>sample(i/30));
  // Canvas primitives, in logical pixels. Bone-local paths follow the pose
  // lengths so the actual motion and the reprojected landmarks stay aligned.
  let c;
  function grad(g, stops){
    stops.forEach((color,i)=>g.addColorStop(i/(stops.length-1),color));
    return g;
  }
  const linear=(x1,y1,x2,y2,...stops)=>grad(c.createLinearGradient(x1,y1,x2,y2),stops);
  const radial=(x,y,r,...stops)=>grad(c.createRadialGradient(x,y,0,x,y,r),stops);
  function shape(path,fill,stroke,weight=1){
    const p=typeof path==='string'?new Path2D(path):path;
    if(fill){c.fillStyle=fill;c.fill(p);}
    if(stroke){c.lineWidth=weight;c.strokeStyle=stroke;c.stroke(p);}
  }
  const rect=(x,y,w,h,color)=>{c.fillStyle=color;c.fillRect(x,y,w,h);};
  function oval(x,y,rx,ry,fill,stroke,weight){
    const p=new Path2D();p.ellipse(x,y,rx,ry,0,0,Math.PI*2);
    shape(p,fill,stroke,weight);
  }
  function line(x,y,u,v,color,w=1) {
    c.strokeStyle=color;c.lineWidth=w;c.beginPath();c.moveTo(x,y);c.lineTo(u,v);c.stroke();
  }
  function local(x,y,fn,deg=0,sx=1,sy=1){
    c.save();c.translate(x,y);c.rotate(deg*rad);c.scale(sx,sy);fn();c.restore();
  }
  function bone(a,b,len,fn){local(a.x,a.y,fn,dir(a,b)-90,1,dist(a,b)/len);}
  const ink='#181719',rim='#ff8134',ivory='#f8f2df';
  let gymCanvas;
  function gym(){
    rect(0,0,W,H,linear(0,0,0,408,'#0d0e11','#262629','#34302c','#18191d'));
    rect(0,0,W,390,radial(421,202,380,'#a17c4966','#a6774229','#221f1c00'));
    // Steel trusses, windows, acoustic wall and retractable seats.
    for(let x=-40;x<1000;x+=79){
      rect(x,0,4,335,'#06070a36');
      rect(x+5,5,1,280,'#ffe9ce12');
      line(x,0,x+40,72,'#100f124a',4);
      line(x+40,72,x+79,0,'#100f124a',4);
    }
    rect(0,60,W,14,'#0c0e125c');
    rect(0,62,W,1,'#ddd0ab1f');
    for(let x=-33;x<1000;x+=158){
      for(let j=0;j<4;j++){
        const pos=x+j*33;
        rect(pos,90,30,59,linear(0,90,0,149,'#ffdbad28','#ebd4b518','#ffe8c008'));
        rect(pos,118,30,2,'#0b10173d');
      }
      rect(x-3,149,136,3,'#100e123f');
      line(x+8,177,x+119,177,'#f1904d38',1.3);
    }
    for(let x of [48,319,590,861]){
      rect(x-50,0,160,164,radial(x+35,41,92,'#ffd1944b','#f39f5730','#c6814e00'));
      rect(x-2,39,77,4,'#d78948c4');
      rect(x,38,73,3,'#ffefd1');
      shape('M'+x+' 40 l-124 335 h300 l-108 -335Z',linear(0,40,0,375,'#ffedb911','#ffebb000'));
    }
    rect(0,230,W,140,'#12141790');
    for(let x=-14;x<W;x+=95){
      rect(x,230,90,120,linear(0,230,0,350,'#232327','#131416'));
      line(x+1,234,x+1,352,'#fddec717',1);
    }
    rect(0,226,W,5,'#15161b');
    rect(0,228,W,1,'#ffd6a028');
    for (let y=270,i=0;y<373;y+=19,i++) {
      rect(0,y,W,4,'#414046');
      rect(0,y+4,W,15,linear(0,y+4,0,y+19,'#101115','#242326'));
      for(let x=-3;x<W;x+=36){
        rect(x,y+1,33,1,'#a6886c55');
        rect(x+1,y+9,32,1,'#0d0e1155');
      }
    }
    for(let x of [89,658]){
      shape('M'+x+' 269h57l40 109h-135Z','#151619');
      for(let j=0;j<8;j++)line(x-j*5,270+j*14,x+56+j*5,270+j*14,'#3c3936',2);
    }
    rect(0,369,W,8,'#131519');
    // Varnished maple floor with distant window reflections.
    rect(0,377,W,164,linear(0,377,0,540,'#80583d','#946843','#594132','#261f21'));
    for(let x=-37;x<1000;x+=158){
      rect(x,377,123,163,linear(0,377,0,540,'#ffc9883c','#eca25311','#ae8c6300'));
      for(let j=0;j<4;j++)rect(x+31*j,377,3,163,'#110a050f');
    }
    let state=732;
    const rand=()=>((state=state*16807%2147483647)/2147483647);
    for(let i=0;i<1000;i++){
      let x=rand()*W,y=377+rand()*163;
      line(x,y,x+rand()*86,y,rand()>.5?'#351f151b':'#f5b77816',.35+rand()*.7);
    }
    for(let y=378;y<540;y+=(y-347)*.127){
      line(0,y,W,y,'#1d130e47',.7);
      for(let x=rand()*195;x<1000;x+=170)line(x,y,x+(x-480)*.065,y+(y-347)*.127,'#1d130e36',.8);
    }
    shape('M0 387H960 M0 402H629L960 455 M687 393L958 423 M330 540L523 405',null,'#f0d6aa74',2.6);
    shape('M581 401L952 456L960 540H691Z','#aa4b1e33');
    shape('M840 413 C610 404 518 422 545 461 S774 507 980 496',null,'#ead1acc0',3.5);
    shape('M0 406C192 410 214 426 -5 444',null,'#e7d2b287',3);
    rect(0,377,W,1,'#f1b77388');
    rect(0,0,W,H,radial(456,262,574,'#27252a00','#0f101514','#0506088c'));
    // A receding stanchion, side-on glass backboard and rim.
    shape('M981 179L860 87V69L982 130Z','#101115','#343233',3);
    shape('M958 148L865 101V96L963 141 M921 148L861 110V104L921 139','#45403b');
    shape('M834 48L883 72V177L834 153Z','#bbc2c32c','#121316',6);
    shape('M834 48L883 72V177L834 153Z',null,'#cfcbc58c',2);
    shape('M844 99L866 110V146L844 135Z',null,'#ede6da9e',2);
    shape('M834 52V99L873 71Z','#fff4de13');
    shape('M831 146L887 172V180L831 154Z','#2d2929');
    line(831,148,885,174,'#a36f4e',1.5);
    line(823,128,852,132,'#a74324',6);
    oval(805,128,27,5,null,'#ba4823',3.3);
  }
  function paintCourt(ctx){
    if(!gymCanvas){
      gymCanvas=typeof document!=='undefined'?document.createElement('canvas'):new OffscreenCanvas(W,H);
      gymCanvas.width=W*2;gymCanvas.height=H*2;
      c=gymCanvas.getContext('2d');c.scale(2,2);
      gym();
    }
    c=ctx;c.drawImage(gymCanvas,0,0,W,H);
  }
  function net(t){
    const wobble=Math.sin(Math.PI*clamp((t-.708)/.19));
    local(805,128,()=>{
      const mesh='#f0e4dba0';
      for(let i=0;i<10;i++){
        const x=-25+i*50/9;
        let start=x,prevY=3;
        for(let j=1;j<=5;j++){
          const y=j*8+3;
          const x1=x*(1-.48*j/5)+(j%2?((i%2?1:-1)*2.75):0)+j*wobble*2;
          line(start,prevY,x1,y,mesh,1.1);
          start=x1;prevY=y;
        }
      }
      for(let j=1;j<6;j++){
        const dx=(1-.48*j/5)*25;
        line(-dx+j*wobble*2,j*8+3,dx+j*wobble*2,j*8+3,'#e7dcce49',.8);
      }
      shape('M-27 0C-22 6 20 6 27 0',null,rim,3.1);
    },0,1,1+wobble*.19);
  }
  function legArt(n,push,far){
    bone(n.hip,n.knee,74,()=>{
      shape('M-15 -3Q-27 13 -18 38L-8 71L8 72Q12 46 17 25L12 -2Z',linear(-17,0,13,0,'#5a281c','#995034','#db8050','#ffb472'));
      shape('M-13 39L6 38L3 48L11 47L-6 60Z','#5d2b22a0');
      shape('M-14 42L14 36L11 45L-12 52Z','#252429');
    });
    bone(n.knee,n.ankle,72,()=>{
      shape('M-9 -10Q-1 -14 9 -8Q14 0 8 9L4 68L-6 67Q-3 56 -11 32Q-14 21 -9 13Z',linear(-13,0,10,0,'#57261e','#995134','#cf7b4c','#fdb376'));
      shape('M-8 8Q-13 24 -7 34L-3 20L5 7L-1 9Z','#7131249e');
      shape('M5 -6L7 2L0 6L7 7L10 1Z','#f8ae72');
      shape('M-11 35Q-1 38 6 35L5 71L-8 71Q-5 56 -11 35Z',linear(-11,0,7,0,'#958b81','#ddd8cb','#fff5df'));
      shape('M-11 39Q-1 42 6 39L6 43Q-1 46 -11 43Z','#202023');
      shape('M-10 45Q-1 48 6 45L6 47Q-1 50 -10 47Z',rim);
    });
    local(n.ankle.x,n.ankle.y,()=>{
      shape('M-10 -4Q-3 0 5 -4L10 -8Q15 5 28 8Q36 10 34 17Q29 23 -13 19L-14 12Z',linear(0,-5,0,19,'#343337','#151519','#0e0d0e'),ink);
      shape('M-11 -4L3 0L-3 5L-12 7Z M8 -5L10 -8L15 2L30 9L22 8L17 7Z',rim);
      shape('M-14 12L4 13L10 11L18 14L34 13L35 17Q25 23 1 20L-14 20Z',ivory);
      shape('M-14 16L8 18L0 21L-14 20Z M22 18L35 15L34 19L17 21Z',rim);
      shape('M-4 11L5 3L11 5L2 11Z','#f3e8cf');
      for(let i=0;i<3;i++)line(8+3*i,1+2*i,12+3*i,-2+2*i,'#f7dfba',1.25);
      if(far)shape('M-14 12L-10 -4L5 -4L10 -8L17 3L34 12L34 18L-14 20Z','#10101044');
    },24*push);
  }
  function shorts(p,far){
    const leg=far?p.far:p.near;
    bone(leg.hip,leg.knee,74,()=>{
      shape('M-18 -13L17 -11Q20 -1 19 6L20 20L16 24L20 27L18 42Q6 47 -20 44L-20 37L-25 36Q-31 23 -26 18Q-28 4 -18 -13Z',far?'#bba78e':linear(-26,0,18,0,'#7b7068','#cdc5b8','#fdf4e4','#fff9ee'),'#46342b',.9);
      shape('M-20 -8L-10 -8L-11 15L-17 43L-22 42L-21 37L-26 35Z M-16 35L18 36L18 42Q10 46 -20 44Z','#222328');
      shape('M-15 -11L-10 -10L-10 18L-17 40L18 39L18 42L-20 43L-14 15Z',rim);
      shape('M-10 0L11 2L-5 5L-9 17L-3 13L-10 30L-9 16Z M19 8L7 23L17 19L-2 29L15 25L10 32L20 27L16 24L21 20Z','#7b6d5d66');
      shape('M-6 31l7 -4l-2 6l-1 -3Z',ink);
    });
  }
  function jersey(p){
    const s=mix(p.shoulder,p.farShoulder,.36), hip=mix(p.near.hip,p.far.hip,.36);
    bone(s,hip,84,()=>{
      shape('M-18 3L-10 -6L4 -8L21 1L32 18Q31 27 26 34L21 53L24 58L19 64L22 79L-21 81L-26 73L-21 66L-25 54L-23 25Z',linear(-25,0,30,0,'#8d8179','#d1c6b8','#f4eedd','#fffbee','#ffeace'),'#3c2b25',1);
      shape('M-23 11Q-28 26 -18 40L-17 63L-21 79L-14 79L-10 66L-13 37Q-23 28 -17 11Z','#19191b');
      shape('M-18 14L-14 24L-13 37L-10 66L-14 79L-10 79L-7 62L-10 34Z',rim);
      shape('M-25 71L1 64L-13 65L11 54L-7 58L-12 37L-3 42L2 31L-9 21L-21 26L-18 56L-16 61Z M23 57L7 63L19 62L9 70L16 68L23 77L8 73L-21 78L23 80L20 63Z','#62594c55');
      shape('M-9 -5Q14 3 22 16L23 9L12 -3L5 -8Z','#161519');
      shape('M-6 -4Q18 5 22 16L18 8L10 -1Z',rim);
      shape('M-11 -6C-26 -4 -27 25 -11 32C6 38 17 20 10 5L6 2L2 -4Z','#201d20');
      shape('M-11 -6C-23 -2 -25 22 -11 29C3 34 12 19 8 7L2 -3Z',rim);
      shape('M-8 -5C-22 0 -21 22 -11 26C3 32 9 17 7 7L2 -3Z','#743927');
      shape('M8 25L25 21L24 24L8 28Z',rim);
      local(6,31,()=>{
        c.transform(.68,-.19,-.05,1,0,0);
        shape('M0 4L5 0H10V22H4V6L0 9Z M13 1L16 0H23L26 3V10L19 16V17H26V22H13V14L21 7V5H18V8H13Z','#1a191d','#e38349',.7);
      });
      shape('M-22 75Q0 80 22 74L23 80Q5 86 -22 81Z','#202023');
      shape('M-22 78Q0 83 22 77L22 79Q4 85 -22 80Z',rim);
    });
  }
  function portrait(p){
    const h=p.head, s=p.shoulder;
    const top=plus(h,-4,7),bottom=plus(s,9,6);
    bone(top,bottom,26,()=>{
      shape('M-8 -2L9 0L10 14L15 25Q5 21 -12 18L-9 13Z',linear(-10,0,15,0,'#633321','#a15538','#e78e59'));
      shape('M-7 15L7 3L11 17L3 14L-7 19Z','#763524');
    });
    local(h.x,h.y,()=>{
      shape('M-13 10Q-18 -5 -13 -13Q-6 -25 10 -17Q16 -12 15 -6L15 -1L19 4L15 6L16 10L14 12L14 16Q12 21 3 18L-8 14Z',linear(-16,0,17,0,'#683529','#9c4d2f','#ca6e43','#ffc086'),'#462b25',.65);
      shape('M-9 -9L7 -12L3 -3L2 7L10 12L4 16L-8 14L-11 2Z','#79362388');
      shape('M-15 11Q-19 6 -18 -8L-17 -16Q-14 -23 -4 -23L8 -22Q17 -23 16 -14L13 -11L4 -10L1 -5L-4 -4L-4 4Z',linear(0,-24,0,13,'#332823','#151316','#231819','#572c20'));
      for(let i=0;i<19;i++){
        const a=(188+i*9.4)*rad;
        oval(17*Math.cos(a),-13+9.5*Math.sin(a),1.5+i%3*.6,2+i%3*.6,i%3?'#211a1b':'#2a2021');
      }
      shape('M-7 6Q-13 -4 -5 -3Q-1 -3 -3 4L-4 7Z','#bf6d47');
      shape('M-9 -1Q-4 -3 -6 2L-5 4L-8 3Z','#7e3926');
      shape('M-3 2L2 7L8 10L15 9L14 12L14 16Q12 21 1 18L-5 14L-6 8L-2 10Z','#38211d');
      shape('M3 -4L11 -6L14 -5L13 -3L8 -3Z M7 -1L13 -2L12 0L10 1Z M15 3L18 4L14 5L12 4Z M10 8L16 8L15 10Z','#301c19');
      line(12,-1,12.7,-1.3,'#ffe8c5',.8);
      line(8,2,13,1,'#ed9a63',1.7);
      line(11,11,15,11,'#d47750',.8);
      line(-16,-6,-3,-8,'#56443b',.7);
    },-7+3*Math.sin(p.t*3));
  }
  function armTop(s,e,far){
    bone(s,e,55,()=>{
      shape('M-10 16Q-18 4 -10 -6Q-1 -17 10 -9Q17 -5 11 12Q14 24 10 31L7 45L7 56Q4 64 -6 60L-9 48Q-12 41 -12 33L-14 28Z',far?linear(-13,0,11,0,'#47241b','#965033','#b7734a'):linear(-14,0,12,0,'#702e20','#ac5532','#df8451','#f4aa6d'),'#542f23',.6);
      shape('M-14 7Q-11 -5 1 -8L8 -7L7 -10Q-5 -16 -12 -6L-15 3Z','#ffc18599');
      shape('M-10 5Q-10 17 4 22Q-7 17 -10 28L-5 42L-2 45L0 55L-7 53L-12 34L-13 28L-10 17Z','#6a31219e');
      shape('M9 9Q5 23 0 32L1 39L8 34L9 26L7 21Z','#fcac6988');
      shape('M-8 46Q-2 49 7 47L8 41Q-2 44 -10 40Z','#16161a');
      line(-9,43,7,44,'#453932',1.2);
    });
  }
  function forearm(e,w,far){
    bone(e,w,48,()=>{
      shape('M-7 -2Q-10 7 -8 15Q-8 21 -4 41L-5 49L5 49Q4 41 8 27Q12 15 9 9L5 -4Z',far?linear(-9,0,10,0,'#562b20','#8e4429','#cf8353'):linear(-9,0,10,0,'#743823','#b85c36','#df8852','#feb977'));
      shape('M-8 -1L-9 15L-5 34L-7 16L-3 22L-1 34L-1 24L-3 12L-2 3Z','#70332080');
      line(7,9,4,30,'#ec995e',1.6);
      if(!far){
        shape('M-5 38L5 38L5 44L-5 44Z',ivory);
        line(-5,42,5,42,rim,.9);
      }
    });
  }
  function hand(p,deg,far){
    local(p.x,p.y,()=>{
      shape('M-3 -4Q4 -5 11 -4L24 -7Q27 -6 24 -5L16 -1L27 -3Q29 -2 27 0L17 2L26 1Q28 2 25 4L14 5L21 6Q23 7 20 8L7 7L1 4L-4 3Z',far?'#af633e':linear(0,-5,0,8,'#ffb673','#d47c4e','#9c4a2b'),'#713322',.6);
      shape('M-2 -3Q6 -11 11 -11Q14 -11 10 -8L8 -4L14 -2L7 0Z',far?'#994e2e':'#e08d52');
    },deg);
  }
  function basketball(pos,r,spin){
    local(pos.x,pos.y,()=>{
      // The ball seams rotate independently of the light source.
      oval(0,0,19,19,radial(5,-10,30,'#ffbc57','#ff7d19','#ea4f08','#91300f'),'#451d11',1.5);
      c.save();
      c.rotate(spin);
      shape('M-18 0Q0 7 18 0M0 -18Q-8 -4 0 18M-14 -12Q0 -2 13 -13M-13 13Q-2 4 14 12',null,'#472010',1.42);
      c.restore();
      shape('M-17 4Q-12 15 0 18Q-14 17 -17 4Z','#ea7036');
      shape('M-4 -16Q5 -20 14 -9Q5 -16 -4 -16Z','#ffd579');
    },0,r/19,r/19);
  }
  function inFlight(p){
    const {k,t}=p;
    if(t<=0||t>=1.25)return;
    const source=shotAt(releases[k]).ball;
    const x=interp(source.x,805,t/.73);
    const y=interp(source.y,128,t/.73)+484*t*(t-.73);
    if(t<.73)basketball({x,y},18.5-t*5,.43-t*7);
    else{
      const d=t-.73;
      basketball({x:805+80*d,y:128+306*d+736*d*d},14.85,.43-t*7);
    }
  }
  function render(ctx,seconds){
    const p=shotAt(Math.max(0,Math.min(duration,seconds)));
    const {near:n,far:f,t,push,e,wrist:w,farWrist:j,farElbow:g,shoulder:s,farShoulder:z}=p;
    ctx.save();
    paintCourt(ctx);
    c.lineJoin='round';c.lineCap='round';
    inFlight(p);
    net(t);
    oval(399,467,99,8,'#15111370');
    oval(409,466,80,4,'#100b0b47');
    for(const a of [n.ankle,f.ankle]){
      const foot=a.y+19+(push*12)+p.jump;
      oval(a.x+6,foot,29,3,'#120a0a84');
      if(p.jump<5)oval(a.x+11,foot,22,2,'#0906079c');
    }
    armTop(z,g,true);
    forearm(g,j,true);
    hand(j,-45+104*ease((t-.045)/.32),true);
    legArt(f,push,true);shorts(p,true);
    legArt(n,push,false);shorts(p,false);
    portrait(p);jersey(p);
    if(t<=0||t>.85){
      const r=1-ease((t-.85)/.45);
      const target=t<=0?p.ball:plus(p.ball,488*r,125*r*(1-r));
      basketball(target,18.5,t<=0?.43+t*.44:.43+r*3-.485);
    }
    armTop(s,e,false);forearm(e,w,false);hand(w,p.hand,false);
    c.restore();c=null;
  }
  const draw=render;
  const Demo={width:W,height:H,duration,raw,releases,draw};
  root.Demo=Demo;
  if(typeof module!=="undefined"&&module.exports)module.exports=Demo;
})(globalThis);
