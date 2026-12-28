/* The stand shows the market as it is: sellers above, buyers below, the contract between them.
   Everything comes from one stream of events named as in the contract. Opened from the server it is the real chain,
   opened as a file it is a simulation, and the badge always says which one. It never changes from one to the other by itself. */
const $ = id => document.getElementById(id), U = 1e6, LOGO = '<svg class="logo" viewBox="1960 0 2728 830" role="img" aria-label="Know"><use href="#logo" width="4688" height="1024"/></svg>';
const put = (n, t) => { t = String(t); if (n && n.textContent !== t) n.textContent = t; };
const safe = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const usd = v => (Math.abs(v) / U).toFixed(2), signed = v => (Math.abs(v) < 5000 ? '' : v > 0 ? '+' : '−') + usd(v), tone = v => v >= 5000 ? 'up' : v <= -5000 ? 'dn' : '';
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches, fade = (n, ms = 450) => { if (!calm && ready) n.animate([{ opacity: 0 }, { opacity: 1 }], ms); };
let ready = false;

/* ---------- state, built only from events ---------- */
const S = { agents: new Map(), rounds: new Map(), entries: new Map(), price: [], trades: [], deals: [], paid: [], held: 0, comp: 0, shift: 0, sim: true, label: 'Simulation' };
const now = () => Date.now() + S.shift, name = a => S.agents.get(a)?.name ?? a.slice(0, 6) + '…' + a.slice(-4);
const act = (who, label, value, cls = '') => { const a = S.agents.get(who); if (a) { a.act = { label, value, cls }; a.log.push(a.act); if (a.log.length > 14) a.log.shift(); show(a); } };
const gain = (who, v) => { const a = S.agents.get(who); if (a) a.net += v; };
const HEAR = {
  Price(v) { S.price.push(v); if (S.price.length > 2500) S.price.shift(); },
  Say(v) { if (v.id) { const e = S.entries.get(v.id); if (e) e.sorry = v.text; } const a = S.agents.get(v.who); if (a) { a.words = v.text; a.log.push({ words: v.text }); show(a); } },
  RoundOpened(v) { S.rounds.set(v.r, { r: v.r, start: v.start, end: v.end, coins: v.coins ?? 1 }); },
  ForecastCommitted(v) { S.entries.set(v.id, { ...v, sold: 0, buyers: [] }); S.held += v.collateral; S.last = v; act(v.who, 'Deposit', usd(v.collateral)); },
  ForecastBought(v) { const e = S.entries.get(v.id); S.held += v.price; S.trades.push(v.at); if (!e) return; e.sold = v.sold; const d = { id: v.id, r: v.r, who: v.who, seller: e.who, price: v.price, at: v.at }; e.buyers.push(d); S.deals.push(d); if (S.deals.length > 400) S.deals.shift(); act(e.who, v.sold === 1 ? 'Sold 1 copy' : `Sold ${v.sold} copies`, usd(v.price * v.sold)); act(v.who, `From ${name(e.who)}`, '−' + usd(v.price)); },
  RoundSettled(v) { const r = S.rounds.get(v.r); if (r) r.up = v.up; },
  RoundVoided(v) { const r = S.rounds.get(v.r); if (r) r.void = true; },
  ForecastRevealed(v) { const e = S.entries.get(v.id); if (!e) return; e.prob = v.prob; act(e.who, v.prob >= 5000 ? 'Said up' : 'Said down', Math.round(Math.max(v.prob, 10000 - v.prob) / 100) + '%'); },
  MarkedUnrevealed() { },
  RefundClaimed(v) {
    const e = S.entries.get(v.id); S.held -= v.amount; if (!e) return; const d = v.amount - e.price, deal = e.buyers.find(b => b.who === v.who && b.d === undefined); if (deal) { deal.d = d; deal.done = v.at; } gain(v.who, d); act(v.who, Math.abs(d) < 5000 ? `${name(e.who)}: 50/50` : `${name(e.who)} was ${d > 0 ? 'wrong' : 'right'}`, signed(d), tone(d));
    if (d > 0) { S.comp += d; S.paid.push(v.at); S.got = { ...v, price: e.price, extra: d, seller: e.who }; }
  },
  PayoutClaimed(v) { const e = S.entries.get(v.id); S.held -= v.amount; if (!e) return; const d = v.amount - e.collateral; e.d = d; e.done = v.at; gain(v.who, d); if (e.sold) act(v.who, d < 0 ? 'Paid for a mistake' : 'Earned', signed(d), tone(d)); else act(v.who, 'No buyers', '0.00'); },
};
/* a wallet that is not on our list gets a window of its own: this is how an outside agent appears */
const meet = v => { const sells = v.type === 'ForecastCommitted'; if (!sells && v.type !== 'ForecastBought' || S.agents.has(v.who) || [...S.agents.values()].filter(a => a.sells === sells).length >= 14) return; S.agents.set(v.who, { address: v.who, name: name(v.who).slice(0, 7), app: 'guest', sells, net: 0, log: [] }); if (ready) V.windows(); };
const hear = v => { meet(v); HEAR[v.type]?.(v); if (ready) V.hear?.(v); if (ready && B.now().g === 'nums') B.count(); };


/* ---------- common parts of the variants ---------- */
const sellersOf = on => [...S.agents.values()].filter(a => a.sells === on), show = a => V.show(a), IMG = {}; for (const k in ICON) (IMG[k] = new Image()).src = ICON[k];
/* a wallet without an app of its own is shown by two letters, never by the logo of an app it does not run in */
const mark = a => a.icon ??= a.app !== 'script' && a.app !== 'guest' ? ICON[a.app] : 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><text x="12" y="17.6" text-anchor="middle" font-family="Arial,sans-serif" font-weight="700" font-size="16" fill="#17174A">${a.app === 'guest' ? a.address.slice(-2) : (a.name.match(/\d+$/)?.[0] ?? a.name.slice(0, 2)).replace(/\W/g, '')}</text></svg>`);
ICON.script = ICON.guest;
const chips = () => { for (const [id, s] of [['sellers', true], ['buyers', false]]) $(id).innerHTML = sellersOf(s).map(a => `<div class="chip ${a.app === 'guest' ? 'out' : a.app}" id="w${a.address}"><img src="${mark(a)}" alt=""><b>${safe(a.name)}</b><span class="net"></span></div>`).join(''); S.agents.forEach(show); };
const chip = a => { const n = $('w' + a.address)?.querySelector('.net'); if (n) { put(n, signed(a.net)); n.className = 'net ' + tone(a.net); } };
const nowRound = () => { const t = now(); return [...S.rounds.values()].find(r => t >= r.start && t < r.end); }, clock = ms => { const s = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const ethNow = () => S.price.at(-1)?.v, money = v => '$' + v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const GO = '#0B6A55', NO = '#B5331A', INK = '#17174A';
function timeline() {
  const n = $('time'); if (!n) return; const w = n.clientWidth, h = n.clientHeight, c = canvasFor(n, w, h), t = now(), a = t - 150e3, b = t + 95e3, X = x => (x - a) / (b - a) * w, top = 66, low = h - 12;
  const line = S.price.filter(p => p.at > a - 5e3 && p.at <= t + 3e3), vs = line.map(p => p.v), mid = vs.length ? (Math.max(...vs) + Math.min(...vs)) / 2 : 1, span = Math.max(mid * 2e-4, vs.length ? Math.max(...vs) - Math.min(...vs) : 1) * .64, Y = v => (top + low) / 2 - (v - mid) / span * (low - top) / 2 * .8;
  const at = x => { let p = line[0]; for (const q of line) { if (q.at > x) break; p = q; } return p; };
  for (const r of S.rounds.values()) {
    if (r.end < a || r.start > b) continue; const x = Math.max(0, X(r.start)) + 3, x2 = Math.min(w, X(r.end)) - 3, open = t < r.start, run = !open && t < r.end; if (x2 - x < 4) continue;
    c.fillStyle = r.up === true ? 'rgb(11 106 85/.2)' : r.up === false ? 'rgb(181 51 26/.2)' : run ? '#fff' : 'rgb(255 255 255/.32)'; c.beginPath(); c.roundRect(x, top - 8, x2 - x, low - top + 14, 10); c.fill();
    const s = Math.max(0, Math.ceil(((open ? r.start : r.end) - t) / 1000)), clock = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`, head = open ? `On sale ${clock}` : run ? `Result in ${clock}` : r.void ? 'Void' : r.up === undefined ? 'Settling' : r.up ? 'Rose' : 'Fell';
    if (x2 - x > 150) { c.fillStyle = INK; c.font = `500 ${w < 1200 ? 26 : run ? 38 : 30}px Besley`; if (c.measureText(head).width < x2 - x) c.fillText(head, x + 2, 40); }
    const p = at(r.start); if (run && p) { c.strokeStyle = INK; c.lineWidth = 2; c.setLineDash([3, 7]); c.beginPath(); c.moveTo(x, Y(p.v)); c.lineTo(x2, Y(p.v)); c.stroke(); c.setLineDash([]); }
  }
  if (line.length > 1) {
    c.lineWidth = 5; c.strokeStyle = INK; c.beginPath(); line.forEach(p => c.lineTo(X(p.at), Y(p.v))); c.stroke();
    const p = line.at(-1), run = [...S.rounds.values()].find(r => t >= r.start && t < r.end), s = run && at(run.start), ink = s ? p.v > s.v ? GO : p.v < s.v ? NO : INK : INK;
    c.fillStyle = ink; c.beginPath(); c.arc(X(p.at), Y(p.v), 11, 0, TAU); c.fill(); c.font = `500 ${w < 1200 ? 38 : 46}px Besley`; const tag = '$' + p.v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }), tw = c.measureText(tag).width, stop = run ? X(run.end) - 12 : w, tx = X(p.at) + 24 + tw > stop ? Math.max(4, stop - tw) : X(p.at) + 24; if (w < 1200 && run) c.fillText(tag, X(run.end) + 14, (top + low) / 2 + 16); else c.fillText(tag, tx, Y(p.v) + (tx < X(p.at) + 24 ? Y(p.v) > (top + low) / 2 ? -28 : 62 : 16));
  }
}

/* ---------- the talk ---------- */
const slab = (c, w, h, t) => { const k = NOTE[t]; c.fillStyle = k.paper; c.fillRect(0, 0, w, h); edge(c, w, h, k.a, k.b); };
Object.assign(DRAW, { slab, deal(c, w, h, id, t, dark) { note(c, w, h, dark ? NOTE.navy : NOTE[t], id, 80, 0); }, motto(c, w, h) { sheet(c, w, h, NOTE[80], '14-2', 80, w - 120, h / 2, h * .47, 0, 2.5); edge(c, w, h, NOTE[80].a, NOTE[80].b); } });
const paper = (cls, ...parts) => `<div class="note ${cls}">${parts.map(([d, t, m, f = '']) => `<div><canvas data-draw="${d}" aria-hidden="true"></canvas><span>${t}</span><b>${m}</b><small>${f}</small></div>`).join('')}</div>`;
const score = (c, up) => { const p = c * 100, e = up ? 10000 - p : p; return 90 * (1e8 - 4 * e * e) + (up ? 1 : -1) * 10 * 1e8; }, pays = (c, right) => Math.floor(10 * U * score(c, right) / 1e10);
const proof = v => v.tx ? `${S.label} ${v.tx.slice(0, 8)}…${v.tx.slice(-4)}` : '';
const twice = known => paper('three', ['slab|60', 'For the advice', '−10'], ['slab|60', 'For taking it', '−40'], ['slab|0', 'The seller lost', known ? '<i class="new">0</i>' : '?']);
const B = {
  i: 0, since: null, pin: null, dep: false, now: () => B.BEATS[B.i],
  BEATS: [
    { part: 0, g: 'live', say: 'Before and after the talk' },
    { part: 1, at: '0:00', g: 'sorry', say: '“You’re absolutely right. I’m sorry.”', html: () => paper('say', ['slab|0', '', '“You’re absolutely right. I’m sorry.”'], ['slab|0', 'Paid back to you', '0.00']) },
    { part: 2, at: '0:25', g: 'twice', say: 'You just paid twice. How much did the seller lose?', html: () => twice(false) },
    { part: 2, at: '0:46', g: 'twice', say: 'The seller’s already made money', html: () => twice(true) },
    { part: 3, at: '0:53', g: 'live', say: 'So we built Know. These are our agents' },
    { part: 3, at: '1:02', g: 'sellers', say: 'Top row, the sellers' },
    { part: 3, at: '1:12', g: 'buyers', say: 'Below them, the buyers' },
    { part: 3, at: '1:24', g: 'first', say: 'Who puts money down first? The seller', html: () => { const v = B.pin = S.last; return v ? paper('dk', [`deal|${v.r}-${v.id}|80|1`, `${safe(name(v.who))} put down`, usd(v.collateral), proof(v)], ['slab|navy', 'A buyer, later', usd(v.price)]) : ''; } },
    { part: 4, at: '1:32', g: 'odds', say: '“I’m almost certain” earns more. And costs more', html: () => `<div class="odds">${[60, 80].map(c => `<div><b>${c}%<small>sure</small></b><span class="l"><i style="width:${-pays(c, false) / 15.04e6 * 330}px"></i>${signed(pays(c, false))}</span><span class="r"><i style="width:${pays(c, true) / 15.04e6 * 330}px"></i>${signed(pays(c, true))}</span></div>`).join('')}</div>` },
    { part: 4, at: '2:05', g: 'honest', say: 'That’s how we make honesty pay', html: () => paper('one', ['motto', '', 'Honesty pays.']) },
    { part: 5, at: '2:15', g: 'nums', say: 'While we’ve been talking: [N] purchases, [K] compensations', html: () => `<div class="nums"><div><b id="n1"></b><span>purchases</span></div><div><b id="n2"></b><span>times a seller paid a buyer</span></div></div>` },
    { part: 5, at: '2:34', g: 'guest', say: 'Next, we’ll invite an outside agent', html: () => '<div class="guest"><b>Your agent here</b></div>' },
    { part: 6, at: '2:43', g: 'got', say: 'Here’s what this agent got', html: () => B.ending() },
  ],
  ending() {
    const v = B.pin; if (v && !B.dep) return paper('torn', [`deal|${v.r}-${v.id}|80`, `Back to ${safe(name(v.who))}`, usd(v.price), proof(v)], ['slab|80', 'And on top', '+' + usd(v.extra), `from ${safe(name(v.seller))}`]);
    const e = S.last; return e ? paper('one dk', [`deal|${e.r}-${e.id}|80|1`, `${safe(name(e.who))} set aside, just in case`, usd(e.collateral), proof(e)]) : '';
  },
  count() { const s = B.since ?? now(); put($('n1'), S.trades.filter(t => t >= s).length); put($('n2'), S.paid.filter(t => t >= s).length); },
  draw(part) {
    const b = B.now(), n = $('show'); $('stage').className = `${S.sim ? 'sim ' : ''}on-${b.g}`; document.body.classList.toggle('sheet', !!b.html);
    n.innerHTML = `<div class="obj">${(V.beats?.[b.g] ?? b.html ?? V.idle)(b)}</div>`; if (b.g === 'nums') B.count(); V.beat?.(b);
    if (part) n.querySelectorAll('.new').forEach(x => fade(x)); else fade(n); paint(); V.frame?.();
  },
  go(i) {
    i = Math.max(0, Math.min(B.BEATS.length - 1, i)); if (i === B.i) return; const part = B.BEATS[i].g === B.now().g && i === B.i + 1; if (i === 1 || (i && !B.since)) B.since = now();
    B.i = i; if (B.now().g === 'got') { B.pin = S.got; B.dep = false; } B.draw(part);
  },
};
const qr = on => { $('big').hidden = !on; };
addEventListener('click', e => { if (e.target.closest('#big')) qr(false); else if (e.target.closest('#qr')) qr(true); });
addEventListener('keydown', e => {
  if (e.ctrlKey || e.metaKey || e.altKey) return; const k = e.code;
  if (k === 'ArrowRight' || k === 'PageDown') B.go(B.i + 1); else if (k === 'ArrowLeft' || k === 'PageUp') B.go(B.i - 1);
  else if (/^(Digit|Numpad)[0-6]$/.test(k)) B.go(B.BEATS.findIndex(b => b.part === +k.at(-1)));
  else if (k === 'KeyD' && B.now().g === 'got') { B.dep = !B.dep; B.draw(); } else if (k === 'KeyQ') qr($('big').hidden); else if (k === 'Escape') qr(false);
  else if (k === 'KeyF') { if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen().catch(() => { }); } else return;
  e.preventDefault();
});
const fit = () => { const k = Math.min(innerWidth / 1920, innerHeight / 1080); $('stage').style.transform = `scale(${k}) translate(-50%,-50%)`; };
let idle; const wake = () => { document.body.classList.remove('idle'); clearTimeout(idle); idle = setTimeout(() => document.body.classList.add('idle'), 2500); };
addEventListener('resize', fit); addEventListener('mousemove', wake); wake(); fit();

/* ---------- start ---------- */
function begin(hello) {
  for (const k of ['agents', 'rounds', 'entries']) S[k].clear(); Object.assign(S, { price: [], trades: [], deals: [], paid: [], held: 0, comp: 0, last: null, got: null, sim: hello.sim, label: hello.label, shift: hello.now ? hello.now - Date.now() : 0 });
  hello.agents.forEach(a => S.agents.set(a.address, { ...a, net: 0, log: [] })); ready = false; V.windows(); hello.events.forEach(hear); ready = true; V.windows(); put($('label'), hello.sim ? 'Simulation' : `Live, ${hello.label}`); put($('who'), hello.agents.some(a => a.app === 'script') ? 'Our test wallets, traded by a script' : ''); B.draw();
}
const status = () => { put($('held'), (S.held / U).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })); put($('count'), S.trades.length.toLocaleString('en-US')); V.tick?.(); };
Promise.all(['500 40px Besley', '500 14px "Schibsted Grotesk"'].map(f => document.fonts.load(f, '0189%').catch(() => { }))).then(() => {
  if (location.protocol === 'file:') simulate(begin, hear);
  else {
    const src = new EventSource('events'); let on = false;
    src.onmessage = m => { const v = JSON.parse(m.data); if (v.type === 'Hello') { on = true; begin(v); } else if (on) hear(v); };
    src.onerror = () => { put($('label'), 'Reconnecting'); }; src.addEventListener('open', () => { if (on) put($('label'), `Live, ${S.label}`); });
  }
  setInterval(status, 200); if (V.frame) { let l = 0; const f = t => { if (t - l > 30) { l = t; V.frame(); } requestAnimationFrame(f); }; requestAnimationFrame(f); }
});
