/* Race and chats: three apps where agents really type, next to them the race; every seller leaves a trail, a crossing is an overtaking. */
globalThis.TEAM = [12, 12];
/*real*/
const V = {
  html: `<section id="left"><div class="brand">@brand@</div><div id="apps"></div><div id="nums"><div><b id="n1"></b><span>purchases</span></div><div><b id="n2"></b><span>times a seller paid a buyer</span></div></div></section><canvas id="race"></canvas><aside id="panel">@qr@<div class="tile"><div><b id="count"></b><span>trades</span></div><div><b id="comp"></b><span>USDC sellers paid for mistakes</span></div></div><i id="held" hidden></i></aside><section class="row" id="buyers"></section><section id="over"><div id="show"></div></section>`,
  ico: {}, windows() { V.t0 ??= now() - 25e4; $('buyers').innerHTML = sellersOf(false).map(a => `<div class="chip ${a.app === 'guest' ? 'out' : a.app}" id="w${a.address}"><img src="${mark(a)}" alt=""><b>${safe(a.name)}</b><span class="net"></span></div>`).join(''); chats(); S.agents.forEach(a => a.sells || chip(a)); },
  show(a) { if (a.sells) spoke(a); else chip(a); }, idle: () => '', beats: SCENES,
  beat(b) { if (b.g === 'sorry' && V.talk !== B.since) { V.talk = B.since; V.t0 = now(); } V.title = b.g === 'honest' ? 'Honesty pays.' : undefined; if (!V.beats[b.g] || b.g === 'honest') V.scene = null; }, frame() { keys(); flight($('race'), 'line'); }, tick() { put($('comp'), usd(S.comp)); if (B.now().g === 'nums') B.count(); },
};
