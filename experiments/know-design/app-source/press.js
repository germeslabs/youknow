/* ---------- The press: drawing code of the notes ----------
   Before a round starts the seller's confidence is secret, so a sealed note is dark and its pattern comes from the public id only.
   Paper colour appears with the opened forecast: sand up to 64%, lilac 65 to 74%, mint from 75%. */
const TIER=p=>{const c=Math.max(p,100-p);return c<65?60:c<75?70:80};
const NOTE={60:{paper:'#FBE7CB',plate:'#F8D9AE',a:'#00705F',b:'#C2401C'},70:{paper:'#E8E2FA',plate:'#D5CBF5',a:'#4A2BB3',b:'#C81F5F'},80:{paper:'#DDF3EA',plate:'#BFE8D9',a:'#2B34B5',b:'#DB4527'},0:{paper:'#E6EAF3',plate:'#E6EAF3',a:'#17174A',b:'#5a5f8c'},navy:{paper:'#17174A',plate:'#17174A',a:'#A9B4FF',b:'#FF9B82'}};
const ARTS={};const art=(o,R,inks,paper)=>ARTS[[o.id,o.tier,R|0,paper,inks]]??=printRosette(o,R,inks,paper);
const O=(id,tier)=>({id,pair:'',horizon:'',width:0,tier});
Object.assign(PLATES,{60:{rings:[.26,.97],petals:[5,6,7],cell:11},81:{rings:[.2,.97],petals:[6,6,6],cell:9},82:{rings:[.2,.97],petals:[9,9,9],cell:9},83:{rings:[.2,.97],petals:[13,13,13],cell:9}});
/* A note is one sheet: thin waves run out of a whole rosette and fade before they reach the text. No plate, no hard edges. */
const edge=(c,w,h,a,b)=>{c.strokeStyle=blend(c,0,w,a,b);c.lineWidth=.75;for(const y of [12,h-12])band(c,0,w,y,2.6,{period:48,pinch:1,wave:24,lines:3})};
const sheet=(c,w,h,k,id,tier,cx,cy,R,cut=0,far=2.5)=>{c.fillStyle=k.paper;c.fillRect(0,0,w,h);const l=document.createElement('canvas'),g=canvasFor(l,w,h);g.strokeStyle=blend(g,Math.max(0,cx-R*2),w,k.a,k.b);g.lineWidth=.7;
 for(let y=-30;y<h+30;y+=h<200?5:6){g.beginPath();for(let x=0;x<=w;x+=3)g.lineTo(x,y+10*Math.sin(TAU*x/420+y/60)+5*Math.sin(TAU*x/190-y/34));g.stroke()}
 g.globalCompositeOperation='destination-in';const f=g.createRadialGradient(cx,cy,R*.6,cx,cy,R*far);f.addColorStop(0,'rgba(0,0,0,.75)');f.addColorStop(1,'rgba(0,0,0,0)');g.fillStyle=f;g.fillRect(0,0,w,h);
 c.drawImage(l,0,0,w,h);layRosette(c,art(O(id,tier),R,[k.a,k.b],k.paper),cx,cy,cut)};
const note=(c,w,h,k,id,tier,cut)=>{const s=w<400;sheet(c,w,h,k,id,tier,s?w-40:w*.74,h/2,s?33:h*.4,cut===2?0:cut,s?1.9:2.5);edge(c,w,h,k.a,k.b);
 if(cut===2){const x=s?w-40:w*.74,y=h/2,r=s?13:24;c.fillStyle='#17174A';c.beginPath();c.arc(x,y,r,0,TAU);c.fill();c.strokeStyle='#fff';c.lineWidth=r*.17;c.lineCap='round';c.beginPath();c.moveTo(x-r*.42,y+r*.02);c.lineTo(x-r*.1,y+r*.34);c.lineTo(x+r*.44,y-r*.3);c.stroke()}}; /* cut 2: a seal, the forecast held */
const DRAW={
 /* seller mark: tells sellers apart, says nothing about confidence */
 av(c,w,h,i){const R=w/2,[n,d,m]=[[4,.2,16],[8,.12,11],[14,.06,7],[3,.22,18],[5,.17,14],[6,.2,12],[12,.09,8],[7,.1,12],[10,.13,9],[5,.08,15],[9,.18,9],[3,.12,18],[6,.1,13]][i%13],hole=i<13?.26:i%2?.5:.12;c.translate(R,R);c.strokeStyle=blend(c,-R,R,'#2B34B5','#DB4527');c.lineWidth=R>30?.8:.9;lattice(c,R,n,()=>R*hole,t=>R*(.97-d+d*Math.cos(n*t)),n,m)},
 sealed(c,w,h,id,cut=0){note(c,w,h,NOTE.navy,id,80,+cut)},
 res(c,w,h,id,t,cut){note(c,w,h,NOTE[t],id,+t||80,+cut)},
 stub(c,w,h,t){const k=NOTE[t];c.fillStyle=k.paper;c.fillRect(0,0,w,h);edge(c,w,h,k.b,k.a)},
 fc(c,w,h,p,id,cut){const t=TIER(+p),k=NOTE[t],s=w<440;sheet(c,w,h,k,id,t,s?w-22:w-96,s?h/2:h*.62,s?52:104,+cut,s?1.8:2.6);numeral(c,Math.max(p,100-p)+'%',s?14:28,h/2+(s?16:25),s?40:70,k)},
 fan(c,w,h,t){const k=NOTE[t],s=w<440,top=s?62:76;c.fillStyle=k.paper;c.fillRect(0,0,w,h);if(t==='80'){c.save();c.translate(0,top);waves(c,w,h-top,k);c.restore();c.save();c.beginPath();c.rect(0,top,w,h);c.clip();layRosette(c,art(O('fan',80),s?84:150,[k.a,k.b],k.plate),w/2,h+4);c.restore()}
  c.strokeStyle=blend(c,0,w,k.a,k.b,k.a);c.lineWidth=.75;band(c,0,w,9,3,{period:48,pinch:1,wave:24,lines:4});numeral(c,t+'%',s?12:22,s?50:62,s?36:48,k)},
 ribbon(c,w,h){c.lineWidth=.85;c.strokeStyle=blend(c,0,w,'#2B34B5','#DB4527','#2B34B5');const q=w/Math.max(2,Math.round(w/320));band(c,0,w,h/2,h/2-6,{period:q,pinch:.2,wave:q/2,lines:26});band(c,0,w,h/2,h/2-18,{period:q,pinch:.2,wave:q,lines:18,phase:q/2})}
};
const cv=(...a)=>`<canvas data-draw="${a.join('|')}" aria-hidden="true"></canvas>`;
const paint=()=>{const s=document.querySelector('.hrs'),o=s?.querySelector('[aria-pressed=true]');if(o)s.scrollLeft=o.offsetLeft-(s.clientWidth-o.offsetWidth)/2;document.querySelectorAll('canvas[data-draw]').forEach(n=>{const w=n.clientWidth,h=n.clientHeight,[f,...a]=n.dataset.draw.split('|');if(w&&h)DRAW[f].call(n,canvasFor(n,w,h),w,h,...a)});};
