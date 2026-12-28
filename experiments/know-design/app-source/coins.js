/* ---------- When there are more coins (a later version, S.many turns it on) ----------
   One forecast is about one coin, so a coin has its own round. Everybody picks the coin first, and buyers and sellers use the same picker. */
const MC=[['BTC','Bitcoin'],['ETH','Ethereum'],['SOL','Solana'],['BNB','BNB'],['XRP','XRP'],['DOGE','Dogecoin'],['ADA','Cardano'],['AVAX','Avalanche'],['LINK','Chainlink'],['TRX','Tron'],['DOT','Polkadot'],['LTC','Litecoin']].map(([t,n])=>({t,n,k:t.toLowerCase()}));
const two=[MC[1],MC[2]],cn=j=>S.many?MC[S.mc]:two[j];
const offers=()=>{const w=[0,1,2,0,3,1,2,4,0,5,1,6,2,7,0,8,1,9,2,10,3,11];let k=0;return SELL.flatMap((s,i)=>{const e=E['14-'+i];return e?Array.from({length:1+i%3},()=>({s,i,q:recU(i),e,c:w[k++%w.length]})):[]})};
const onSale=c=>offers().filter(o=>o.c===c).length;
const isCoin=(m,t)=>m.t.toLowerCase().startsWith(t)||m.n.toLowerCase().startsWith(t);
const cgrid=a=>{const t=S.cq.trim().toLowerCase(),L=MC.map((m,i)=>({m,i})).filter(o=>!t||isCoin(o.m,t));
 return L.length?L.map(({m,i})=>`<button data-${a}="${i}" ${a==='co'?`aria-pressed="${S.co===i}"`:''}>${lg(m.k)}<span><b>${m.t}</b><small>${a==='co'?`${onSale(i)} on sale`:m.n}</small></span></button>`).join(''):`<p class="m">No coin called “${S.cq.replace(/</g,'&lt;')}”.</p>`};
const cpick=a=>`<div class="g16"><div class="sq"><svg class="ic" viewBox="0 0 22 22" aria-hidden="true"><circle cx="9.500" cy="9.500" r="6"/><path d="M14 14l5 5"/></svg><input type="search" data-cq="${a}" value="${S.cq.replace(/"/g,'&quot;')}" placeholder="Find a coin" aria-label="Find a coin by name" autocomplete="off" spellcheck="false"></div><div class="cg" id="cg">${cgrid(a)}</div></div>`;
/* The market: the most traded coins in one line, the rest behind the last button. */
const cbar=()=>{const top=[0,1,2],x=S.co!=null&&!top.includes(S.co)?S.co:null,b=(i,h)=>`<button class="chip il" data-co="${i}" aria-pressed="${String(S.co??'')===String(i)}">${h}</button>`;
 return`<div class="fw cbar" role="group" aria-label="Coin">${b('','All')}${top.map(i=>b(i,lg(MC[i].k,'s')+MC[i].t)).join('')}<button class="chip il" data-cp aria-expanded="${!!S.cp}" aria-pressed="${x!=null}">${x!=null?lg(MC[x].k,'s')+MC[x].t:`${MC.length} coins`}<span aria-hidden="true">▾</span></button>${S.cp?`<button class="bd" data-cp aria-label="Close coins"></button><div class="fp" role="dialog" aria-label="Coins">${cpick('co')}</div>`:''}</div>`};
document.addEventListener('click',e=>{const b=e.target.closest('[data-co],[data-mc],[data-cp],[data-soon]');if(!b)return;const d=b.dataset;
 if('soon'in d)return toast('More coins come later. This page stays the same, with one coin on it.');
 if('cp'in d){S.cp=S.cp?0:1;S.cq=''}else if('co'in d){S.co=d.co===''?null:+d.co;S.cp=0;S.cq='';S.lim=8}else{S.mc=d.mc===''?null:+d.mc;S.cq='';S.dr.up=[null,null]}
 render();('cp'in d&&S.cp||d.mc===''?$('[data-cq]'):'co'in d||'cp'in d?$('[data-cp]'):$('.ud button'))?.focus()});
document.addEventListener('input',e=>{const a=e.target.dataset.cq;if(a){S.cq=e.target.value;$('#cg').innerHTML=cgrid(a)}});
document.addEventListener('keydown',e=>{if(e.key==='Enter'&&e.target.dataset?.cq&&S.cq)$('#cg button')?.click();if(e.key==='Escape'&&S.cp){S.cp=0;render();$('[data-cp]')?.focus()}});
document.addEventListener('pointerdown',e=>{if(S.cp&&!e.target.closest('.cbar')){S.cp=0;document.querySelectorAll('.cbar .fp,.cbar .bd').forEach(n=>n.remove());$('[data-cp]')?.setAttribute('aria-expanded','false')}});
