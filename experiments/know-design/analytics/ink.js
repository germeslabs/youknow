/* The charts: a coloured line or bar with hatching, in the colours of the start page. */
const BLUE='#2B34B5',RED='#C8607A',INK='#17174A',PAPER='#DDF3EA',HOLE=11.6;
const line=(c,P)=>{c.beginPath();for(const[x,y]of P)c.lineTo(x,y);c.stroke()};
/* Every chart is the same: a coloured line and even hatching under it. */
const stripe=(c,x0,x1,y0,y1,step=7)=>{const h=y1-y0;c.lineWidth=1;for(let x=Math.floor((x0-h)/step)*step;x<x1;x+=step)line(c,[[x,y1],[x+h,y0]])};
/* A smooth line that goes through every point and never above or below its neighbours, so the dot under the pointer lies on it. */
const bend=(c,P)=>{const n=P.length-1,d=[],m=[];for(let i=0;i<n;i++)d.push((P[i+1][1]-P[i][1])/((P[i+1][0]-P[i][0])||1));for(let i=0;i<=n;i++){const a=d[i-1]??d[i],b=d[i]??a;m.push(a*b<=0?0:2*a*b/(a+b))}
 c.lineTo(...P[0]);for(let i=0;i<n;i++){const[x,y]=P[i],[u,v]=P[i+1],h=(u-x)/3;c.bezierCurveTo(x+h,y+m[i]*h,u-h,v-m[i+1]*h,u,v)}};
const plain=(c,P,foot,x0,x1,zero)=>{const g=blend(c,x0,x1,BLUE,RED),top=Math.min(...P.map(p=>p[1])),[ex,ey]=P.at(-1),l=document.createElement('canvas'),q=canvasFor(l,x1+4,foot+4);
 q.beginPath();q.moveTo(P[0][0],foot);bend(q,P);q.lineTo(ex,foot);q.save();q.clip();q.strokeStyle=blend(q,x0,x1,BLUE,RED);stripe(q,P[0][0],ex,top,foot,8);q.restore();
 q.globalCompositeOperation='destination-in';const f=q.createLinearGradient(0,top,0,foot);f.addColorStop(0,'rgba(0,0,0,.42)');f.addColorStop(1,'rgba(0,0,0,.08)');q.fillStyle=f;q.fillRect(0,0,x1+4,foot+4);c.drawImage(l,0,0,x1+4,foot+4);
 if(zero!=null){c.setLineDash([2,5]);c.lineWidth=1.2;c.strokeStyle='rgba(23,23,74,.6)';line(c,[[x0,zero],[x1,zero]]);c.setLineDash([])}
 c.strokeStyle=g;c.lineWidth=2.25;c.lineJoin=c.lineCap='round';c.beginPath();bend(c,P);c.stroke();c.fillStyle=PAPER;c.beginPath();c.arc(ex,ey,6.5,0,TAU);c.fill();c.fillStyle=INK;c.beginPath();c.arc(ex,ey,4.5,0,TAU);c.fill()};
/* Light level lines at round values. A value too close to another label is left out. */
const scale=(c,lo,hi,Y,x1,n,say,busy)=>{const r=(hi-lo)/n,m=10**Math.floor(Math.log10(r)),s=[1,2,5,10].map(k=>k*m).find(k=>k>=r*.8);for(let i=Math.ceil(lo/s);i*s<=hi+1e-9;i++){const y=Y(i*s);c.lineWidth=1;c.strokeStyle='rgba(23,23,74,.09)';line(c,[[0,y],[x1,y]]);if(busy.every(b=>Math.abs(b-y)>17))label(c,say(i*s),x1+12,y)}};
const label=(c,t,x,y,b)=>{c.font=(b?'600 ':'400 ')+'14px "Schibsted Grotesk",system-ui,sans-serif';c.fillStyle=b?INK:'#26304f';c.textAlign='left';c.textBaseline='middle';c.fillText(t,x,y)};
Object.assign(DRAW,{
 /* what came back on top of what buyers paid, round after round */
 flow(c,w,h){const V=S.C.map(q=>q[1]-q[0]),W=w-(w<500?34:44),hi=Math.max(.01,...V),lo=Math.min(0,...V),foot=h-9,Y=v=>TOP+(hi-v)/(hi-lo)*(foot-TOP-(lo<0?10:0)),P=V.map((v,i)=>[i/(V.length-1)*W,Y(v)]);scale(c,lo,hi,Y,W,4,v=>v?(v>0?'+':'−')+Math.abs(+v.toFixed(2)):'0',[]);plain(c,P,foot,0,W,lo<0?Y(0):null);
  this._T=P.map((p,i)=>[...p,`${clock(S.C[i][2])} <b>${sg(V[i])} USDC</b>`])},
 /* a finished round: the higher, the more its buyers got on top */
 col(c,w,h,i,n,on){const g=blend(c,-i*w,(n-i)*w,BLUE,RED);c.strokeStyle=g;c.save();c.beginPath();c.rect(0,0,w,h);c.clip();c.globalAlpha=+on?.7:.32;stripe(c,0,w,0,h,+on?6:8);c.restore();c.globalAlpha=+on?1:.6;c.lineWidth=2.25;line(c,[[0,1.2],[w,1.2]])},
 /* one bar for a seller: coloured above a coin flip, grey below it */
 flip(c,w,h){const N=this.parentElement;let q=0;for(const n of N.querySelectorAll('.tr')){const p=+n.dataset.p,r=n.parentElement,x=n.offsetLeft+(n.offsetParent===r?r.offsetLeft:0),y=n.offsetTop+(n.offsetParent===r?r.offsetTop:0),W=n.offsetWidth,H=n.offsetHeight,X=x+W*p/100,g=p>50?blend(c,x,x+W*.66,BLUE,RED):'#7F86A8';q=x+W/2;
   c.save();c.beginPath();c.rect(x,y,X-x,H);c.clip();c.strokeStyle=g;c.globalAlpha=p>50?.5:.35;stripe(c,x,X,y,y+H,8);c.restore();c.strokeStyle=g;c.lineWidth=2.25;line(c,[[X-1,y],[X-1,y+H]])}
  const f=N.querySelector('.cf');c.setLineDash([2,5]);c.lineWidth=1.5;c.strokeStyle=INK;line(c,[[q,f.offsetTop+f.offsetHeight+4],[q,h-24]]);c.setLineDash([])},
});
/* ---- the running round ---- */
/* The price of one coin. The empty part on the right is the time that is left. */
const price=(n,V,all,t0,tag)=>{const w=n.clientWidth,h=n.clientHeight;if(!w)return;const c=canvasFor(n,w,h),s=w<620,G=s?90:104,W=w-G,foot=h-2,low=foot-64,step=all/(s?30:40),last=V.length-1,K=[0];
 for(let k=step;k<last-step*.35;k+=step)K.push(Math.round(k));if(last>0)K.push(last);const C=K.map(k=>(V[k]/V[0]-1)*100);
 /* The scale never gets narrower than 0.12%, so a tiny move looks tiny. */
 let hi=Math.max(...C,0),lo=Math.min(...C,0);const add=Math.max(0,.12-(hi-lo))/2;hi+=add;lo-=add;const Y=v=>TOP+(hi-v)/(hi-lo)*(low-TOP),z=Y(0),P=K.map((k,i)=>[k/all*W,Y(C[i])]);if(P.length<2)P.push([1,z]);
 const[ex,ey]=P.at(-1),end=ex+(s?88:92)>W;let ty=ey;if(end&&Math.abs(ey-z)<19)ty=z+(ey>z?19:-19);scale(c,lo,hi,Y,W,4,v=>(v>0?'+':'−')+Math.abs(+v.toFixed(4))+'%',end?[z,ty]:[z]);plain(c,P,foot,0,W,z);label(c,'Start',W+12,z);label(c,tag,end?Math.max(ex+14,W+12):ex+14,!end&&Math.abs(ey-z)<14?z+(ey>z?17:-17):ty,1);
 n._T=K.map((k,i)=>[...P[i],`${clock(t0+k)}:${String((t0+k)%60).padStart(2,'0')} <b>${usd(V[k])}</b> ${pct(C[i])}`]);const box=n.closest('.pr');if(box._x!=null)probe(box,box._x)};
/* Every line chart answers to the pointer, a finger and the arrow keys. */
const usd=v=>'$'+v.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
const probe=(b,x)=>{const[l,d,t]=b.querySelectorAll('.cx,.pt,.tip'),T=b.querySelector('canvas')._T;b._x=x;l.hidden=d.hidden=t.hidden=x==null||!T;if(l.hidden)return;let i=0;T.forEach((p,k)=>{if(Math.abs(p[0]-x)<Math.abs(T[i][0]-x))i=k});b._i=i;const[px,py,h]=T[i];l.style.left=d.style.left=px+'px';d.style.top=py+'px';if(t.innerHTML!==h)t.innerHTML=h;t.style.left=Math.max(0,Math.min(b.clientWidth-t.offsetWidth,px-t.offsetWidth/2))+'px'};
for(const k of['pointermove','pointerdown'])document.addEventListener(k,e=>{const b=e.target.closest?.('.pr');for(const o of document.querySelectorAll('.pr'))if(o===b)probe(b,e.clientX-b.getBoundingClientRect().left);else if(o._x!=null&&o!==document.activeElement)probe(o,null)});
document.addEventListener('pointerout',e=>{const b=e.target.closest?.('.pr');if(b&&!b.contains(e.relatedTarget))probe(b,null)});document.addEventListener('focusout',e=>{const b=e.target.closest?.('.pr');if(b)probe(b,null)});
document.addEventListener('keydown',e=>{const b=e.target.closest?.('.pr'),s={ArrowLeft:-1,ArrowRight:1}[e.key];if(!b||!s)return;const T=b.querySelector('canvas')._T;if(!T)return;e.preventDefault();const i=b._x==null?T.length-1:Math.max(0,Math.min(T.length-1,b._i+s));probe(b,T[i][0]);document.getElementById('say').textContent=b.querySelector('.tip').textContent});
const TOP=46,probed=(cls,cv,say)=>`<div class="pr ${cls}" tabindex="0" role="group" aria-label="${say}. Use the arrow keys to read the values">${cv}<i class="cx" data-keep hidden></i><i class="pt" data-keep hidden></i><span class="tip" data-keep hidden></span></div>`;
Object.assign(DRAW,{
 /* right calls minus wrong calls after every round */
 lead(c,w,h,t,L){const V=t.split(',').map(Number),N=(L||'').split(','),n=V.length-1,hi=Math.max(...V),lo=Math.min(...V),foot=h-2,Y=v=>TOP+(hi-v)/((hi-lo)||1)*(h*(lo<0?.86:.8)-TOP),P=V.map((v,i)=>[20+i/n*(w-48),Y(v)]);plain(c,P,foot,20,w-20,Y(0));this._T=P.map((p,i)=>[...p,N[i]||'Start'])}
});
