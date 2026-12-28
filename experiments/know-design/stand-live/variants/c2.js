/* Chat 2: the conversation on the left, the race of all sellers always next to it, the buyers below. */
globalThis.TEAM = [12, 12];
/*chat*/
const V = {
  html: `<section id="main"><div id="centre"><div class="brand">@brand@</div><div id="show"></div></div><aside id="side"><h3>Sellers, by what they earned</h3><div class="lanes" id="sellers"></div></aside><aside id="panel">@qr@<div class="tile"><div><b id="count"></b><span>trades</span></div><div><b id="comp"></b><span>USDC sellers paid for mistakes</span></div></div><i id="held" hidden></i></aside></section><section class="row" id="buyers"></section>`,
  windows() { $('sellers').innerHTML = ''; $('buyers').innerHTML = sellersOf(false).map(a => `<div class="chip ${a.app === 'guest' ? 'out' : a.app}" id="w${a.address}">${img(a)}<b>${safe(a.name)}</b><span class="net"></span></div>`).join(''); S.agents.forEach(V.show); run(); }, show(a) { if (!a.sells) chip(a); },
  beats: { ...BEATS, honest: () => talk('plain calm', '<b>Know</b>', [msg('l', 'Honesty pays.', 'loud most')]) }, idle: live, tick() { put($('comp'), usd(S.comp)); follow(); run(); }, beat: run,
};
