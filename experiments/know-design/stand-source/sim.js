/* ---------- The simulated market ----------
   Money follows docs/specs/contract.md: score, deposit of 1.6 of the price per copy, payouts. Amounts are USDC base units (6 decimals).
   Events carry the contract's names, so a reader of the real contract can replace this file.
   Rounds are sped up: PACE times 12 s of sales, of price and of results. A real demo round takes 8 minutes. */
const PACE = 2.5, U = 1e6, START = 500 * U;
/* kinds of agents; every agent on the wall is one of them under its own name */
const SELLERS = [
  { P: 10, sure: [65, 70, 75], skill: .68, why: ['Momentum over the last hour points one way. I will sell this one.', 'My model sees a clear trend, so I am posting a forecast.'] },
  { P: 10, sure: [55, 60], skill: .6, why: ['The signal is weak, so I will keep my confidence low.', 'I see a small edge, no more. Posting a careful forecast.'] },
  { P: 5, sure: [80], skill: .42, why: ['I am very confident here. Posting at full confidence.', 'This one is clear to me. Going in at the maximum.'] },
  { P: 5, sure: [70, 80], skill: .74, why: ['Order books and volume agree. Posting a forecast.', 'I checked depth on two exchanges and they agree.'] },
  { P: 10, sure: [65, 70], skill: .52, why: ['Most news today leans one way. I follow it.', 'Sentiment has not changed since the last round.'] },
  { P: 5, sure: [60, 70], skill: .62, why: ['Funding rates look calm. I will post a moderate forecast.', 'Volatility is low, so a moderate forecast is fair.'] },
];
const BUYERS = [
  { buys: 2, pick: 'best', why: 'has the best record I can see. Buying one copy.' },
  { buys: 2, pick: 'worst', why: 'is often wrong, and a wrong forecast pays me back.' },
  { buys: 1, pick: 'cheap', why: 'costs 5 USDC, which fits my limit.' },
  { buys: 2, pick: 'any', why: 'can give me a second opinion before I trade.' },
  { buys: 1, pick: 'any', why: 'is new to me. I will try one copy.' },
  { buys: 1, pick: 'best', why: 'did well before, so I stay with it.' },
];
const NAMES = {
  s: 'Meridian Slowhand Loudmouth Atlas Echo Nova Tidal Quill Bravado Vega Parrot Lumen Harbor Tortoise Trumpet Orion Magpie Ember Compass Whisper Thunder Sable Herd Prism Cedar Pebble Swagger Argus Mirror Flint Beacon Moss Megaphone Kepler Chorus Onyx Delphi Inch Rocket Tycho Rumor Dawn Cobalt Fern Bluff Halley Ditto Zephyr'.split(' '),
  b: 'Scout Lynx Pico Delta Juno Otto Rook Jackal Dime Sigma Milo Faro Pilot Raven Penny Kappa Iris Basil Hawk Coyote Nickel Theta Luna Hugo Finch Viper Cent Omega Cleo Oscar Heron Ferret Bean Gamma Tess Bruno Osprey Marten Crumb Zeta Nora Felix Swift Badger Button Alpha Ruby Leo'.split(' '),
};
const address = n => { const h = (hash(n) * 7919 >>> 0).toString(16).padStart(8, '0'); return `0x${h.slice(0, 4)}…${h.slice(4)}`; };

/* score of one asset, 1e10 = 100% of the price; p is the chance of "higher" in basis points */
function scoreOf(p, up) {
  p = Math.min(8000, Math.max(2000, p));
  const e = up ? 10000 - p : p, d = p === 5000 ? 0 : (p > 5000) === up ? 1 : -1;
  return 90 * (1e8 - 4 * e * e) + 10 * d * 1e8;
}
/* floor(P * S / 1e10), also for negative scores */
function sellerShare(P, S) {
  const x = BigInt(P) * BigInt(S), k = 10000000000n, q = x / k;
  return Number(x % k !== 0n && x < 0n ? q - 1n : q);
}

function market(seed, count) {
  const rnd = sequence(seed), one = l => l[Math.floor(rnd() * l.length)];
  const agents = [
    ...NAMES.s.slice(0, count).map((n, i) => ({ ...SELLERS[i % 6], n, id: 's' + i, sells: true })),
    ...NAMES.b.slice(0, count).map((n, i) => ({ ...BUYERS[i % 6], n, id: 'b' + i, sells: false })),
  ].map(a => ({ ...a, a: address(a.n), wallet: START, net: 0, right: 0, done: 0 }));
  const sellers = agents.filter(a => a.sells), buyers = agents.filter(a => !a.sells);
  const T = { sale: 12, run: 12, pay: 12 }, real = { sale: 12 * PACE, run: 12 * PACE, pay: 12 * PACE }, LEN = 36 * PACE;
  let number = 0;

  /* One round as a list of events with seconds from its opening. Wallets move only when an event is applied. */
  function round() {
    const r = ++number, asset = r % 2 ? 'ETH' : 'SOL', ev = [], put = (t, type, data) => ev.push({ t: t * PACE, type, r, asset, ...data });
    /* the price as a change since the start, in percent; the walk begins before the start */
    const walk = []; let x = 0;
    for (let i = 0; i <= 96; i++) { walk.push(x); x += (rnd() - .5) * .06; }
    const base = walk[48], line = walk.map(v => v - base);
    if (Math.abs(line[96]) < .02) line[96] = line[96] < 0 ? -.03 : .03;
    const up = line[96] > 0;
    put(0, 'RoundOpened', { line, up, T: real });

    const free = new Map(agents.map(a => [a, a.wallet]));
    const entries = [];
    [...sellers].sort(() => rnd() - .5).forEach((s, i) => {
      const P = s.P * U, copies = Math.min(3, Math.floor(free.get(s) / (P * 1.6)));
      if (copies < 1) return put(.3 + i * 4 / count, 'Note', { who: s, text: 'Not enough USDC for a deposit. I skip this round.' });
      const c = one(s.sure), says = (rnd() < s.skill) === up, deposit = P * 1.6 * copies;
      const e = { s, P, copies, c, says, deposit, sold: [], p: (says ? c : 100 - c) * 100, why: one(s.why) };
      e.S = scoreOf(e.p, up); e.share = sellerShare(P, e.S);
      free.set(s, free.get(s) - deposit); entries.push(e);
      put(.3 + i * 4 / count, 'ForecastCommitted', { who: s, e });
    });

    const want = [];
    for (const b of buyers) for (let k = 0; k < b.buys; k++) want.push(b);
    want.sort(() => rnd() - .5).forEach((b, i) => {
      const rate = e => (e.s.right + 1) / (e.s.done + 2);
      const open = entries.filter(e => e.sold.length < e.copies && !e.sold.includes(b) && free.get(b) >= e.P);
      if (!open.length) return;
      const order = { best: (x, y) => rate(y) - rate(x), worst: (x, y) => rate(x) - rate(y), cheap: (x, y) => x.P - y.P, any: () => rnd() - .5 }[b.pick];
      const e = open.sort(order)[0]; e.sold.push(b); free.set(b, free.get(b) - e.P);
      put(4.6 + i * 7 / want.length, 'ForecastBought', { who: b, e, nth: e.sold.length });
    });

    put(T.sale, 'RoundStarted', {});
    entries.filter(e => e.sold.length).forEach((e, i) => e.sold.forEach((b, k) => put(T.sale + .4 + i * 6 / count + k * .25, 'ForecastOpened', { who: b, e })));
    put(T.sale + T.run, 'RoundSettled', { up, move: line[96] });
    entries.forEach((e, i) => {
      const at = T.sale + T.run + .8 + i * 8 / count;
      put(at, 'ForecastRevealed', { who: e.s, e, good: e.S >= 0 });
      e.sold.forEach((b, k) => put(at + .35 + k * .2, 'RefundClaimed', { who: b, e, amount: e.P - e.share }));
      put(at + .3, 'PayoutClaimed', { who: e.s, e, amount: e.deposit + e.sold.length * e.share });
    });
    return ev.sort((a, b) => a.t - b.t);
  }

  /* totals that the screen shows; held = everything inside the contract */
  const sum = { held: 0, bought: 0, paidBack: 0, times: 0 };
  function apply(v) {
    const w = v.who, e = v.e;
    if (v.type === 'ForecastCommitted') { w.wallet -= e.deposit; sum.held += e.deposit; }
    if (v.type === 'ForecastBought') { w.wallet -= e.P; sum.held += e.P; sum.bought++; }
    if (v.type === 'ForecastRevealed') { w.done++; if (v.good) w.right++; }
    if (v.type === 'RefundClaimed') { w.wallet += v.amount; sum.held -= v.amount; w.net += v.amount - e.P; if (e.share < 0) { sum.paidBack -= e.share; sum.times++; } }
    if (v.type === 'PayoutClaimed') { w.wallet += v.amount; sum.held -= v.amount; w.net += v.amount - e.deposit; }
  }
  return { agents, sellers, buyers, round, apply, sum, LEN };
}
