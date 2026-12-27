// Load original video crops only on demand. No synthetic frames, no network.
const FlowReview=(()=>{
 'use strict';
 const finite=Number.isFinite;
 function create(host,visit){
   const ribbon=document.createElement('div'),details=document.createElement('details');
   ribbon.className='flow-ribbon';details.className='flow-proof sc-info';
   ribbon.hidden=details.hidden=true;
   host.querySelector('.sc-legend').before(ribbon);
   host.querySelector('.sc-scroll').before(details);
   let abort,previous;
   function update(d,s){
     if(previous===d)return;
     previous=d;abort?.abort();details.open=false;
     ribbon.replaceChildren();details.replaceChildren();
     ribbon.hidden=details.hidden=!d;
     if(!d)return;
     const {flow,chart}=d,{events:e,gap,first,last,lowerOnly}=flow;
     const {raw,hz}=s,sec=i=>(raw[i]?.t??i/hz).toFixed(3);
     const post=flow.action.follow,arm=s.side==='left'?'左':'右';
     const range=(a,b)=>a===b?sec(a)+' 秒':sec(a)+'–'+sec(b)+' 秒';
     const marker=(name,i,label,cls)=>{
       const b=document.createElement('button');
       b.type='button';b.disabled=!finite(i);b.className=cls;
       b.textContent=name+' · '+(finite(i)?label:'没捕捉到');
       b.onclick=()=>visit(0,raw[i].t);ribbon.append(b);
     };
     marker('下蹲起点估计',e.onset?.[1],e.onset&&range(...e.onset),'flow-dip');
     marker('屈膝低点',e.bottom,finite(e.bottom)&&range(e.bottom,e.bottom),'flow-rise');
     marker('持续伸膝',e.rise,finite(e.rise)&&range(e.rise,e.rise),'flow-rise');
     marker(flow.manual?'人工出手':'出手估计',e.release,range(e.release,e.release),'flow-release');
     marker('随挥观察至',post.lastObserved===last?last:null,range(last,last),'flow-release');
     const tail=document.createElement('p');
     tail.className='follow-note';
     tail.textContent='出手后 1.5 秒 · 计划到 '+post.requestedEndSeconds.toFixed(3)+' 秒，'+arm+'肘角可读 '+post.angles.elbow+'/'+post.retained+' 帧，'+arm+'膝角 '+post.angles.knee+'/'+post.retained+' 帧。'+
       post.gaps.map(g=>'#'+g.start+'–'+g.end+' '+g.reason+'，留空。').join('')+
       post.resumed.map(i=>'#'+i+' 重新关联，不跨缺口计算速度。').join('');
     ribbon.append(tail);
     const note=document.createElement('p');
     note.textContent=(flow.removed.length?'本投按帧分析去除 '+flow.removed.length+' 张短重复画面，# 仍为原采样帧号。':'')+(e.onset?'':'缺少稳定起势或连续屈膝证据，下蹲起点未知。')+
       (gap?'粉色区间 '+range(...gap)+' 未确认球员。前后分段显示，不跨缺口算速度。':'')+
       '起跳离地时刻无法确认。出手标记请结合原帧核对。';
     ribbon.append(note);
     const a=flow.action,c=a.coverage;
     if(c){
       const info=document.createElement('p'),side=a.side==='right'?'右':'左';
       info.textContent='下蹲至标记 '+(a.durationMs?a.durationFrames.join('–')+' 个原采样间隔（'+a.durationMs.join('–')+' 毫秒）':'用时未知')+
         '。从起点范围首帧 #'+c.start+' 到 #'+c.end+'，'+side+'侧肩、肘、躯干、髋、膝五项角度齐全 '+c.complete+'/'+c.total+' 帧。'+
         '段内角速度有效位置 · '+side+'膝 '+c.angular.knee+'/'+c.speedPositions+'，'+side+'肘 '+c.angular.elbow+'/'+c.speedPositions+'。速度要求连续三帧均在段内，两端留空。';
       ribbon.append(info);
     }
     const rows=[];
     const add=(i,name,reason)=>{
       if(Number.isInteger(i)&&i>=first&&i<=last&&raw[i])rows.push({i,name,reason});
     };
     const slots=new Map(flow.frames.map((i,j)=>[i,j]));
     const values=i=>chart.lines[0].points[slots.get(i)];
     const fmt=n=>finite(n)?n.toFixed(1)+'°':'没捕捉到';
     const knees=i=>'左膝 '+fmt(values(i)?.left.knee)+'，右膝 '+fmt(values(i)?.right.knee)+'。';
     if(e.onset){
       add(e.onset[0],'下蹲前后',knees(e.onset[0])+'以双膝弯曲并伴随髋部下移估计起点，首帧存在不确定性。');
       add(e.onset[1],'下蹲起点估计',knees(e.onset[1])+'后续多帧持续屈膝，起点估计在 '+range(...e.onset)+'。');
     }else add(first,'下蹲起点未知','本段未找到充分的准备、屈膝和髋部下移证据。可见数据仅供检查。');
     if(lowerOnly.length){
       const i=lowerOnly.findLast(i=>i<=e.release&&(!gap||i<gap[0]))??lowerOnly[0],wrist=raw[i].lm?.[16]?.visibility;
       add(i,'远景局部可读','本图有 '+lowerOnly.length+' 帧只复核下肢。手臂速度留空。'+
         (finite(wrist)&&wrist<.60?'本帧右腕可见度 '+wrist.toFixed(3)+'，低于肘角要求的 0.60。':''));
     }
     if(gap){
       for(let i=gap[0];i<=gap[1];i++)add(i,'跟踪缺口','没确认到同一球员。关节留空，依赖该帧的前后速度也留空。');
       add(gap[1]+1,'重新关联','恢复原编号，重新开始一段轨迹。本帧没有连续的前一帧，不计算速度。');
     }
     const side=s.side==='left'?0:1;
     for(let i=first;i<=e.release;i++){
       const f=raw[i],v=f.lm?.[13+side]?.visibility;
       if(f.shirtCheck){
         const a=f.shirtCheck;
         add(i,'衣服多点复核','胸前中心颜色变化。两次定位分别匹配 '+a.patches+'/'+a.total+'、'+a.verified+'/'+a.total+
           ' 个区域，结合前 '+a.referenceFrames+' 帧及下装核对，沿用 '+f.trackId+'。关节仍单独检查。');
       }
       if(!slots.has(i)||f.track!=='tracked'||f.small||!finite(v)||v>=.6)continue;
       const floor=ShotChart.minVisibility(13+side,'elbow');
       if(v<floor)add(i,'投篮侧肘不可读','肘部可见度 '+v.toFixed(3)+'，低于角度曲线要求的 '+floor.toFixed(2)+'。');
       else{
         const q=values(i)?.right.elbow,speed=d.angular.lines[0].points[slots.get(i)]?.right.elbow;
         add(i,'右肘可见度偏低','可见度 '+v.toFixed(3)+'，右肘角 '+fmt(q)+'。'+
           (finite(speed)?'角速度 '+speed.toFixed(3)+' °/帧，请核对原画面。':'缺少连续三帧有效角度，角速度没捕捉到。'));
       }
     }
     if(finite(e.bottom))add(e.bottom,'屈膝低点',knees(e.bottom)+'这是双膝角度较小且随后持续伸展的位置。');
     if(finite(e.rise))add(e.rise,'起身伸膝',knees(e.rise)+'髋部上移，不能据此确定双脚是否离地。');
     const foot=raw.findLastIndex((f,i)=>i>=first&&i<=e.release-4&&f.track==='tracked'&&
       [31,32].some(k=>!Motion.known(f.lm,k)));
     if(foot>=first)add(foot,'离地无法确认','没捕捉到双侧可靠脚尖。脚部靠近画面边缘或被遮挡，都可能影响测量。');
     for(let i=e.release-3;i<e.release;i++)add(i,'离手前后核对','请查看球与手的位置。姿态模型没有追踪球，不能精确判断离手。');
     add(e.release,flow.manual?'人工标记':'出手估计','出手零点用于对齐。请与前后真实画面核对，必要时在回放中校正。');
     for(const p of post.samples){
       if(!values(p.frame))continue;
       add(p.frame,'出手后 +'+Number(p.offsetSeconds.toFixed(3))+' 秒',arm+'肘 '+fmt(p.elbow)+'，'+arm+'膝 '+fmt(p.knee)+'。'+
         (lowerOnly.includes(p.frame)?'远景仅保留下肢观测。':'')+(p.frame===last?'窗口终点不计算速度。':''));
     }
     // Show the first real image of each arm-only loss, separately from
     // a lost player. Other joints on the same sample can still be measured.
     let absent=false;
     for(let i=post.first;i<=post.last;i++){
       const p=values(i),f=raw[i];
       if(!p||finite(p[s.side].elbow)){absent=false;continue}
       if(!absent){
         const ids=side?[12,14,16]:[11,13,15];
         const visible=ids.map((id,k)=>['肩','肘','腕'][k]+' '+(finite(f.lm?.[id]?.visibility)?f.lm[id].visibility.toFixed(3):'未知'));
         add(i,'随挥中'+arm+'肘角没捕捉到',(f.small?'远景仅保留下肢。':'')+
           '可见度 · '+visible.join('，')+'。不以其他关节推算肘角。');
       }
       absent=true;
     }
     for(const g of post.gaps){
       if(g.reason==='相邻投篮')continue;
       for(const i of new Set([g.start,g.end]))add(i,'随挥观察缺口',range(g.start,g.end)+' '+g.reason+'，关节与依赖这些帧的速度留空。');
     }
     for(const i of post.resumed)add(i,'随挥中重新关联','沿用 '+raw[i].trackId+'，从当前帧开始新轨迹。缺口内不补点，本帧速度没捕捉到。');
     rows.sort((a,b)=>a.i-b.i);
     const summary=document.createElement('summary');
     summary.textContent='查看原帧、时间与缺失原因 · '+rows.length+' 条记录';
     const list=document.createElement('div');list.className='flow-cards';
     for(const entry of rows){
       const {i,name,reason}=entry;
       const b=document.createElement('button');b.type='button';b.className='flow-card';b.dataset.sample=i;
       const cv=document.createElement('canvas'),title=document.createElement('strong'),caption=document.createElement('small'),p=document.createElement('span');
       title.textContent=name;caption.textContent='#'+i+' · '+sec(i)+' 秒';p.textContent=reason;
       cv.width=190;cv.height=248;entry.cv=cv;entry.caption=caption;
       b.append(cv,title,caption,p);b.onclick=()=>visit(0,raw[i].t);list.append(b);
     }
     details.append(summary,list);
     let started=false;
     details.ontoggle=async()=>{
       if(!details.open||started)return;
       started=true;abort=new AbortController();const {signal}=abort;
       let v;
       try{
         v=await Pose.open(s.url,signal);
         for(const {i,cv,caption} of rows){
           signal.throwIfAborted();
           const f=raw[i],t=await Pose.frameAt(v,f.t,hz,signal);
           if(t.timingIssue||!finite(t.mediaTime)||!finite(f.mediaTime)||Math.abs(t.mediaTime-f.mediaTime)>.001){
             caption.textContent+=' · 没捕捉到对应帧';continue;
           }
           const ctx=cv.getContext('2d'),box=s.roi||f.box;
           const {w,h}=s;
           const height=box?Math.min(h,box.height*h*1.54):h;
           const width=Math.min(w,height*.59);
           const cx=f.box||box;
           const x=Math.max(0,Math.min(w-width,(cx?cx.x+cx.width/2:.5)*w-width/2));
           const y=Math.max(0,Math.min(h-height,(box?box.y+box.height*.24:.5)*h-height/2));
           cv.width=Math.round(width);cv.height=Math.round(height);
           ctx.drawImage(v,x,y,width,height,0,0,cv.width,cv.height);
           cv.dataset.decoded=String(t.mediaTime);
           caption.textContent='#'+i+' · '+t.mediaTime.toFixed(3)+' 秒';
         }
       }catch{
         if(!signal.aborted)summary.textContent='部分原帧无法读取，请回到视频核对';
       }finally{if(v){v.removeAttribute('src');v.load()}}
     };
   }
   return {update};
 }
 return {create};
})();
