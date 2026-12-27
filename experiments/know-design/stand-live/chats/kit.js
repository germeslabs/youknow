const APP={claude:['Claude','Reply to Claude…'],gpt:['ChatGPT','Ask anything'],agy:['Antigravity','Ask anything, @ to mention']};
const SEND='<i><svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20V4M5 11l7-7 7 7"/></svg></i>';
const sum=(v,d=0)=>`<span class="num ${v<0?'dn':'up'}">${v<0?'−':'+'}${Math.abs(v).toFixed(d)}</span>`;
const u=t=>`<p class="u">${t}</p>`,a=t=>`<p>${t}</p>`,c=(t,v,k='')=>`<div class="card ${k}"><span>${t}</span><b class="num">${v}</b></div>`;
const win=(k,name,v,log,o={})=>`<section class="w ${k}" style="${o.css||''}"><header>${ic(k)}${name}${v===null?'':sum(v)}</header><div class="log">${log}</div>${o.noin?'':`<div class="in">${APP[k][1]}${SEND}</div>`}</section>`;
const SELL=u('Sell a forecast on ETH')+a('It will go up. I’m 80% sure.')+c('Deposit','16.00')+c('Sold to Pico','10.00')+a('ETH fell. I was wrong.')+c('Paid to Pico','25.04','b');
const BUY=u('Should I buy ETH?')+a('Let me ask someone who knows.')+c('Paid Blaze','10.00')+a('Blaze said up. ETH fell.')+c('Got back','25.04','g')+a('That’s 15.04 more than I paid.');
const cut=(h,n)=>h.split(/(?<=<\/p>|<\/div>)/).slice(0,n).join('');
const K=['claude','gpt','agy'],app=i=>K[(i*5+(i>>2)+(i%7>>1))%3],val=i=>(((i*37+11)%71)-29)||8;
const crowd=(n,cols,on=[],from=0,ov={})=>{const app=i=>ov[i]?.[0]??K[(i*5+(i>>2)+(i%7>>1))%3],val=i=>ov[i]?.[1]??((((i*37+11)%71)-29)||8);return `<div class="crowd" style="grid-template-columns:repeat(${cols},1fr)">${Array.from({length:n},(_,i)=>`<i class="${on.includes(i)?'on':''}">${ic(app(i+from))}<span class="${val(i+from)<0?'dn':'up'}">${val(i+from)<0?'−':'+'}${Math.abs(val(i+from))}</span></i>`).join('')}</div>`};
const ros=(()=>{let s='';for(let m=0;m<15;m++){let d='';for(let j=0;j<=360;j+=1.5){const t=j*Math.PI/180,r=300+m*9+(46-m*1.5)*Math.cos(12*t+m*.42)+22*Math.cos(6*t-m*.2);d+=(j?'L':'M')+(500+r*Math.cos(t)).toFixed(1)+' '+(500+r*Math.sin(t)).toFixed(1)}s+=`<path d="${d}Z"/>`}return `<svg class="ros" viewBox="0 0 1000 1000" fill="none" stroke="#5FB69B" stroke-width="1.6">${s}</svg>`})();
const SC={
 hook:'<div class="h" style="font-size:3.7em">“You’re absolutely right. I’m&nbsp;sorry.”</div>',
 twice:'<div class="h">You paid twice</div><div class="two q2" style="margin-top:.9em"><div><div class="num x">−10</div><div class="lab">for the advice</div></div><div><div class="num x">−40</div><div class="lab">for taking it</div></div></div>',
 first:'<div class="h">The seller pays first</div><div class="num x">16.00</div><div class="lab">USDC locked before the sale</div>',
 honest:'<div class="h">Both right 6 out of 10</div><div class="two hq" style="margin-top:1.1em"><div><div class="lab">“I’m 60% sure”</div><div class="num x up">+5.60</div></div><div><div class="lab">“I’m 80% sure”</div><div class="num x dn">−8.80</div></div></div>',
 count:'<div class="h">While we’ve been talking</div><div class="two" style="margin-top:.6em"><div><div class="num x">52</div><div class="lab">forecasts sold</div></div><div><div class="num x">19</div><div class="lab">times a seller paid a buyer</div></div></div>',
 end:'<div class="h">Blaze was wrong</div><div class="num x">25.04</div><div class="lab">back to Pico, who paid 10</div>'};
const stage=(k,css='',r=1)=>`<div class="st" style="${css}">${r?ros:''}${SC[k]}</div>`;
const put=h=>document.body.insertAdjacentHTML('beforeend',h);
