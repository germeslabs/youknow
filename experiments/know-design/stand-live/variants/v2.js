/* 2. The contract in the middle: a rosette as large as the money inside; a thread for every wallet whose money is there now. */
globalThis.TEAM = [12, 12];
const CX = 798, CY = 540, V = {
  html: `<canvas id="web"></canvas><section class="row" id="sellers"></section><section class="row" id="buyers"></section><div class="brand">@brand@</div><div id="show"></div>@qr@`,
  size: 0, sent: [],
  windows() { for (const [id, s] of [['sellers', true], ['buyers', false]]) $(id).innerHTML = sellersOf(s).map(a => `<article class="win ${a.app}" id="w${a.address}"><header><img src="${ICON[a.app]}" alt=""><b>${safe(a.name)}</b></header><div class="act"><span></span><b></b></div></article>`).join(''); S.agents.forEach(V.show); },
  show(a) { const n = $('w' + a.address); if (!n) return; const l = n.querySelector('.act span'), b = n.querySelector('.act b'), c = a.act ?? { label: a.sells ? 'Seller' : 'Buyer', value: '', cls: '' }; if (l.textContent !== c.label || b.textContent !== c.value) { put(l, c.label); put(b, c.value); b.className = c.cls; fade(b.parentNode); } },
  hear(v) { const e = S.entries.get(v.id); if (v.type === 'RefundClaimed' && e) V.sent.push({ who: v.who, at: now(), up: v.amount > e.price }); if (v.type === 'PayoutClaimed' && e?.sold) V.sent.push({ who: v.who, at: now(), up: v.amount > e.collateral }); V.sent = V.sent.filter(s => now() - s.at < 7e3); },
  idle: () => `<div class="big mid"><div><b id="held"></b><small>USDC in the contract</small></div></div>`,
  beats: {
    sorry: () => `<div class="big">“You’re absolutely<br>right. I’m sorry.”<small style="font-size:54px;margin-top:40px">Paid back to you: 0.00</small></div>`,
    twice: b => `<div class="big three">${[['−10', 'for the advice'], ['−40', 'for taking it'], [b === B.BEATS[3] ? '<i class="new" style="font-style:normal;display:inline-block">0</i>' : '?', 'the seller lost']].map(([x, t]) => `<div><b>${x}</b><small>${t}</small></div>`).join('')}</div>`,
    first() { const v = S.last; if (B.now().g === 'first') B.pin = v; return v ? `<div class="big mid"><div><b style="font-size:150px">${usd(v.collateral)}</b><small>${safe(name(v.who))} put down first</small></div></div>` : ''; },
    honest: () => `<div class="big mid"><div><b style="font-size:180px">Honesty pays.</b></div></div>`,
    nums: () => `<div class="big sides"><div><b id="n1"></b><small>purchases</small></div><i></i><div><b id="n2"></b><small>times a seller paid</small></div></div>`,
    guest: () => `<div class="big mid"><div><b style="font-size:150px">Your agent here</b></div></div>`,
    got() { const v = B.pin; if (!v?.extra || B.dep) return V.beats.first(); return `<div class="big mid"><div><small>${safe(name(v.seller))} was wrong. ${safe(name(v.who))} got back ${usd(v.price)}</small><b style="font-size:240px">+${usd(v.extra)}</b><small>on top</small></div></div>`; },
  },
  beat(b) { const w = b.g === 'got' && B.pin?.extra && !B.dep ? [B.pin.who, B.pin.seller] : b.g === 'first' || b.g === 'got' ? [S.last?.who] : null; V.only = w; $('stage').classList.toggle('focus', !!w); document.querySelectorAll('.win').forEach(n => n.classList.toggle('sel', !!w?.includes(n.id.slice(1)))); },
  frame() {
    const c = canvasFor($('web'), 1920, 1080), t = now(), g = B.now().g, bare = ['sorry', 'twice', 'odds'].includes(g); if (!V.xs || V.n !== S.agents.size) { V.n = S.agents.size; V.xs = {}; document.querySelectorAll('.win').forEach(n => V.xs[n.id.slice(1)] = n.offsetLeft + 8 + n.offsetWidth / 2); }
    V.size += (Math.sqrt(S.held / U / 1000) - V.size) * (V.size ? .03 : 1); const R = bare ? 0 : g === 'got' && V.only?.length > 1 || g === 'honest' || g === 'guest' ? 300 : g === 'first' || g === 'got' ? 250 : 185 + Math.min(1.2, V.size) * 55;
    /* a thread is engraved: a few thin lines that cross each other */
    const thread = (who, ink, alpha, n, amp, grown = 1) => { const a = S.agents.get(who), x = V.xs[who]; if (!a || !x) return; const y = a.sells ? 150 : 930, s = a.sells ? -1 : 1, X = CX + (x - CX) * .16, Y = CY + s * Math.sqrt(Math.max(0, R * R * .8 - (X - CX) ** 2)), bend = Math.min(150, Math.abs(Y - y) * .55), P = k => { const m = 1 - k; return [m * m * m * x + 3 * m * m * k * x + 3 * m * k * k * X + k * k * k * X, m * m * m * y + 3 * m * m * k * (y - s * bend) + 3 * m * k * k * (Y + s * bend * .87) + k * k * k * Y]; }; c.globalAlpha = alpha; c.strokeStyle = ink; c.lineWidth = 1.3;
      for (let j = 0; j < n; j++) { c.beginPath(); for (let i = 0; i <= 44 * grown; i++) { const k = i / 44, [px, py] = P(k); c.lineTo(px + amp * Math.sin(k * 16 + j * TAU / n) * Math.sin(Math.PI * k) ** .5, py); } c.stroke(); } c.globalAlpha = 1; };
    if (!bare && g !== 'honest') {
      const wide = a => 4 + Math.min(12, a / U / 6);
      if (V.only) V.only.forEach(w => { const s = S.agents.get(w)?.sells, paid = g === 'got' && V.only.length > 1; thread(w, paid ? s ? NO : GO : INK, 1, 12, 17); });
      else {
        for (const e of S.entries.values()) if (e.done === undefined && t - e.at < 36e5) { thread(e.who, INK, g === 'buyers' ? .12 : .75, 5, wide(e.collateral), Math.min(1, (t - e.at) / 1100)); for (const b of e.buyers) if (b.d === undefined) thread(b.who, '#2B34B5', g === 'sellers' ? .1 : .55, 3, wide(b.price * 2), Math.min(1, (t - b.at) / 1100)); }
        if (g !== 'guest') for (const s of V.sent) { const k = (t - s.at) / 7e3; if (k < 1) thread(s.who, s.up ? GO : NO, Math.min(1, (1 - k) * 2.5), 8, 13); }
      }
    }
    if (R) { const img = V.img ??= art(O('contract', 80), 235, ['#2B34B5', '#DB4527'], '#DDF3EA'); c.save(); c.translate(CX, CY); c.scale(R / 235, R / 235); c.globalAlpha = 1; c.fillStyle = '#DDF3EA'; c.beginPath(); c.arc(0, 0, 226, 0, TAU); c.fill(); c.globalAlpha = g === 'nums' ? .9 : .62; layRosette(c, img, 0, 0); if (g !== 'nums') { c.globalAlpha = 1; const f = c.createRadialGradient(0, 0, 0, 0, 0, 1); f.addColorStop(0, '#DDF3EA'); f.addColorStop(.62, 'rgb(221 243 234/.95)'); f.addColorStop(1, 'rgb(221 243 234/0)'); c.scale(236, g === 'got' ? 175 : 120); c.fillStyle = f; c.beginPath(); c.arc(0, 0, 1, 0, TAU); c.fill(); } c.restore(); }
  }, tick() { },
};
