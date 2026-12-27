import re,base64,json
o=open('../../know-app-ux.html',encoding='utf-8').read(); bk=open('../../know-design/know-banknote.html',encoding='utf-8').read()
R=lambda f:open(f,encoding='utf-8').read()
def cut(s,a,b): i=s.index(a); return i,s.index(b,i)
i,j=cut(o,'<style>','</style>'); o=o[:i]+'<style>\n'+R('fonts.css')+R('new.css')+o[j:]
sp=R('sprite.svg.txt'); sym=re.search(r'<symbol id="logo".*?</symbol>',sp,re.S)[0]
o=o.replace('<body>','<body>\n<svg width="0" height="0" style="position:absolute" aria-hidden="true">'+sym+'</svg>',1)
F=dict(metamask='w3w-metamask',coinbase='w3w-coinbase',wc='w3w-wallet-connect',claude='lo-claude-color',code='lo-claudecode-color',codex='lo-codex-color',cursor='lo-cursor',openai='lo-openai',mcp='lo-mcp',usdc='w3-USDC',eth='w3-ETH',sol='w3-SOL',pyth='w3-PYTH',base='w3n-base',**{c:'cc-'+c for c in 'btc bnb xrp doge ada avax link trx dot ltc'.split()})
LG={k:'data:image/svg+xml;base64,'+base64.b64encode(open(f'logos/{v}.svg','rb').read()).decode() for k,v in F.items()}
press=bk[bk.index('const TAU = Math.PI * 2;'):bk.index('/* ---------- The note ---------- */')]+bk[bk.index('function waves('):bk.index('const sum = v =>')]
i,j=cut(o,"const LOGO='","\n"); o=o[:i]+'const LG='+json.dumps(LG)+';'+o[j:]
i,j=cut(o,"/* The logo's arm","const cd=("); o=o[:i]+press+R('press.js')+o[j:]
i,j=cut(o,"const row=(at","const W='Finish"); o=o[:i]+R('views.js')+R('coins.js')+R('brand.js')+R('deals.js')+o[j:]
i,j=cut(o,"const D={","let pend=null;"); o=o[:i]+R('dialogs.js')+o[j:]
def r(a,b,n=1):
    global o
    assert o.count(a)==n,(o.count(a),a[:90]); o=o.replace(a,b)
r('Know app prototype','youknow app, banknote design')
r("pct=x=>(x>0?'+':x<0?'−':'')","pct=x=>(x>=.005?'+':x<=-.005?'−':'')")
for k,l in [("{n:'Claude',",'claude'),("{n:'Cursor',",'cursor'),("{n:'Claude Code',",'code'),("{n:'Codex',",'codex'),("{n:'ChatGPT',",'openai'),("{n:'Another agent',",'mcp')]: r(k,k+f"lg:'{l}',")
r("all:false,hall:false","all:false,hall:false,lv:80,q:'',so:'rec',fo:0,pr:0,good:0,known:0,lim:8,fr:0,hf:'all'")
r("const MOVE=r=>",R('more.js')+"const MOVE=r=>")
r("for(let r=1;r<13+S.t;r++){const e=E[r+'-'+i];if(!vd(e))","for(let r=1;r<13+S.t;r++){const e=E[r+'-'+i];if(e&&!vd(e))")
r("const ask=(t,d,yes,no,fail)=>{pend={yes,no,fail};open('sign',{t,d})}","const ask=(t,d,yes,no,fail,x={})=>{pend={yes,no,fail};open('sign',{t,d,...x})}")
r("const open=(k,o)=>{dlg.innerHTML=D[k](o)","const open=(k,o,b,c)=>{shown=0;dlg.innerHTML=D[k](o,b,c)")
r("ask(`1 of 2: limit ${n} to ${S.limit} USDC a day`,'A free signature. You can change the limit later.',()=>ask(`2 of 2: put in ${S.budget} USDC`,'The money goes to your balance in the contract. You can take it back. No network fee.',","ask(`Limit ${n} to ${S.limit} USDC a day`,'Signature 1 of 2, free. The contract keeps this limit, and you can change it later.',()=>ask(`Put in ${S.budget} USDC`,'Signature 2 of 2. The money goes to your balance in the contract, and you can take it back. No network fee.',")
r("S.step=3;dlg.close();render(1)},stop),stop)}","S.step=3;dlg.close();render(1)},stop,null,{k:2}),stop,null,{k:1})}")
r("more today.`)},","more today.`,1)},")
r("sort((a,b)=>b.q.s-a.q.s).find(","sort((a,b)=>better(a.q,b.q)).find(")
r("${pct(b.q.s)} over ${b.q.n} rounds","${Math.round(calls(b.q)*100)}% right over ${b.q.n} rounds")
r("hall(){","manage(){S.step=0;dlg.close();go('/connect');open('lim')},cal(){toast('Prototype: a calendar file with a reminder downloads.')},chain(){toast('Prototype: the transaction opens on basescan.org.')},filt(){S.fo=S.fo?0:1;render()},fok(){S.fo=0;render();$('.ft')?.focus()},clear(){Object.assign(S,DEF);render();$('[data-q]')?.focus()},more(){const n=S.lim;S.lim+=16;refind();document.querySelectorAll('#res .list .row')[n]?.focus()},hall(){")
r("else if(d.buy)buy(d.buy);","else if(d.lv){S.lv=+d.lv;render()}else if(d.fl){S[d.fl]=S[d.fl]?0:1;S.lim=8;render()}else if(d.un){S[d.un]=0;S.lim=8;render();$('.ft').focus()}else if(d.pr){S.pr=+d.pr;S.lim=8;render()}else if(d.sort){S.so=d.sort;S.lim=8;render()}else if(d.hf){S.hf=d.hf;S.hall=false;render()}else if(d.rd){S.fr=+d.rd;S.lim=8;render();$('.hrs [aria-pressed=true]')?.focus({preventScroll:true})}else if(d.buy)buy(d.buy);")
r("v.innerHTML=header()+`<main>${fn(p[2])}</main>`;","v.innerHTML=header()+`<main>${fn(p[2])}</main>`;v.className='p-'+(p[1]||'home');paint();")
r("\nrender();\nwindow.__t=","\nrender();\nPromise.all(['600 40px Besley','500 40px Besley','500 14px \"Schibsted Grotesk\"'].map(f=>document.fonts.load(f,'0189%'))).then(paint);{let w=innerWidth;addEventListener('resize',()=>{if(innerWidth!==w){w=innerWidth;paint()}})}\nwindow.__t=")
i=o.index("function buy(id){"); j=o.index("const X={",i); o=o[:i]+R('buy.js')+o[j:]
r("hf:'all'","hf:'all',op:{...PAST},cnt:0,sell:{},dr:{up:[null,null],c:[65,65],P:1,n:3,s:1},role:'buy',way:0,paying:{},many:0,co:null,mc:null,cq:'',cp:0")
r("const net=f=>","const sellNet=f=>Object.keys(S.sell||{}).filter(r=>f(S.sell[r].by)).reduce((x,r)=>x+(st(+r)==='done'?sres(+r).g:-depo(S.sell[r])),0);\nconst net=f=>sellNet(f)+")
r("reduce((x,[id])=>x+SELL[E[id].i].P,0);\n","reduce((x,[id])=>x+SELL[E[id].i].P,0)+Object.values(S.sell).filter(x=>x.by!=='me').reduce((a,x)=>a+depo(x),0);\n")
r("||S.cd<=0?'Sales are closed.'","||S.cd<=30?'Sales are closed.'")
r("const X={close(){S.intent=null;dlg.close()}","const X={...FX,...AX,close(){S.intent=null;dlg.close()}")
r("if(S.buys[k]==='agent')S.buys[k]='old:'+S.agent.n;","if(S.buys[k]==='agent')S.buys[k]='old:'+S.agent.n;for(const k in S.sell)if(S.sell[k].by==='agent')S.sell[k].by='old:'+S.agent.n;")
r("const{t,cd,miss,buys,dep,agent,paused,pay,base}=S","const{t,cd,miss,buys,dep,agent,paused,pay,base,op,sell,role,way,paying}=S")
r("kept:{buys,dep,agent,paused,pay,base}","kept:{buys,dep,agent,paused,pay,base,op,sell,role,way,paying}")
r("if(d.go)go(d.go);","if(d.go){if(dlg.open)dlg.close();go(d.go)}else if(d.open)unseal(d.open);else if(d.role){S.role=d.role;render()}else if(d.up){const j=+d.up[0],u=+d.up[1];S.dr.up[j]=S.dr.up[j]===u?null:u;render();$(`.ud [data-up='${d.up}']`)?.focus()}else if(d.ds){S.dr.s=+d.ds;render(1)}else if(d.q1){S.dr[d.q1[0]]+=+d.q1.slice(1);render();const n=$(`[data-q1='${d.q1}']`);(n.disabled?$(`[data-nq='${d.q1[0]}']`):n).focus()}")
r("S.t++;S.cd=59*60+48;","S.t++;S.cd=59*60+48;if(S.t===2){S.cnt=1;setTimeout(()=>{S.cnt=0;render()},3500)}")
# going back to a long list returns to the same place in it
r("const sync=()=>{const h=location.hash.slice(1);if(h&&h!==S.r){S.r=h;render(1)}};","const sync=()=>{const h=location.hash.slice(1);if(h&&h!==S.r){const f=S.r;S.r=h;render(1);place(f)}};")
r("function go(r){","const Y={};addEventListener('scroll',()=>{if(S.r==='/app'||S.r==='/agents')Y[S.r]=scrollY},{passive:true});const place=from=>{if(/^\\/[fa]\\//.test(from)&&Y[S.r])scrollTo(0,Y[S.r])};\nfunction go(r){const from=S.r;S.fo=S.cp=0;")
r("history.pushState(null,'','#'+r)}catch{}render(1)}","history.pushState(null,'','#'+r)}catch{}const y=Y[r];render(1);if(y){Y[r]=y;place(from)}}")
r('https://youknow.markets/mcp','https://app.youknow.markets/api/mcp',o.count('https://youknow.markets/mcp'))
r('id="reset">Start over</button>','id="reset">Start over</button><a class="a" href="journey.html">Journey map</a>'); r('.proto span{margin-right:auto}','.proto span{margin-right:auto}.proto a{color:inherit;padding-block:8px}')
r("if(dlg.open)dlg.close();S=fresh();go('/')","if(dlg.open)dlg.close();runs++;S=fresh();go('/')")
r("const bal=w=>w==='me'?S.base+net(x=>x==='me')-S.dep:S.dep+net(x=>x!=='me');","const onWay=()=>Object.keys(S.paying).reduce((a,id)=>a+SELL[E[id].i].P,S.way?depo(S.way.x):0); /* signed and not mined yet, only from the wallet */\nconst bal=w=>w==='me'?S.base+net(x=>x==='me')-S.dep-onWay():S.dep+net(x=>x!=='me');")
r("return S.buys[id]?'You already have this forecast.':st(e.r)!=='sale'||S.cd<=30?'Sales are closed.':left(e)<=0?'All copies are sold.':","return S.buys[id]?'You already have this forecast.':S.paying[id]?'Your payment is on its way.':closed(e,m)?closed(e,m):")
r("const why=(id,w)=>","const closed=(e,m=30)=>st(e.r)!=='sale'||S.cd<=m?'Sales are closed.':left(e)<=0?'All copies are sold.':'';\nconst why=(id,w,m)=>")
for x,y in ((' on Know. ',' on youknow. '),('with Know filled in','with youknow filled in'),('connect to Know.','connect to youknow.')): o=o.replace(x,y)
r("if(S.cd>0&&--S.cd===0)S.t<2?next():render();","if(S.cd>0&&--S.cd===0)S.t<2?next():render();else if(S.cd===60&&S.r==='/make'||S.cd===30&&/^\\/(f|a|app)(\\/|$)/.test(S.r)&&document.activeElement?.tagName!=='INPUT')render();")
r('--transport http know ','--transport http youknow ',o.count('--transport http know ')); r('mcp add know --url','mcp add youknow --url',o.count('mcp add know --url')); r("cl:'claude'","cl:'code'")
# The agent has a wallet of its own: no budget, limit or pause, because the contract has none.
def cutx(a,b,new=''):
    global o
    assert o.count(a)==1,(o.count(a),a); i=o.index(a); j=o.index(b,i+len(a)); o=o[:i]+new+o[j:]
cutx("const sellNet=f=>","const onWay=","const pot=w=>w==='me'?S:S.ags[w],AK=()=>Object.keys(S.ags);\nconst net=w=>{const p=pot(w);return Object.entries(p.sell).reduce((x,[r,s])=>x+(st(+r)==='done'?sres(+r,w).g:-depo(s)),0)+Object.keys(p.buys).reduce((x,id)=>{const q=res(E[id]);return x-q.P+(st(E[id].r)==='done'?q.b:0)},0)};\n")
cutx("const bal=w=>","const hits=","const bal=w=>w==='me'?S.base+net('me')-onWay():20+net(w); /* a sample agent starts with 20 test USDC */\n")
cutx(":w==='agent'&&S.paused?",":bal(w)<P?"); cutx("const held=","\n","const held=w=>Object.keys(pot(w).buys).filter(id=>st(E[id].r)!=='done').reduce((a,id)=>a+SELL[E[id].i].P,0);")
cutx("const who=w=>","\n"); cutx("const W='Finish","const wk=")
r("dep:0,pay:'me',agent:null,",""); r("budget:10,limit:5,paused:false,","ags:{},sel:'',ad:'',ae:0,wt:0,")
r("e.sold-(S.buys[e.id]?1:0)","e.sold-(S.buys[e.id]?1:0)-AK().filter(k=>S.ags[k].buys[e.id]).length")
r("BASE=20-net(x=>x==='me')","BASE=20-net('me')")
cutx("manage(){","cal(){"); cutx(" start(){const c=CL","\nconst keep=","};\n"); cutx(" logout(){","\n"," logout(){const{t,cd,miss,ags,buys,base,op,sell,way,paying}=S;S={...fresh(),t,cd,miss,ags,r:'/me',kept:{buys,base,op,sell,way,paying}};dlg.close();render(1);toast('Logged out.')},")
cutx("else if(d.lim){","else if(d.lv){"); cutx("else if(d.pay){","\n")
r("if(r==='/connect'&&!S.agent)S.step=0","if(r==='/connect'&&!S.ags[S.cl])S.step=0")
assert not re.search(r"S\.(agent|dep|pay|paused|budget|limit)\b|\bCL\[",o),re.search(r".{60}S\.(agent|dep|pay|paused|budget|limit)\b.{40}|\bCL\[.{40}",o)
import sys; sys.path.insert(0,'../story2'); from scn import add; o=add(o)
open('../../know-app-banknote.html','w',encoding='utf-8',newline='').write(o); print(len(o)//1024,'KB')
