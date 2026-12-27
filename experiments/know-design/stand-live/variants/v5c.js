/* 5, clear, C. The same chart, and one real deal at a time told in a sentence and joined by a line.
   The chart: a trader's screen where the volume bars are the agents themselves. Above the price the sellers' deposits, below it the purchases. */
globalThis.TEAM = [12, 12];
/*lib*/
const V = {
  html: `<section class="row" id="sellers"></section><canvas id="plot"></canvas><div class="brand">@brand@</div><div id="show"></div>@qr@<div class="tile"><div><b id="count"></b><span>trades</span></div><div><b id="held"></b><span>USDC in the contract</span></div><div><b id="comp"></b><span>USDC sellers paid for mistakes</span></div></div><section class="row" id="buyers"></section>`,
  windows() { chips(); }, show(a) { chip(a); }, idle: () => '', top: 0, ico: {}, bin: 8e3, fits: 0,
  frame() {
    const W = 1580, H = 908, c = canvasFor($('plot'), W, H), b = B.now(), g = b.g, t = now(), goal = b.html ? 486 : 74; V.top = Math.abs(goal - V.top) < 1 ? goal : V.top + (goal - V.top) * (1 - Math.exp(-Math.min(200, performance.now() - (V.last ?? 0)) / 160)); V.last = performance.now(); const T = V.top, h = H - T, mid = T + h * (b.html ? .38 : .42), half = h * .09, L = Math.min(...[...S.rounds.values()].slice(-4).map(r => r.end - r.start), 36e5), Q = L / 6e4, a = t - 205e3 * Q, z = t + 45e3 * Q, X = x => 26 + (x - a) / (z - a) * (W - 40), px = X(1) - X(0);
    /* the icons are as large as the busiest moment allows, so a quiet market does not look empty and a busy one is never cut */
    const gh = H - goal, gm = goal + gh * (b.html ? .38 : .42), up = gm - gh * .09 - 20 - goal, down = H - gm - gh * .09 - 20, asks = [...S.entries.values()].filter(e => e.at > a), bids = S.deals.filter(d => d.at > a);
    /* a mark stands at its time or a little earlier, never further than one round, where the pile is lower; it never moves after that */
    const pile = (list, BIN, old) => { const n = {}, at = new Map(); for (const e of list) { let q = old?.get(e); if (!q) { const k0 = Math.floor(e.at / BIN) - 1; let k = k0, low = 1e9; for (let i = 0; i <= .75 * L / BIN; i++) { const cost = (n[k0 - i] ?? 0) + i * .5; if (cost < low) { low = cost; k = k0 - i; } } q = [k, n[k] ?? 0]; } n[q[0]] = Math.max(n[q[0]] ?? 0, q[1] + 1); at.set(e, q); } at.top = Math.max(0, ...Object.values(n)); return at; };
    const fits = B2 => pile(asks, B2).top * B2 * px <= up && pile(bids, B2).top * B2 * px <= down;
    if (t - V.fits > 1000 || V.goal !== goal || V.Q !== Q || t < V.fits) { const best = [14e3, 11e3, 8e3, 6.5e3, 5e3, 4e3, 3e3].map(b => b * Q).find(fits) ?? 2.4e3 * Q; if (best < V.bin || V.goal !== goal || V.Q !== Q) V.bin = best, V.asks = V.bids = null; else if (best > V.bin) { V.calm = (V.calm ?? 0) + 1; if (V.calm > 8) { V.bin = best; V.asks = V.bids = null; V.calm = 0; } } else V.calm = 0; V.fits = t; V.goal = goal; V.Q = Q; }
    V.asks = pile(asks, V.bin, V.asks); V.bids = pile(bids, V.bin, V.bids);
    const BIN = V.bin, step = BIN * px, sp = step, box = step - 4;
    for (const r of S.rounds.values()) { if (r.end < a || r.start > z || r.end - r.start > L * 1.5) continue; const x = Math.max(20, X(r.start)) + 2, x2 = Math.min(W - 6, X(r.end)) - 2, run = t >= r.start && t < r.end; if (x2 - x < 8) continue; c.fillStyle = run ? '#fff' : 'rgb(255 255 255/.3)'; c.beginPath(); c.roundRect(x, mid - half - 6, x2 - x, half * 2 + 12, 8); c.fill(); }
    const line = S.price.filter(p => p.at > a), vs = line.map(p => p.v); if (line.length > 1) {
      const m = (Math.max(...vs) + Math.min(...vs)) / 2, s = Math.max(m * 2e-4, Math.max(...vs) - Math.min(...vs)) / 2, Y = v => mid - (v - m) / s * half * .86; c.strokeStyle = INK; c.lineWidth = 4.5; c.beginPath(); line.forEach(p => c.lineTo(X(p.at), Y(p.v))); c.stroke();
      const p = line.at(-1); c.fillStyle = INK; c.beginPath(); c.arc(X(p.at), Y(p.v), 9, 0, TAU); c.fill(); c.font = '500 38px Besley'; c.fillText(money(p.v), X(p.at) + 18, Y(p.v) + 13);
    }
    const put = (who, at, side, fill, alpha, [k, i]) => { const x = X(k * BIN) + (step - box) / 2, y = side > 0 ? mid - half - 16 - box - i * sp : mid + half + 16 + i * sp; if (x < 20 || y < T - 4 || y > H - box) return; const drop = Math.min(1, (t - at) / 500); c.globalAlpha = alpha * drop; c.fillStyle = fill; c.beginPath(); c.roundRect(x, y, box, box, box * .13); c.fill(); const s = Math.round(box * .66), who_ = S.agents.get(who), app = who_ ? mark(who_) : ICON.guest; if (!IMG[app]) (IMG[app] = new Image()).src = app; let im = V.ico[app + s]; if (!im && IMG[app].complete && IMG[app].naturalWidth) { im = V.ico[app + s] = document.createElement('canvas'); im.width = im.height = s * 2; im.getContext('2d').drawImage(IMG[app], 0, 0, s * 2, s * 2); } if (im) { c.drawImage(im, x + (box - s) / 2, y + (box - s) / 2, s, s); } c.globalAlpha = 1; };
    /* the newest compensation that can be seen stays for seven seconds */
    const place = ([k, i], side) => [X(k * BIN) + step / 2, side > 0 ? mid - half - 16 - box / 2 - i * sp : mid + half + 16 + box / 2 + i * sp], seen = p => p && V.asks.get(p.e) && V.bids.get(p.d) && X(V.asks.get(p.e)[0] * BIN) > 22 && X(V.bids.get(p.d)[0] * BIN) > 22;
    if (!seen(V.pair) || t - V.told > 7e3) { const d = bids.filter(d => d.d > 0 && d !== V.pair?.d).sort((p, q) => q.done - p.done).map(d => ({ d, e: S.entries.get(d.id) })).find(seen); if (d) { V.pair = d; V.told = t; } else if (!seen(V.pair)) V.pair = null; }
    const pair = !b.html && T < 80 && (g === 'live') ? V.pair : null;
    const sa = g === 'buyers' ? .2 : 1, ba = g === 'sellers' || g === 'first' ? .2 : 1;
    for (const e of asks) put(e.who, e.at, 1, wrong(e) ? RED : '#fff', sa * (pair && pair.e !== e ? .5 : 1), V.asks.get(e));
    for (const d of bids) put(d.who, d.at, -1, d.d > 0 ? GRN : '#fff', ba * (pair && pair.d !== d ? .5 : 1), V.bids.get(d));
    if (pair) { const [x1, y1] = place(V.asks.get(pair.e), 1), [x2, y2] = place(V.bids.get(pair.d), -1); c.lineWidth = 7; c.strokeStyle = GO; c.beginPath(); c.moveTo(x1, y1 + box / 2); c.bezierCurveTo(x1, mid, x2, mid, x2, y2 - box / 2); c.stroke(); for (const [x, y] of [[x1, y1], [x2, y2]]) { c.strokeStyle = y < mid ? NO : GO; c.beginPath(); c.roundRect(x - box / 2 - 3, y - box / 2 - 3, box + 6, box + 6, 9); c.stroke(); }
      text(c, `${name(pair.e.who)} was wrong. ${name(pair.d.who)} got ${usd(pair.d.price)} back and ${usd(pair.d.d)} on top.`, 26, T + 50, 46); }
    const side = (txt, sub, tint, y, al) => { c.globalAlpha = al; c.textAlign = 'right'; c.fillStyle = INK; c.font = '500 44px Besley'; c.fillText(txt, W - 12, y); c.font = '500 24px "Schibsted Grotesk"'; c.fillText(sub, W - 12, y + 38); const w = c.measureText(sub).width; c.fillStyle = tint; c.beginPath(); c.roundRect(W - 12 - w - 32, y + 18, 22, 22, 5); c.fill(); c.textAlign = 'left'; c.globalAlpha = 1; };
    side('Sellers', 'paid for a mistake', '#F2A48F', mid - half - 66, sa); side('Buyers', 'got paid', '#5FBF9B', mid + half + 58, ba);
  }, tick() { put($('comp'), usd(S.comp)); },
};
