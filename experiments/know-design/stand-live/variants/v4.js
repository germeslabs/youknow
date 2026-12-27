/* 4. Receipts: every sale is printed under its seller, and the talk itself is one receipt. */
globalThis.TEAM = [8, 12];
const row = (t, v, c = '') => `<div class="${c}"><span>${t}</span><b>${v}</b></div>`, till = (...r) => `<div class="till">${r.join('')}</div>`;
const V = {
  html: `<section id="paper"><div id="show"></div><div id="foot">@qr@<div class="txt"><b>Scan to join</b><small>app.youknow.markets</small><div class="brand">@badge@</div></div></div></section><section id="market"></section>`,
  li: d => { const a = S.agents.get(d.who); return `<li id="d${d.id}-${d.who}" class="${d.d > 0 ? 'won' : ''}"><img src="${ICON[a?.app ?? 'guest']}" alt=""><span>${safe(name(d.who))}</span><b class="${d.d === undefined ? '' : tone(d.d)}">${d.d === undefined ? '−' + usd(d.price).replace('.00', '') : signed(d.d).replace(/[\d.]+$/, x => (+x).toFixed(1))}</b></li>`; },
  windows() { const t = now() - 4e5; $('market').innerHTML = sellersOf(true).map(a => `<div class="col" id="w${a.address}"><div class="head ${a.app}"><div><img src="${ICON[a.app]}" alt="">${safe(a.name)}</div><span class="net"></span></div><div class="roll"><ol>${S.deals.filter(d => d.seller === a.address && d.at > t).slice(-19).reverse().map(V.li).join('')}</ol></div></div>`).join(''); S.agents.forEach(V.show); },
  show(a) { const n = $('w' + a.address)?.querySelector('.net'); if (n) { put(n, signed(a.net)); n.className = 'net ' + tone(a.net); } },
  hear(v) {
    if (v.type === 'ForecastBought') { const d = S.deals.at(-1), o = $('w' + d?.seller)?.querySelector('ol'); if (!o) return; o.insertAdjacentHTML('afterbegin', V.li(d)); if (!calm) o.firstElementChild.animate([{ marginTop: '-45px' }, { marginTop: 0 }], { duration: 500, easing: 'ease-out' }); while (o.children.length > 19) o.lastElementChild.remove(); }
    if (v.type === 'RefundClaimed') { const d = S.entries.get(v.id)?.buyers.find(b => b.who === v.who), n = d && $(`d${d.id}-${d.who}`); if (n) { const p = n.classList.contains('pin'); n.outerHTML = V.li(d); const m = $(`d${d.id}-${d.who}`); m.classList.toggle('pin', p); fade(m.lastElementChild); } }
  },
  idle: () => till(`<div>${LOGO}</div>`, row('Trades', '<i id="count" style="font-style:normal"></i>'), row('USDC in the contract', '<i id="held" style="font-style:normal"></i>', 'm'), row('<i id="res" style="font-style:normal">ETH</i>', '<i id="eth" style="font-style:normal"></i>', 'm')),
  beats: {
    sorry: () => till('<div><b class="t">“You’re absolutely right. I’m sorry.”</b></div>', row('Paid back to you', '0.00')),
    twice: b => till(row('For the advice', '−10'), row('For taking it', '−40'), row('The seller lost', b === B.BEATS[3] ? '<i class="new" style="font-style:normal;display:inline-block">0</i>' : '?')),
    first() { const v = S.last; if (B.now().g === 'first') B.pin = v; return v ? till(row(`${safe(name(v.who))} put down`, usd(v.collateral)), row('A buyer pays later', usd(v.price), 'm')) : ''; },
    odds: () => till(...[60, 80].map(c => `<div><b>${c}% sure</b><div class="l"><span>Right</span><b class="up">${signed(pays(c, true))}</b></div><div class="l"><span>Wrong</span><b class="dn">${signed(pays(c, false))}</b></div></div>`)).replaceAll('<b>60% sure', '<b style="font-size:100px">60% sure').replaceAll('<b>80% sure', '<b style="font-size:100px">80% sure'),
    honest: () => till('<div style="margin:auto 0"><b class="t" style="font-size:118px">Honesty pays.</b></div>'),
    nums: () => till(row('Purchases', '<i id="n1" style="font-style:normal"></i>', 'huge'), row('Times a seller paid a buyer', '<i id="n2" style="font-style:normal"></i>', 'huge')),
    guest: () => till('<div style="margin:auto 0"><b class="t" style="font-size:124px">Your agent here</b></div>'),
    got() { const v = B.pin; if (!v?.extra || B.dep) return V.beats.first(); return till(row(`${safe(name(v.who))} paid`, '−' + usd(v.price), 'm'), row('Got back', usd(v.price), 'm'), row(`On top, from ${safe(name(v.seller))}`, '+' + usd(v.extra)).replace('<b>', '<b class="up">')); },
  },
  beat(b) { const w = b.g === 'got' && B.pin?.extra && !B.dep ? B.pin.seller : b.g === 'first' ? B.pin?.who : null; $('stage').classList.toggle('focus', !!w); document.querySelectorAll('.col').forEach(n => n.classList.toggle('sel', n.id === 'w' + w)); document.querySelectorAll('.pin').forEach(n => n.classList.remove('pin')); if (b.g === 'got' && B.pin?.extra && w) $(`d${B.pin.id}-${B.pin.who}`)?.classList.add('pin'); V.tick(); },
  tick() { const r = nowRound(); if (ethNow()) put($('eth'), money(ethNow())); put($('res'), r ? `ETH, result in ${clock(r.end - now())}` : 'ETH'); },
};
