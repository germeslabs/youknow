// The prototype of the pages inside the app: node server.mjs [port]
// Reads the public API of the site, and takes coin prices from Binance as a stand-in for the Pyth feed the site does not have yet.
import fs from 'fs';import http from 'http';
const port=+process.argv[2]||3112,dir=new URL('./',import.meta.url),API='https://app.youknow.markets/api/',file=new URL('cache.json',dir);
const D={v:1,R:{},W:{},sig:{},now:0,at:0,err:''};
try{Object.assign(D,JSON.parse(fs.readFileSync(file)))}catch{}
D.v=Date.now();
const get=async u=>{for(let i=0;;i++){try{const r=await fetch(u,{signal:AbortSignal.timeout(12000)});if(!r.ok)throw Error(r.status+' '+u);return await r.json()}catch(e){if(i>1)throw e;await new Promise(s=>setTimeout(s,700))}}};
const all=async(u,k)=>{const L=[];let c='',first;do{const d=await get(API+u+(c?`?cursor=${encodeURIComponent(c)}`:''));first??=d;L.push(...d[k]);c=d.nextCursor}while(c&&L.length<5000);return[first,L]};
const px=(x,a)=>x==null?null:x*10**a.expo;
let busy=0;
const pull=async()=>{if(busy)return;busy=1;try{
 const[first,L]=await all('rounds','items'),now=first.now??Date.now()/1000,todo=L.filter(r=>{const sig=[r.phase,r.entryCount,r.purchaseCount,r.settledTx,['reveal','settled'].includes(r.phase)&&now<r.end+1500?now/15|0:0].join();r.sig=sig;return D.sig[r.roundId]!==sig});
 for(let i=0;i<todo.length;i+=5)await Promise.all(todo.slice(i,i+5).map(async r=>{const k=`rounds/${r.chainId}/${r.market}/${r.roundId}`,[[,E],[,T]]=await Promise.all([all(k,'entries'),all(k+'/trades','items')]);
  for(const e of E)D.W[e.seller]=e.testWallet??null;for(const t of T)D.W[t.account]=t.testWallet??null;
  const n={id:+r.roundId,kind:r.kind,ph:r.phase,t0:r.start,t1:r.end,A:r.assets.map(a=>({s:a.symbol,a:px(a.startPrice,a),b:px(a.endPrice,a),up:a.up})),tx:r.settledTx,
   E:E.map(e=>({id:+e.entryId,who:e.seller,P:e.price/1e6,max:e.maxCopies,ok:e.envelopeReady,st:e.state,ps:e.probs&&e.probs.map(p=>p/100),sc:e.score==null?null:e.score/1e10})),
   T:T.map(t=>({k:t.kind,who:t.account,amt:t.amount/1e6,e:+t.entryId,t:t.time}))};
  if(JSON.stringify(n)!==JSON.stringify(D.R[n.id])){D.R[n.id]=n;D.v++}D.sig[r.roundId]=r.sig}));
 D.off=now-Date.now()/1000;D.at=Date.now();D.err='';if(todo.length)fs.writeFileSync(file,JSON.stringify(D))
}catch(e){D.err=String(e.message);console.error('pull',D.err)}busy=0};
pull();setInterval(pull,6000);
// Prices second by second from the start of a round. One series for each start.
const PX={},SYM=['ETH','SOL','BTC'];
const series=async(t0,t1)=>{const s=PX[t0]??={d:{ETH:[],SOL:[],BTC:[]},at:0,p:null};const need=()=>Math.min(...SYM.map(k=>s.d[k].length));
 if(Date.now()-s.at<900||need()>t1-t0)return s;return s.p??=(async()=>{try{for(let i=0;i<5;i++){s.at=Date.now();const n=await Promise.all(SYM.map(async k=>{const L=await get(`https://api.binance.com/api/v3/klines?symbol=${k}USDT&interval=1s&startTime=${(t0+s.d[k].length)*1000}&endTime=${t1*1000}&limit=1000`);for(const x of L)s.d[k].push(+x[4]);return L.length}));if(Math.max(...n)<1000)break}}catch(e){console.error('px',e.message)}s.p=null;return s})()};
// Every other address is the start page, a Next.js app of its own.
const START=+process.env.START_PORT||3115;
const start=(q,a)=>{const p=http.request({host:'127.0.0.1',port:START,path:q.url,method:q.method,headers:{...q.headers,host:`localhost:${START}`}},r=>{a.writeHead(r.statusCode,r.headers);r.pipe(a)});p.on('error',()=>{a.writeHead(302,{location:'/deals'});a.end()});q.pipe(p)};
const types={html:'text/html; charset=utf-8',js:'text/javascript; charset=utf-8',css:'text/css; charset=utf-8'};
http.createServer(async(q,a)=>{const u=new URL(q.url,'http://x'),json=o=>{a.writeHead(200,{'content-type':'application/json','cache-control':'no-store'});a.end(JSON.stringify(o))};
 try{
  if(u.pathname==='/data'){const now=Date.now()/1000+(D.off||0),base={v:D.v,now,age:(Date.now()-D.at)/1000,err:D.err};return json(+u.searchParams.get('v')===D.v?base:{...base,R:Object.values(D.R),W:D.W})}
  if(u.pathname==='/px'){const t0=+u.searchParams.get('t0'),r=Object.values(D.R).find(r=>r.t0===t0);if(!r)return json({});const s=await series(t0,r.t1),f=+u.searchParams.get('from')||0;return json(Object.fromEntries(SYM.map(k=>[k,s.d[k].slice(f)])))}
  const f=/^\/(deals|buyers|sellers)(\/|$)/.test(u.pathname)?'index.html':u.pathname.slice(1);
  if(!/^(index\.html|app\.js|ink\.js|style\.css|vendor\/(fonts\.css|press\.js|logo\.svg\.html))$/.test(f))return start(q,a)
  let b=fs.readFileSync(new URL(f,dir));if(f==='index.html')b=String(b).replace('<!--logo-->',()=>fs.readFileSync(new URL('vendor/logo.svg.html',dir),'utf8'));
  a.writeHead(200,{'content-type':types[f.split('.').pop()],'cache-control':'no-store'});a.end(b)
 }catch(e){a.writeHead(500);a.end(String(e.message))}
}).listen(port,'127.0.0.1',()=>console.log(`http://localhost:${port}`));
