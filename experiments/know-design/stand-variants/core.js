/* ---------- Shared by all variants: events, slides, the contract strip, the clock. A variant is an object V with hooks ---------- */
const $ = id => document.getElementById(id);
const put = (n, t) => { t = String(t); if (n && n.textContent !== t) n.textContent = t; };
const usd = v => (Math.abs(v) / U).toFixed(2), signed = v => (Math.abs(v) < 5000 ? '' : v > 0 ? '+' : '−') + usd(v), whole = v => Math.round(v / U).toLocaleString('en-US');
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const SEED = 9, RUN = 30; let WARM = 5, COUNT = 30; // a variant may change the last two
const APPS = { claude: ['Claude', 'Reply to Claude'], gpt: ['ChatGPT', 'Ask anything'], agy: ['Antigravity', 'Ask anything, @ to mention'], code: ['Claude Code', ''], cursor: ['Cursor', 'Add a follow-up'] };
const fade = (n, ms = 500) => { if (live && !calm) n.animate([{ opacity: 0 }, { opacity: 1 }], ms); };
const sign = a => a.net > 0 ? 'up' : a.net < 0 ? 'dn' : '';
const logo = a => `<img src="${ICON[a.app]}" alt="">`;
const lines = a => a.log.map(m => `<li class="${m.cls}">${m.html}</li>`).join('');
const add = (ul, m, max = 12) => { const n = document.createElement('li'); n.className = m.cls; n.innerHTML = m.html; ul.append(n); while (ul.children.length > max) ul.firstChild.remove(); fade(n); };

/* ---- slides ---- */
const mini = (c, w, h, k, cx, R) => { sheet(c, w, h, k, '14-2', 80, cx, h / 2, R, 0, 2.4); edge(c, w, h, k.a, k.b); };
Object.assign(DRAW, {
  hook(c, w, h) { const k = NOTE[80]; mini(c, w, h, k, w - 88, 68); numeral(c, '80%', 14, 116, 66, k); },
  shut(c, w, h) { mini(c, w, h, NOTE.navy, w - 82, 64); },
  half(c, w, h, t) { const k = NOTE[t]; c.fillStyle = k.paper; c.fillRect(0, 0, w, h); edge(c, w, h, k.a, k.b); },
});
const pic = d => `<canvas data-draw="${d}" aria-hidden="true"></canvas>`;
const two = (torn, a, b) => `<div class="nt two ${torn ? 'torn' : ''}">${[a, b].map(([d, t, m, f]) => `<div>${pic(d)}<span class="t">${t}</span><span class="m d">${m}</span><span class="f">${f}</span></div>`).join('')}</div>`;
const SLIDES = [
  [`<div class="nt one"><div>${pic('hook')}<span class="t">I am sure:</span><span class="f">ETH will rise</span></div></div>`, 'When a forecast is wrong, the seller pays', 'Every agent here has its own wallet and trades on its own.'],
  [`<div class="nt one dk"><div>${pic('shut')}<span class="t">Price 10.00, deposit</span><span class="m d">16.00</span><span class="f">for every copy</span></div></div>`, 'The seller puts money down first', 'The forecast is sealed and cannot be changed later.'],
  [two(0, ['half|80', 'To the seller', '8.56', 'of 10.00'], ['half|0', 'To the buyer', '1.44', 'of 10.00']), 'Right? The seller earns', 'The seller was 80% sure and the price went that way.'],
  [two(1, ['half|80', 'To the buyer', '10.00', 'the full price'], ['half|60', 'And on top', '+15.04', 'from the deposit']), 'Wrong? The buyer gets paid', 'The seller was 80% sure and the price went the other way.'],
];
const HOLD = 16, LOGO = '<svg class="logo" viewBox="1960 0 2728 830" role="img" aria-label="Know"><use href="#logo" width="4688" height="1024"/></svg>', SIM = '<span class="sim">Simulation, test USDC</span>';
const QRBOX = '<button class="scan" data-qr aria-label="Show a large QR code"><svg viewBox="0 0 29 29" aria-hidden="true"><use href="#qr"/></svg><span><b>Scan to join</b><small>app.<wbr>youknow.markets</small></span></button>';
const STATS = '<dl><div><dt>In the contract</dt><dd id="held"></dd></div><div><dt>Bought</dt><dd id="bought"></dd></div><div><dt>Paid for mistakes</dt><dd id="paid"></dd></div></dl>';
const PIT = `<div id="pit"><div class="now"><b id="title"></b><span id="phase"></span></div><canvas id="line" role="img" aria-label="Price since the start of the round"></canvas>${STATS}</div>`;
const SIDE = `<aside id="side"><div class="top">${LOGO}${SIM}</div><section id="slide"></section><div id="ticks" aria-hidden="true">${SLIDES.map(() => '<i><u></u></i>').join('')}</div>${PIT}${QRBOX}</aside>`;
let slide = -1, slideT = 0;
function show(i) {
  const n = $('slide'); if (!n) return;
  slide = (i + SLIDES.length) % SLIDES.length; slideT = 0;
  const [art, h, p] = SLIDES[slide]; n.innerHTML = `${art}<h1>${h}</h1><p>${p}</p>`; fade(n, 700); paint();
}

/* ---- events become lines in the chat of an agent ---- */
let M, clock, queue, cur, live = false, playing = true, rounds;
function tell(a, html, v, cls = '') { const m = { html, cls, v }; a.log.push(m); if (a.log.length > 12) a.log.shift(); V.line?.(a, m, v); }
const ask = (v, a, text) => { if (a.asked !== v.r) { a.asked = v.r; tell(a, text, v, 'me'); } };
const cash = (a, text, x, v, cls) => tell(a, `<span>${text}</span><b>${x}</b>`, v, 'cash ' + cls);
const word = (v, e) => `${v.asset} ${e.says ? 'will rise' : 'won’t rise'}`;
const HEAR = {
  RoundOpened(v) { cur = v; },
  Note(v) { tell(v.who, v.text, v); },
  ForecastCommitted(v) { const e = v.e; ask(v, v.who, `Will ${v.asset} rise?`); tell(v.who, e.why, v); cash(v.who, 'Deposit', usd(e.deposit), v, 'lock'); },
  ForecastBought(v) { const e = v.e; ask(v, v.who, `Find ${v.asset === 'ETH' ? 'an' : 'a'} ${v.asset} forecast`); tell(v.who, `<b>${e.s.n}</b> ${v.who.why}`, v); cash(v.who, 'Paid', usd(e.P), v, 'pay'); tell(e.s, `Sold to <b>${v.who.n}</b>, copy ${v.nth} of ${e.copies}.`, v); },
  RoundStarted() { }, RoundSettled() { },
  ForecastOpened(v) { tell(v.who, `<b>${v.e.s.n}</b> says ${word(v, v.e)}, ${v.e.c}% sure.`, v); },
  ForecastRevealed(v) { const e = v.e; tell(v.who, `I said ${word(v, e)}, ${e.c}% sure. ${v.good ? 'That was right.' : 'That was wrong.'}`, v); },
  RefundClaimed(v) { const e = v.e, won = e.share < 0; cash(v.who, `${e.s.n} was ${won ? 'wrong' : 'right'}`, signed(-e.share), v, won ? 'got' : 'some'); },
  PayoutClaimed(v) { const e = v.e, d = e.share * e.sold.length; if (!e.sold.length) tell(v.who, 'No buyers. Deposit is back.', v); else cash(v.who, d < 0 ? 'Paid to buyers' : 'Earned', signed(d), v, d < 0 ? 'lost' : 'got'); },
};

/* ---- the contract strip ---- */
function price(t) {
  const n = $('line'), w = n.clientWidth, h = n.clientHeight, c = canvasFor(n, w, h), { line, T } = cur;
  const span = T.sale + T.run, at = Math.min(t, span) / span * 96, max = Math.max(.08, ...line.map(Math.abs)) * 1.12, X = i => i / 96 * (w - 70), Y = v => h / 2 - v / max * (h / 2 - 5);
  c.strokeStyle = 'rgb(205 211 240/.45)'; c.lineWidth = 1.25; c.setLineDash([4, 5]); c.beginPath(); if (at >= 48) { c.moveTo(X(48), h / 2); c.lineTo(X(96), h / 2); } c.moveTo(X(48), 3); c.lineTo(X(48), h - 3); c.stroke(); c.setLineDash([]);
  const val = i => { const a = Math.floor(i), f = i - a; return line[a] + ((line[a + 1] ?? line[a]) - line[a]) * f; };
  const path = (a, b, ink, wide) => { if (b <= a) return; c.strokeStyle = ink; c.lineWidth = wide; c.beginPath(); c.moveTo(X(a), Y(val(a))); for (let i = Math.floor(a) + 1; i < b; i++) c.lineTo(X(i), Y(line[i])); c.lineTo(X(b), Y(val(b))); c.stroke(); };
  path(0, Math.min(at, 48), 'rgb(205 211 240/.55)', 1.75); const v = val(at), ink = v > 0 ? '#9CD9C3' : '#FF9B82'; path(48, at, ink, 2.5);
  c.fillStyle = at > 48 ? ink : '#CDD3F0'; c.beginPath(); c.arc(X(at), Y(v), 4.5, 0, TAU); c.fill();
  if (at > 48) { c.font = '600 17px "Schibsted Grotesk", sans-serif'; c.fillText((Math.abs(v) < .005 ? '' : v < 0 ? '−' : '+') + Math.abs(v).toFixed(2) + '%', X(at) + 9, Math.max(16, Math.min(h - 4, Y(v) + 6))); }
}
const left = s => `${Math.floor(Math.max(0, Math.ceil(s)) / 60)}:${String(Math.max(0, Math.ceil(s)) % 60).padStart(2, '0')}`;
function strip(t) {
  const T = cur.T;
  put($('title'), `Will ${cur.asset} rise?`);
  put($('phase'), t < T.sale ? `Sales close in ${left(T.sale - t)}` : t < T.sale + T.run ? `Result in ${left(T.sale + T.run - t)}` : cur.up ? 'It rose, paying out' : 'It fell, paying out');
  price(t);
}
const totals = () => { put($('held'), whole(M.sum.held)); put($('bought'), M.sum.bought); put($('paid'), whole(M.sum.paidBack)); V.nets?.(); };

/* ---- time ---- */
const hear = v => { M.apply(v); HEAR[v.type](v); V.event?.(v); };
const next = () => { queue = M.round(); clock = 0; rounds++; };
function restart() {
  M = market(SEED, COUNT); rounds = 0; live = false;
  const keys = Object.keys(APPS); M.agents.forEach((a, i) => { a.log = []; a.i = i % COUNT; a.app = V.app ? V.app(a) : keys[(a.i * 2 + Math.floor(a.i / 5) + (a.sells ? 0 : 1)) % 5]; });
  V.start();
  for (let i = 0; i < WARM; i++) { next(); queue.forEach(hear); }
  next(); hear(queue.shift()); V.ready?.(); live = true; totals(); strip(0); paint();
}
function step(dt) {
  if ($('slide')) { slideT += dt; if (slideT >= HOLD) show(slide + 1); document.querySelectorAll('#ticks u').forEach((n, i) => { n.style.transform = `scaleX(${i < slide ? 1 : i > slide ? 0 : slideT / HOLD})`; }); }
  clock += dt; let heard = false;
  while (queue.length && queue[0].t <= clock) { hear(queue.shift()); heard = true; }
  if (clock >= M.LEN) { if (rounds >= WARM + RUN && !V.scene) return restart(); /* never in the middle of a talk */ next(); hear(queue.shift()); V.round?.(); heard = true; }
  if (heard) totals();
  strip(clock);
}
let last = 0;
function frame(now) { const dt = Math.min(.25, (now - last) / 1000); last = now; if (playing) step(dt); requestAnimationFrame(frame); }
const fit = () => { const k = Math.min(innerWidth / 1920, innerHeight / 1080); $('stage').style.transform = `scale(${k}) translate(-50%,-50%)`; };
addEventListener('resize', fit);
const qr = on => { $('big').hidden = !on; };
addEventListener('click', e => { if (e.target.closest('#big')) qr(false); else if (e.target.closest('[data-qr]')) qr(true); });
addEventListener('keydown', e => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const k = e.code;
  if (V.key?.(k)) return e.preventDefault();
  if (k === 'Space') { e.preventDefault(); playing = !playing; }
  else if (k === 'KeyR') { restart(); show(0); }
  else if (k === 'KeyQ') qr($('big').hidden);
  else if (k === 'Escape') qr(false);
  else if (k === 'KeyF') { if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen().catch(() => { }); }
  else if (k === 'ArrowRight') show(slide + 1); else if (k === 'ArrowLeft') show(slide - 1);
});
let idle; const wake = () => { document.body.classList.remove('idle'); clearTimeout(idle); idle = setTimeout(() => document.body.classList.add('idle'), 2500); };
addEventListener('mousemove', wake); wake();
const flat = async k => { const i = new Image(); i.src = ICON[k]; await i.decode(); const c = document.createElement('canvas'); c.width = c.height = 96; c.getContext('2d').drawImage(i, 0, 0, 96, 96); ICON[k] = c.toDataURL(); };
fit();
Promise.all([...Object.keys(ICON).map(k => flat(k).catch(() => { })), ...['600 40px Besley', '500 40px Besley', '500 14px "Schibsted Grotesk"'].map(f => document.fonts.load(f, '0189%').catch(() => { }))])
  .then(() => { restart(); show(0); last = performance.now(); requestAnimationFrame(frame); });
