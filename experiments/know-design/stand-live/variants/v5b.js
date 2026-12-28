/* 5, clear, B. One round over the whole screen: every seller with the result, its own buyers right below. */
globalThis.TEAM = [12, 12];
/*lib*/
const V = {
  html: `<section class="row" id="sellers"></section><canvas id="plot"></canvas><div class="brand">@brand@</div><div id="show"></div>@qr@<div class="tile"><div><b id="count"></b><span>trades</span></div><div><b id="held"></b><span>USDC in the contract</span></div><div><b id="comp"></b><span>USDC sellers paid for mistakes</span></div></div><section class="row" id="buyers"></section>`,
  windows() { chips(); }, show(a) { chip(a); }, idle: () => '', top: 0, ico: {},
  frame() {
    const W = 1580, H = 908, c = canvasFor($('plot'), W, H), b = B.now(), small = !!b.html, T = slide(small ? 486 : 74), [sa, ba] = dims(b.g), k = (T - 74) / 412, half = 92 - 62 * k, mid = T + 284 - 156 * k + half, G = 172, PW = W - 12 - G, max = H - mid - half - 56, t = now(), s = steps(), es = sold(s.done), bad = es.filter(wrong);
    if (k < .5) { text(c, bad.length ? bad.length > 1 ? `${bad.length} of ${es.length} sellers were wrong` : `1 of ${es.length} sellers was wrong` : 'Who was wrong?', 24, T + 56, 56, 1 - 2 * k); text(c, bad.length ? `and paid ${usd(got(es))} USDC to the buyers` : 'Forecasts are being opened', 24, T + 98, 30, 1 - 2 * k, 'left', '"Schibsted Grotesk"'); if (s.run) { text(c, clock(s.run.end - t), W - 12, T + 56, 56, 1 - 2 * k, 'right'); text(c, 'to the next result', W - 12, T + 98, 30, 1 - 2 * k, 'right', '"Schibsted Grotesk"'); } }
    { const z = 38 - 6 * k; text(c, 'Sellers', 24, mid - half - 50 + 18 * k, z, sa); text(c, 'ETH', 24, mid + 12, z); text(c, 'Buyers', 24, mid + half + 74 - 26 * k, z, ba); }
    panel(c, G, PW, mid, half, true); lineOf(c, s.done, G, PW, mid, half, false); block(c, es, G, PW, mid, half, max, sa, ba, k < .5);
  }, tick() { put($('comp'), usd(S.comp)); },
};
