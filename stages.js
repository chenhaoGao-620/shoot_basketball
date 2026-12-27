/* Phase observations use measured intervals, not an assumed order of events.
 * All indexes refer to the original shots array. Times are video seconds;
 * signed event differences are in ms. No extrapolation across missing frames.
 */
(function(root){
  'use strict';
  const {known,unavailable}=typeof module!=='undefined'&&module.exports?require('./analysis.js'):root.Motion;
  const finite=Number.isFinite;
  const sideName=side=>side==='right'?'右':'左';
  const angle=n=>finite(n)?Math.round(n)+'°':'没捕捉到';
  const seconds=t=>t.toFixed(2)+' 秒';
  const interval=w=>w[0].toFixed(2)+'–'+seconds(w[1]);
  const definitions=[
    ['elbow','标记帧肘角','°','肩、肘或腕不清'],
    ['knee','蓄力膝角','°','髋、膝、踝或蓄力帧不清'],
    ['hip','蓄力髋角','°','肩、髋、膝或蓄力帧不清'],
    ['lean','标记帧躯干倾角','°','肩髋连线不清'],
    ['height','标记帧腕高','倍躯干长','肩、腕或躯干不清'],
    ['tempo','低点至标记','毫秒','蓄力帧或中间动作不清'],
    ['timing','伸肘减伸膝峰值时差','毫秒','肘膝角曲线有缺口或峰值不清'],
    ['coordination','腕相对肩上升与伸膝的时差','毫秒','连续画面不足或起势不清'],
    ['follow','标记后约 0.23 秒肘角','°','随挥不完整或肘部被挡']
  ];
  function nearest(rows,t){
    let lo=0,hi=rows.length-1;
    while(lo<hi){
      const mid=(lo+hi)>>1;
      if(rows[mid].t<t)lo=mid+1;
      else hi=mid;
    }
    return lo>0&&t-rows[lo-1].t<rows[lo].t-t?lo-1:lo;
  }
  function quantile(sorted,fraction){
    const p=(sorted.length-1)*fraction, i=Math.floor(p);
    return sorted[i]+(sorted[Math.ceil(p)]-sorted[i])*(p-i);
  }
  // Require a transition from a preceding flat/descending interval into a
  // sustained increase on distinct samples. Thresholds suppress small jitter;
  // they are event-screening choices, not targets for the player.
  function onset(points,key,minRise){
    const samples=points.filter(p=>!p.repeat);
    if(samples.length<5||points.some(p=>!finite(p.f[key])||p.small||p.moving))return null;
    for(let i=1;i<samples.length;i++){
      if(samples[i].t-samples[i-1].t>.105)return null;
    }
    const v=i=>samples[i].f[key],t=i=>samples[i].t;
    for(let i=1;i+2<samples.length;i++){
      let left=i-1,right=i+2;
      while(left>0&&t(i)-t(left)<.068)left--;
      while(right+1<samples.length&&t(right)-t(i)<.112)right++;
      if(t(i)-t(left)<.055||t(right)-t(i)<.09)continue;
      if(v(i)-v(left)>minRise*.18||v(i+1)-v(i)<minRise*.045||
         v(right)-v(i)<minRise)continue;
      let rising=0;
      for(let j=i+1;j<=right;j++){
        const delta=v(j)-v(j-1);
        if(delta<0){rising=0;break}
        if(delta>minRise*.05)rising++;
      }
      // Do not pick an earlier dribble or dip as the rise leading to this
      // marker when the tracked joint clearly reverses again.
      let high=v(right);
      for(let j=right+1;j<samples.length;j++){
        if(v(j)<high-minRise){rising=0;break}
        high=Math.max(high,v(j));
      }
      if(rising>=2)return [t(i-1),t(i+1)];
    }
    return null;
  }
  function measure(result,session,s,index){
    const {raw}=session, {frames,otherFrames,shots}=result;
    const [start,end]=s.segment;
    const from=Math.max(start,s.release-1.15,(shots[index-1]?.release??-Infinity)+.15);
    const to=Math.min(end,s.release+.24,(shots[index+1]?.release??Infinity)-.10);
    const rows=[];
    for(let i=nearest(raw,from);i<=nearest(raw,to);i++){
      const r=raw[i];
      const missing=unavailable(r),blank={t:r.t};
      if(r.t>=start&&r.t<=end)rows.push({t:r.t,lm:missing?null:r.lm,repeat:r.repeat,small:r.small,moving:r.moving,
        f:missing?blank:frames[i],other:missing?blank:otherFrames[i]});
    }
    const mark=nearest(rows,s.release),event=rows[mark],rise=rows.slice(0,mark+1);
    const load=finite(s.load)?rows[nearest(rows,s.load)]:null;
    const window=s.action,preEnd=window?s.squat:load?.t;
    const prep=finite(preEnd)?rise.filter(p=>p.t>=preEnd-.20&&p.t<=preEnd):[];
    const action=load?rise.filter(p=>p.t>=load.t):[];
    const after=finite(s.follow)&&s.follow>s.release?rows.slice(mark,nearest(rows,s.follow)+1):[];
    const continuous=(points,test)=>{
      if(!points.length||points[0].repeat||points.at(-1).repeat||
        points.some(p=>p.small||!test(p)))return false;
      const seen=points.filter(p=>!p.repeat);
      return seen.length>=3&&seen.every((p,i)=>!i||p.t-seen[i-1].t<.105);
    };
    const feet=prep.length&&prep.at(-1).t-prep[0].t>=.12&&
      continuous(prep,p=>[27,28,29,30,31,32].every(id=>known(p.lm,id)));
    const knee=load&&continuous(action,p=>finite(p.f.knee));
    // Sustained extension is an observation, not an exact onset for timing the wrist.
    const legStart=!window&&knee&&!s.moving?onset(rise.filter(p=>p.t>=load.t-.20),'knee',6):null;
    const wristStart=knee&&!s.moving?onset(rise,'height',.085):null;
    const elbowStart=!s.moving?onset(rise.filter(p=>p.t>=s.release-.75),'elbow',7):null;
    const coordination=legStart&&wristStart?[
      Math.round(1000*(wristStart[0]-legStart[1])),
      Math.round(1000*(wristStart[1]-legStart[0]))
    ]:null;
    const timing=knee&&continuous(action,p=>finite(p.f.elbow))&&
      !action.some(p=>p.repeat)&&
      finite(s.peaks?.elbow)&&finite(s.peaks?.knee)?s.peaks.elbow-s.peaks.knee:null;
    const follow=after.length&&after.at(-1).t-event.t>=.18&&continuous(after,p=>finite(p.f.elbow))?
      after.at(-1).f.elbow:null;
    const values={elbow:s.elbow,knee:s.knee,hip:s.hip,lean:s.lean,height:s.height,
      tempo:window?window.durationMs:knee?s.tempo:null,timing,coordination,follow};
    if(!event.lm)values.elbow=values.lean=values.height=null;
    if(window){
      values.knee=window.low?.knee??null;values.hip=window.low?.hip??null;
      values.elbow=window.mark?.elbow??null;values.lean=window.mark?.lean??null;
      const {coverage:c,peaks:p}=window;
      values.timing=c&&c.angular.elbow===c.speedPositions&&c.angular.knee===c.speedPositions&&
        finite(p?.elbow)&&finite(p?.knee)?p.elbow-p.knee:null;
    }
    const conflict=s.manual&&!!s.window&&(s.release<s.window[0]||s.release>s.window[1]);
    const eligible=!s.candidate&&!s.review&&!s.small&&!s.nearEnd&&!s.moving&&!conflict&&s.quality>=.60;
    const available=[!!feet,window?!!window.durationFrames:!!knee,!!coordination,!!elbowStart,finite(values.elbow),finite(follow)];
    return {index,side:s.side,release:s.release,segment:s.segment,eligible,conflict,values,
      available,legStart,sustainedExtension:window?.rise??null,wristStart,elbowStart,prep:prep[0]?.t??null,
      load:load?.f??null,oppositeLoad:load?.other??null,event:event.f,opposite:event.other};
  }
  function summarize(group,confirmed){
    return definitions.map(([key,label,unit,why])=>{
      const values=group.map(({index,values})=>({index,value:values[key]}))
        .filter(o=>finite(o.value)||Array.isArray(o.value));
      const valid=values.length,total=group.length;
      const sorted=values.map(o=>o.value).filter(finite).sort((a,b)=>a-b);
      const ready=confirmed&&sorted.length>=3;
      const reasons=[];
      if(valid<total)reasons.push((total-valid)+' 投'+why);
      if(!total)reasons.push('没有可比的完整动作');
      else if(valid<3)reasons.push('有效投数不足 3 次');
      else if(!confirmed)reasons.push('未确认同条件');
      if(key==='coordination'&&valid)reasons.push('保留逐投时间范围，不取中点');
      return {key,label,unit,valid,total,values,median:ready?quantile(sorted,.5):null,
        iqr:ready?quantile(sorted,.75)-quantile(sorted,.25):null,reason:reasons.join('，')};
    });
  }
  function phasesFor(s,a,group){
    const arm=sideName(s.side),other=s.side==='left'?'右':'左';
    const {values:v,load,oppositeLoad,event,opposite,legStart,wristStart,elbowStart}=a;
    const phase=(n,title,time,observation,detail)=>({title,time:finite(time)?time:null,observation,detail,
      valid:group.filter(e=>e.available[n]).length,total:group.length});
    const onsetText=(point,label)=>label+(point?'约 '+interval(point):'起势没捕捉到');
    const c=v.coordination;
    const wristText=(tag,f)=>tag+'腕'+(!finite(f.height)?'位置没捕捉到':Math.abs(f.height)<.01?
      '约与同侧肩齐平':(f.height<0?'低于':'高于')+'同侧肩 '+Math.abs(f.height).toFixed(2)+' 倍躯干长');
    const order=!c?'两项起势的先后未知。':(c[0]>0?'先伸膝。':c[1]<0?'腕相对肩先上升。':'时间范围重叠，先后无法分辨。');
    const source=s.manual?'手动标记':s.candidate?'待核对候选':'姿态估计';
    const missing=s.missing?.map(name=>arm+name).join('、');
    const kneeNote=(tag,f,g)=>tag+'膝 '+angle(f?.knee)+' → '+angle(g.knee);
    const lean=load&&finite(load.lean)&&finite(event.lean)?'躯干倾角 '+angle(load.lean)+' → '+angle(event.lean)+'。':'躯干倾角变化没捕捉到。';
    const win=s.action,tail=win?.follow??s.followWindow;
    const at=t=>finite(t)?t.toFixed(3)+' 秒':'没捕捉到';
    return [
      phase(0,'准备与制动',a.prep,a.available[0]?'蓄力前两脚的踝、脚跟和前脚掌可见。':'蓄力前双脚连续画面不足。',
        '请回看脚与地面的接触。仅凭这些点不能判定落脚顺序、急停方式或收球时刻。'),
      win?phase(1,'下蹲与起身',s.squat,
        (win.startSeconds?'下蹲起点约 '+win.startSeconds.map(x=>x.toFixed(3)).join('–')+' 秒':'下蹲起点没捕捉到')+'，屈膝低点 '+at(win.bottom)+'。',
        (win.durationMs?'下蹲至标记 '+win.durationFrames.join('–')+' 帧间隔（'+win.durationMs.join('–')+' 毫秒）。':'下蹲至标记的完整用时未知。')+
        (win.knee?arm+'膝从起点范围首帧、低点到标记依次为 '+win.knee.map(angle).join(' → ')+'。':'')):
      phase(1,'下沉与起身',s.load,load?kneeNote(arm,load,event)+'，'+kneeNote(other,oppositeLoad,opposite)+'。':'蓄力帧没捕捉到。标记处'+arm+'膝 '+angle(event.knee)+'，'+other+'膝 '+angle(opposite.knee)+'。',
        (load?'从投篮侧蓄力帧到标记帧。蓄力时'+arm+'髋 '+angle(load.hip)+'，'+other+'髋 '+angle(oppositeLoad.hip)+'。':'未定位到清晰的屈膝转折。')+
        (s.moving?'镜头有移动，投影角仅供回看。':lean)),
      win?phase(2,'起身与举腕',win.rise,
        (finite(win.rise)?at(win.rise)+'可见持续伸膝。':'持续伸膝没捕捉到。')+onsetText(wristStart,arm+'腕相对肩上升')+'。',
        '伸膝取双膝变化与髋部上移共同支持的观察帧。精确起势、与举腕的先后和起跳离地时刻未知。'):
      phase(2,'起身与举腕',Math.min(legStart?.[0]??Infinity,wristStart?.[0]??Infinity,s.load??Infinity),s.moving?'机位移动，无法可靠比较举腕与伸膝。':
        (c?'腕相对肩开始上升与开始伸膝的时差约 '+c[0]+' 至 '+c[1]+' 毫秒。':'')+order,
        (s.moving?'':onsetText(legStart,arm+'膝伸展')+'，'+onsetText(wristStart,arm+'腕相对肩上升')+'。')+
        (c?'负值表示腕先升，正值表示膝先伸。':'')+'腕的位置不代表球路，无法据此认定停顿或判断两段式的好坏。'),
      phase(3,'伸肘与双臂',elbowStart?.[0]??s.release,onsetText(elbowStart,arm+'肘持续伸展')+'。标记帧'+arm+'肘 '+angle(v.elbow)+'，'+other+'肘 '+angle(opposite.elbow)+'。',
        (missing?missing+'不清，另一侧不能补值。':'')+(s.moving?'':wristText(arm,event)+'，'+wristText(other,opposite)+'。')+
        '手球接触、拨指和双手用力未知。'),
      phase(4,'核对离手',s.release,source+'约 '+seconds(s.release)+'。'+(s.window?'姿态回看区间 '+interval(s.window)+'。':''),
        (a.conflict?'手动标记在姿态回看区间外，请复核。':'')+'未跟踪球，离手时刻未知。逐帧找手球最后接触和首次清楚分开的画面。'),
      tail?phase(5,'出手后 1.5 秒',tail.lastObserved==null?null:tail.lastObserved/tail.hz,
        '观察至 '+at(tail.requestedEndSeconds)+'。'+arm+'肘角可读 '+tail.angles.elbow+'/'+tail.planned+' 帧，'+arm+'膝角可读 '+tail.angles.knee+'/'+tail.planned+' 帧。',
        tail.samples.map(p=>'+'+Number(p.offsetSeconds.toFixed(3))+' 秒，'+arm+'肘 '+angle(p.elbow)+'，'+arm+'膝 '+angle(p.knee)).join('。')+'。'+
        tail.gaps.map(g=>'第 '+g.start+'–'+g.end+' 帧'+g.reason+'，未补值。').join('')+'仅记录可见动作，不能据此确认离地或落地。'):
      phase(5,'随挥与落地',finite(v.follow)?s.follow:null,finite(v.follow)?
        '标记后约 '+Math.round(1000*(s.follow-s.release))+' 毫秒，'+arm+'肘 '+angle(v.follow)+'。':'随挥画面不足或投篮侧肘角不连续。',
        (s.moving?'镜头移动，落地偏移未知。':'请用固定场线回看落地，未自动判断落地位置。')+'不能据此判断失衡或受力。')
    ];
  }
  function practiceFor(metrics){
    const coord=metrics.find(m=>m.key==='coordination');
    if(coord.valid<3)return null;
    const early=coord.values.find(o=>o.value[1]<0);
    const late=coord.values.find(o=>o.value[0]>0);
    if(!early||!late)return null;
    return {key:'coordination',index:late.index,phase:'load',focus:'复查起身与举腕的衔接',
      reason:'第 '+(early.index+1)+' 投腕相对肩先上升，第 '+(late.index+1)+' 投先伸膝。两种顺序都可能符合你的意图。',
      drill:'同一点先照常投一组，再只留意举腕与起身的节奏，最后恢复自然动作。对照时差范围、舒适度与逐球进失。差异不清就保留原动作。'};
  }
  function analyze(result,session,selected=0){
    const confirmed=session.sameConditions===true;
    const evidence=result.shots.map((s,i)=>measure(result,session,s,i));
    const current=evidence[selected];
    const group=current?evidence.filter(e=>e.eligible&&e.side===current.side&&
      e.segment[0]===current.segment[0]&&e.segment[1]===current.segment[1]):[];
    const metrics=summarize(group,confirmed);
    if(result.shots[selected]?.action)for(const m of metrics){
      m.label=({tempo:'下蹲至标记',knee:'低点膝角',hip:'低点髋角'})[m.key]||m.label;
    }
    return {confirmed,total:group.length,evidence,metrics,
      phases:current?phasesFor(result.shots[selected],current,group):[],
      practice:confirmed?practiceFor(metrics):null};
  }
  root.Stages={analyze};
  if(typeof module!=='undefined'&&module.exports)module.exports=root.Stages;
})(globalThis);
