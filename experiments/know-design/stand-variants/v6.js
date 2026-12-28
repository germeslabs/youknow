/* A trading terminal: hardly any sentences, only instruments. Lines are the profit of every agent, bars are the volume of every round,
   the tape lists trades, the heat map shows all agents (size = traded, colour = profit). The arrows lead through the pitch in BEATS. */
WARM = 24; COUNT = 48;
const slab = (c, w, h, t) => { const k = NOTE[t]; c.fillStyle = k.paper; c.fillRect(0, 0, w, h); edge(c, w, h, k.a, k.b); };
Object.assign(DRAW, {
  deal(c, w, h, id, t) { note(c, w, h, NOTE[t], id, 80, 0); }, deal2: slab,
  motto(c, w, h) { sheet(c, w, h, NOTE.navy, '14-2', 80, w - 60, h / 2, h * .48, 0, 2.6); },
});
const UP = '#7FE0BE', DOWN = '#FF8E73', SOFT = '#A9B4FF', pays = (c, good) => sellerShare(10 * U, scoreOf(c * 100, good));
/* squarified treemap: the order stays as it was at the start, so cells do not jump */
function treemap(items, x, y, w, h) {
  const out = [], total = items.reduce((s, i) => s + i.v, 0), k = w * h / total; let i = 0;
  while (i < items.length) {
    const side = Math.min(w, h); let row = [], sum = 0, best = Infinity;
    for (let j = i; j < items.length; j++) {
      const a = items[j].v * k, s = sum + a, all = [...row, a], worst = Math.max(...all.map(q => Math.max(side * side * q / (s * s), s * s / (side * side * q))));
      if (worst > best) break; best = worst; row = all; sum = s;
    }
    const thick = sum / side; let at = 0;
    row.forEach(a => { const len = a / thick; out.push({ a: items[i++].a, x: w >= h ? x : x + at, y: w >= h ? y + at : y, w: w >= h ? thick : len, h: w >= h ? len : thick }); at += len; });
    if (w >= h) { x += thick; w -= thick; } else { y += thick; h -= thick; }
  }
  return out;
}
const mix = (a, b, t) => '#' + [1, 3, 5].map(i => Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - t) + parseInt(b.slice(i, i + 2), 16) * t).toString(16).padStart(2, '0')).join('');
const heat = net => { const t = Math.min(1, Math.abs(net) / U / 60); return mix('#34366F', net > 0 ? '#0F7A5B' : '#B5371E', .15 + .85 * t); };
/* pictures of the talk */
const svg = s => `<svg viewBox="0 0 1126 640" role="img">${s}</svg>`;
const T = (x, y, s, size, cls = '', at = 'middle') => `<text x="${x}" y="${y}" font-size="${size}" text-anchor="${at}" class="${cls}">${s}</text>`;
const curve = (a, b, y0, y1, seed) => { let s = ''; for (let i = 0; i <= 40; i++) { const k = i / 40, w = i % 40 ? Math.sin(i * 1.7 + seed) * 9 + Math.sin(i * .63 + seed * 2) * 13 : 0; s += `${i ? 'L' : 'M'}${(a + (b - a) * k).toFixed(1)} ${(y0 + (y1 - y0) * k + w * Math.min(1, 6 * k, 6 * (1 - k))).toFixed(1)}`; } return s; };
const promise = fell => svg(`<path d="M0 270H1126" class="base"/><path d="${curve(6, 430, 390, 270, 1)}" class="ln"/><circle cx="430" cy="270" r="13" class="wh"/>${T(430, 185, '“I’m 100% sure.”', 104)}${fell ? `<g class="new"><path d="${curve(430, 640, 270, 560, 4)}" class="ln dn"/><circle cx="640" cy="560" r="13" class="dn"/>${T(680, 590, '“I’m sorry.”', 76, '', 'start')}</g>` : ''}`);
const bar = (x, y, h, cls) => `<rect x="${x - 110}" y="${y}" width="220" height="${h}" rx="6" class="${cls}"/>`;
const twice = known => svg(`<path d="M0 190H1126" class="zero"/>${bar(190, 193, 80, 'dn')}${bar(563, 193, 320, 'dn')}${T(190, 345, '−10', 78)}${T(563, 584, '−40', 78)}${T(190, 160, 'You, for advice', 30, 'lb')}${T(563, 160, 'You, on the trade', 30, 'lb')}${T(936, 240, 'The seller', 30, 'lb')}${known ? `<g class="new">${bar(936, 107, 80, 'up')}${T(936, 82, '+10', 78)}</g>` : T(936, 160, '?', 110)}`);
const first = known => svg(`<path d="M0 540H1126" class="zero"/>${known ? `<g class="new">${bar(340, 137, 400, 'up')}${T(340, 105, '16', 96)}${bar(786, 287, 250, 'ghost')}${T(786, 255, '10', 96, 'dim')}</g>` : `${T(340, 500, '?', 200)}${T(786, 500, '?', 200)}`}${T(340, 600, 'Seller', 42, 'lb')}${T(786, 600, 'Buyer', 42, 'lb')}`);
/* what the seller gets for a 10 USDC forecast, for every level of confidence: the payoff chart of an option */
const PX = c => 60 + (c - 50) / 30 * 760, PY = v => 235 - v / U * 21;
const payoff = c => {
  const ln = good => Array.from({ length: 30 }, (_, i) => `${i ? 'L' : 'M'}${PX(51 + i).toFixed(1)} ${PY(pays(51 + i, good)).toFixed(1)}`).join('');
  const pin = (p, on) => { const r = pays(p, true), w = pays(p, false), x = PX(p); return `<g class="${on ? 'new' : 'dim'}"><path d="M${x} ${PY(r)}V${PY(w)}" class="pin"/><circle cx="${x}" cy="${PY(r)}" r="14" class="up"/><circle cx="${x}" cy="${PY(w)}" r="14" class="dn"/>${p > 70 ? T(x + 28, PY(r) + 22, signed(r), 84, '', 'start') + T(x + 28, PY(w) + 24, signed(w), 84, '', 'start') : T(x - 12, PY(r) - 36, signed(r), on ? 76 : 46) + T(x - 24, PY(w) + (on ? 90 : 66), signed(w), on ? 76 : 46)}</g>`; };
  return svg(`<path d="M0 235H1126" class="zero"/><path d="${ln(true)}" class="ln up"/><path d="${ln(false)}" class="ln dn"/>${T(20, 180, 'Right', 38, 'lb', 'start')}${T(20, 316, 'Wrong', 38, 'lb', 'start')}${c === 80 ? pin(60, false) + pin(80, true) : pin(60, true)}${[60, 80].map(p => T(PX(p), 622, p + '% sure', 32, p === c ? '' : 'lb')).join('')}`);
};
const V = {
  scene: 0, base: null, hold: false,
  start() {
    $('stage').className = 'v6';
    const chat = s => `<article class="app" id="chat${s}"><header><img alt=""><b></b><b class="net"></b></header><div class="log"><ul></ul></div><div class="ask"><span></span><i>↑</i></div></article>`;
    $('main').innerHTML = `<section id="tape"><h2>Trades</h2><ol></ol></section>
      <section id="board"><div class="top">${LOGO}<div class="now"><b id="title"></b><span id="phase"></span></div><canvas id="line" role="img" aria-label="Price since the start of the round"></canvas>${SIM}</div>
        <div id="figs"><div><b id="f1"></b><span>trades</span></div><div><b id="f2"></b><span>USDC traded</span></div><div><b id="f3"></b><span>paid for mistakes</span></div></div>
        <canvas id="pnl" role="img" aria-label="Profit of every agent and volume of every round"></canvas><div id="show"></div></section>
      <div id="duo">${chat('s')}${chat('b')}</div>
      <section id="heat">${['Sellers', 'Buyers'].map((t, i) => `<div><h2>${t}</h2><div>${(i ? M.buyers : M.sellers).map(a => `<div id="${a.id}">${logo(a)}<span>${a.n}</span><b></b></div>`).join('')}</div></div>`).join('')}</section>${QRBOX}`;
    M.agents.forEach(a => { a.hist = []; a.vol = 0; a.said = []; });
    Object.assign(V, { s: null, b: null, e: null, buyer: null, got: null, pin: null, dep: false, base: null, hold: false, scene: 0, vol: [], traded: 0, tape: [], order: null });
  },
  ready() { if (!V.e) V.pair(M.sellers[0], M.buyers[0]); V.place(); V.roll(); V.draw(); },
  /* ---- events ---- */
  event(v) {
    const e = v.e, w = v.who, now = V.vol.at(-1);
    if (v.type === 'RoundOpened') { M.agents.forEach(a => a.hist.push(a.net)); V.vol.push({ open: 0, good: 0, bad: 0 }); if (live) V.place(); }
    else if (v.type === 'ForecastCommitted') { V.say(w, `Will ${v.asset} rise?`, 'me'); V.say(w, `<span>Deposit</span><b>${usd(e.deposit)}</b>`, 'cash'); }
    else if (v.type === 'ForecastBought') {
      now.open += e.P; V.traded += e.P; e.s.vol += e.P; w.vol += e.P;
      if (w.asked6 !== v.r) { w.asked6 = v.r; V.say(w, `${v.asset}?`, 'me'); }
      V.say(w, `<span>${e.s.n}</span><b>−${usd(e.P)}</b>`, 'cash'); V.say(e.s, `<span>${w.n}</span><b>${usd(e.P)}</b>`, 'cash');
      V.print(e.s, usd(e.P), '', e.P);
      if (!cur.pair && v.t > 5 * PACE) { cur.pair = 1; V.e = e; V.buyer = w; V.id = `${v.r}-${e.s.id}`; if (!V.hold) V.pair(e.s, w); }
    }
    else if (v.type === 'ForecastOpened') V.say(w, V.call(e), 'call');
    else if (v.type === 'ForecastRevealed') V.say(w, V.call(e), 'call');
    else if (v.type === 'RefundClaimed') {
      now.open -= e.P; now[e.share < 0 ? 'bad' : 'good'] += e.P; V.say(w, `<span>${e.s.n}</span><b>${signed(-e.share)}</b>`, 'cash ' + (e.share < 0 ? 'got' : ''));
      if (e.share < 0) V.got = v; V.print(e.s, signed(e.share), e.share < 0 ? 'dn' : 'up', Math.abs(e.share));
    }
    else if (v.type === 'PayoutClaimed' && e.sold.length) { const d = e.share * e.sold.length; V.say(w, `<span>${d < 0 ? 'Lost' : 'Earned'}</span><b>${signed(d)}</b>`, 'cash ' + (d < 0 ? 'lost' : 'got')); }
  },
  call: e => `<i class="${e.says ? 'u' : 'd'}">${e.says ? '▲' : '▼'}</i> ${e.c}%`,
  say(a, html, cls) { const m = { html, cls }; a.said.push(m); if (a.said.length > 9) a.said.shift(); for (const k of ['s', 'b']) if (V[k] === a) add($('chat' + k).querySelector('.log ul'), m, 9); },
  print(a, x, cls, v) { V.tape.unshift({ a, x, cls, v }); if (V.tape.length > 18) V.tape.pop(); if (live) V.stale = true; },
  roll() { $('tape').lastElementChild.innerHTML = V.tape.map(t => `<li class="${t.cls}"><i style="width:${Math.min(100, t.v / U / 16 * 62)}%"></i>${logo(t.a)}<span>${t.a.n}</span><b>${t.x}</b></li>`).join(''); V.stale = false; },
  pair(s, b) {
    for (const [k, a] of [['s', s], ['b', b]]) {
      if (V[k]) $(V[k].id).classList.remove('on'); V[k] = a; $(a.id).classList.add('on');
      const n = $('chat' + k); n.className = 'app ' + a.app; n.querySelector('img').src = ICON[a.app]; n.querySelector('header b').textContent = a.n; n.querySelector('.ask span').textContent = APPS[a.app][1] || '>'; n.querySelector('.log ul').innerHTML = a.said.map(m => `<li class="${m.cls}">${m.html}</li>`).join(''); fade(n, 700);
    }
    if (live) V.nets();
  },
  /* ---- instruments ---- */
  /* the tape and the chart follow the events at most four times a second */
  soon() { if (!live || V.wait) return; V.wait = setTimeout(() => { V.wait = 0; if (V.stale) V.roll(); V.pnl(); }, 250); },
  place() {
    V.order ??= [M.sellers, M.buyers].map(l => [...l].sort((a, b) => b.vol - a.vol));
    V.order.forEach((l, i) => { const box = $('heat').children[i].lastElementChild; for (const r of treemap(l.map(a => ({ a, v: a.vol + 20 * U })), 0, 0, box.clientWidth, box.clientHeight)) { const n = $(r.a.id), s = Math.min(r.w, r.h * 1.4); n.style.cssText = `left:${r.x}px;top:${r.y}px;width:${r.w - 3}px;height:${r.h - 3}px;font-size:${Math.max(17, Math.min(30, s * .24)).toFixed(1)}px;background:${heat(r.a.net)}`; n.className = (r.w < 50 + r.a.n.length * 13 ? 'thin ' : '') + (r.h < 58 ? 'low ' : '') + (n.classList.contains('on') ? 'on' : ''); } });
  },
  pnl() {
    const n = $('pnl'), w = n.clientWidth, h = n.clientHeight; if (!w) return;
    const d = Math.min(2, devicePixelRatio || 1); if (n.width !== Math.round(w * d) || n.height !== Math.round(h * d)) { n.width = Math.round(w * d); n.height = Math.round(h * d); }
    const c = n.getContext('2d'); c.setTransform(d, 0, 0, d, 0, 0); c.clearRect(0, 0, w, h);
    const R = 188, B = 118, now = V.vol.length - 1 + clock / M.LEN, X = i => i / now * (w - R), top = h - B - 26, g = V.BEATS[V.scene].g;
    const shown = a => g === 'sellers' ? a.sells : g === 'buyers' ? !a.sells : true;
    const all = M.agents.filter(shown).flatMap(a => [...a.hist, a.net]), hi = Math.max(20 * U, ...all), lo = Math.min(-20 * U, ...all), Y = v => 14 + (hi - v) / (hi - lo) * (top - 28);
    c.lineJoin = 'round';
    for (const pass of [0, 1]) for (const a of M.agents) {
      const on = a === V.s || a === V.b; if (on !== !!pass) continue;
      c.globalAlpha = !shown(a) ? .05 : on ? 1 : .42; c.lineWidth = on ? 4 : 1.7; c.strokeStyle = a.net >= 0 ? UP : DOWN; c.beginPath(); a.hist.forEach((v, i) => c.lineTo(X(i), Y(v))); c.lineTo(X(now), Y(a.net)); c.stroke();
      if (on && shown(a)) { c.fillStyle = c.strokeStyle; c.beginPath(); c.arc(X(now), Y(a.net), 7, 0, TAU); c.fill(); }
    }
    c.globalAlpha = 1; c.strokeStyle = 'rgb(255 255 255/.55)'; c.lineWidth = 1.5; c.setLineDash([4, 6]); c.beginPath(); c.moveTo(0, Y(0)); c.lineTo(w - R, Y(0)); c.stroke(); c.setLineDash([]);
    /* names at the ends: the three best, the three worst */
    const by = M.agents.filter(shown).sort((a, b) => b.net - a.net), ends = [...by.slice(0, 3), ...by.slice(-3)].map(a => ({ a, y: Y(a.net) }));
    const lim = top - 14; ends[0].y = Math.max(24, ends[0].y); for (let i = 1; i < 6; i++) ends[i].y = Math.max(ends[i].y, ends[i - 1].y + 52);
    if (ends[5].y > lim) { ends[5].y = lim; for (let i = 4; i >= 0; i--) ends[i].y = Math.min(ends[i].y, ends[i + 1].y - 52); }
    for (const { a, y } of ends) { c.fillStyle = '#CDD3F0'; c.font = '500 19px "Schibsted Grotesk"'; c.fillText(a.n, w - R + 18, y - 6); c.fillStyle = '#fff'; c.font = '500 28px Besley'; c.fillText(signed(a.net), w - R + 18, y + 19); }
    /* an agent that is not ours yet */
    if (g === 'guest') { c.strokeStyle = '#fff'; c.lineWidth = 4; c.setLineDash([12, 10]); c.beginPath(); c.moveTo(X(now) - 250, Y(0)); c.lineTo(X(now), Y(0)); c.stroke(); c.setLineDash([]); c.fillStyle = '#17174A'; c.fillRect(X(now) - 296, Y(0) - 78, 286, 62); c.fillStyle = '#fff'; c.font = '500 44px Besley'; c.fillText('Your agent?', X(now) - 280, Y(0) - 32); }
    /* volume: one bar a round, split by who was right after the result */
    const most = Math.max(...V.vol.map(v => v.open + v.good + v.bad)), bw = Math.min(26, (w - R) / (now + 1) - 3), slot = (w - R) / V.vol.length;
    V.vol.forEach((v, i) => { let y = h; for (const [k, ink] of [['good', UP], ['bad', DOWN], ['open', SOFT]]) { const q = v[k] / most * (B - 8); if (q < 1) continue; c.fillStyle = ink; c.fillRect(i * slot + (slot - bw) / 2, y - q, bw, q - 2); y -= q; } });
    c.fillStyle = '#CDD3F0'; c.font = '500 19px "Schibsted Grotesk"'; c.fillText('Volume', w - R + 18, h - B + 24); c.fillText('by round', w - R + 18, h - B + 48);
  },
  nets() {
    for (const a of M.agents) { const n = $(a.id); const x = Math.round(a.net / U); put(n.lastChild, (x > 0 ? '+' : x < 0 ? '−' : '') + Math.abs(x)); const h = heat(a.net); if (n.dataset.h !== h) n.style.background = n.dataset.h = h; }
    for (const k of ['s', 'b']) { const a = V[k], n = $('chat' + k); if (!a) continue; put(n.querySelector('.net'), signed(a.net)); n.querySelector('.net').className = 'net ' + sign(a); }
    put($('f1'), M.sum.bought.toLocaleString('en-US')); put($('f2'), whole(V.traded)); put($('f3'), whole(M.sum.paidBack));
    V.soon(); if (V.BEATS[V.scene].g === 'nums') V.count();
  },
  /* ---- the pitch; beats without html keep the live chart ---- */
  BEATS: [
    { part: 0, at: '', g: 'live', say: 'Before and after the talk' },
    { part: 1, at: '0:00', g: 'sure', say: 'Raise your hand if an AI has ever been confidently wrong', html: () => promise(0) },
    { part: 1, at: '0:12', g: 'sure', say: 'You lose an hour. And what do you get?', html: () => promise(1) },
    { part: 2, at: '0:25', g: 'twice', say: 'You just paid twice. How much did the seller lose?', html: () => twice(0) },
    { part: 2, at: '0:46', g: 'twice', say: 'The seller’s already made money', html: () => twice(1) },
    { part: 3, at: '0:53', g: 'know', say: 'So we built Know. This is happening right now' },
    { part: 3, at: '1:02', g: 'sellers', say: 'The sellers' },
    { part: 3, at: '1:14', g: 'buyers', say: 'The buyers' },
    { part: 3, at: '1:24', g: 'first', say: 'Who puts money down first?', html: () => first(0) },
    { part: 3, at: '1:28', g: 'first', say: 'The seller', html: () => first(1) },
    { part: 4, at: '1:32', g: 'pay', say: 'If I do well, I earn. If I do badly, I pay', html: () => payoff(60) },
    { part: 4, at: '1:54', g: 'pay', say: '“I’m almost certain” earns more, and costs more', html: () => payoff(80) },
    { part: 4, at: '2:08', g: 'motto', say: 'That’s how we make honesty pay', html: () => `<div class="motto">${pic('motto')}<b>We make<br>honesty pay.</b></div>` },
    { part: 5, at: '2:15', g: 'nums', say: 'While we’ve been talking: [N] purchases, [K] compensations', html: () => '<div class="nums"><div><b id="n1"></b><span>trades</span><svg id="d1" viewBox="0 0 520 338"></svg></div><div><b id="n2"></b><span>times a seller paid</span><svg id="d2" viewBox="0 0 520 338"></svg></div></div>' },
    { part: 5, at: '2:34', g: 'guest', say: 'Next, we’ll invite an outside agent' },
    { part: 6, at: '2:43', g: 'again', say: 'Remember what I usually get?', html: () => promise(1) },
    { part: 6, at: '2:49', g: 'got', say: 'Here’s what this agent got', html: () => V.ending() },
  ],
  ending() {
    const v = V.pin, two = (cls, a, b) => `<div class="bill ${cls}">${[a, b].map(([d, t, m]) => `<div>${pic(d)}<span>${t}</span><b>${m}</b></div>`).join('')}</div>`;
    if (v && !V.dep) return two('torn', [`deal|${v.r}-${v.e.s.id}|${TIER(v.e.c)}`, `Back to ${v.who.n}`, usd(v.e.P)], [`deal2|${TIER(v.e.c)}`, 'Plus', '+' + usd(v.e.share)]);
    return two('', [`deal|${V.id}|80`, `${V.e.s.n} set aside`, usd(V.e.P * 1.6)], ['deal2|80', 'Just in case', '']);
  },
  count() {
    const b = V.base ?? M.sum;
    for (const [i, x, ink] of [[1, M.sum.bought - b.bought, SOFT], [2, M.sum.times - b.times, DOWN]]) { if ($('n' + i).textContent === String(x)) continue; put($('n' + i), x); $('d' + i).innerHTML = Array.from({ length: Math.min(x, 260) }, (_, j) => `<rect x="${j % 20 * 26}" y="${Math.floor(j / 20) * 26}" width="21" height="21" rx="4" fill="${ink}"/>`).join(''); }
  },
  draw(all = true) {
    const n = $('show'), b = V.BEATS[V.scene]; $('stage').className = `v6 on-${b.g} ${b.html ? 'talk' : ''}`;
    n.innerHTML = b.html ? b.html() : ''; if (b.g === 'nums') V.count();
    if (all) fade(b.html ? n : $('pnl'), 600); else n.querySelectorAll('.new').forEach(x => fade(x, 600));
    paint(); V.pnl();
  },
  go(i) {
    i = Math.max(0, Math.min(V.BEATS.length - 1, i)); if (i === V.scene) return;
    if (i === 1 || (i && !V.base)) V.base = { ...M.sum };
    const same = V.BEATS[i].g === V.BEATS[V.scene].g && i === V.scene + 1; V.scene = i;
    if (i === V.BEATS.length - 1) { V.pin = V.got; V.dep = false; V.hold = true; if (V.pin) V.pair(V.pin.e.s, V.pin.who); } else if (V.hold) { V.hold = false; if (V.e) V.pair(V.e.s, V.buyer); }
    V.draw(!same);
  },
  key(k) {
    if (k === 'ArrowRight' || k === 'PageDown') V.go(V.scene + 1);
    else if (k === 'ArrowLeft' || k === 'PageUp') V.go(V.scene - 1);
    else if (/^(Digit|Numpad)[0-6]$/.test(k)) V.go(V.BEATS.findIndex(b => b.part === +k.at(-1)));
    else if (k === 'KeyD' && V.scene === V.BEATS.length - 1) { V.dep = !V.dep; if (V.dep || !V.pin) V.pair(V.e.s, V.buyer); else V.pair(V.pin.e.s, V.pin.who); V.draw(); }
    else return false;
    return true;
  },
};
