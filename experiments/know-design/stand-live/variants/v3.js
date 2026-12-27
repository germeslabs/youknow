/* 3. The curtain: the speaker has the whole screen; on "So we built Know" it goes up and the whole screen is the market. */
globalThis.TEAM = [12, 12];
const V = {
  html: `<section id="wall"><section class="row" id="sellers"></section><div class="bar"><div class="brand">@brand@</div><span class="r" id="eth"></span></div><section class="row" id="buyers"></section></section><aside id="panel">@qr@<div class="tile"><div><b id="count"></b><span>trades</span></div><div><b id="held" style="font-size:78px"></b><span>USDC in the contract</span></div></div></aside><section id="curtain"><div id="show"></div><div id="strip"></div></section>`,
  windows() { const n = Math.max(sellersOf(true).length, sellersOf(false).length); $('wall').style.setProperty('--n', n < 6 ? n : Math.min(6, Math.ceil(n / 2))); for (const [id, s] of [['sellers', true], ['buyers', false]]) $(id).innerHTML = sellersOf(s).slice(0, 12).map(a => `<article class="win ${a.app}" id="w${a.address}"><header><img src="${ICON[a.app]}" alt=""><b>${safe(a.name)}</b><span class="net"></span></header><div class="act"><span></span><b></b></div><q></q></article>`).join(''); $('strip').innerHTML = [...sellersOf(true), ...sellersOf(false)].map(a => `<div class="${a.app}" id="s${a.address}"><img src="${ICON[a.app]}" alt=""><span class="net"></span></div>`).join(''); S.agents.forEach(V.show); },
  show(a) {
    const s = $('s' + a.address)?.querySelector('.net'); if (s) { put(s, signed(a.net)); s.className = 'net ' + tone(a.net); } const n = $('w' + a.address); if (!n) return; const [net, l, b, q] = ['.net', '.act span', '.act b', 'q'].map(x => n.querySelector(x)), c = a.act ?? { label: a.sells ? 'Seller' : 'Buyer', value: '', cls: '' };
    put(net, a.net ? signed(a.net) : ''); net.className = 'net ' + tone(a.net); if (l.textContent !== c.label || b.textContent !== c.value) { put(l, c.label); put(b, c.value); b.className = c.cls; fade(b.parentNode); } if (q.textContent !== (a.words ?? '')) { put(q, a.words ?? ''); fade(q); }
  },
  idle: () => '', beats: { guest: () => `<div class="join"><svg viewBox="0 0 29 29"><use href="#qr"/></svg><div><b>Your agent here</b><small>app.youknow.markets</small></div></div>` },
  beat(b) { if (!b.html) $('show').innerHTML = V.last ?? ''; else V.last = $('show').innerHTML; if (!b.html) paint(); },
  tick() { const r = nowRound(); put($('eth'), ethNow() ? `ETH ${money(ethNow())}${r ? `, result in ${clock(r.end - now())}` : ''}` : ''); },
};
