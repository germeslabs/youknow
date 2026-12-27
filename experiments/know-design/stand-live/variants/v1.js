/* 1. One deal close up: two real agents talk in full size, the others stand in the rows, the middle belongs to the speaker. */
globalThis.TEAM = [12, 12];
const V = {
  html: `<section class="row" id="sellers"></section><section id="main"><div class="side" id="left"><article class="chat"></article><div class="tile"><div><b id="count"></b><span>trades</span></div><div><b id="held"></b><span>USDC in the contract</span></div></div></div><div id="centre"><div class="brand">@brand@</div><div id="show"></div><canvas id="time"></canvas></div><div class="side" id="right"><article class="chat"></article>@qr@</div></section><section class="row" id="buyers"></section>`,
  f: { at: 0 }, windows() { chips(); V.pick(true); }, show(a) { chip(a); if (a.address === V.f.seller) V.chat('left', a); if (a.address === V.f.buyer) V.chat('right', a); },
  chat(side, a) {
    const n = $(side).firstElementChild, body = a.log.slice(-11).map(l => l.words !== undefined ? `<p class="w">${safe(l.words)}</p>` : `<p><span>${safe(l.label)}</span><b class="${l.cls}">${l.value}</b></p>`).join('');
    const key = a.address + a.net + body; if (n.dataset.k === key) return; const other = n.dataset.a !== a.address; n.dataset.k = key; n.dataset.a = a.address; n.className = 'chat ' + a.app; n.innerHTML = `<header><img src="${ICON[a.app]}" alt=""><b>${safe(a.name)}</b><span class="net ${tone(a.net)}">${signed(a.net)}</span></header><div class="log">${body}</div>`; fade(other ? n : n.querySelector('.log').lastElementChild ?? n);
  },
  /* the pair in focus stays for 20 seconds, so that it can be read */
  pick(force) {
    const g = ready ? B.now().g : 'live', t = now(); let d; if (g === 'got' && B.pin && !B.dep) d = { seller: B.pin.seller, who: B.pin.who, id: B.pin.id }; else if (g === 'first' && B.pin) d = { seller: B.pin.who, who: V.f.buyer, id: B.pin.id }; else if (force || t - V.f.at > 20e3) d = S.deals.findLast(d => d.done && d.done > t - 9e3) ?? S.deals.at(-1);
    if (!d || d.id === V.f.id && d.who === V.f.buyer && d.seller === V.f.seller) return; V.f = { at: t, id: d.id, seller: d.seller, buyer: d.who }; document.querySelectorAll('.chip.sel').forEach(n => n.classList.remove('sel')); for (const [k, w] of [['left', d.seller], ['right', d.who]]) { $('w' + w)?.classList.add('sel'); const a = S.agents.get(w); if (a) V.chat(k, a); }
  },
  idle() { const e = S.entries.get(V.f.id); if (!e) return ''; const n = safe(name(e.who)); V.key = e.id + '' + (e.d ?? ''); return e.d === undefined ? paper('dk', [`deal|${e.r}-${e.id}|80|1`, `${n} put down`, usd(e.collateral)], ['slab|navy', 'Buyers pay', usd(e.price)]) : paper(e.d < 0 ? 'torn' : '', [`deal|${e.r}-${e.id}|${e.d < 0 ? 60 : 80}`, `${n} was ${e.d < 0 ? 'wrong' : 'right'}`, signed(e.d)], [`slab|${e.d < 0 ? 60 : 80}`, 'Buyers', String(e.sold)]); },
  beat() { V.pick(); }, tick() { V.pick(); timeline(); const e = S.entries.get(V.f.id); if (e && !B.now().html && V.key !== e.id + '' + (e.d ?? '')) B.draw(); },
};
