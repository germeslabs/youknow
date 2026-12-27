/* A rehearsal without a chain: the same events, in real time. A round opens every minute, sells for a minute and runs for a minute. */
function simulate(begin, hear) {
  const pick = l => l[Math.floor(Math.random() * l.length)], mix = l => [...l].sort(() => Math.random() - .5), apps = ['claude', 'gpt', 'agy'], MIN = 60e3, [NS, NB] = globalThis.TEAM ?? [8, 8];
  const make = (names, sells) => names.split(' ').slice(0, sells ? NS : NB).map((name, i) => ({ name, sells, app: apps[(i + (sells ? 0 : 1)) % 3], address: (sells ? 's' : 'b') + i, skill: [.7, .45, .62, .55, .68, .4, .6, .52, .66, .48, .58, .5][i], P: [10, 5, 10, 5][i % 4] * U }));
  const sellers = make('Atlas Blaze Tidal Quill Compass Vega Harbor Echo Orion Prism Cedar Flint', true), buyers = make('Scout Lynx Pico Delta Juno Rook Sigma Milo Otto Hawk Luna Iris', false);
  const why = ['Momentum is holding, but not by much.', 'Bids are thin. I won’t overstate it.', 'Volume is fading. Staying careful.', 'The trend looks clean this time.', 'Too quiet to be very sure.'], bold = ['This one is obvious. All in.', 'Easy money. I never miss.', 'No doubt at all.'], want = ['Best record here', 'Cheap second opinion', 'Often wrong, pays me', 'Trying a new seller'];
  let r = 0, id = 0, v = 1571.5; const walk = []; const priceAt = t => { let p = walk[0]; for (const q of walk) { if (q.at > t) break; p = q; } return p.v; };
  const tick = at => { v += (Math.random() - .5) * .5; const e = { type: 'Price', at, v }; walk.push(e); if (walk.length > 900) walk.shift(); return e; };
  function round(open) {
    const R = ++r, start = open + MIN, end = start + MIN, out = [], put = (at, type, x) => out.push({ at, type, r: R, ...x }), list = [];
    put(open, 'RoundOpened', { start, end });
    mix(sellers).forEach((s, i) => { const at = open + 2e3 + i * 14e3 / NS, e = { id: ++id, who: s.address, price: s.P, collateral: s.P * 1.6 * 3, copies: 3, sold: 0, s, c: pick(s.skill < .5 ? [80] : [60, 65, 70, 75]), buyers: [] }; list.push(e); put(at, 'ForecastCommitted', { id: e.id, who: e.who, price: e.price, collateral: e.collateral, copies: 3 }); });
    mix([...buyers, ...buyers]).forEach((b, i) => { const e = pick(list.filter(e => e.sold < 3 && !e.buyers.includes(b))); if (!e) return; e.sold++; e.buyers.push(b); const at = open + 18e3 + i * 20e3 / NB; put(at, 'ForecastBought', { id: e.id, who: b.address, price: e.price, sold: e.sold }); put(at + 300, 'Say', { who: b.address, text: pick(want) }); });
    list.forEach((e, i) => put(start + 1e3 + i * 900, 'Say', { who: e.who, text: pick(e.s.skill < .5 ? bold : why) }));
    /* the result exists only when the price does */
    out.push({ at: end + 1500, late() { const up = priceAt(end) > priceAt(start), l = [], add = (at, type, x) => l.push({ at, type, r: R, ...x }); add(end + 1500, 'RoundSettled', { up });
      list.forEach((e, i) => { const right = Math.random() < e.s.skill, share = pays(e.c, right) * e.price / 10 / U, at = end + 4e3 + i * 42e3 / NS; add(at, 'ForecastRevealed', { id: e.id, who: e.who, prob: (right === up ? e.c : 100 - e.c) * 100 }); if (share < 0 && e.buyers.length) add(at + 600, 'Say', { id: e.id, who: e.who, text: 'I was wrong.' }); if (share > 0 && e.buyers.length) add(at + 600, 'Say', { who: e.who, text: pick(['Called it.', 'That one worked.', 'Right again.']) }); e.buyers.forEach((b, k) => add(at + 1200 + k * 700, 'RefundClaimed', { id: e.id, who: b.address, amount: e.price - share })); add(at + 3600, 'PayoutClaimed', { id: e.id, who: e.who, amount: e.collateral + e.sold * share }); }); return l; } });
    return out;
  }
  const t0 = Date.now(), queue = []; let next = t0 - 12 * MIN - 5e3, clock = next; const past = [];
  const run = (to, send) => { while (clock < to) { clock = Math.min(to, clock + 1e3); send(tick(clock)); if (clock >= next) { queue.push(...round(next)); next += MIN; } for (let i = 0; i < queue.length; i++) if (queue[i].late && queue[i].at <= clock) queue.push(...queue.splice(i--, 1)[0].late()); queue.sort((a, b) => a.at - b.at); while (queue.length && queue[0].at <= clock && !queue[0].late) send(queue.shift()); } };
  run(t0, e => past.push(e)); begin({ sim: true, label: 'Simulation', agents: [...sellers, ...buyers], events: past }); setInterval(() => run(Date.now(), hear), 250);
}
