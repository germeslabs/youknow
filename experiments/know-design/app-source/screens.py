U="user:1,w:'MetaMask'";A="agent:{n:'Claude',lim:5},pay:'agent',dep:10,role:'both'"
B="buys:{'14-0':'me'},op:{'14-0':1}"
def sell(up='[1,0]',by='me',n=5,P=2,sold=2): return "sell:{14:{up:%s,c:[64,58],P:%d,n:%d,by:'%s',sold:%d}}"%(up,P,n,by,sold)
D="dr:{up:[1,0],c:[64,58],P:2,n:5,s:%d}"; D1,D2,D3=D%1,D%2,D%3
# id: address, state, clicks, highlighted element
D_={
"g1":("/","",[],'main .b.p'),"g2":("/app","",[],'.row.of'),"g3":("/app","tab:'done'",[],'.row'),"g6":("/app","pr:2,good:1",['[data-x="filt"]'],'.fp .b.p'),
"b1":("/f/14-0","",[],'[data-buy]'),"g5":("/a/0","",[],'.b.p'),"e3":("/f/15-2",U+",t:1,cd:2520",[],''),
"b2":("/f/14-0","",['[data-buy]'],'[data-w="MetaMask"]'),"x4":("/f/14-0","",['[data-buy]','[data-d="nowallet"]'],'[data-x="mm"]'),
"b3":("/f/14-0","",['[data-buy]','[data-w="MetaMask"]'],''),"e1":("/f/14-0","",['[data-buy]','[data-w="MetaMask"]','[data-x="no"]'],''),"x7":("/f/14-0",U+",first:1,base:0",[],'[data-x="usdc"]'),
"b7":("/f/14-0",U,['[data-buy]'],'[data-x="pay"]'),"b4":("/f/14-0",U,['[data-buy]','[data-x="pay"]'],''),"e2":("/f/14-0",U,['[data-buy]','[data-x="pay"]','[data-x="fail"]'],'dialog .b.p'),
"b8":("/f/14-0",U,['[data-buy]','[data-x="pay"]','[data-x="yes"]'],''),"e5":("/f/14-0",U,['[data-buy]','[data-x="pay"]','[data-x="gone"]'],'dialog .b.p'),"e6":("/f/14-0",U,['[data-buy]','[data-x="pay"]','[data-x="hold"]'],'dialog .b.p'),
"b5":("/f/14-0",U+","+B,[],''),"m1":("/app",U+",buys:{'14-0':'me'}",[],''),
"b9":("/f/14-0",U+",t:1,cd:3300,buys:{'14-0':'me'}",[],'[data-open]'),"b6":("/f/14-0",U+",t:1,cd:2520,"+B,[],''),"b10":("/f/14-0",U+",t:2,cd:3500,cnt:1,"+B,[],''),
"r1":("/f/14-0",U+",t:2,cd:2520,"+B,[],''),"r6":("/f/13-1",U+",t:1,cd:2520",[],''),"r2":("/f/14-2",U+",t:2,cd:2520,buys:{'14-2':'me'}",[],''),"r3":("/f/11-2",U+",buys:{'11-2':'me'}",[],''),
"r4":("/f/14-0",U+",t:2,miss:1,cd:3588,"+B,[],''),"r5":("/f/14-0",U+",t:7,miss:2,cd:252,"+B,[],''),
"x6":("/me",U+","+A+",t:2,cd:2520,buys:{'14-0':'agent','14-2':'me','15-1':'me'},"+sell().replace('14:','13:',1),[],''),
"a1":("/connect","",[],'[data-x="start"]'),"a2":("/connect",U+",step:1",[],''),"x1":("/connect",U+",step:1",['.card details summary'],''),
"a3":("/connect",U+",step:2,role:'both'",[],'[data-x="approve"]'),"a4":("/connect",U+",step:2",['[data-x="approve"]'],''),"x2":("/connect",U+",step:2",['[data-x="approve"]','[data-x="no"]'],''),
"a5":("/connect",U+",step:2",['[data-x="approve"]','[data-x="yes"]'],''),"a6":("/connect",U+",step:3,"+A,[],'[data-x="ask"]'),"a7":("/connect",U+",step:3,"+A,['[data-x="ask"]'],'[data-x="deals"]'),
"a10":("/connect",U+",step:3,"+A,['[data-x="asks"]'],'[data-x="deals"]'),"x3":("/connect",U+",step:3,"+A+",buys:{'14-0':'agent'}",['[data-x="ask"]'],'[data-x="manage"]'),
"a8":("/connect",U+","+A.replace('lim:5','lim:10')+",buys:{'14-1':'agent'},sell:{14:{up:[1,0],c:[66,57],P:1,n:3,by:'agent',sold:2}}",[],''),"e4":("/connect",U+",paused:true,"+A.replace("pay:'agent'","pay:'me'"),[],'[data-x="pause"]'),"a9":("/connect",U+","+A+",buys:{'14-0':'agent'}",['[data-d="disc"]'],'[data-x="discYes"]'),
 "g7":("/app","many:1",[],'[data-cp]'),"s11":("/make","many:1",[],'[data-mc="2"]'),"s1":("/make","",[],'[data-up="01"]'),"s9":("/make",D1,[],'[data-ds="2"]'),"s10":("/make",U+","+D2,[],'[data-ds="3"]'),"s2":("/make",U+","+D3,[],'[data-x="seal"]'),"s3":("/make",U+","+D3,['[data-x="seal"]'],''),"s4":("/mine/14",U+","+sell(),[],''),
"s5":("/mine/14",U+",t:1,cd:2520,"+sell(),[],''),"s6":("/mine/14",U+",t:2,cd:2520,"+sell(),[],''),"s7":("/mine/14",U+",t:2,cd:2520,"+sell('[0,1]'),[],''),"s8":("/make",U+",first:1,base:6,"+D2,[],'[data-q1="n-1"]'),
}
S=D_
