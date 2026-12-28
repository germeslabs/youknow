/* 5, clear, A. Three steps from left to right: forecasts are sold, the price decides, those who were wrong pay. */
globalThis.TEAM = [12, 12];
/*lib*/
const V = {
  html: `<section class="row" id="sellers"></section><canvas id="plot"></canvas><div class="brand">@brand@</div><div id="show"></div>@qr@<div class="tile"><div><b id="count"></b><span>trades</span></div><div><b id="held"></b><span>USDC in the contract</span></div><div><b id="comp"></b><span>USDC sellers paid for mistakes</span></div></div><section class="row" id="buyers"></section>`,
  windows() { chips(); }, show(a) { chip(a); }, idle: () => '', top: 0, ico: {},
  frame() {
    const W = 1580, H = 908, c = canvasFor($('plot'), W, H), b = B.now(), small = !!b.html, T = slide(small ? 486 : 74), h = H - T, [sa, ba] = dims(b.g), k = (T - 74) / 412, half = 128 - 88 * k, head = 150 - 104 * k, mid = T + head + 86 - 34 * k + half, max = H - mid - half - 30, w = 498, t = now(), s = steps();
    const left = ms => clock(ms), bad = sold(s.done).filter(wrong), paid = got(sold(s.done)), open = sold(s.run).length;
    [['1', 'Agents sell forecasts', s.sale ? `${sold(s.sale).length} for sale, ${sum(sold(s.sale).map(e => e.sold))} sold` : 'The next round opens soon', s.sale], ['2', 'The price decides', s.run ? `Result in ${left(s.run.end - t)}` : '', s.run], ['3', 'The wrong ones pay', bad.length ? `${bad.length} ${bad.length > 1 ? 'sellers' : 'seller'} paid ${usd(paid)} USDC` : 'Counting', s.done]].forEach(([n, a, sub, r], i) => {
      const x = 22 + i * (w + 20); text(c, a, x, T + 48 - 16 * k, 46 - 14 * k); if (k < .5) text(c, sub, x, T + 90, 28, 1 - 2 * k, 'left', '"Schibsted Grotesk"'); panel(c, x, w, mid, half, i === 1); lineOf(c, r, x, w, mid, half, i === 1); if (!i) { text(c, 'Sellers', x + 18, mid - half + 48 - 18 * k, 38 - 12 * k, sa); text(c, 'Buyers', x + 18, mid + half - 20 + 9 * k, 38 - 12 * k, ba); } block(c, sold(r), x, w, mid, half, max, sa, ba);
    });
  }, tick() { put($('comp'), usd(S.comp)); },
};
