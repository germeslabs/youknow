// node extract.cjs : takes real parts out of the finished app screens (Desktop/know-app-banknote.html), nothing is redrawn here
const T='<temporary-folder>/tool/x.js';
const p=require('module').createRequire(T)('puppeteer-core'),fs=require('fs');const U='file:///<desktop>/know-design-parts.html?s=';
// step: {name: [selector, index of the match, how many children of a list to keep]}
const J={g1:{note:['.hero .lift',0],three:['.three',0],fan:['.fan',0],top:['.top',0]},g2:{tip:['.tip',0],seg:['.seg',0],tb:['.tb',0],th:['.th',0],rows:['#res .list',0,4]},g6:{filters:['.fp',0]},
b1:{sealed:['.ca .lift',0],pay:['.card',0],bars:['.bars',0],lv:['.seg.lv',0],seller:['.list',0],acc:['.acc',0]},b6:{slips:['.fcs',0],steps:['.steps',0],clock:['.card',0]},
b7:{check:['dialog .dl',0]},b8:{wait:['dialog .dl',0]},b2:{wallets:['dialog .dl',0]},r2:{e_wrong:['.rz',0],flow:['.mb',0],done:['.cc2 .card, .cc .card, .main .card',0]},r6:{e_half:['.rz',0]},r1:{e_right:['.rz',0]},r3:{e_never:['.rz',0]},r5:{e_void:['.rz',0]},b10:{e_count:['.rz',0]},s6:{e_earn:['.rz',0]},s7:{e_lose:['.rz',0]},
s9:{coins:['.mks',0],act:['.act',0]},s10:{stack:['.stk',0],nums:['.nms',0]},a6:{code:['.code',0]},a1:{pick:['.pick.lo',0]}};
(async()=>{const b=await p.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true,args:['--hide-scrollbars']});setTimeout(()=>{console.log('TIMEOUT');try{require('child_process').execSync(`taskkill /PID ${b.process().pid} /T /F`,{stdio:'ignore'})}catch{}process.exit(1)},55000);
const out={},g=await b.newPage();await g.setViewport({width:1280,height:900,deviceScaleFactor:1});
for(const[s,q]of Object.entries(J)){await g.goto(U+s,{waitUntil:'load'});await new Promise(r=>setTimeout(r,250));
 const r=await g.evaluate(q=>{const o={};for(const[k,[sel,i,n]]of Object.entries(q)){const e=document.querySelectorAll(sel)[i];if(!e){o[k]=null;continue}const w=Math.round(e.getBoundingClientRect().width),c=e.cloneNode(true);if(n)[...c.children].slice(n).forEach(x=>x.remove());c.querySelectorAll('canvas').forEach(x=>{x.removeAttribute('width');x.removeAttribute('height')});o[k]={w,h:c.outerHTML}}return o},q);
 for(const k in r)if(!r[k])console.log('MISSING',s,k);else{out[k]={...r[k],s};console.log(s,k,r[k].w,r[k].h.length)}}
fs.writeFileSync(__dirname+'/parts.json',JSON.stringify(out));await b.close();process.exit(0)})()
