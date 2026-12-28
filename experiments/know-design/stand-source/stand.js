/* ---------- The stand: draws the events ---------- */
const $ = id => document.getElementById(id);
const usd = v => (Math.abs(v) / U).toFixed(2), signed = v => (Math.abs(v) < 5000 ? '' : v > 0 ? '+' : '−') + usd(v), whole = v => Math.round(v / U).toLocaleString('en-US');
/* touch the page only when the text really changes */
const put = (n, t) => { t = String(t); if (n.textContent !== t) n.textContent = t; };
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const SEED = 9, WARM = 5, RUN = 30; /* rounds played before the screen opens; rounds before a new run */

/* ---- slides ---- */
const mini = (c, w, h, k, id, tier, cx, cy, R, cut) => { sheet(c, w, h, k, id, tier, cx, cy, R, cut, 2.4); edge(c, w, h, k.a, k.b); };
Object.assign(DRAW, {
  hook(c, w, h) { const k = NOTE[80]; mini(c, w, h, k, '14-2', 80, w - 78, h / 2, 64, 0); numeral(c, '80%', 12, 113, 58, k); },
  shut(c, w, h) { mini(c, w, h, NOTE.navy, '14-2', 80, w - 70, h / 2, 58, 0); },
  half(c, w, h, t) { const k = NOTE[t]; c.fillStyle = k.paper; c.fillRect(0, 0, w, h); edge(c, w, h, k.a, k.b); },
});
const pic = d => `<canvas data-draw="${d}" aria-hidden="true"></canvas>`;
const two = (torn, a, b) => `<div class="nt two ${torn ? 'torn' : ''}">${[a, b].map(([d, t, m, f]) => `<div>${pic(d)}<span class="t">${t}</span><span class="m d">${m}</span><span class="f">${f}</span></div>`).join('')}</div>`;
const odds = [55, 60, 70, 80].map(c => [c, sellerShare(10 * U, scoreOf(c * 100, true)), sellerShare(10 * U, scoreOf(c * 100, false))]);
const SLIDES = [
  [`<div class="nt one"><div>${pic('hook')}<span class="t">I am sure:</span><span class="f">ETH will rise</span></div></div>`, 'When a forecast is wrong, the seller pays', 'Every window is an AI agent with its own wallet. Sellers on top, buyers below.'],
  [`<div class="nt one dk"><div>${pic('shut')}<span class="t">Price 10.00, deposit</span><span class="m d">16.00</span><span class="f">for every copy</span></div></div>`, 'The seller puts money down first', 'The forecast is sealed and cannot be changed. The deposit waits in the contract.'],
  [two(0, ['half|80', 'To the seller', '8.56', 'of 10.00'], ['half|0', 'To the buyer', '1.44', 'of 10.00']), 'Right? The seller earns', 'The seller was 80% sure and the price went that way.'],
  [two(1, ['half|80', 'To the buyer', '10.00', 'the full price'], ['half|60', 'And on top', '+15.04', 'from deposit']), 'Wrong? The buyer gets paid', 'The seller was 80% sure and the price went the other way.'],
  [`<div class="odds"><div class="h"><small>if wrong</small><small>if right</small></div>${odds.map(([c, r, w]) => `<div><b>${c}%</b><span class="w"><i style="width:${-w / 15.04e6 * 46}px"></i>${signed(w)}</span><span class="r"><i style="width:${r / 15.04e6 * 46}px"></i>${signed(r)}</span></div>`).join('')}</div>`, 'Being sure has a price', 'What a seller earns or pays on a forecast for 10.00 USDC.'],
];
const HOLD = 16;
let slide = -1, slideT = 0;
$('ticks').innerHTML = SLIDES.map(() => '<i><u></u></i>').join('');
const ticks = [...document.querySelectorAll('#ticks u')];
function show(i) {
  slide = (i + SLIDES.length) % SLIDES.length; slideT = 0;
  const [art, h, p] = SLIDES[slide], n = $('slide');
  n.innerHTML = `<div class="art">${art}</div><div><div class="top"><svg class="logo" viewBox="1960 0 2728 830" role="img" aria-label="Know"><use href="#logo" width="4688" height="1024"/></svg><span class="sim">Simulation, test USDC</span></div><h1>${h}</h1><p>${p}</p></div>`;
  n.classList.remove('in'); void n.offsetWidth; if (!calm) n.classList.add('in');
  paint();
}

/* ---- the wall ---- */
const SIZES = { 1: [8, 2], 2: [10, 3], 3: [12, 4] }; /* columns and rows of windows above and below the middle */
const APPS = { claude: 'Reply to Claude', gpt: 'Ask anything', agy: 'Ask anything, @ to mention', code: '>', cursor: 'Add a follow-up' };
let M, clock, queue, cur, size = 2, playing = true, live = false, rounds, star = {};
const box = {}, spot = {};
const parts = n => ({ n, net: n.querySelector('.net'), ul: n.querySelector('ul') });
const face = a => `<header><img src="${ICON[a.app]}" alt=""><h2>${a.n}</h2><b class="net"></b></header>`;
function build() {
  const keys = Object.keys(APPS), cols = SIZES[size][0];
  document.documentElement.style.setProperty('--n', cols);
  for (const [node, list] of [['sellers', M.sellers], ['buyers', M.buyers]]) {
    /* neighbours never use the same app */
    list.forEach((a, i) => { const near = [i % cols && list[i - 1].app, list[i - cols]?.app], free = keys.filter(k => !near.includes(k)); a.app = free[hash(a.n) % free.length]; });
    $(node).innerHTML = list.map(a => `<article class="win ${a.app}" id="${a.id}">${face(a)}<div class="log"><ul></ul></div></article>`).join('');
  }
  M.agents.forEach(a => { box[a.id] = parts($(a.id)); });
}
/* the two large windows repeat the seller and the buyer of one deal */
function follow(s, b) {
  for (const [k, a, node] of [['s', s, 'spotS'], ['b', b, 'spotB']]) {
    if (star[k] === a) continue;
    if (star[k]) box[star[k].id].n.classList.remove('on');
    star[k] = a; box[a.id].n.classList.add('on');
    $(node).innerHTML = `<article class="win ${a.app}">${face(a)}<div class="sub"><span>${a.sells ? 'Seller' : 'Buyer'}, ${a.a}</span><span class="wallet"></span></div><div class="log"><ul>${box[a.id].ul.innerHTML}</ul></div><div class="ask"><span>${APPS[a.app]}</span><i>↑</i></div></article>`;
    spot[k] = { ...parts($(node).firstChild), wallet: $(node).querySelector('.wallet') };
    if (live && !calm) $(node).firstChild.animate([{ opacity: 0 }, { opacity: 1 }], 600);
  }
}
const views = a => [box[a.id], ...['s', 'b'].filter(k => star[k] === a).map(k => spot[k])];
function say(a, html, cls = '') {
  for (const { ul } of views(a)) {
    const li = document.createElement('li');
    li.className = cls; li.innerHTML = html; ul.append(li);
    while (ul.children.length > 10) ul.firstChild.remove();
    if (live && !calm) li.animate([{ opacity: 0 }, { opacity: 1 }], 500);
  }
}
/* the owner's request comes once a round, before the first thing the agent does */
const ask = (v, a, text) => { if (a.asked !== v.r) { a.asked = v.r; say(a, text, 'me'); } };
const cash = (a, text, v, cls) => say(a, `<span>${text}</span><b>${v}</b>`, 'cash ' + cls);
const word = (v, e) => `${v.asset} ${e.says ? 'will rise' : 'won’t rise'}`;
const HEAR = {
  RoundOpened(v) { cur = v; },
  Note(v) { say(v.who, v.text); },
  ForecastCommitted(v) { const e = v.e; ask(v, v.who, `Will ${v.asset} rise?`); say(v.who, e.why); cash(v.who, 'Deposit', usd(e.deposit), 'lock'); },
  ForecastBought(v) {
    const e = v.e;
    if (!cur.pair && v.t > 5 * PACE) { cur.pair = true; follow(e.s, v.who); }
    ask(v, v.who, `Find a ${v.asset} forecast`); say(v.who, `<b>${e.s.n}</b> ${v.who.why}`); cash(v.who, 'Paid', usd(e.P), 'pay');
    say(e.s, `Sold to <b>${v.who.n}</b>, copy ${v.nth} of ${e.copies}.`);
  },
  RoundStarted() { },
  ForecastOpened(v) { say(v.who, `<b>${v.e.s.n}</b> says ${word(v, v.e)}, ${v.e.c}% sure.`); },
  RoundSettled() { },
  ForecastRevealed(v) { const e = v.e; say(v.who, `I said ${word(v, e)}, ${e.c}% sure. ${v.good ? 'That was right.' : 'That was wrong.'}`); },
  RefundClaimed(v) {
    const e = v.e, won = e.share < 0;
    cash(v.who, `${e.s.n} was ${won ? 'wrong' : 'right'}`, signed(-e.share), won ? 'got' : 'some');
  },
  PayoutClaimed(v) {
    const e = v.e, d = e.share * e.sold.length;
    if (!e.sold.length) say(v.who, 'No buyers. Deposit is back.'); else cash(v.who, d < 0 ? 'Paid to buyers' : 'Earned', signed(d), d < 0 ? 'lost' : 'got');
  },
};
function totals() {
  for (const a of M.agents) for (const b of views(a)) {
    put(b.net, signed(a.net)); b.n.classList.toggle('up', a.net > 0); b.n.classList.toggle('dn', a.net < 0);
    if (b.wallet) put(b.wallet, `${usd(a.wallet)} USDC`);
  }
  put($('held'), whole(M.sum.held)); put($('bought'), M.sum.bought); put($('paid'), whole(M.sum.paidBack));
}
/* the price since the start: nothing is known before the start, so the line there is pale and has no zero */
function price(t) {
  const n = $('line'), w = n.clientWidth, h = n.clientHeight, c = canvasFor(n, w, h), { line, T } = cur;
  const span = T.sale + T.run, at = Math.min(t, span) / span * 96, max = Math.max(.08, ...line.map(Math.abs)) * 1.12, X = i => i / 96 * (w - 70), Y = v => h / 2 - v / max * (h / 2 - 5);
  c.strokeStyle = 'rgb(205 211 240/.45)'; c.lineWidth = 1.25; c.setLineDash([4, 5]); c.beginPath(); if (at >= 48) { c.moveTo(X(48), h / 2); c.lineTo(X(96), h / 2); } c.moveTo(X(48), 3); c.lineTo(X(48), h - 3); c.stroke(); c.setLineDash([]);
  const val = i => { const a = Math.floor(i), f = i - a; return line[a] + ((line[a + 1] ?? line[a]) - line[a]) * f; };
  const path = (a, b, ink, wide) => { if (b <= a) return; c.strokeStyle = ink; c.lineWidth = wide; c.beginPath(); c.moveTo(X(a), Y(val(a))); for (let i = Math.floor(a) + 1; i < b; i++) c.lineTo(X(i), Y(line[i])); c.lineTo(X(b), Y(val(b))); c.stroke(); };
  path(0, Math.min(at, 48), 'rgb(205 211 240/.55)', 1.75); const v = val(at), ink = v > 0 ? '#9CD9C3' : '#FF9B82'; path(48, at, ink, 2.5);
  c.fillStyle = at > 48 ? ink : '#CDD3F0'; c.beginPath(); c.arc(X(at), Y(v), 4.5, 0, TAU); c.fill();
  if (at > 48) { c.font = '600 17px "Schibsted Grotesk", sans-serif'; c.fillText((v < 0 ? '−' : '+') + Math.abs(v).toFixed(2) + '%', X(at) + 9, Math.max(16, Math.min(h - 4, Y(v) + 6))); }
}
function strip(t) {
  const T = cur.T, left = s => '0:' + String(Math.max(0, Math.ceil(s))).padStart(2, '0');
  put($('title'), `Will ${cur.asset} rise?`);
  put($('phase'), t < T.sale ? `Sales close in ${left(T.sale - t)}` : t < T.sale + T.run ? `Result in ${left(T.sale + T.run - t)}` : cur.up ? 'It rose, paying out' : 'It fell, paying out');
  price(t);
}

/* ---- time ---- */
const hear = v => { M.apply(v); HEAR[v.type](v); };
function next() { queue = M.round(); clock = 0; rounds++; }
function restart() {
  M = market(SEED, SIZES[size][0] * SIZES[size][1]); rounds = 0; live = false; star = {}; build();
  for (let i = 0; i < WARM; i++) { next(); queue.forEach(hear); }
  next(); queue.filter(v => v.t <= 0).forEach(hear); queue = queue.filter(v => v.t > 0);
  live = true; totals(); strip(0);
}
function step(dt) {
  slideT += dt; if (slideT >= HOLD) show(slide + 1);
  ticks.forEach((n, i) => { n.style.transform = `scaleX(${i < slide ? 1 : i > slide ? 0 : slideT / HOLD})`; });
  clock += dt; let heard = false;
  while (queue.length && queue[0].t <= clock) { hear(queue.shift()); heard = true; }
  if (clock >= M.LEN) { if (rounds >= WARM + RUN) return restart(); next(); }
  if (queue[0]?.t === 0) { hear(queue.shift()); heard = true; }
  if (heard) totals();
  strip(clock);
}
let last = performance.now();
function frame(now) { const dt = Math.min(.25, (now - last) / 1000); last = now; if (playing) step(dt); requestAnimationFrame(frame); }

function fit() { const k = Math.min(innerWidth / 1920, innerHeight / 1080); $('stage').style.transform = `scale(${k}) translate(-50%,-50%)`; }
addEventListener('resize', fit);
const qr = on => { $('big').hidden = !on; };
const pause = () => { playing = !playing; document.getAnimations().forEach(a => playing ? a.play() : a.pause()); };
$('scan').onclick = () => qr(true); $('big').onclick = () => qr(false);
addEventListener('keydown', e => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const k = e.code;
  if (k === 'Space') { e.preventDefault(); pause(); }
  else if (k === 'KeyR') restart();
  else if (k === 'KeyQ') qr($('big').hidden);
  else if (k === 'Escape') qr(false);
  else if (k === 'KeyF') { if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen().catch(() => { }); }
  else if (k === 'ArrowRight') show(slide + 1);
  else if (k === 'ArrowLeft') show(slide - 1);
  else if (/^(Digit|Numpad)[123]$/.test(k)) { size = +k.at(-1); restart(); }
});
let idle; const wake = () => { document.body.classList.remove('idle'); clearTimeout(idle); idle = setTimeout(() => document.body.classList.add('idle'), 2500); };
addEventListener('mousemove', wake); wake();
fit();
/* the logos become small pictures once: some of them are slow to draw as SVG */
const flat = async k => { const i = new Image(); i.src = ICON[k]; await i.decode(); const c = document.createElement('canvas'); c.width = c.height = 96; c.getContext('2d').drawImage(i, 0, 0, 96, 96); ICON[k] = c.toDataURL(); };
Promise.all(Object.keys(ICON).map(k => flat(k).catch(() => { }))).then(() => { restart(); show(0); last = performance.now(); requestAnimationFrame(frame); });
Promise.all(['600 40px Besley', '500 40px Besley', '500 14px "Schibsted Grotesk"'].map(f => document.fonts.load(f, '0189%'))).then(paint);
