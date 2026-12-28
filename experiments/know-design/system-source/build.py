"""Builds Desktop/know-design-system.html from the sources of the app screens. Run: python build.py"""
import re,base64,json,os
os.chdir(os.path.dirname(os.path.abspath(__file__)))
R=lambda f:open(f,encoding='utf-8').read(); A='../app-source/'
b64=lambda b:base64.b64encode(b).decode()
bk=R('../know-banknote.html'); sp=R(A+'sprite.svg.txt')
press=bk[bk.index('const TAU = Math.PI * 2;'):bk.index('/* ---------- The note ---------- */')]+bk[bk.index('function waves('):bk.index('const sum = v =>')]+R(A+'press.js')
css=R(A+'new.css').strip()
sym={k:re.search(r'<symbol id="%s".*?</symbol>'%k,sp,re.S)[0] for k in('logo','mark')}
inner=lambda s:re.sub(r'^<symbol[^>]*>|</symbol>$','',s).replace('currentColor','#17174A')
def only_know(s): # drop the letters y, o, u so that the file holds just the word
    m=re.search(r'<g fill="#17174A"><path d="([^"]+)"',s); subs=re.findall(r'M[^M]+',m[1])
    left=lambda q:min(float(a) for a in re.findall(r'(-?[\d.]+) -?[\d.]+',q)); print([round(left(q)) for q in subs]); keep=[q for q in subs if left(q)>1900]; assert len(keep)==3,'k, n, w'
    print('letters kept',len(keep),'of',len(subs)); return s.replace(m[1],''.join(keep))
svg=lambda vb,x:f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{vb}">{x}</svg>'
L=inner(sym['logo']); SV=dict(know=svg('1960 0 2728 830',only_know(L)),youknow=svg('0 0 4688 1024',L),mark=svg('0 0 100 100',inner(sym['mark'])))
lum=lambda h:sum(w*(c/12.92 if c<=.04045 else ((c+.055)/1.055)**2.4) for w,c in zip((.2126,.7152,.0722),[int(h[i:i+2],16)/255 for i in(1,3,5)]))
def cr(a,b): x,y=sorted((lum(a),lum(b)),reverse=True); return (x+.05)/(y+.05)
sw=lambda n,h,v,u:f'<button data-hex="{h}"><i style="background:{h}"></i><span><b>{n}</b><code>{h}</code><code>{v}</code><small>{u}</small></span></button>'
SW=[('Ink','#17174A','--foreground','Text, main button, sealed note'),('Page','#F4F7F6','--background','Behind everything'),('Card','#FFFFFF','--card','Cards, fields, windows'),('Mint field','#9CD9C3','--field','Brand colour for large areas'),
('Muted text','#4F5370','--muted-foreground','Second line'),('Soft grey','#E6ECEA','--muted','Back of a switch, progress'),('Line','#D3DBD9','--border','Borders of cards, rows'),('Light mint','#D6EFE5','--accent','Selected, helpful hint'),
('Your money','#2B34B5','--money-own','Bars, focus ring, first ink'),('Seller’s deposit','#DB4527','--money-seller','Stripes, second ink. Not for text'),('Good','#0B6A55','--good','Plus, right'),('Bad','#B5331A','--bad','Minus, wrong, errors'),]
PA=[('Up to 64%: sand','#FBE7CB','--note-60-paper','Inks #00705F and #C2401C'),('65 to 74%: lilac','#E8E2FA','--note-70-paper','Inks #4A2BB3 and #C81F5F'),('From 75%: mint','#DDF3EA','--note-80-paper','Inks #2B34B5 and #DB4527'),('Sealed: navy','#17174A','--note-sealed-paper','Inks #A9B4FF and #FF9B82')]
CO=[('Muted text on the page','#4F5370','#F4F7F6'),('Muted text on the mint field','#4F5370','#9CD9C3'),('Good on sand paper','#0B6A55','#FBE7CB'),('Bad on lilac paper','#B5331A','#E8E2FA'),('White on dark green','#FFFFFF','#0B6A55'),('Navy on the “never opened” coral','#17174A','#F2AE96')]
con=''.join(f'<div><span>{n}</span><span class="flex" style="gap:8px"><i style="background:{b};color:{a};border:1px solid var(--line);border-radius:6px;padding:4px 12px;font-style:normal">Text</i></span><b>{cr(a,b):.1f} to 1</b></div>' for n,a,b in CO); assert all(cr(a,b)>=4.5 for _,a,b in CO)
back=lambda p:5*(1.1-.9*(1-4*(p/100)**2))
fan=''.join(f'<div class="lift"><div class="slip"><canvas data-draw="fan|{t}" aria-hidden="true"></canvas><span class="sr">{t}% sure</span><div class="d">{back(t):.2f}<small>USDC</small></div></div></div>' for t in(60,70,80))
v=R(A+'views.js'); ICO=dict(re.findall(r"(\w):'(<[^']+)'",v[v.index('const IC='):v.index('const ic=')])); t=v[v.index('const tick='):]; TI=dict(re.findall(r"(\w+):'(<[^']+)'",t[:t.index('</svg>`;')]))
ic=lambda p,c='':f'<svg class="ic {c}" viewBox="0 0 22 22" aria-hidden="true">{p}</svg>'
names=[(ICO['m'],'Market'),(ICO['p'],'Sell'),(ICO['s'],'Sellers'),(ICO['a'],'Agent'),(ICO['d'],'My deals'),(TI['lock'],'Sealed'),(TI['ok'],'Right'),(TI['no'],'Wrong'),(TI['half'],'One of two'),(TI['time'],'Waiting'),(TI['zero'],'Cancelled')]
icons=''.join(f'<div>{ic(p,"bg")}{n}</div>' for p,n in names)
lgu=lambda f:'data:image/svg+xml;base64,'+b64(open(A+'logos/'+f+'.svg','rb').read())
PR=[('w3-ETH','ETH'),('w3-SOL','SOL'),('w3-USDC','USDC'),('w3n-base','Base'),('w3-PYTH','Pyth'),('w3w-metamask','MetaMask'),('lo-claudecode-color','Claude Code'),('lo-codex-color','Codex'),('lo-mcp','MCP')]
partners=''.join(f'<div><img class="lg" src="{lgu(f)}" alt="">{n}</div>' for f,n in PR)
en=lambda z,k,p,h,s:f'<div class="z-{z}"><span class="vv">{ic(TI[k])}{p}</span><span class="d">{h}</span><small>{s}</small></div>'
ends=''.join([en('win','no','Seller wrong','You made 7.52 USDC','Both calls wrong. Torn note'),en('half','half','1 of 2 right','You made 0.21 USDC','Can be a small plus or minus. Whole note'),en('paid','ok','Seller right','You paid 2.94 USDC for a good forecast','Both calls right. Whole note with a seal'),en('never','lock','Never opened','You made 8.00 USDC','The answer was never opened. Stamp'),en('void','zero','Cancelled','You got all 5.00 USDC back','No price came. Stamp'),en('wait','time','Counting','Counting your result','Steps instead of a note'),en('earn','ok','For the seller: earned','You earned 2.70 USDC','Dark green, like any plus'),en('lose','no','For the seller: lost','You lost 3.26 USDC','Lilac, not alarm red')])
row=lambda i,n,s,a,b,c='':f'<li><button class="row"><canvas class="av" data-draw="av|{i}" aria-hidden="true"></canvas><span><b>{n}</b><small>{s}</small></span><span class="rt"><b class="{c}">{a}</b><small>{b}</small></span></button></li>'
rows=row(0,'Meridian','Right 14 of 20','5.00 USDC','8 copies left')+row(1,'Halden','Right 11 of 20','3.00 USDC','2 copies left')+row(2,'Orrin','Round 12, both calls wrong','+7.52','12.52 back of 5.00','up')
steps=''.join(f'<div style="border-top:1.5px solid var(--ink);padding-top:2cqw"><p><b>{a}</b><br>{b}</p></div>' for a,b in[('Seal','The seller hides an answer and leaves a deposit'),('Buy','The buyer pays and sees it at the start'),('Count','The price decides who gets the money')])
img=lambda f:'data:image/webp;base64,'+b64(open('shots/'+f+'.webp','rb').read())
notecss=''
o=R('page.html'); V=dict(ICON=b64(SV['mark'].encode()),FONTS=R(A+'fonts.css'),SYMBOLS=''.join(sym.values()),SWATCHES=''.join(sw(*x) for x in SW),PAPERS=''.join(sw(*x) for x in PA),CONTRAST=con,ETH=lgu('w3-ETH'),FAN=fan,AVS=''.join(f'<canvas class="av" data-draw="av|{i}" aria-hidden="true"></canvas>' for i in range(12)),ENDS=ends,ROWS=rows,ICONS=icons,PARTNERS=partners,STEPS=steps,S1=img('01-landing-1280'),S2=img('27-result-wrong-1280'),S3=img('02-market-375'),S4=img('06-forecast-375'),S5=img('27-result-wrong-375'),S6=img('47-sell-how-sure-375'),BRIEF=R('brief.md'),TOKENS=R('tokens.css'),APPCSS=css,PRESS=press,SVGS=json.dumps(SV))
PARTS=json.loads(R('parts.json'))
def part(m):
    h=PARTS[m[1]]['h'].replace('<h1 tabindex="-1">','<h1 role="paragraph">'); h=re.sub(r' id="(?!cnt|res)[^"]*"| data-(?:go|x|d|buy|w|ds|up|rg|q1|nq|mc|pr|fl|lv2|copy|open)(?![\w-])(?:="[^"]*")?','',h); used.add(m[1]); return h
used=set(); o=re.sub(r'%%P:(\w+)%%',part,o); print('parts not used:',set(PARTS)-used)
PN={k:b64(open(f'png/{k}.png','rb').read()) for k in ('note-torn','note-sealed','calls','stack')} if os.path.exists('png/stack.png') else {}
V['PNGS']=json.dumps(PN); V['PNGBTNS']=''.join(f'<button class="b sm q" data-act="note:{k}">{n}</button>' for k,n in (('note-torn','Torn note'),('note-sealed','Sealed note'),('calls','Two open calls'),('stack','Stack 60, 70, 80')))
o=re.sub(r'%%(\w+)%%',lambda m:V[m[1]],o)
open('../../know-design-system.html','w',encoding='utf-8',newline='\n').write(o); print(len(o)//1024,'KB')
