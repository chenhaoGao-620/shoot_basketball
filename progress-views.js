// Animated views of the project's own example motion and processing steps.
(()=>{
 const {frames,shots}=Motion.analyze(Demo.raw,960,540,'right');
 const ids=['motion','illustration','biomechanics','root'];
 const colors=['#ff7f44','#60baff','#c198ff','#54dfbc'];
 const speed=['knee','elbow'].map(key=>frames.slice(14,39).map((f,i)=>Math.max(0,(frames[i+15][key]-frames[i+13][key])*15)));
 const max=Math.max(...speed.flat());
 const peak=shots[0]?.peaks;
 let paused=matchMedia('(prefers-reduced-motion: reduce)').matches,prev=-100,tick=1370;
 const button=document.getElementById('pause');
 function name(){button.textContent=paused?'▶ 播放演示':'Ⅱ 暂停演示'}
 name();button.onclick=()=>{paused=!paused;name()};
 const grid=(c,color='#ffffff0c')=>{c.strokeStyle=color;c.lineWidth=1;c.beginPath();for(let x=0;x<220;x+=18){c.moveTo(x,0);c.lineTo(x,110)}for(let y=0;y<110;y+=18){c.moveTo(0,y);c.lineTo(220,y)}c.stroke()};
 function dot(c,x,y,r,fill){c.fillStyle=fill;c.beginPath();c.arc(x,y,r,0,2*Math.PI);c.fill()}
 function line(c,pts,color,w=1.5){c.strokeStyle=color;c.lineWidth=w;c.beginPath();pts.forEach(([x,y],i)=>i?c.lineTo(x,y):c.moveTo(x,y));c.stroke()}
 function text(c,s,x,y,color='white',sz=11){c.fillStyle=color;c.font='bold '+sz+'px "Microsoft YaHei",Arial';c.fillText(s,x,y)}
 function draw(id,j,cv){
 const c=cv.getContext('2d');c.setTransform(2,0,0,2,0,0);c.fillStyle='#1c2328';c.fillRect(0,0,216,108);grid(c);
 const u=tick/3900%1,t=u*1.9,idx=Math.round(t*30),f=frames[idx],p=Demo.raw[idx].lm.map(a=>[a.x*960,a.y*540]),col=colors[j];
 if(id==='illustration'&&Demo.draw.toString().length>45){c.save();c.scale(.225,.2);Demo.draw(c,(tick/1600)%15);c.restore();return}
 if(id==='biomechanics'){
   const count=Math.round((speed[0].length-1)*u);
   text(c,'伸膝',9,15,'#6bded3',10);text(c,'伸肘',38,15,col,10);
   text(c,'峰值差 '+(peak.elbow-peak.knee)+' ms',124,15,'#eee',10);
   for(const [j,v] of speed.entries()){
    const color=j?col:'#6bded3',points=v.map((s,i)=>[12+i*8,88-60*s/max]);
    line(c,points,color+'42',2);line(c,points.slice(0,count+1),color,2.4);dot(c,...points[count],3.5,color);
    const k=v.indexOf(Math.max(...v));if(count>=k){let [x,y]=points[k];line(c,[[x,y],[x,91]],color+'88',1);dot(c,x,y,3,'white')}
   }
   text(c,'蓄力',10,103,'#ced2d8',10);text(c,'出手',177,103,'#ced2d8',10);return
 }
 function bones(dx,dy,scale,outline=false){
   const pt=i=>[dx+(p[i][0]-410)*scale,dy+(p[i][1]-460)*scale];
   for(let i=0;i<2;i++){
    const pts=[16,14,12,24,26,28,32].map(k=>pt(k+i-1));
    line(c,pts,outline?'#d3dfe7':i?col:'#72838e',outline?4:i?2.5:1.7);
    if(!outline&&i)for(const a of pts)dot(c,...a,2,'white');
   }
   dot(c,...pt(7),scale*20,outline?'#d3dfe7':'#e3ecef');
   return pt
 }
 if(id==='root'){
   bones(30,93,.185,true);let scan=13+u*82;
   c.fillStyle='#54dfbc29';c.fillRect(8,8,59,scan-8);line(c,[[8,scan],[67,scan]],col);
   for(let k=0;k<3;k++){line(c,[[70+k*9,48],[74+k*9,52],[70+k*9,56]],k===Math.floor(u*3)?col:'#687e82',2)}
   c.fillStyle='#284a46';c.fillRect(99,37,38,31);text(c,'模型',106,56,col);line(c,[[137,52],[152,52]],'#80d2bf');dot(c,137+15*u,52,2.6,'#fff');
   bones(173,93,.185);text(c,'视频',23,105,'#dce6e7',9);text(c,'关节',166,105,'#dce6e7',9);return
 }
 const pt=bones(56,98,.214);
 if(j===1){
  const q=pt(16),v=Math.max(0,(t-1.1)/.8),x=q[0]+5+v*114,y=q[1]-5-65*v+100*v*v;
  dot(c,x,y,5.6,'#ff7934');line(c,[[203,40],[203,67],[182,67]],'#eee',2);line(c,[[181,58],[203,58]],'#fb9252',2);
  text(c,'第 01 投',146,95,'#e0ebff',11);return
 }
 for(const [k,key,label,dy] of [[14,'elbow','肘',31],[26,'knee','膝',81]]){
   const [x,y]=pt(k);line(c,[[x,y],[112,y],[125,dy-4],[136,dy-4]],col+'bb',1);dot(c,x,y,3.3,col);
   text(c,label,142,dy,'#bec8cf');text(c,Math.round(f[key])+'°',159,dy+1,'white',15);
 }
 }
 function loop(now){
   requestAnimationFrame(loop);if(now-prev<48)return;if(!paused)tick+=Math.min(90,now-prev);prev=now;
   if(document.hidden)return;
   ids.forEach((id,j)=>{const s=document.querySelector('#'+id+' summary');if(!s)return;let cv=s.querySelector('canvas');
    if(!cv){cv=document.createElement('canvas');cv.width=432;cv.height=216;cv.setAttribute('aria-label',['模拟投篮的肘角和膝角','模拟投篮动作','模拟关节角速度曲线','视频识别流程示意'][j]);s.insertBefore(cv,s.firstElementChild)}
    else if(paused)return;draw(id,j,cv)
   });
 }
 requestAnimationFrame(loop);
})();
