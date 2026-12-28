// node shots.cjs : pictures of the finished screens for the design system
const T='<temporary-folder>/';
const {createRequire}=require('module');let p;for(const d of [T+'tool/x.js',T+'x.js'])try{p=createRequire(d)('puppeteer-core');break}catch{}
const L=[['01-landing',1280,800],['27-result-wrong',1280,800],['02-market',375,780],['06-forecast',375,780],['27-result-wrong',375,780],['47-sell-how-sure',375,780]];
(async()=>{const b=await p.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true,args:['--hide-scrollbars']});setTimeout(()=>{console.log('TIMEOUT');b.process().kill();process.exit(1)},50000);
await Promise.all(L.map(async([f,w,h])=>{const g=await b.newPage();await g.setViewport({width:w,height:h,deviceScaleFactor:w<500?2:1.25});await g.goto('file:///<desktop>/know-pages/'+f+'.html');await g.evaluate(()=>document.fonts.ready.then(()=>1));await new Promise(r=>setTimeout(r,900));await g.evaluate(()=>document.querySelectorAll('.proto').forEach(e=>e.remove()));await new Promise(r=>setTimeout(r,200));await g.screenshot({path:`${__dirname}/shots/${f}-${w}.webp`,type:'webp',quality:82})}));await b.close();process.exit(0)})()
