function createCurveView(openFrame){
 const $=id=>document.getElementById(id),labels={elbow:'肘',shoulder:'肩',hip:'髋',knee:'膝'};
 const cues={elbow:'只留意伸肘到标记时的节奏',shoulder:'只留意这一侧抬臂与起身的配合',hip:'只留意下沉时髋部的位置',knee:'只留意屈膝到起身的节奏'};
 const palette=['#287eb9','#00907b','#8856bb','#d95760','#93712b','#4a8995','#4e65d0','#ae457f'];
 const color=i=>palette[i%palette.length];
 const percent=v=>Math.round(v*100)+'%';
 const fmt=(x,unit)=>Number.isFinite(x)?x.toFixed(1)+unit:'没捕捉到';
 let source,session,selected,phase='rise',side,key='elbow',data,step=0,excluded=[],domain,group;
 function update(result,src,index){
   const id=result.shots[index]?.segment[0];
   selected=index;
   if(source===result&&id===group&&data?.confirmed===src.sameConditions)return;
   if(source!==result||id!==group){
     source=result;session=src;group=id;
     phase=$('curvePhase').value='rise';side=$('curveSide').value=src.side;
     key='elbow';excluded=[];
   }
   refresh();
 }
 function refresh(){
   data=Curves.analyze(source,session,selected,phase,side,excluded);
   const n=data.indices.length;
   $('curvePlot').hidden=!!data.reason;
   $('curveTrials').hidden=!data.eligible.length;
   $('curveMethod').hidden=!data.confirmed;
   const count='本段 '+data.eligible.length+' 投阶段可比，已选 '+n+' 投。';
   $('curveStatus').textContent=!data.confirmed?
     (source.shots.length<3?'本段有效投数不足 3 次，无法比较曲线。':!$('confirmGroup').hidden?data.reason:'同一连续片段内可用投篮不足 3 次，无法比较。'):
     count+(data.reason||('四个关节共有 '+data.commonNodes+' / '+data.totalNodes+' 个位置可比。'))+
     (data.unavailable.length?'第 '+data.unavailable.map(i=>i+1).join('、')+' 投没捕捉到可靠的完整阶段，已排除。':'');
   if(!data.reason){
     step=Math.round((data.totalNodes-1)*.5);
     $('curveCursor').max=data.totalNodes-1;
   }
   render();
 }
 function render(){
   const advice=$('curveAdvice');advice.hidden=!!data.reason;
   if(data.reason){
     for(const id of ['multiGraph','curveKeys','curveGaps','curveRead','curveAdvice'])$(id).replaceChildren();
     legend();return;
   }
   const s=data.series[key],{peak}=data;
   const direction=side==='right'?'右':'左';
   $('curveKeys').innerHTML=Object.entries(labels).map(([name,label])=>
     '<button data-curve="'+name+'" aria-pressed="'+(key===name)+'"><b>'+direction+label+'</b><span>'+
     (data.series[name].averageVariance===null?'共同点不足':fmt(data.series[name].averageVariance,' °²'))+'</span></button>').join('');
   const enough=s.nodes.filter(n=>n.mean!==null);
   $('curveGaps').textContent=s.ranges.length?'没捕捉到全部投次的可靠数据 · '+
     s.ranges.map(([a,b])=>percent(a)+(a===b?'':'–'+percent(b))).join('、')+'。这些位置不计算统计量。':'';
   let note='各关节共同有效的位置不足，无法比较整体离散度。';
   if(data.series[key].averageVariance!==null)note=peak?
     '在相同投次和共同位置上，'+direction+labels[peak]+'的平均样本方差最大。':'各关节的平均方差没有明显的唯一最高项。';
   if(enough.length<3)note='这段曲线缺失较多，建议换固定侧面机位复拍。';
   const cue=phase==='finish'?{elbow:'只留意随挥时手臂的伸展',shoulder:'只留意随挥时上臂的位置',hip:'只留意随挥时躯干和髋部的相对位置',knee:'只留意随挥时膝部的姿势'}:cues;
   const practice=peak&&enough.length>=3?'若想复验，在同一点照常投一组，再'+cue[peak]+'，最后恢复自然动作。用相同机位和阶段对照方差、舒适度与逐球进失。':'';
   advice.innerHTML='<b>'+note+'</b> '+practice+'<small>方差只描述本组离散度。动作稳定不代表正确或命中，请结合教练判断和实际训练反馈。</small>';
   draw();inspect(step);
 }
 function legend(){
   $('curveTrials').innerHTML=data.eligible.map(i=>{
     const enabled=!excluded.includes(i),point=data.series[key]?.lines.find(r=>r.index===i)?.observations[step];
     return '<div><label><input type="checkbox" data-trial="'+i+'" '+(enabled?'checked':'')+' style="accent-color:'+color(i)+'">第 '+(i+1)+' 投</label>'+
       (point?'<button class="plain" data-visit="'+i+'" '+(point.value==null?'disabled':'')+'>'+fmt(point.value,'°')+(point.value==null?'':' ↗')+'</button>':'')+'</div>';
   }).join('');
 }
 function draw(){
   if(!data||data.reason||!$('multiGraph').clientWidth)return;
   const W=$('multiGraph').clientWidth,H=W>550?298:260;
   const L=43,R=W-20,T=14,B=H-101,D=H-30;
   const s=data.series[key],vals=s.lines.flatMap(l=>l.observations.map(p=>p.value)).filter(Number.isFinite);
   const lo=vals.length?Math.max(0,Math.floor((Math.min(...vals)-5)/10)*10):0;
   const hi=vals.length?Math.min(180,Math.ceil((Math.max(...vals)+5)/10)*10):180;
   const X=i=>L+(R-L)*i/(s.nodes.length-1),Y=y=>T+(B-T)*(hi-y)/(hi-lo);
   const vmax=Math.max(1,Math.ceil(Math.max(...s.nodes.map(p=>p.variance||0))));
   domain={X,L,R,W};const width=X(1)-X(0);
   let html='<defs><pattern id="hatch" width="6" height="6" patternUnits="userSpaceOnUse"><path d="M0 6L6 0" stroke="#c8ced0"/></pattern></defs>';
   const txt=(x,y,v,a='end')=>'<text x="'+x+'" y="'+y+'" fill="#56636a" text-anchor="'+a+'" font-size="11">'+v+'</text>';
   for(let k=0;k<=4;k++){
     const y=T+(B-T)*k/4;
     html+='<path d="M'+L+' '+y+'H'+R+'" stroke="#e4e8e9"/>'+txt(L-6,y+4,+(hi-(hi-lo)*k/4).toFixed(1)+'°');
     html+=txt(L+(R-L)*k/4,H-8,k*25+'%','middle');
   }
   html+=txt(L-6,D,'0')+txt(L-6,D-46,vmax+'°²');
   s.nodes.forEach((p,i)=>{
     const x=X(i);
     if(p.mean===null)html+='<rect x="'+Math.max(L,x-width/2)+'" y="'+T+'" width="'+(i===0||i===s.nodes.length-1?width/2:width)+'" height="'+(D-T)+'" fill="url(#hatch)"/>';
     else{
       const h=p.variance/vmax*48,w=Math.min(24,width*.58);
       html+='<rect x="'+(x-w/2)+'" y="'+(D-h)+'" width="'+w+'" height="'+h+'" rx="2" fill="#f3a371"/>';
     }
   });
   function line(arr,c,weight,cls){
     let path='',dots='',drawn=false;
     arr.forEach((v,i)=>{
       if(v==null){drawn=false;return}
       path+=(drawn?'L':'M')+X(i)+' '+Y(v);drawn=true;
       dots+='<circle cx="'+X(i)+'" cy="'+Y(v)+'" r="'+(weight>2?2.6:1.6)+'" fill="'+c+'"/>';
     });
     return '<path class="'+cls+'" d="'+path+'" stroke="'+c+'" stroke-width="'+weight+'" stroke-linejoin="round" fill="none"/>'+dots;
   }
   for(const l of s.lines)html+=line(l.observations.map(p=>p.value),color(l.index),1.6,'trialLine');
   html+=line(s.nodes.map(n=>n.mean),'#182124',3,'averageLine');
   html+='<path id="curveMarker" d="M0 '+T+'V'+D+'" stroke="#30373d" stroke-dasharray="3 3"/>';
   $('multiGraph').innerHTML='<svg role="img" aria-label="各投关节角度、均值和样本方差，横轴为阶段进度" viewBox="0 0 '+W+' '+H+'">'+html+'</svg>';
   inspect(step);
 }
 function inspect(i){
   if(!data||data.reason)return;
   step=i;const p=data.series[key].nodes[i];
   $('curveCursor').value=i;
   $('curveMarker')?.setAttribute('transform','translate('+domain.X(i)+' 0)');
   $('curveRead').innerHTML='<b>阶段 '+percent(p.progress)+'</b><span>有效 '+p.n+' / '+data.indices.length+' 投</span>'+
     (p.mean===null?'<span>没捕捉到全部投次，均值和方差未知</span>':
      '<span>均值 <b>'+fmt(p.mean,'°')+'</b></span><span>样本方差 <b>'+fmt(p.variance,' °²')+'</b></span>');
   legend();
 }
 $('curvePhase').onchange=e=>{phase=e.target.value;excluded=[];refresh()};
 $('curveSide').onchange=e=>{side=e.target.value;refresh()};
 $('curveKeys').onclick=e=>{const k=e.target.closest('[data-curve]')?.dataset.curve;if(k){key=k;render()}};
 $('curveTrials').onchange=e=>{
   const index=Number(e.target.dataset.trial);
   if(e.target.checked)excluded=excluded.filter(i=>i!==index);else excluded.push(index);
   refresh();
 };
 $('curveTrials').onclick=e=>{
   const i=e.target.closest('button')?.dataset.visit;if(i===undefined)return;
   const point=data.series[key].lines.find(l=>l.index===+i)?.observations[step];
   if(point?.value!=null)openFrame(+i,point.time);
 };
 $('curveCursor').oninput=e=>inspect(+e.target.value);
 $('multiGraph').onclick=e=>{
   if(!domain||!data||data.reason)return;
   const x=e.clientX-$('multiGraph').getBoundingClientRect().left;
   inspect(Math.round((data.totalNodes-1)*Math.min(1,Math.max(0,(x-domain.L)/(domain.R-domain.L)))));
 };
 window.addEventListener('resize',()=>draw());
 return {update,redraw:draw,report:()=>data};
}
