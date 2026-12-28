// node png.cjs : transparent pictures of the real notes, for slides
const T='<temporary-folder>/tool/x.js';
const p=require('module').createRequire(T)('puppeteer-core');
(async()=>{const b=await p.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true,args:['--hide-scrollbars']});setTimeout(()=>{console.log('TIMEOUT');try{require('child_process').execSync(`taskkill /PID ${b.process().pid} /T /F`,{stdio:'ignore'})}catch{}process.exit(1)},45000);
const g=await b.newPage();await g.setViewport({width:1280,height:900,deviceScaleFactor:2});await g.goto('file:///<desktop>/know-design-system.html');await new Promise(r=>setTimeout(r,900));
for(const[n,s]of[['note-torn','.hero .lift'],['note-sealed','#notes .ds-sm:nth-of-type(1) .lift'],['calls','#notes .fcs'],['stack','#notes .fan']]){
 const r=await g.evaluate(s=>{document.querySelectorAll('[data-h]').forEach(e=>e.remove());const st=document.createElement('style');st.dataset.h=1;st.textContent='html,body,.k{background:none!important}body *{visibility:hidden}.shotx,.shotx *{visibility:visible!important}.ds-top{display:none}';document.head.append(st);document.querySelectorAll('.shotx').forEach(e=>e.classList.remove('shotx'));const e=document.querySelector(s);e.classList.add('shotx');const q=e.getBoundingClientRect();return{x:q.x+scrollX-20,y:q.y+scrollY-20,width:q.width+40,height:q.height+44}},s);
 await g.screenshot({path:__dirname+'/png/'+n+'.png',clip:r,omitBackground:true,captureBeyondViewport:true});console.log(n,r.width,r.height)}
await b.close();process.exit(0)})()
