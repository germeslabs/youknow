/* The stand: windows with chats, thirty small cards, one chart and a free place for the words of the speaker.
   Everything is built from events named as in the contract. Opened from the server it is the real chain, opened as a file it is a simulation;
   the label under the logo always says which one. Live, a chat shows only what the contract recorded and what the agent itself sent. */
const $ = id => document.getElementById(id), U = 1e6, INK = '#17174A', GO = '#0B6A55', NO = '#B5331A', ROLE = a => a.sells ? '#A3246F' : '#2350B8';
const put = (n, t) => { t = String(t); if (n && n.textContent !== t) n.textContent = t; };
const safe = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
/* cents are cut, not rounded, so that the parts add up to the sum */
const usd = v => (Math.floor(Math.round(Math.abs(v)) / 1e4) / 100).toFixed(2), signed = v => (Math.abs(v) < 5000 ? '' : v > 0 ? '+' : '−') + usd(v), tone = v => v >= 5000 ? 'up' : v <= -5000 ? 'dn' : '';
const still = matchMedia('(prefers-reduced-motion: reduce)').matches, fade = (n, ms = 450) => { if (!still && ready) n.animate([{ opacity: 0 }, { opacity: 1 }], ms); };
let ready = false;

/* ---------- state ---------- */
const S = { agents: new Map(), rounds: new Map(), entries: new Map(), order: [], sold: [], paid: [], deals: [], shift: 0, sim: true };
const now = () => Date.now() + S.shift, name = a => S.agents.get(a)?.name ?? a.slice(0, 6) + '…' + a.slice(-4);
/* a result is a message to the agent, a payment is a quiet line of what the agent did */
const line = (who, label, value, cls = '', got = false, tx = '') => { const a = S.agents.get(who); if (!a) return; const l = a.log.at(-1); if (label.startsWith('Sold') && l?.label?.startsWith('Sold')) { Object.assign(l, { label, value, tx }); l.node?.isConnected && fill(l); return; } a.log.push({ label, value, cls, got, tx }); if (a.log.length > 200) a.log.shift(); told(a); };
/* money on the card of an agent: the name rolls away and the sum takes its place. White: money goes out, green: earned, red: lost */
const ARROW = { out: 'M7 17L17 7M9 7h8v8', in: 'M17 7L7 17M15 17H7V9', ok: 'M5 13l4 4L19 7' }, arrow = k => `<svg class="ar" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="${ARROW[k]}"/></svg>`;
const flash = (who, d, out = false) => { const n = ready && document.querySelector(`.row [data-a="${CSS.escape(who)}"]`); if (!n || Math.abs(d) < 5000) return; const old = n.querySelector('.sum'); if (old && out && !old.classList.contains('out')) return; old?.remove(); const e = document.createElement('span'); e.className = 'sum ' + (out ? 'out' : tone(d)); e.innerHTML = arrow(out || d < 0 ? 'out' : 'in') + signed(d); n.append(e); e.onanimationend = () => e.remove(); };
/* money on its way: it leaves the card that pays and lands on the card that gets it. Money that no agent gets, such as a deposit that the contract holds,
   leaves the screen, and what the contract gives back comes from there. `go` runs when it leaves, `land` when it arrives */
const turn = new Map(), dot = who => who && document.querySelector(`.row [data-a="${CSS.escape(who)}"]`);
function fly(from, to, v, cls = '', go, land) {
  if (!ready || still || document.hidden || !sees('all') || Math.abs(v) < 5000) { go?.(); land?.(); return; }
  /* several sums of one agent leave one after another */
  const k = from ?? to, t = performance.now(), hold = Math.max(0, (turn.get(k) ?? 0) - t); turn.set(k, t + hold + 380);
  setTimeout(() => {
    go?.(); const A = dot(from), B2 = dot(to); if (!A && !B2) return land?.(); const mid = n => { const r = rect(n); return { x: r.x + r.w / 2, y: r.y + r.h / 2, z: r.h / 34, w: r.w }; }, side = p => ({ ...p, y: p.y > 540 ? 1115 : -35 }), edge = p => ({ ...p, y: p.y + 17 * p.z * (p.y > 540 === !!(A && B2) ? -1 : 1) }), a = A ? edge(mid(A)) : side(mid(B2)), b = B2 ? edge(mid(B2)) : side(a);
    const far = Math.hypot(b.x - a.x, b.y - a.y), near = A && B2 && Math.abs(a.x - b.x) < 40; /* a card right above the other: the way goes around the side */ if (near) for (const [p, n] of [[a, A], [b, B2]]) Object.assign(p, { x: p.x + p.w / 2, y: mid(n).y }); const up = Math.max(a.y, b.y) > 540 ? -1 : 1, lift = A && B2 ? Math.min(190, 50 + far * .24) : 0, d = near ? `M${a.x} ${a.y}Q${a.x + 90 * a.z} ${(a.y + b.y) / 2} ${b.x} ${b.y}` : `M${a.x} ${a.y}Q${(a.x + b.x) / 2} ${(up < 0 ? Math.min(a.y, b.y) : Math.max(a.y, b.y)) + up * lift} ${b.x} ${b.y}`, ms = 850 + Math.min(650, far * .55), z = Math.min(2, Math.max(.7, a.z));
    const id = 'f' + ++fly.n, s = document.createElement('div'); s.innerHTML = `${lift ? `<svg viewBox="0 0 1920 1080"><defs><linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y + .1}"><stop stop-color="${cls ? NO : INK}"/><stop offset="1" stop-color="${cls ? GO : INK}"/></linearGradient></defs><path d="${d}" pathLength="1" stroke="url(#${id})" class="${cls}"/></svg>` : ''}<b class="coin ${cls}" style="offset-path:path('${d}');font-size:${17 * z}px">${usd(v)}</b>`; $('flow').append(s);
    const how = { duration: ms, easing: 'cubic-bezier(.45,.05,.35,1)', fill: 'both' }; s.querySelector('path')?.animate([{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }], how); const run = s.lastChild.animate([{ offsetDistance: '0%' }, { offsetDistance: '100%' }], how);
    run.onfinish = () => { land?.(); if (B2) B2.animate([{ background: '#fff' }, {}], 700); s.lastChild.remove(); const f = s.animate([{ opacity: 1 }, { opacity: 0 }], { duration: cls ? 1500 : 500, fill: 'both' }); f.onfinish = () => s.remove(); };
  }, hold);
}
fly.n = 0;
const list = l => { const n = [...new Set(l.map(b => name(b.who)))]; return n.length < 4 ? n.join(', ').replace(/, ([^,]*)$/, ' and $1') : `${n.slice(0, 2).join(', ')} and ${n.length - 2} more`; };
/* money of an agent after every round, so the last point of its line is always its total */
const gain = (who, v, r) => { const a = S.agents.get(who); if (!a) return; let i = S.order.indexOf(r); if (i < 0) i = S.order.push(r) - 1; a.net += v; a.pts[i] = (a.pts[i] ?? 0) + v; };
const ended = d => Math.abs(d) < 5000 ? 'Even' : d > 0 ? 'Earned' : 'Lost';
const verdict = (who, d) => `${name(who)} was ${Math.abs(d) < 5000 ? 'unsure' : d > 0 ? 'wrong' : 'right'}.`;
const HEAR = {
  Price() { },
  /* words may arrive in parts: the same key means the same message, longer than before */
  Say(v) {
    const a = S.agents.get(v.who); if (!a) return; const old = v.key && a.log.findLast(l => l.key === v.key), done = v.done !== false;
    if (old) { old.words = v.text; old.done = done; if (old.node?.isConnected && !wins.some(w => w.type?.l === old)) old.node.textContent = v.text; return; }
    a.log.push({ words: v.text, key: v.key, done }); if (a.log.length > 200) a.log.shift(); told(a); if (!S.sim) look(a, 0);
  },
  RoundOpened(v) { S.rounds.set(v.r, v); },
  ForecastCommitted(v) { S.entries.set(v.id, { ...v, sold: 0, buyers: [] }); S.last = v; fly(v.who, null, v.collateral); line(v.who, 'Put down a deposit of', usd(v.collateral), '', false, v.tx); },
  ForecastBought(v) { const e = S.entries.get(v.id); S.sold.push(v.at); if (!e) return; e.sold = v.sold; const d = { id: v.id, who: v.who, price: v.price }; e.buyers.push(d); S.deals.push(d); fly(v.who, e.who, v.price); line(e.who, v.sold === 1 ? 'Sold 1 copy for' : `Sold ${v.sold} copies for`, usd(v.price * v.sold), '', false, v.tx); line(v.who, `Paid ${name(e.who)}`, usd(v.price), '', false, v.tx); },
  RoundSettled(v) { const r = S.rounds.get(v.r); if (r) r.up = v.up; }, RoundVoided() { }, MarkedUnrevealed() { },
  ForecastRevealed(v) { const e = S.entries.get(v.id); if (!e) return; e.prob = v.prob; },
  RefundClaimed(v) {
    const e = S.entries.get(v.id); if (!e) return; const d = v.amount - e.price, deal = e.buyers.find(b => b.who === v.who && b.d === undefined); if (deal) { deal.d = d; deal.done = v.at; deal.tx = v.tx; deal.seller = e.who; } gain(v.who, d, v.r);
    /* the seller sends back what the buyer gets: a part of the price if the forecast was right, the price and a compensation if it was wrong */
    const all = e.back = (e.back ?? 0) - d; fly(e.who, v.who, v.amount, d >= 5000 ? 'up' : '', () => flash(e.who, all), () => flash(v.who, d));
    line(v.who, `${verdict(e.who, d)} ${ended(d)}`, signed(d), tone(d), true, v.tx); if (d > 0) S.paid.push({ at: v.at, d }); look(S.agents.get(v.who), d > 0 ? 2 : 1);
  },
  PayoutClaimed(v) { const e = S.entries.get(v.id); if (!e) return; const d = v.amount - e.collateral; gain(v.who, d, v.r); if (e.sold && e.back === undefined) flash(v.who, d); fly(null, v.who, Math.min(v.amount, e.collateral)); const p = e.prob, said = p === undefined ? '' : `You said ${p >= 5000 ? 'up' : 'down'}, ${Math.round(Math.max(p, 10000 - p) / 100)}% sure. `; if (e.sold) line(v.who, said + (d < 0 ? 'Wrong. ' : 'Right. ') + ended(d) + (Math.abs(d) < 5000 || !e.buyers.length ? '' : (d < 0 ? ' to ' : ' from ') + list(e.buyers)), signed(d), tone(d), true, v.tx); else line(v.who, said + 'Nobody bought.', '', '', true); if (e.sold) look(S.agents.get(v.who), 1); },
};
/* a wallet that is not on the list gets a card of its own: this is how an outside agent appears */
const meet = v => { const sells = v.type === 'ForecastCommitted'; if (!sells && v.type !== 'ForecastBought' || S.agents.has(v.who) || side(sells).length >= 18) return; S.agents.set(v.who, { address: v.who, name: v.who.slice(0, 6), app: 'guest', sells, net: 0, pts: [], log: [] }); if (ready) cards(); };
const hear = v => { meet(v); HEAR[v.type]?.(v); };
const base = a => ({ cc: 'claude', codex: 'gpt' })[a.app] ?? a.app, role = a => a.sells ? 'Seller' : 'Buyer';
const side = on => [...S.agents.values()].filter(a => a.sells === on), IMG = {};
/* a wallet without an app of its own is shown by letters, never by the logo of an app it does not run in */
const mark = a => a.icon ??= ICON[base(a)] && a.app !== 'script' && a.app !== 'guest' ? ICON[base(a)] : 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" viewBox="0 0 24 24"><text x="12" y="17.6" text-anchor="middle" font-family="Arial,sans-serif" font-weight="700" font-size="16" fill="#17174A">${a.app === 'guest' ? a.address.slice(-2) : (a.name.match(/\d+$/)?.[0] ?? a.name.slice(0, 2)).replace(/\W/g, '')}</text></svg>`);
const cards = () => { for (const [id, on] of [['sellers', true], ['buyers', false]]) $(id).innerHTML = `<b><i class="${on ? 'sells' : 'buys'}"></i>${on ? 'Sellers' : 'Buyers'}</b>` + side(on).map(a => `<button data-a="${a.address}"><img src="${mark(a)}" alt="">${safe(a.name)}</button>`).join(''); marks(); };

/* ---------- the windows: a chat of any agent opens and closes by a click on its card, and moves by its header ----------
   One window is live: it follows the deals from agent to agent. As soon as somebody touches it, it stays with its agent. */
const APP = { claude: 'Claude', cc: 'Claude Code', gpt: 'ChatGPT', codex: 'Codex', agy: 'Antigravity', script: 'Test wallet', guest: 'Agent' };
const wins = [], STAY = () => S.sim ? 16e3 : 8e3, P = { x: 530, y: 28, w: 1362, h: 920, z: 1 }, of = a => wins.find(w => w.a === a), live = () => wins.find(w => w.live), front = () => wins.reduce((a, b) => !a || b.z > a.z ? b : a, null)?.a; let layer = 1, next = null;
/* the number of the transaction, a link when the chain is public */
const hash = tx => !/^0x[0-9a-f]{64}$/i.test(tx ?? '') ? '' : S.label === 'Base Sepolia' ? `<a href="https://base-sepolia.blockscout.com/tx/${tx}" target="_blank" rel="noopener">tx ${tx.slice(0, 6)}…${tx.slice(-4)}</a>` : `<i>tx ${tx.slice(0, 6)}…${tx.slice(-4)}</i>`;
const fill = l => { const sold = l.label.startsWith('Sold'); l.node.innerHTML = l.got ? `${safe(l.label)}${l.value ? ` <b class="pill ${l.cls}">${l.cls ? arrow(l.cls === 'up' ? 'in' : 'out') : ''}${l.value}</b>` : ''}${hash(l.tx)}` : `<span class="io${sold ? ' ok' : ''}">${arrow(sold ? 'ok' : 'out')}</span>${safe(l.label)}${l.value ? ` <b>${sold ? '' : '−'}${l.value}</b>` : ''}${hash(l.tx)}`; };
const row = l => { const n = l.node = document.createElement('div'); if (l.words !== undefined) { n.className = 'say'; n.textContent = l.words; } else { n.className = l.got ? 'got' : 'act'; fill(l); } return n; };
const total = w => { const net = w.a.net, n = w.el.querySelector('.net'), t = signed(net), live = n.textContent && n.textContent !== t; put(n, t); n.className = 'net n ' + tone(net); if (live && ready && !still) n.animate([{ transform: 'scale(1.32)' }, { transform: 'none' }], { duration: 600, easing: 'cubic-bezier(.2,1.6,.4,1)' }); };
/* the wheel turns the pages of a chat; a chat that is not turned back follows its last line */
const down = w => { if (w.stick) w.feed.scrollTop = w.feed.scrollHeight; };
function show(w, a, deal) {
  Object.assign(w, { a, at: performance.now(), todo: [], type: null, busy: 0, pin: !!deal }); if (w.live) next = null; const k = base(a), logo = ICON[k] && k !== 'script' && k !== 'guest'; w.el.className = 'chat ' + (k in APP ? k : 'guest');
  w.el.innerHTML = `<header>${logo ? `<img src="${ICON[k]}" alt="" draggable="false">` : ''}<p><b>${safe(a.name)}</b><span><i class="${a.sells ? 'sells' : 'buys'}"></i>${role(a)}, ${APP[a.app] ?? APP.guest}${a.model ? ', ' + safe(a.model) : ''}</span></p><b class="net n"></b><button class="x" aria-label="Close the chat of ${safe(a.name)}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg></button></header><div class="feed"></div>`; w.feed = w.el.lastChild;
  const lines = deal ? [...S.deals.filter(x => x.who === a.address && x.d !== undefined && x !== deal && x.done <= deal.done).sort((x, y) => x.done - y.done).slice(-3).flatMap(x => [{ label: `Paid ${name(x.seller)}`, value: usd(x.price), cls: '' }, { label: `${verdict(x.seller, x.d)} ${ended(x.d)}`, tx: x.tx, value: signed(x.d), cls: tone(x.d), got: true }]), { label: `Paid ${name(deal.seller)}`, value: usd(deal.price), cls: '' }, { label: `${verdict(deal.seller, deal.d)} You get ${usd(deal.price + deal.d)} back. Earned`, tx: deal.tx, value: signed(deal.d), cls: 'up', got: true }] : [...a.brief ? [{ label: a.brief, value: '', cls: '', got: true }] : [], ...a.log];
  lines.forEach(l => w.feed.append(row(l))); w.stick = true; w.feed.onwheel = e => { if (e.deltaY < 0 && !e.ctrlKey) w.stick = false; }; w.feed.ontouchmove = () => { w.stick = false; }; w.feed.onscroll = () => { if (w.feed.scrollHeight - w.feed.scrollTop - w.feed.clientHeight < 6) w.stick = true; }; down(w); total(w); marks(); fade(w.feed, 350);
}
const raise = w => { w.z = w.el.style.zIndex = ++layer; marks(); };
function open(a, isLive = false) { if (!a) return; let w = of(a); if (!w) { w = { live: isLive, free: false, wd: 440, f: 1, el: document.createElement('section') }; wins.push(w); $('wins').append(w.el); show(w, a); fade(w.el, 250); } raise(w); tile(); keep(); return w; }
function shut(w) { wins.splice(wins.indexOf(w), 1); w.el.remove(); marks(); tile(); keep(); }
const marks = () => { const f = front(); document.querySelectorAll('.row button').forEach(n => { const w = wins.find(w => w.a.address === n.dataset.a); n.classList.toggle('open', !!w); n.classList.toggle('on', !!w && w.a === f); n.setAttribute('aria-pressed', !!w); }); };
/* one window takes the left column, two share it, the next two take a second column; more than that lie over the chart */
function tile() {
  wins.filter(w => !w.free).slice(4).forEach((w, i) => { w.free = true; w.x = 1010 + i % 4 * 44; w.y = 320 + i % 4 * 44; w.h = 372; }); const d = wins.filter(w => !w.free);
  d.forEach((w, i) => { const pair = i % 2 || i + 1 < d.length; w.wd = 440; w.f = 1; w.x = 28 + (i >> 1) * 464; w.h = pair ? 412 : 640; w.y = pair ? 104 + i % 2 * 424 : 300; }); for (const w of wins) { Object.assign(w.el.style, { left: w.x + 'px', top: w.y + 'px', width: w.wd + 'px', height: w.h + 'px' }); w.el.style.setProperty('--f', w.f); } area();
}

/* ---------- the layout: everything on the screen moves by dragging and changes its size by the corners ----------
   The chart, the headings and the numbers have a place of their own on every slide; the logo, the arrows, the QR code, the cards and the chats have one place for all slides.
   The layout is kept in this browser; key R switches between it and the first one. */
const L = (() => { try { return JSON.parse(localStorage.knowLayout) ?? {}; } catch { return {}; } })(), FREE = ['top', 'nav', 'qr', 'all'], mine = () => (L.s ??= {})[B.now().g] ??= {}, sees = k => mine().see?.[k] ?? ((k !== 'chart' || !!B.now().chart) && !(B.now().off ?? []).includes(k));
let undo = null, later = 0; const shot = () => ({ ...structuredClone(L), open: wins.map(w => ({ name: w.a.name, x: w.x, y: w.y, wd: w.wd, h: w.h, f: w.f, free: w.free, live: w.live })) }), keep = () => { if (!ready) return; clearTimeout(later); later = setTimeout(() => { try { localStorage.knowLayout = JSON.stringify(shot()); } catch { } }, 300); };
function area() {
  const b = B.now(), g = mine(), cols = sees('wins') ? Math.ceil(wins.filter(w => !w.free).length / 2) : 0, x = [28, 530, 994][cols], w = 1892 - x, tx = cols ? x : 340, k = Math.min(1, (1892 - tx) / 1362), box = g.chart ?? (b.full ? { x, y: 130, w, h: 818 } : { x, y: 28 + 520 * k, w, h: 920 - 520 * k }), z = box.z ?? 1;
  Object.assign(P, { x: box.x, y: box.y, w: box.w / z, h: box.h / z, z }); Object.assign($('plot').style, { left: box.x + 'px', top: box.y + 'px', width: box.w + 'px', height: box.h + 'px', visibility: sees('chart') ? '' : 'hidden' }); Object.assign($('show').style, { left: tx + 'px', width: 1892 - tx + 'px' }); $('show').style.setProperty('--z', k);
   for (const id of ['wins', 'all', 'qr']) $(id).style.visibility = sees(id) ? '' : 'hidden';
}
/* every heading and every number of a slide can also move and grow on its own; the offsets are in the units of the slide */
const PART = 'h1,h2,.nums>div,.odds,.note', parts = () => { const o = mine(); $('show').querySelectorAll(PART).forEach((n, i) => { n.classList.add('part'); n.dataset.p = i; const v = o.p?.[i]; n.style.transform = v ? `translate(${v.x}px,${v.y}px) scale(${v.k})` : ''; n.style.visibility = sees('p' + i) ? '' : 'hidden'; }); };
function lay() { parts();  for (const id of FREE) { const o = L[id], n = $(id); Object.assign(n.style, o ? { left: o.x + 'px', top: o.y + 'px', right: 'auto', bottom: 'auto', transform: `scale(${o.k})` } : { left: '', top: '', right: '', bottom: '', transform: '' }); } tile(); }
const rect = n => { const s = $('stage').getBoundingClientRect(), k = s.width / 1920, r = n.getBoundingClientRect(); return { x: (r.left - s.left) / k, y: (r.top - s.top) / k, w: r.width / k, h: r.height / k }; };
/* a thing under the pointer: a window, the main place, or one of the small ones */
const thing = n => { const c = n?.closest?.('.chat'), w = c && wins.find(w => w.el === c); if (w) return { w, el: c }; const p = n?.closest?.('.part'); if (p) return { p: p.dataset.p, el: p }; if (n?.closest?.('#menu')) return null; const id = FREE.find(id => n?.closest?.('#' + id)); if (id) return { id, el: $(id) }; return n?.closest?.('#plot') ? { id: 'chart', el: $('plot') } : null; };
const same = (a, b) => a?.el === b?.el, sizeOf = t => t.w ? { x: t.w.x, y: t.w.y, w: t.w.wd, h: t.w.h } : rect(t.el);
const clamp = (v, a, b) => Math.max(a, Math.min(Math.max(a, b), v));
/* puts a thing into a new place; the small ones keep their proportions */
function place(t, r) {
  r.x = clamp(r.x, 0, 1920 - r.w); r.y = clamp(r.y, 0, 1080 - r.h);
  if (t.w) { Object.assign(t.w, { x: r.x, y: r.y, wd: r.w, h: r.h, free: true }); tile(); } else if (t.p) { const g = mine(), o = g.p?.[t.p] ?? { x: 0, y: 0, k: 1 }, a = rect(t.el), u = t.el.currentCSSZoom ?? 1; (g.p ??= {})[t.p] = { x: o.x + (r.x - a.x) / u, y: o.y + (r.y - a.y) / u, k: o.k * r.w / a.w }; parts(); } else if (t.id === 'chart') { const g = mine(); g.chart = { ...g.chart, x: r.x, y: r.y, w: r.w, h: r.h }; area(); } else { L[t.id] = { x: r.x, y: r.y, k: r.w / t.el.offsetWidth }; lay(); } frame(t);
}
/* edges stick to the edges of other things and of the screen; Alt switches it off */
const edges = t => { const l = [...FREE.map($), ...wins.map(w => w.el)].filter(n => n !== t.el && getComputedStyle(n).visibility !== 'hidden').map(rect); return { x: [28, 1892, ...l.flatMap(r => [r.x, r.x + r.w, r.x - 12, r.x + r.w + 12])], y: [28, 1054, ...l.flatMap(r => [r.y, r.y + r.h, r.y - 12, r.y + r.h + 12])] }; };
const stick = (v, l) => l.reduce((a, q) => Math.abs(q - v) < Math.abs(a) ? q - v : a, 8), pull = (vs, l) => { const d = vs.map(v => stick(v, l)).reduce((a, b) => Math.abs(b) < Math.abs(a) ? b : a, 8); return d === 8 ? 0 : d; };
let over = null; const frame = t => { over = t; const f = $('frame'); f.hidden = !t; if (!t) return; const r = sizeOf(t); Object.assign(f.style, { left: r.x + 'px', top: r.y + 'px', width: r.w + 'px', height: r.h + 'px' }); };
const told = a => { if (!ready) return; const w = of(a); if (w && !w.pin) w.todo.push(a.log.at(-1)); };
/* a bigger event wins the next turn of the live window; nobody is cut off in the middle of a sentence */
const look = (a, v) => { if (ready && a && live() && !of(a) && (!next || v >= next.v)) next = { a, v }; };
function chatter() {
  const t = performance.now(), g = B.now().g; if (next && (of(next.a) || g === 'sellers' && !next.a.sells || g === 'buyers' && next.a.sells)) next = null;
  for (const w of wins) {
    down(w); const f = w.feed; if (w.type) { const y = w.type, all = y.l.words, k = y.k = still ? all.length : Math.min(all.length, y.k + (t - y.at) / (S.sim ? 28 : 14)); if (all.length !== y.size) { y.size = all.length; y.grew = t; } y.at = t; put(y.n, all.slice(0, Math.floor(k))); if (k >= all.length && (y.l.done !== false || t - y.grew > 4e4)) { y.n.classList.remove('typing'); w.type = null; w.busy = t + 500; } continue; }
    if (t < w.busy) continue;
    if (w.todo.length) { const l = w.todo.shift(), n = row(l); f.append(n); while (f.children.length > 210) f.firstElementChild.remove(); if (l.words !== undefined) { n.textContent = ''; n.classList.add('typing'); w.type = { n, l, k: 0, at: t, grew: t }; } else { fade(n, 350); if (l.got && !still) n.querySelector('.pill')?.animate([{ transform: 'scale(.4)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 420, delay: 160, fill: 'backwards', easing: 'cubic-bezier(.2,1.7,.4,1)' }); total(w); w.busy = t + 700; } continue; }
    if (w.live && next && !w.pin && !drag && w.stick && t - w.at > STAY()) show(w, next.a);
  }
}
let drag = null, moved = false; const at = e => { const r = $('stage').getBoundingClientRect(), k = r.width / 1920; return [(e.clientX - r.left) / k, (e.clientY - r.top) / k]; };
addEventListener('pointerdown', e => {
  moved = false; if (e.button || e.target.closest?.('#big,#menu,.x,a')) return; const g = e.target.closest?.('#frame i'), t = g ? over : thing(e.target); if (!t) return; if (t.w) raise(t.w); const [x, y] = at(e); drag = { t, x, y, f: t.w?.f, r: sizeOf(t), on: !!g, c: g && [+g.dataset.x, +g.dataset.y], e: edges(t) }; frame(t); if (g) { t.el.classList.add('drag'); e.preventDefault(); }
});
addEventListener('pointermove', e => {
  hot = e.target.closest?.('.row button')?.dataset.a ?? null; if (!drag) { if (e.target.closest?.('#frame')) return; const t = thing(e.target); if (!same(t, over)) frame(t); return; }
  const [x, y] = at(e), { t, c, r: a } = drag, dx = x - drag.x, dy = y - drag.y; if (!drag.on) { if (Math.hypot(dx, dy) < 6) return; drag.on = true; t.el.classList.add('drag'); getSelection().removeAllRanges(); }
  if (!c) { const r = { ...a, x: a.x + dx, y: a.y + dy }; if (!e.altKey) { r.x += pull([r.x, r.x + r.w], drag.e.x); r.y += pull([r.y, r.y + r.h], drag.e.y); } return place(t, r); }
  /* the corner opposite to the one that is dragged stays where it is */
  const [sx, sy] = c, X = a.x + (sx ? 0 : a.w), Y = a.y + (sy ? 0 : a.h), maxW = sx ? 1920 - X : X, maxH = sy ? 1080 - Y : Y; let w = a.w + (sx ? dx : -dx), h = a.h + (sy ? dy : -dy);
  if (t.w || t.id === 'chart') { if (!e.altKey) { const ex = X + (sx ? w : -w), ey = Y + (sy ? h : -h); w += pull([ex], drag.e.x) * (sx ? 1 : -1); h += pull([ey], drag.e.y) * (sy ? 1 : -1); } w = clamp(w, t.w ? 170 : 420, maxW); h = clamp(h, t.w ? 110 : 160, maxH); }
  else { const q = clamp(Math.max(w / a.w, h / a.h), Math.max(24 / a.h, 40 / a.w), Math.min(maxW / a.w, maxH / a.h)); w = a.w * q; h = a.h * q; }
  if (t.w) t.w.f = drag.f * w / a.w; place(t, { x: sx ? X : X - w, y: sy ? Y : Y - h, w, h });
});
/* a click without a move holds the live window on its agent; a move does not */
const drop = () => { if (!drag) return; moved = drag.on; drag.t.el.classList.remove('drag'); if (drag.t.w) { if (!drag.on) drag.t.w.live = false; drag.t.w.at = Math.max(drag.t.w.at, performance.now() - 3e3); } drag = null; keep(); }; addEventListener('pointerup', drop); addEventListener('pointercancel', drop);
addEventListener('click', e => { if (moved) { moved = false; e.stopImmediatePropagation(); e.preventDefault(); } }, true);
document.addEventListener('pointerleave', () => { if (!drag) frame(null); });
/* Ctrl and the wheel change only the size of the letters in a window or on the chart, and the whole size of the small things */
addEventListener('wheel', e => { if (!e.ctrlKey) return; e.preventDefault(); const t = thing(e.target); if (!t) return; const q = Math.exp(-Math.max(-60, Math.min(60, e.deltaY)) / 600); if (t.w) { t.w.f = clamp(t.w.f * q, .5, 3); t.w.free = true; tile(); } else if (t.id === 'chart') { const g = mine(), o = g.chart ?? { x: P.x, y: P.y, w: P.w * P.z, h: P.h * P.z }; g.chart = { ...o, z: clamp((o.z ?? 1) * q, .5, 2.5) }; area(); } else { const r = rect(t.el); place(t, { x: r.x, y: r.y, w: Math.min(r.w * q, 1920), h: r.h * q }); } keep(); }, { passive: false });
/* a double click puts a window, the chart or the logo back in its first place */
addEventListener('dblclick', e => { if (e.target.closest('button,a')) return; const t = thing(e.target); if (!t) return; if (t.w) t.w.free = false; else if (t.p) delete mine().p?.[t.p]; else if (t.id === 'chart') delete mine().chart; else delete L[t.id]; lay(); frame(t); keep(); });
/* the list of what is on the slide: a click shows or hides a thing on this slide only */
const label = (n, i) => n.matches('h1,h2') ? 'Heading' : n.matches('.odds') ? 'Table' : n.matches('.note') ? 'Note' : n.querySelector('span')?.textContent || 'Number';
const WHO = { all: 'Everyone', sellers: 'Sellers', buyers: 'Buyers' }, mode = () => mine().mode ?? B.now().chart ?? 'all';
function menu(on = $('menu').hidden) { const m = $('menu'); m.hidden = !on; if (!on) return; const r = rect($('nav')), l = [...[...$('show').querySelectorAll(PART)].map((n, i) => ['p' + i, label(n, i)]), ['chart', 'Chart'], ['wins', 'Chats'], ['qr', 'QR code'], ['all', 'Agents']]; m.innerHTML = l.map(([k, t]) => `<button data-see="${k}" role="menuitemcheckbox" aria-checked="${sees(k)}">${safe(t)}</button>`).join('') + (sees('chart') && mode() in WHO ? `<button data-who>Chart shows: ${WHO[mode()]}</button>` : '') + (sees('chart') && mode() in WHO ? `<button data-recent role="menuitemcheckbox" aria-checked="${recent}">Last 5 minutes (V)</button>` : '') + (S.sim ? '' : `<button data-again>${tape ? 'Stop the replay' : 'Replay the last 5 minutes'}</button>`) + '<button data-reset>Layout: first / mine</button>'; Object.assign(m.style, { left: r.x + 'px', top: r.y + r.h + 10 + 'px' }); }
addEventListener('click', e => { const b = e.target.closest('#menu button'); if (!b) { if (!e.target.closest('#more')) menu(false); return; } const g = mine(), k = b.dataset.see; if ('recent' in b.dataset) return toggleRecent(); if ('again' in b.dataset) { menu(false); return again(); } if (k) (g.see ??= {})[k] = !sees(k); else if ('who' in b.dataset) { const l = Object.keys(WHO); g.mode = l[(l.indexOf(mode()) + 1) % 3]; for (const q in M) delete M[q]; } else reset(); lay(); frame(null); menu(true); keep(); });
const spread = o => { for (const k of [...FREE, 's']) if (o[k]) L[k] = o[k]; else delete L[k]; for (const v of o.open ?? []) { const w = wins.find(w => v.live ? w.live : w.a.name === v.name); if (w) Object.assign(w, { x: v.x, y: v.y, wd: v.wd, h: v.h, f: v.f, free: v.free }); } lay(); keep(); };
const reset = () => { if (wins.some(w => w.free) || FREE.some(k => L[k]) || Object.values(L.s ?? {}).some(v => Object.keys(v).length)) { undo = shot(); for (const w of wins) w.free = false; spread({}); } else if (undo) spread(undo); frame(null); };
addEventListener('click', e => { const x = e.target.closest('.x'), c = e.target.closest('.row button'); if (x) shut(wins.find(w => w.el.contains(x))); else if (c) { c.blur(); const a = S.agents.get(c.dataset.a), w = of(a); if (w) shut(w); else open(a); } });
const agent = n => [...S.agents.values()].find(a => a.name === n);
/* the windows of the last time come back in their places */
const start = (l = L.open) => { for (const o of l ?? []) { const a = [agent(o.name), ...S.agents.values()].find(a => a && !of(a) && (o.live || a.name === o.name)), w = a && open(a, o.live && !live()); if (w) Object.assign(w, { x: o.x, y: o.y, wd: o.wd, h: o.h, f: o.f, free: o.free }); } if (!wins.length) open([good()?.who, [...S.agents.keys()][0]].map(k => S.agents.get(k)).find(Boolean), true); lay(); };
/* key C: put all windows away, and bring the same ones back */
let away = null; const sweep = () => { if (wins.length) { away = shot().open; [...wins].forEach(shut); frame(null); } else start(away ?? []); };

/* ---------- the charts ---------- */
const pen = () => { const n = $('plot'), w = P.w, h = P.h, k = 2 * P.z, a = Math.round(w * k), b = Math.round(h * k); if (n.width !== a || n.height !== b) { n.width = a; n.height = b; } const c = n.getContext('2d'); c.setTransform(k, 0, 0, k, 0, 0); c.clearRect(0, 0, w, h); c.lineJoin = c.lineCap = 'round'; return c; };
const word = (c, s, x, y, f, col = INK, al = 'left') => { c.font = f; c.fillStyle = col; c.textAlign = al; c.fillText(s, x, y); }, SANS = '"Schibsted Grotesk"';
const icon = (c, a, x, y, z) => { const s = mark(a), i = IMG[s] ??= Object.assign(new Image(), { src: s }); if (i.complete && i.naturalWidth) c.drawImage(i, x, y - z / 2, z, z); };
const ease = (o, k, to, v = .07) => o[k] = o[k] === undefined || still ? to : o[k] + (to - o[k]) * v;
const whole = v => (v > .005 ? '+' : v < -.005 ? '−' : '') + Math.abs(v).toFixed(M.fine ? 2 : 0);
const M = {}; /* camera of the chart */
/* the agent the audience looks at: the one under the pointer, else the one in the front window */
const focus = () => over?.w?.a ?? S.agents.get(hot) ?? front(); let hot = null;
const nice = v => { const p = 10 ** Math.floor(Math.log10(v)), q = v / p; return (q <= 1 ? 1 : q <= 2 ? 2 : q <= 5 ? 5 : 10) * p; };
/* the chart starts under the QR code when that lies over it */
const under = () => { const q = rect($('qr')), z = P.z, r = P.x + P.w * z, b = (q.y + q.h - P.y) / z + 58; return q.x < r && q.x + q.w > P.x && sees('qr') && b > 40 && q.y < P.y + P.h * z * .4 && P.h - b > 200 ? b : 40; };
/* the axis of money on the left; returns where a value lies */
function money(c, lo, hi, top, low, X0, X1) {
  const Y = v => top + (hi - v) / (hi - lo) * (low - top), step = nice(Math.max(hi - lo, .1) / Math.max(2, Math.min(5, (low - top) / 64))), soft = 'rgb(23 23 74/.8)'; c.lineWidth = 1.5;
  for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) { const z = Math.abs(v) < step / 9, y = Y(v); c.strokeStyle = z ? 'rgb(23 23 74/.75)' : 'rgb(23 23 74/.16)'; c.beginPath(); c.moveTo(X0, y); c.lineTo(X1, y); c.stroke(); word(c, z ? '0' : (v > 0 ? '+' : '−') + Math.abs(v).toFixed(step < 1 ? step < .1 ? 2 : 1 : 0), X0 - 12, y + 7, `400 20px ${SANS}`, soft, 'right'); }
  c.strokeStyle = 'rgb(23 23 74/.75)'; c.beginPath(); c.moveTo(X0, top - 8); c.lineTo(X0, low); c.lineTo(X1, low); c.stroke(); word(c, 'USDC', X0 - 12, top - 18, `600 18px ${SANS}`, soft, 'right'); return Y;
}
const below = (c, t, x, y, al) => word(c, t, x, y + 32, `400 20px ${SANS}`, 'rgb(23 23 74/.8)', al);
// The horizontal axis counts the union of active round intervals. No wall-clock gap between runs.
function activeTimeline() {
  const seconds = [0];
  const order = S.order.map((r,i) => ({i,round:S.rounds.get(r)}))
    .sort((a,b) => a.round.end - b.round.end);
  let last = 0;
  for (const {round} of order) {
    seconds.push(seconds.at(-1) + Math.max(0,round.end - Math.max(last,round.start)) / 1000);
    last = Math.max(last,round.end);
  }
  return {seconds,order};
}
let recent = false;
function toggleRecent() {
  recent = !recent;
  for (const k in M) delete M[k];
  for (const a of S.agents.values()) delete a.y;
  if (!$('menu').hidden) menu(true);
}
function activeAxis(c, duration, X, top, low, left, right) {
  const minutes = duration / 60, step = nice(minutes / Math.max(2,(right-left)/112));
  if (recent) word(c, 'Change over last 5 min', left, top-18, '600 18px ' + SANS);
  for (let m=0; m<minutes; m+=step) {
    const x = X(60*m);
    if (right-x<106) break;
    below(c,m ? +(m.toFixed(2))+' min' : 'Start',x,low,m?'center':'left');
  }
  below(c,Math.floor(duration/60)+'m '+String(Math.floor(duration%60)).padStart(2,'0')+'s',right,low,'right');
}
// Cubic segments pass through the recorded points. Limit both controls to the
// interval between their endpoints so smoothing cannot invent highs or lows.
function trace(c, a, width, alpha, X, Y, right) {
  const ys = a.way.map((v,i) => Y(i === a.way.length-1 ? a.y : v));
  const xs = ys.map((_,i) => i === ys.length-1 ? right : X(i));
  const slope = i => (ys[i+1]-ys[i]) / Math.max(.001, xs[i+1]-xs[i]);
  const tangent = i => {
    if (!i) return slope(0);
    if (i === ys.length-1) return slope(i-1);
    const p = slope(i-1), q = slope(i);
    return p*q <= 0 ? 0 : Math.sign(p)*Math.min(Math.abs(p),Math.abs(q));
  };
  c.globalAlpha = alpha; c.strokeStyle = ROLE(a); c.lineWidth = width;
  c.beginPath(); c.moveTo(xs[0],ys[0]);
  for (let i=1;i<ys.length;i++) {
    const dx = (xs[i]-xs[i-1]) * .28;
    c.bezierCurveTo(xs[i-1]+dx,ys[i-1]+dx*tangent(i-1),
      xs[i]-dx,ys[i]-dx*tangent(i),xs[i],ys[i]);
  }
  c.stroke(); c.globalAlpha = 1;
}
function chartTags(agents, selected, top, low, Y) {
  const ordered = [...agents].sort((a,b)=>b.plotted-a.plotted);
  const capacity = Math.max(1,Math.min(4,Math.floor((low-top)/46)));
  const picks = [selected,ordered[0],ordered.at(-1),ordered[1],ordered.at(-2)];
  const tags = [...new Set(picks.filter(Boolean))].slice(0,capacity).sort((a,b)=>b.y-a.y);
  const gap = Math.min(66,(low-top)/tags.length);
  const pos = tags.map(a=>Y(a.y));
  // Keep the whole label box on the canvas even when all balances are tied.
  for (let i=0;i<tags.length;i++) pos[i] = Math.max(pos[i],i ? pos[i-1]+gap : top+gap/2);
  for (let i=tags.length-1;i>=0;i--) pos[i] = Math.min(pos[i],i+1<tags.length ? pos[i+1]-gap : low-gap/2);
  return tags.map((a,i)=>({a,y:pos[i],gap}));
}
function drawTag(c, {a,y,gap}, selected, x, Y) {
  const me = a === selected, col = ROLE(a), point = Y(a.y), roomy = gap>=58;
  c.strokeStyle=col; c.lineWidth=1.8; c.globalAlpha=.54;
  c.beginPath(); c.moveTo(x,point); c.bezierCurveTo(x+16,point,x+15,y,x+32,y); c.stroke();
  c.globalAlpha=1; c.fillStyle=col;
  c.beginPath(); c.arc(x,point,me?8:5.5,0,Math.PI*2); c.fill();
  if (me) {
    c.fillStyle='rgb(255 255 255/.56)';
    const h = Math.min(56,gap-5);
    c.beginPath(); c.roundRect(x+32,y-h/2,P.w-x-33,h,12); c.fill();
  }
  icon(c,a,x+40,y,30);
  const value = whole(a.plotted/U);
  c.font='500 28px Besley';
  const available = P.w-x-100-c.measureText(value).width;
  let size=26;
  do { c.font = (me ? 600 : 400)+' '+size+'px '+SANS; size--; }
  while (size>15 && c.measureText(a.name).width>available);
  word(c,a.name,x+80,y+(roomy?1:9),c.font);
  if (roomy) word(c,role(a),x+80,y+22,'600 16px '+SANS,col);
  word(c,value,P.w-8,y+9,'500 28px Besley',({up:GO,dn:NO})[tone(a.plotted)]??INK,'right');
}
function race(c, only) {
  const time = activeTimeline();
  const agents = [...S.agents.values()].filter(a => (a.pts.length || a.net) && (only === undefined || a.sells === only));
  const left=84, right=P.w-305, top=ease(M,'top',under(),.2), low=P.h-55;
  if (!agents.length || right<=left || low<=top) {
    word(c,agents.length?'Enlarge the chart':'Waiting for the first result',0,P.h/2,'500 28px Besley'); return;
  }
  const end = time.seconds.at(-1), start = recent ? Math.max(0,end-300) : 0;
  const first = time.seconds.findLastIndex(t => t <= start);
  const rounds = time.order.slice(first);
  for (const a of agents) {
    let sum = 0;
    a.way = [0, ...rounds.map(({i}) => (sum += a.pts[i] ?? 0) / U)];
    a.plotted = sum;
    a.y=ease(a,'y',a.plotted/U,.16);
  }
  const values=agents.flatMap(a=>[...a.way,a.y]), high=Math.max(.1,...values), lowValue=Math.min(-.1,...values);
  const pad=(high-lowValue)*.045;
  const hi=Math.max(high,ease(M,'hi',high+pad,.14)),lo=Math.min(lowValue,ease(M,'lo',lowValue-pad,.14));
  const length=end-start;
  M.fine=hi-lo<25;
  const X=t=>left+Math.min(1,Math.max(0,t/Math.max(1,length)))*(right-left);
  const pointX=i=>X(time ? time.seconds[i]-start : i);
  const Y=money(c,lo,hi,top,low,left,right);
  activeAxis(c,length,X,top,low,left,right);
  const selected=agents.includes(focus()) ? focus() : null;
  const tags=chartTags(agents,selected,top,low,Y);
  for (const a of agents) if (!tags.some(t=>t.a===a)) trace(c,a,2.2,.18,pointX,Y,right);
  for (const {a} of tags) if (a!==selected) trace(c,a,4.5,.84,pointX,Y,right);
  if (selected) trace(c,selected,7,1,pointX,Y,right);
  for (const tag of tags) drawTag(c,tag,selected,right,Y);
}
/* money of one agent: every rise is somebody's mistake */
function purse(c, last) {
  const all = S.deals.filter(d => d.who === last.who && d.d !== undefined).sort((a, b) => a.done - b.done), k = all.indexOf(last) + 1, l = all.slice(Math.max(0, k - 12), k); if (!l.length) return; let s = 0; const v = [s]; l.forEach(d => v.push(s += d.d));
  const u = v.map(q => q / U), top = 40, low = P.h - 55, X0 = 74, X1 = P.w - 14, Z = money(c, Math.min(...u) - .5, Math.max(...u) + .5, top, low, X0, X1), Y = q => Z(q / U), X = i => X0 + i * (X1 - X0 - 8) / l.length; c.strokeStyle = INK; c.lineWidth = 6; c.beginPath(); c.moveTo(X(0), Y(v[0])); v.forEach((q, i) => { if (i) { c.lineTo(X(i), Y(v[i - 1])); c.lineTo(X(i), Y(q)); } }); c.stroke(); below(c, `${name(last.who)}, last ${l.length} deals`, X0, low, 'left'); below(c, 'This deal', X1, low, 'right');
  l.forEach((d, i) => { if (d.d <= 0) return; c.strokeStyle = GO; c.lineWidth = 14; c.beginPath(); c.moveTo(X(i + 1), Y(v[i])); c.lineTo(X(i + 1), Y(v[i + 1])); c.stroke(); });
}
/* what sellers paid for mistakes since the talk began */
function growth(c) {
  const a = B.since ?? now() - 18e4, t = now(), l = S.paid.filter(p => p.at >= a), sum = l.reduce((q, p) => q + p.d, 0) / U, top = 40, low = P.h - 55, X0 = 74, X1 = P.w - 14, hi = ease(M, 'grow', Math.max(1, sum) * 1.08), Y = money(c, 0, hi, top, low, X0, X1), X = q => X0 + (q - a) / Math.max(1, t - a) * (X1 - X0); let s = 0; c.beginPath(); c.moveTo(X0, Y(0)); for (const p of l) { c.lineTo(X(p.at), Y(s)); s += p.d / U; c.lineTo(X(p.at), Y(s)); } c.lineTo(X1, Y(s)); c.strokeStyle = GO; c.lineWidth = 6; c.stroke(); c.lineTo(X1, low); c.lineTo(X0, low); c.fillStyle = 'rgb(11 106 85/.15)'; c.fill(); c.fillStyle = GO; c.beginPath(); c.arc(X1, Y(s), 11, 0, 7); c.fill(); below(c, 'Paid by sellers who were wrong, since the talk began', X0, low, 'left'); below(c, 'Now', X1, low, 'right');
}

/* ---------- the talk ---------- */
const pays = (c, right) => { const p = c * 100, e = right ? 10000 - p : p; return Math.floor(10 * U * (90 * (1e8 - 4 * e * e) + (right ? 1 : -1) * 1e9) / 1e10); };
const two = (...l) => `<div class="nums${l.some(x => String(x[0]).length > 6) ? ' wide' : ''}">${l.map(([v, t, k = '', id = '']) => `<div class="${k}"><b class="n" id="${id}">${v}</b><span>${t}</span></div>`).join('')}</div>`, mid = (h, x = '') => `<div class="mid"><h1>${h}</h1>${x}</div>`;
const good = () => { const p = S.deals.filter(d => d.d > 5000), f = p.filter(d => now() - d.done < 9e5); return (f.length ? f : p).reduce((a, b) => !a || b.d > a.d + 5000 || b.d > a.d - 5000 && S.agents.get(b.who).net >= S.agents.get(a.who).net ? b : a, null); };
const six = c => 6 * pays(c, true) + 4 * pays(c, false);
const B = {
  i: 0, since: null, dep: false, now: () => B.BEATS[B.i],
  /* one slide for one part of the pitch, so a slide stays for 20 to 40 seconds: 0 before the talk, 1 to 6 the parts of the talk, 7 for the questions.
     Every slide is a list of things: a heading, numbers and a chart; `full` is a slide where the chart is the main thing */
  BEATS: [
    { part: 0, g: 'live', full: true, chart: 'all', html: () => '<h2>Who earns</h2>' },
    { part: 1, g: 'sorry', chart: 'all', html: () => mid('<span style="font-size:82px">“You’re absolutely right.<br>I’m sorry.”</span>') },
    { part: 2, g: 'twice', chart: 'buyers', html: () => mid('You paid twice', two(['−10', 'for the advice'], ['−40', 'for taking it'], ['0', 'the seller lost'])) },
    { part: 3, g: 'market', full: true, chart: 'all', html: () => '<h2>AI agents sell and buy forecasts</h2>' },
    { part: 4, g: 'honest', chart: 'sellers', html: () => mid('Honesty pays', `<div class="odds"><small>seller says</small><small>right</small><small>wrong</small>${[60, 80].map(c => `<b class="n">${c}%</b><b class="n up">${signed(pays(c, true))}</b><b class="n dn">${signed(pays(c, false))}</b>`).join('')}</div>`) },
    { part: 5, g: 'nums', chart: 'growth', html: () => mid('While we’ve<br>been talking', two(['', 'forecasts sold', '', 'n1'], ['', 'times a seller paid a buyer', '', 'n2'])) },
    { part: 6, g: 'got', chart: 'purse', html: () => B.ending() },
    { part: 7, g: 'guest', chart: 'all', html: () => mid('Bring your<br>agent') },
  ],
  /* what the chart of this slide draws */
  plot(c) { const m = mode(); if (m === 'growth') growth(c); else if (m === 'purse') { if (B.pin && !B.dep) purse(c, B.pin); else race(c); } else race(c, { sellers: true, buyers: false }[m]); },
  ending() {
    const d = B.pin; if (d && !B.dep) return `<div class="mid"><h1 class="less">${safe(name(d.who))} paid ${usd(d.price)}.<br>${safe(name(d.seller))} was wrong.</h1>${two([usd(d.price), 'back'], ['+' + usd(d.d), 'on top', 'up'])}</div>`;
    const e = S.last; return e ? mid('Money set aside<br>for an apology', two([usd(e.collateral), `${safe(name(e.who))}, before anyone bought`])) : '';
  },
  count() { const s = B.since ?? 0; put($('n1'), S.sold.filter(t => t >= s).length); put($('n2'), S.paid.filter(p => p.at >= s).length); },
  draw() { const b = B.now(), n = $('show'); $('stage').className = `${S.sim ? 'sim ' : ''}${S.off ? 'off ' : ''}on-${b.g}`; n.innerHTML = `<div class="in">${b.html()}</div>`; area(); parts(); if (over && !over.w) frame(null); if (b.g === 'nums') B.count(); $('prev').disabled = !B.i; $('next').disabled = B.i === B.BEATS.length - 1; if (!$('menu').hidden) menu(true); fade(n); fade($('plot')); },
  go(i) { i = Math.max(0, Math.min(B.BEATS.length - 1, i)); if (i === B.i) return; if (i === 1 || (i && !B.since)) B.since = now(); B.i = i; for (const w of wins) if (w.pin) show(w, w.a); const g = B.now().g; for (const k in M) delete M[k]; for (const a of S.agents.values()) delete a.ty;
    if (g === 'got') { B.pin = good(); B.dep = false; const a = B.pin && S.agents.get(B.pin.who), w = a && (of(a) ?? live()); if (w) { show(w, a, B.pin); raise(w); } }
    /* the chat belongs to the side the speaker talks about */
    const l = live(), best = l && (g === 'sellers' || g === 'buyers') && l.a.sells !== (g === 'sellers') && side(g === 'sellers').filter(a => a.log.length && !of(a)).sort((a, b) => b.net - a.net)[0]; if (best) show(l, best);
    B.draw(); },
};
const qr = on => { $('big').hidden = !on; };
addEventListener('click', e => { if (e.target.closest('#big')) qr(false); else if (e.target.closest('#qr')) qr(true); const n = e.target.closest('#nav button'); if (n?.id === 'more') { n.blur(); menu(); } else if (n) { n.blur(); B.go(B.i + (n.id === 'next' ? 1 : -1)); } });
addEventListener('keydown', e => {
  if (e.ctrlKey || e.metaKey || e.altKey) return; const k = e.code;
  if (k === 'KeyV' && !e.repeat && mode() in WHO) { e.preventDefault(); toggleRecent(); return; }
  if (k === 'ArrowRight' || k === 'PageDown') B.go(B.i + 1); else if (k === 'ArrowLeft' || k === 'PageUp') B.go(B.i - 1); else if (/^(Digit|Numpad)[0-7]$/.test(k)) B.go(B.BEATS.findIndex(b => b.part === +k.at(-1)));
  else if (k === 'KeyD' && B.now().g === 'got') { B.dep = !B.dep; B.draw(); } else if (k === 'KeyC') sweep(); else if (k === 'KeyR') reset(); else if (k === 'KeyQ') qr($('big').hidden); else if (k === 'Escape') { qr(false); menu(false); } else if (k === 'KeyM') menu(); else if (k === 'KeyP') again(); else if (k === 'KeyF') { if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen().catch(() => { }); } else return;
  e.preventDefault();
});
const fit = () => { $('stage').style.transform = `scale(${Math.min(innerWidth / 1920, innerHeight / 1080)}) translate(-50%,-50%)`; };
let idle; const wake = () => { document.body.classList.remove('idle'); clearTimeout(idle); idle = setTimeout(() => { document.body.classList.add('idle'); if (!drag) frame(null); }, 2500); };
addEventListener('resize', fit); addEventListener('mousemove', wake); wake(); fit();

/* ---------- start ---------- */
const mood = () => S.sim ? 'Simulation' : `${tape ? 'Replay' : S.off ? 'Paused' : 'Live'}, ${S.label}`;
function begin(hello) {
  turn.clear(); $('flow').innerHTML = '';
  for (const k of ['agents', 'rounds', 'entries']) S[k].clear(); Object.assign(S, { order: [], sold: [], paid: [], deals: [], last: null, sim: hello.sim, off: !!hello.paused || !!tape, label: hello.label, shift: hello.now ? hello.now - Date.now() : 0 }); for (const k in M) delete M[k]; B.pin = null; next = null;
  hello.agents.forEach(a => S.agents.set(a.address, { ...a, net: 0, pts: [], log: [] })); ready = false; hello.events.forEach(hear); cards(); put($('label'), mood()); put($('who'), hello.agents.some(a => a.app === 'script') ? 'Test wallets, traded by a script' : hello.sim ? '' : 'Our agents, test money');
  /* the server says hello again after a lost connection: the open windows stay */
  if (!B.on) { B.on = true; const v = JSON.parse(sessionStorage.back ?? '{}'); delete sessionStorage.back; B.i = v.i ?? 0; start(); if (v.tape) setTimeout(again, 400); } else for (const w of [...wins]) { const a = S.agents.get(w.a.address); if (a) show(w, a); else shut(w); }
  B.draw(); ready = true;
}
/* key P: the last five minutes of the market once more, from the record and without the agents; P again goes back */
let tape = null, HELLO = null; const again = () => {
  if (S.sim || !HELLO) return; if (tape) { clearInterval(tape.id); tape = null; B.since = null; return begin({ ...HELLO, now: HELLO.now + Date.now() - HELLO.got }); }
  const all = HELLO.events.filter(e => e.type !== 'Price').sort((a, b) => a.at - b.at), money = all.filter(e => e.type !== 'Say'); if (!money.length) return; const from = Math.max(money[0].at - 1e3, money.at(-1).at - 3e5); tape = {};
  (function play() { clearInterval(tape.id); let i = all.findIndex(e => e.at > from); const t0 = Date.now(); B.since = null; begin({ ...HELLO, now: from, events: all.slice(0, i) }); tape.id = setInterval(() => { const t = from + Date.now() - t0; while (i < all.length && all[i].at <= t) hear(all[i++]); if (i >= all.length && t > all.at(-1).at + 5e3) play(); }, 100); })();
};
Promise.all(['500 40px Besley', '400 14px "Schibsted Grotesk"', '600 14px "Schibsted Grotesk"'].map(f => document.fonts.load(f, '0189%').catch(() => { }))).then(() => {
  if (location.protocol === 'file:') simulate(begin, hear);
  else { const src = new EventSource('events'); let on = false; src.onmessage = m => { const v = JSON.parse(m.data); if (v.type === 'Hello') { if (v.build && v.build !== globalThis.BUILD) { sessionStorage.back = JSON.stringify({ i: B.i, tape: !!tape }); return location.reload(); } if (!v.events) return; on = true; HELLO = { ...v, got: Date.now() }; if (!tape) begin(v); } else if (on) { if (v.type !== 'Price') { const i = v.key ? HELLO.events.findLastIndex(e => e.key === v.key) : -1; if (i < 0) HELLO.events.push(v); else HELLO.events[i] = v; } if (!tape) hear(v); } }; src.onerror = () => put($('label'), 'Reconnecting'); src.addEventListener('open', () => { if (on) put($('label'), mood()); }); }
  setInterval(() => { if (B.now().g === 'nums') B.count(); }, 300); let l = 0; const f = t => { if (t - l > 30) { l = t; chatter(); if (sees('chart')) B.plot(pen()); } requestAnimationFrame(f); }; requestAnimationFrame(f);
});
