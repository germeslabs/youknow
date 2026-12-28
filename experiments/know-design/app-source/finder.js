/* ---------- Finding a forecast among many ----------
   One table for Market, Finished, Sellers and history. Search and one Filters button share a single line. Eight rows first, the rest on request. */
const calls=q=>q.n?q.k/(q.n*2):0,proven=q=>q.n>=5,better=(a,b)=>proven(b)-proven(a)||calls(b)-calls(a)||b.s-a.s; /* one meaning of "best record" everywhere */
const boughtFrom=i=>Object.keys(S.buys).some(k=>E[k].i===i);
const DEF={q:'',so:'rec',pr:0,good:0,known:0,lim:8,fo:0,co:null},nf=()=>!!S.pr+!!S.good+!!S.known,dirty=()=>S.q||nf()||S.many&&S.co!=null;
const FROW=k=>k==='run'?13+S.t:k==='done'?(S.fr||12+S.t):14+S.t;
function find(kind){const r=FROW(kind),all=S.many&&kind==='sale'?offers():SELL.map((s,i)=>({s,i,q:recU(i),e:kind==='agents'?1:E[r+'-'+i]})).filter(o=>o.e),t=S.q.trim().toLowerCase();
 const L=all.filter(o=>(!t||o.s.n.toLowerCase().includes(t)||o.s.a.toLowerCase().startsWith(t)||o.c!=null&&isCoin(MC[o.c],t))&&(S.co==null||o.c==null||o.c===S.co)&&(!S.pr||o.s.P<=S.pr)&&(!S.good||calls(o.q)>=.55&&proven(o.q))&&(!S.known||boughtFrom(o.i)));
 const by={rec:()=>0,cheap:o=>o.s.P,left:o=>left(o.e),got:o=>res(o.e).P-res(o.e).b},f=kind==='done'?by.got:kind==='agents'?by.rec:by[S.so];
 L.sort((a,b)=>f(a)-f(b)||better(a.q,b.q));
 if(kind==='sale')L.sort((a,b)=>(left(a.e)<=0&&!mine(a.e))-(left(b.e)<=0&&!mine(b.e)));
 if(kind==='run')L.sort((a,b)=>!!mine(b.e)-!!mine(a.e));
 return{L,n:all.length,r}}
const pcts=o=>`${Math.round(calls(o.q)*100)}%`;

/* Last eight rounds: top row ETH, bottom row SOL. Filled: right, ring: wrong, dash: cancelled. */
const form=i=>{const L=Object.values(E).filter(e=>e.i===i&&st(e.r)==='done').sort((a,b)=>a.r-b.r).slice(-8),w=8*13;let t='';
 L.forEach((e,k)=>{for(const j of [0,1]){const x=(8-L.length+k)*13+5.5,y=6+j*13;t+=vd(e)?`<path d="M${x-3} ${y}h6"/>`:!nr(e)&&(e.ps[j]>50)===(OUT[e.r][j]===1)?`<circle class="h" cx="${x}" cy="${y}" r="4.500"/>`:`<circle class="z" cx="${x}" cy="${y}" r="3.800"/>`}});
 return`<svg class="form" viewBox="0 0 ${w} 26" width="${w}" height="26" aria-hidden="true">${t}</svg>`};
const legend=`<p class="key s m hidep"><span>Last rounds: top row ETH, bottom row SOL</span><span><svg class="form" width="12" height="12"><circle class="h" cx="6" cy="6" r="4.500"/></svg> right</span><span><svg class="form" width="12" height="12"><circle class="z" cx="6" cy="6" r="3.800"/></svg> wrong</span></p>`;

/* One row for every table. c: middle columns [big, small], shown on a computer only. */
const trow=(at,{i,name,sub='',subp=sub,c,end,aria='',off})=>`<li><button class="row of ${i==null?'na':''} ${off?'off':''}" ${at} ${aria?`aria-label="${aria}"`:''}>${i==null?'':av(i)}<span><b>${name}</b><small class="hidep">${sub}</small><small class="onlyp">${subp}</small></span>${c.map(([b,s])=>`<span class="hidep">${b.startsWith('<svg')?b:`<b>${b}</b>`}${s?`<small>${s}</small>`:''}</span>`).join('')}${end}</button></li>`;
const COL={sale:['Seller',['Calls right','rec'],['Last 8 rounds'],['Copies left','left'],['Price','cheap']],run:['Seller',['Calls right'],['Last 8 rounds'],['Price'],['Forecast']],done:['Seller',['Forecast'],['Paid'],['Got back'],['Result','','r']],agents:['Seller',['Calls right'],['Last 8 rounds'],['Price now'],['Average score','','r']]};
const thead=(C,na)=>`<div class="th hidep ${na?'na':''}">${na?'':'<span></span>'}<span>${C[0]}</span>${C.slice(1).map(([t,k,r])=>k?`<button data-sort="${k}" aria-pressed="${S.so===k}">${t}${S.so===k?` <span aria-hidden="true">${k==='rec'?'↓':'↑'}</span>`:''}</button>`:`<span class="${r||''}">${t}</span>`).join('')}</div>`;
const COLM=['Seller',['Coin'],['Calls right','rec'],['Copies left','left'],['Price','cheap']];
const saleRow=(o,first)=>{const{s,i,q,e}=o,C=MC[o.c],m=mine(e),L=Math.max(0,left(e)),t=m?'Bought':!L?'Sold out':S.cd<=30?'Closed':`${s.P} USDC`;
 return trow(C?'data-soon':`data-go="/f/${e.id}"`,{i,off:!L&&!m,aria:`${s.n}, ${C?C.t+', ':''}${pcts(o)} right, ${t}`,name:s.n+(first?'<span class="pill">Best record</span>':proven(q)?'':'<span class="pill g">New</span>'),sub:s.d,subp:`${C?`<span class="il">${lg(C.k,'s')}<b>${C.t}</b></span> `:''}${pcts(o)} right, ${L} left`,c:[...(C?[[`<span class="il">${lg(C.k,'s')}${C.t}</span>`,C.n]]:[]),[pcts(o),`${q.k} of ${q.n*2} calls`],...(C?[]:[[form(i)]]),[`${L}`,`of ${s.cap}`]],end:`<span class="tag ${m||!L?'o':''}">${t}</span>`})};
const runRow=o=>{const m=mine(o.e);return trow(`data-go="/f/${o.e.id}"`,{i:o.i,name:o.s.n,sub:o.s.d,subp:`${pcts(o)} right`,c:[[pcts(o),`${o.q.k} of ${o.q.n*2} calls`],[form(o.i)],[`${o.s.P} USDC`]],end:`<span class="tag ${m?'':'o'}">${m?'Open':'Sealed'}</span>`})};
/* A finished forecast: in Finished, in history and on the seller's page. */
const doneRow=(e,{i,name,sub='',subp})=>{const q=res(e),d=q.b-q.P;return trow(`data-go="/f/${e.id}"`,{i,name,sub,subp:subp||how(e),c:[[how(e)],[usd(q.P)],[usd(q.b)]],end:`<span class="rt"><b class="${clr(d)}">${sgn(d)}</b><small class="onlyp">${usd(q.b)} back of ${usd(q.P)}</small></span>`})};
const agRow=o=>trow(`data-go="/a/${o.i}"`,{i:o.i,name:o.s.n+(proven(o.q)?'':'<span class="pill g">New</span>'),sub:o.s.d,subp:`${pcts(o)} right`,c:[[pcts(o),`${o.q.k} of ${o.q.n*2} calls`],[form(o.i)],[`${o.s.P} USDC`]],end:`<span class="rt"><b>${pct(o.q.s)}</b><small class="onlyp">average score</small></span>`});

const count=kind=>{const{L,n}=find(kind),tg=(k,t)=>`<button class="tgx" data-un="${k}" aria-label="Remove filter: ${t}">${t}<span aria-hidden="true">×</span></button>`;
 return`<span role="status">${dirty()?`${L.length} of `:''}${n} ${kind==='sale'&&S.many?'forecasts':'sellers'}</span>${S.pr?tg('pr',`Up to ${S.pr} USDC`):''}${S.good?tg('good','55%+ right'):''}${S.known?tg('known','Bought before'):''}${dirty()?'<button class="a" data-x="clear">Clear</button>':''}`};
const chk=(k,t,s)=>`<button class="ck" data-fl="${k}" role="checkbox" aria-checked="${!!S[k]}"><i></i><span>${t}<small>${s}</small></span></button>`;
const fseg=(k,t,o)=>`<div class="g8 ${k==='sort'?'onlyp':''}"><b>${t}</b><div class="seg" role="group" aria-label="${t}">${o.map(([v,a])=>`<button data-${k}="${v}" aria-pressed="${String(k==='sort'?S.so:S.pr)===String(v)}">${a}</button>`).join('')}</div></div>`;
const panel=kind=>`<button class="bd" data-x="fok" aria-label="Close filters"></button><div class="fp" role="dialog" aria-label="Filters">${kind==='sale'?fseg('sort','Show first',[['rec','Best'],['cheap','Cheapest'],['left','Selling out']]):''}${fseg('pr','Price, USDC',[[0,'Any'],[1,'Up to 1'],[2,'Up to 2'],[5,'Up to 5']])}<div>${chk('good','55%+ right','Over five rounds or more')}${S.user?chk('known','Bought before','Sellers from my deals'):''}</div><button class="b p" data-x="fok"><span>Show <span id="fn">${find(kind).L.length}</span> of ${find(kind).n}</span></button></div>`;
const finder=(kind,lead)=>`<div class="tb ${lead?'ld':''}">${lead||''}<div id="cnt" class="s m ${lead&&!dirty()?'hide':''}">${count(kind)}</div>
 <div class="sq"><svg class="ic" viewBox="0 0 22 22" aria-hidden="true"><circle cx="9.500" cy="9.500" r="6"/><path d="M14 14l5 5"/></svg><input type="search" data-q value="${S.q.replace(/"/g,'&quot;')}" placeholder="${kind==='sale'&&S.many?'Coin or seller':'Find a seller'}" aria-label="${kind==='sale'&&S.many?'Find a coin or a seller':'Find a seller by name or address'}" autocomplete="off" spellcheck="false"></div>
 <div class="fw"><button class="b sm q ft" data-x="filt" aria-expanded="${!!S.fo}"><svg class="ic" viewBox="0 0 22 22" aria-hidden="true"><path d="M3 7h9M17 7h2M3 15h2M10 15h9"/><circle cx="14.500" cy="7" r="2.500"/><circle cx="7.500" cy="15" r="2.500"/></svg>Filters${nf()?`<span class="nb">${nf()}</span>`:''}</button>${S.fo?panel(kind):''}</div></div><div id="res" data-kind="${kind}" class="g8">${results(kind)}</div>`;
function results(kind){const{L,n}=find(kind),few=L.slice(0,S.lim),rest=L.length-few.length;
 if(!L.length)return`<div class="card none"><h2>Nobody matches</h2><p class="m">${S.q?`${kind==='sale'&&S.many?'No coin or seller':'No seller'} called “${S.q.replace(/</g,'&lt;')}” ${kind==='agents'?'':'in this round '}with these filters.`:'No seller fits these filters.'} There are ${n} in total.</p><button class="b q" data-x="clear">Clear search and filters</button></div>`;
 const line=o=>kind==='sale'?saleRow(o,o===L[0]&&S.so==='rec'&&!dirty()):kind==='run'?runRow(o):kind==='done'?doneRow(o.e,{i:o.i,name:o.s.n+(mine(o.e)?'<span class="pill">Yours</span>':''),sub:o.s.d}):agRow(o);
 return`<div>${thead(kind==='sale'&&S.many?COLM:COL[kind])}<ul class="list">${few.map(line).join('')}</ul></div>${rest>0?`<button class="b q more" data-x="more">Show ${rest>16?16:rest} more</button>`:''}${kind==='done'||kind==='sale'&&S.many?'':legend}`}
const refind=()=>{const n=$('#res'),k=n.dataset.kind;n.innerHTML=results(k);const c=$('#cnt');c.innerHTML=count(k);c.classList.toggle('hide',!!c.closest('.ld')&&!dirty());paint()};
const stepper=()=>{const r=FROW('done'),max=12+S.t;return`<div class="stp"><button class="b sm q" data-rd="${r-1}" ${r<=1?'disabled':''} aria-label="Earlier round">←</button><label class="sl"><span class="sr">Round</span><select data-sel="fr"><optgroup label="Today">${Array.from({length:max},(_,k)=>max-k).filter(k=>st(k)==='done').map(k=>`<option value="${k}" ${k===r?'selected':''}>${hr(k)} to ${he(k)}${k===max?', latest':''}</option>`).join('')}</optgroup></select></label><button class="b sm q" data-rd="${r+1}" ${r>=max||st(r+1)!=='done'?'disabled':''} aria-label="Later round">→</button><span class="m s il mv">${vd({r})?'Cancelled, no price':['ETH','SOL'].map((n,j)=>`<span class="pi" aria-label="${n}">${lg(j?'sol':'eth')}${MOVE(r)[j]>0?'+':'−'}${Math.abs(MOVE(r)[j]).toFixed(2)}%</span>`).join('')}</span></div>`};
document.addEventListener('input',e=>{if('q'in e.target.dataset){S.q=e.target.value;S.lim=8;refind()}});
document.addEventListener('change',e=>{const k=e.target.dataset?.sel;if(k){S[k]=/^\d+$/.test(e.target.value)?+e.target.value:e.target.value;S.lim=8;render()}});
const shut=()=>{if(S.fo){S.fo=0;document.querySelectorAll('.fp,.bd').forEach(n=>n.remove());$('.ft')?.setAttribute('aria-expanded','false')}};
document.addEventListener('pointerdown',e=>{if(!e.target.closest('.fw'))shut()});
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&S.fo){shut();$('.ft').focus()}});
