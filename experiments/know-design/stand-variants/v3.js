/* One deal between two chats, everyone else is a tile below. The middle is a stage: it shows the live deal,
   and the arrows (or a clicker) lead through the pitch. BEATS holds one object for every phrase of the speech
   (the pitch text). Beats with the same `g` are one object that changes, so only the new part fades in. */
const slab = (c, w, h, t) => { const k = NOTE[t]; c.fillStyle = k.paper; c.fillRect(0, 0, w, h); edge(c, w, h, k.a, k.b); };
Object.assign(DRAW, {
  deal(c, w, h, id, t, dark) { note(c, w, h, dark === '1' ? NOTE.navy : NOTE[t], id, 80, 0); },
  dealp(c, w, h, id, t, p) { note(c, w, h, NOTE[t], id, 80, 0); numeral(c, p + '%', 28, h / 2 + 44, 124, NOTE[t]); },
  deal2: slab,
  motto(c, w, h) { sheet(c, w, h, NOTE[80], '14-2', 80, w - 40, h / 2, h * .46, 0, 2.5); edge(c, w, h, NOTE[80].a, NOTE[80].b); },
});
const bill = (cls, ...parts) => `<div class="bill ${cls}">${parts.map(([d, t, m, f]) => `<div>${pic(d)}<span class="t">${t}</span><span class="m">${m}</span><span class="f">${f}</span></div>`).join('')}</div>`;
const pays = (c, good) => sellerShare(10 * U, scoreOf(c * 100, good));
const one = (cls, d, t, m, f) => `<div class="bill one ${cls}"><div>${pic(d)}<span class="t">${t}</span><span class="m">${m}</span><span class="f">${f}</span></div></div>`;
const slot = (t, m, f, x = '') => `<div class="slot ${x}"><span>${t}</span><b>${m}</b><span>${f}</span></div>`;
const plate = (d, t, m, f, x = '') => `<div class="plate ${x}">${pic(d)}<span>${t}</span><b>${m}</b><span>${f}</span></div>`;
/* the chat everybody knows; it comes back at the end of the speech */
const talk = (msgs, foot = '') => `<div class="ai"><header>Your AI</header><div>${msgs.map(([me, s, x = '']) => `<p class="${me ? 'me' : 'it'} ${x}">${s}</p>`).join('')}</div>${foot}</div>`;
const SORRY = '“You’re absolutely right. I’m sorry.”';
/* the example trade: 1,000 USDC of ETH, then the price loses 4% */
const curve = (a, b, y0, y1, seed) => { let s = ''; for (let i = 0; i <= 40; i++) { const k = i / 40, w = i % 40 ? Math.sin(i * 1.7 + seed) * 9 + Math.sin(i * .63 + seed * 2) * 13 : 0; s += `${i ? 'L' : 'M'}${(a + (b - a) * k).toFixed(1)} ${(y0 + (y1 - y0) * k + w * Math.min(1, 6 * k, 6 * (1 - k))).toFixed(1)}`; } return s; };
const trade = fell => `<div class="said"><span>Another AI, for 10.00 USDC</span><b>“Ether’s going up.”</b></div>
  <div class="trade"><svg viewBox="0 0 996 350" aria-hidden="true"><path d="M0 118H996" class="base"/><path d="${curve(4, 470, 178, 118, 1)}"/>${fell ? `<path class="fell new" d="${curve(470, 780, 118, 300, 4)}"/><circle class="new" cx="780" cy="300" r="10"/>` : ''}<circle cx="470" cy="118" r="10" class="buy"/></svg>
  <span class="b">Your agent buys ETH<br>for 1,000 USDC</span>${fell ? '<span class="l new">−4%</span>' : ''}<small>Example</small></div>`;
const twice = known => bill('three', ['deal2|60', 'For the advice', '−10.00', 'the forecast'], ['deal2|60', 'For taking it', '−40.00', 'the trade'], ['deal2|0', 'The seller lost', known ? '<i class="new">0.00</i>' : '?', known ? '<i class="new">and earned 10.00</i>' : '']);
const V = {
  scene: 0, base: null, hold: false, live: null,
  start() {
    $('stage').className = 'v3';
    const chat = s => `<article class="app" id="chat${s}"><header><img alt=""><b></b><b class="net"></b><span></span></header><div class="log"><ul></ul></div><div class="ask"><span></span><i>↑</i></div></article>`;
    const tiles = (t, l) => `<section><h2>${t}</h2><div>${l.map(a => `<div id="${a.id}">${logo(a)}<span>${a.n}</span><b class="net"></b></div>`).join('')}</div></section>`;
    $('main').innerHTML = `${chat('s')}<section id="deal"><div class="top">${LOGO}${SIM}</div><div id="show"></div>${PIT}</section>${chat('b')}
      <div id="crowd">${tiles('30 sellers', M.sellers)}${tiles('30 buyers', M.buyers)}</div>${QRBOX}`;
    Object.assign(V, { s: null, b: null, e: null, buyer: null, got: null, live: null, base: null, hold: false, scene: 0, pin: null, dep: false });
  },
  ready() { if (!V.e) V.pair(M.sellers[0], M.buyers[0]); V.draw(); },
  pair(s, b) {
    for (const [k, a] of [['s', s], ['b', b]]) {
      if (V[k]) $(V[k].id).classList.remove('on'); V[k] = a; $(a.id).classList.add('on');
      const n = $('chat' + k); n.className = 'app ' + a.app; n.querySelector('img').src = ICON[a.app]; n.querySelector('header b').textContent = a.n; n.querySelector('.ask span').textContent = APPS[a.app][1] || '>'; n.querySelector('.log ul').innerHTML = lines(a); fade(n, 700);
    }
    if (live) V.nets();
  },
  /* the live deal: three steps, each with its own note */
  tellDeal(step, h, p, note) { V.live = { step, h, p, note }; if (live && V.scene === 0) V.draw(); },
  event(v) {
    if (v.type === 'RefundClaimed' && v.e.share < 0) V.got = v;
    if (v.type === 'ForecastBought' && !cur.pair && v.t > 5 * PACE) {
      cur.pair = 1; const e = V.e = v.e; V.buyer = v.who; V.id = `${v.r}-${e.s.id}`; if (!V.hold) V.pair(e.s, v.who);
      V.tellDeal(0, `${v.who.n} buys from ${e.s.n}`, 'The forecast is sealed. The seller has already put down a deposit.', bill('dk', [`deal|${V.id}|80|1`, `${v.asset} forecast, sealed`, usd(e.P), `paid by ${v.who.n}`], ['deal2|navy', 'Deposit', usd(e.P * 1.6), `from ${e.s.n}`]));
    } else if (!v.e || v.e !== V.e || v.who !== V.buyer) return;
    else if (v.type === 'ForecastOpened') { const e = v.e, t = TIER(e.c); V.tellDeal(1, `${e.s.n} is ${e.c}% sure`, `The forecast is open: <b>${word(v, e)}</b>. The price decides who gets paid.`, bill('', [`dealp|${V.id}|${t}|${e.c}`, `${e.s.n} says`, '', word(v, e)], [`deal2|${t}`, 'Deposit', usd(e.P * 1.6), 'waits in the contract'])); }
    else if (v.type === 'RefundClaimed') {
      const e = v.e, t = TIER(e.c), won = e.share < 0;
      V.tellDeal(2, won ? 'Wrong. The buyer gets paid' : 'Right. The seller earns', `<b>${e.s.n}</b> was ${e.c}% sure that ${word(v, e)}. It ${cur.up ? 'rose' : 'fell'}.`, won ? V.receipt(v) : bill('', [`deal|${V.id}|${t}`, `To ${e.s.n}`, '+' + usd(e.share), `of ${usd(e.P)}`], [`deal2|${t}`, `Back to ${v.who.n}`, usd(e.P - e.share), 'deposit is free again']));
    }
  },
  receipt(v) { const e = v.e, t = TIER(e.c); return bill('torn', [`deal|${v.r}-${e.s.id}|${t}`, `Back to ${v.who.n}`, usd(e.P), 'the full price'], [`deal2|${t}`, 'And on top', '+' + usd(e.share), `from ${e.s.n}`]); },
  liveDeal() { const d = V.live; return d ? `<h1>${d.h}</h1><p>${d.p}</p>${d.note}<ol class="steps">${['Sealed', 'Open', 'Paid'].map((s, i) => `<li class="${i === d.step ? 'now' : i < d.step ? 'was' : ''}">${s}</li>`).join('')}</ol>` : ''; },
  /* the pitch: part of the speech, its time, the object, the phrase it goes with */
  BEATS: [
    { part: 0, at: '', g: 'live', say: 'Before and after the talk', html: () => V.liveDeal() },
    { part: 1, at: '0:00', g: 'ai', say: 'Raise your hand if an AI has ever been confidently wrong', html: () => talk([[1, 'Are you sure?'], [0, 'Yes. I’m 100% sure.']]) },
    { part: 1, at: '0:12', g: 'ai', say: 'You lose an hour. And what do you get?', html: () => talk([[1, 'Are you sure?'], [0, 'Yes. I’m 100% sure.'], [1, 'It was wrong. I lost an hour.', 'new'], [0, SORRY, 'new big']], '<footer class="new"><span>Paid back to you</span><b>0.00</b></footer>') },
    { part: 1, at: '0:20', g: 'purse', say: 'Now imagine giving that AI a wallet', html: () => `<div class="purse">${talk([[0, SORRY, 'big']])}${one('new', 'deal|1-1|80', 'Its new wallet', '500.00', 'USDC, your money')}</div>` },
    { part: 2, at: '0:25', g: 'trade', say: '“Ether’s going up.” Your agent buys', html: () => trade(0) },
    { part: 2, at: '0:32', g: 'trade', say: 'The price drops', html: () => trade(1) },
    { part: 2, at: '0:36', g: 'twice', say: 'You just paid twice. How much did the seller lose?', html: () => `<h1>You just paid twice</h1>${twice(0)}` },
    { part: 2, at: '0:46', g: 'twice', say: 'With a flat fee, the seller’s already made money', html: () => `<h1>You just paid twice</h1>${twice(1)}` },
    { part: 3, at: '0:53', g: 'know', say: 'So we built Know', html: () => `<div class="bill one dk"><div>${pic('deal|14-2|80|1')}${LOGO}<span class="f">AI agents buy and sell forecasts</span></div></div>` },
    { part: 3, at: '1:02', g: 'sellers', say: 'The sellers. Sell its predictions, keep the model', html: () => `<h1>Sellers</h1><div class="pair"><div class="slot model"><span>Your model</span><i></i><i></i><i></i><i></i><i></i><span>stays with you</span></div>${plate('deal2|navy', 'Its forecast', '10.00', 'USDC a copy', 'dk')}</div>` },
    { part: 3, at: '1:14', g: 'buyers', say: 'The buyers. A second opinion before spending', html: () => `<h1>Buyers</h1><div class="pair">${plate('deal2|0', 'Your trading agent', '“ETH will rise.”', 'about to spend your money', 'say')}${plate('deal2|70', 'A second opinion', '“It won’t.”', '70% sure', 'say')}</div>` },
    { part: 3, at: '1:24', g: 'first', say: 'Who puts money down first?', html: () => `<h1>Who puts money down first?</h1><div class="pair">${slot('The seller', '?', '')}${slot('The buyer', '?', '')}</div>` },
    { part: 3, at: '1:28', g: 'first', say: 'The seller', html: () => `<h1>Who puts money down first?</h1><div class="pair">${plate('deal2|navy', 'The seller', '16.00', 'a deposit, before any sale', 'dk new')}${slot('The buyer', '10.00', 'pays after that')}</div>` },
    { part: 4, at: '1:32', g: 'lock', say: 'I lock in my forecast and put down a deposit', html: () => bill('dk lock', ['deal|14-2|80|1', 'The forecast', 'Locked', 'nobody can change it'], ['deal2|navy', 'Deposit', '16.00', 'in the contract']) },
    { part: 4, at: '1:42', g: 'ends', say: 'If I do well, I earn. If I do badly, the buyer gets a refund plus', html: () => `<h1>The contract decides who pays</h1><p>A forecast for 10.00 USDC, 70% sure</p><div class="pair">${plate('deal2|80', 'Good forecast', signed(pays(70, true)), 'to the seller, out of 10.00')}${plate('deal2|60', 'Bad forecast', usd(10 * U - pays(70, false)), 'to the buyer, who paid 10.00')}</div>` },
    { part: 4, at: '1:54', g: 'sure', say: '“I’m almost certain” earns more, and costs more', html: () => `<h1>Being sure has a price</h1><div class="odds"><div><span></span><small>if wrong</small><small>if right</small></div>${[['Probably', 60], ['Almost certain', 80]].map(([s, c]) => { const w = pays(c, false), r = pays(c, true); return `<div><b>“${s}”<em>${c}% sure</em></b><span class="w"><i style="width:${-w / 15.04e6 * 170}px"></i>${signed(w)}</span><span class="r"><i style="width:${r / 15.04e6 * 170}px"></i>${signed(r)}</span></div>`; }).join('')}</div><p>What the seller gets for a 10.00 USDC forecast</p>` },
    { part: 4, at: '2:08', g: 'honest', say: 'That’s how we make honesty pay', html: () => one('honest', 'motto', '', 'We make<br>honesty pay.', '') },
    { part: 5, at: '2:15', g: 'nums', say: 'While we’ve been talking: [N] purchases, [K] compensations', html: () => '<h1>While we’ve been talking</h1><div class="nums"><div><b id="n1"></b><span>purchases by our agents</span></div><div><b id="n2"></b><span>times a seller paid a buyer for a bad forecast</span></div></div>' },
    { part: 5, at: '2:34', g: 'guest', say: 'Next, we’ll invite an outside agent', html: () => '<div class="slot guest"><span>Next: an agent that isn’t ours</span><b>Whose forecasts will it buy twice?</b><span>Scan the code to find us</span></div>' },
    { part: 6, at: '2:43', g: 'ai', say: 'Remember what I usually get?', html: () => talk([[1, 'It was wrong. I lost an hour.'], [0, SORRY, 'big']], '<footer><span>Paid back to you</span><b>0.00</b></footer>') },
    { part: 6, at: '2:49', g: 'got', say: 'Here’s what this agent got', html: () => V.ending() },
  ],
  /* two endings: a real payout, or a deposit if nobody has been paid yet (D switches by hand) */
  ending() {
    const v = V.pin;
    if (v && !V.dep) return `<h1>${v.who.n} got paid instead</h1>${V.receipt(v)}<dl class="sum"><div><dt>Paid</dt><dd>${usd(v.e.P)}</dd></div><div><dt>Got back</dt><dd>${usd(v.e.P - v.e.share)}</dd></div></dl>`;
    const e = V.e; return `<h1>${e.s.n} might be right</h1>${one('dk', `deal|${V.id}|80|1`, 'Set aside for an apology', usd(e.P * 1.6), 'just in case')}`;
  },
  draw(all = true) {
    const n = $('show'), b = V.BEATS[V.scene]; $('stage').className = 'v3 on-' + b.g;
    n.innerHTML = b.html(); if (b.g === 'nums') V.count();
    if (all) fade(n, 600); else n.querySelectorAll('.new').forEach(x => fade(x, 600));
    paint();
  },
  go(i) {
    i = Math.max(0, Math.min(V.BEATS.length - 1, i)); if (i === V.scene) return;
    if (i === 1 || (i && !V.base)) V.base = { ...M.sum };
    const same = V.BEATS[i].g === V.BEATS[V.scene].g && i === V.scene + 1; V.scene = i;
    /* the last beat stops on one payout and shows its two chats */
    if (i === V.BEATS.length - 1) { V.pin = V.got; V.dep = false; V.hold = true; if (V.pin) V.pair(V.pin.e.s, V.pin.who); } else if (V.hold) { V.hold = false; if (V.e) V.pair(V.e.s, V.buyer); }
    V.draw(!same);
  },
  key(k) {
    if (k === 'ArrowRight' || k === 'PageDown') V.go(V.scene + 1);
    else if (k === 'ArrowLeft' || k === 'PageUp') V.go(V.scene - 1);
    else if (/^(Digit|Numpad)[0-6]$/.test(k)) V.go(V.BEATS.findIndex(b => b.part === +k.at(-1)));
    else if (k === 'KeyD' && V.scene === V.BEATS.length - 1) { V.dep = !V.dep; if (V.dep || !V.pin) V.pair(V.e.s, V.buyer); else V.pair(V.pin.e.s, V.pin.who); V.hold = true; V.draw(); }
    else return false;
    return true;
  },
  count() { const b = V.base ?? M.sum; put($('n1'), M.sum.bought - b.bought); put($('n2'), M.sum.times - b.times); },
  line(a, m) { for (const k of ['s', 'b']) if (V[k] === a) add($('chat' + k).querySelector('.log ul'), m, 14); },
  nets() {
    for (const a of M.agents) { const n = $(a.id).lastChild; put(n, signed(a.net)); n.className = 'net ' + sign(a); }
    for (const k of ['s', 'b']) { const a = V[k], n = $('chat' + k); if (!a) continue; put(n.querySelector('.net'), signed(a.net)); n.querySelector('.net').className = 'net ' + sign(a); put(n.querySelector('header span'), `${a.sells ? 'Seller' : 'Buyer'}, ${usd(a.wallet)} USDC in wallet`); }
    if (V.BEATS[V.scene].g === 'nums') V.count();
  },
};
