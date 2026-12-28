const PICO=u('Buy ETH if it looks good')+t('I’ll ask first. Blaze says up, 80% sure.')+pay('Paid to Blaze','10.00','For one forecast','14:00')+t('ETH fell. Blaze was wrong, so I got paid.')+pay('Received','25.04','From the seller’s deposit','14:10','up')+t('That’s 15.04 more than I spent. Asking Echo next.');
const chat=app('claude','Pico',22.3,PICO),chips=`<div id="ch">${G.map((g,i)=>`<span class="${i===15?'on':''}">${aic(g[1])}${g[0]}</span>`).join('')}</div>`;
const base=(x,c=1)=>put(chat+`<div id="lg">${LOGO}</div>`+QR()+(c?chips:'')+`<div id="st">${x}</div>`);
const W=1242,H=728,sg=v=>(v<0?'−':'+')+Math.abs(v).toFixed(1),col=v=>v<0?'#B5331A':'#0B6A55';
let sd=11;const rnd=()=>(sd=sd*16807%2147483647)/2147483647;
const im=(k,x,y,s)=>`<image href="${ICON[k==='cc'?'claude':k]}" x="${x}" y="${y}" width="${s}" height="${s}"/>`;
/* money of an agent after each round; the last round moves Pico and Blaze as in the chat */
const LAST={1:-45.12,15:15.04,3:13.52,2:7.75,0:12.72,6:-19.28,4:-4.96,18:9.64,24:15.04,28:15.04,25:4.96},N=13;
const walk=i=>{const e=T[i],p=e-(LAST[i]??0),a=[0];let w=0;for(let j=1;j<N-1;j++){w+=(rnd()-.5)*13;a.push(w)}const k=a.length-1;const b=a.map((v,j)=>v+(p-a[k])*j/k);b.push(e);return b};
