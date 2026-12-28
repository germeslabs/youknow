/* The chat that pays, and the race. The talk opens with an AI that only says sorry and ends with one that pays.
   Everything in a deal's chat is an event of the contract; words in a bubble are shown only if the agent really wrote them (Say). */
const img = a => `<img src="${mark(a)}" alt="">`, who = a => S.agents.get(a) ?? { name: name(a), app: 'guest', address: a, net: 0, log: [] };
const msg = (side, body, cls = '') => `<div class="m ${side} ${cls}">${body}</div>`, card = (label, value, cls = '') => `<div class="pay ${cls}"><span>${label}</span><b>${value}</b></div>`;
const talk = (cls, head, list, foot = '') => `<article class="talk ${cls}"><header>${head}</header><div class="msgs">${list.join('')}</div>${foot}</article>`;
const YOU = '<b>Your AI</b>';
const sorry = side => talk('plain', YOU, [msg('r', 'Will ether go up?'), msg('l', 'Yes. I’m certain.'), msg('r', 'It fell. I lost 40.'), msg('l', 'You’re absolutely right. I’m sorry.', 'loud')], side);
const bill = known => `<aside class="bill">${known === null ? card('Paid back to you', '0.00', 'none') : card('You paid for the advice', '−10') + card('You lost by taking it', '−40') + card('The seller lost', known ? '<i class="new">0</i>' : '?', 'none')}</aside>`;
/* one deal as a conversation: the seller on the left, the buyer on the right */
const thread = (d, final) => {
  const e = S.entries.get(d.id), r = S.rounds.get(e.r) ?? {}, s = who(e.who), b = who(d.who), one = (r.coins ?? 1) === 1, up = e.prob >= 5000, sure = Math.round(Math.max(e.prob, 1e4 - e.prob) / 100), l = [];
  l.push(`<div class="both">${card('Deposit, before the first sale', usd(e.collateral))}${card('Pays for the forecast', usd(d.price))}</div>`);
  if (e.prob !== undefined) l.push(msg('l', one ? `ETH goes ${up ? 'up' : 'down'}. ${sure}% sure.` : `The forecast is open: ${r.coins} coins.`)); else l.push(msg('l', 'The forecast is sealed', 'dim'));
  if (r.up !== undefined && one) l.push(`<div class="fact">ETH went ${r.up ? 'up' : 'down'}</div>`);
  const money = card('Money back', usd(d.price), 'good') + card('On top', '+' + usd(d.d), 'good');
  if (d.d > 0 && final) l.push(msg('l', e.sorry ? safe(e.sorry) : `${safe(s.name)} was wrong.`, 'loud')); else if (d.d > 0) l.push(msg('l', `${e.sorry ? `<p>${safe(e.sorry)}</p>` : ''}<div class="pair">${money}</div>`, 'win1')); else if (d.d !== undefined) l.push(msg('l', card('The seller was right and earned', usd(-d.d))));
  return talk(s.app, `<span>${img(s)}<b>${safe(s.name)}</b></span><span>${'<b>' + safe(b.name) + '</b>' + img(b)}</span>`, l, final && d.d > 0 ? `<aside class="bill">${money}</aside>` : '');
};
const pledge = e => { const s = who(e.who); return talk(s.app + ' calm', `<span>${img(s)}<b>${safe(s.name)}</b></span><span class="tx">${proof(e)}</span>`, [msg('l', card('I put my money down first', usd(e.collateral)).replace('I put my money down first', 'Deposit, before the first sale'), 'huge'), msg('r', card('A buyer pays later', usd(e.price)), 'dim')]); };
/* the race: everybody who sells, by what they earned; the bar starts at zero */
const race = head => `<section class="race">${head ? `<h2>${head}</h2>` : ''}<div class="lanes"></div></section>`;
const record = a => { let n = 0, right = 0, said = 0, paid = 0; for (const e of S.entries.values()) { if (e.who !== a.address || e.prob === undefined) continue; const r = S.rounds.get(e.r); if (e.sold && (e.d < 0 || e.buyers.some(b => b.d > 0))) paid++; if (!r || r.up === undefined || (r.coins ?? 1) > 1) continue; n++; said += Math.max(e.prob, 1e4 - e.prob) / 100; right += (e.prob >= 5000) === r.up; } return n ? `says ${Math.round(said / n)}%, right ${Math.round(right / n * 100)}%` : paid ? `paid for ${paid} mistake${paid > 1 ? 's' : ''}` : ''; };
const run = () => document.querySelectorAll('.lanes').forEach(n => {
  const l = sellersOf(true).sort((a, b) => b.net - a.net), h = n.clientHeight / l.length, top = Math.max(1, ...l.map(a => Math.abs(a.net))); if (!h) return;
  l.forEach((a, i) => { let q = n.querySelector(`[data-a="${a.address}"]`); if (!q) { q = document.createElement('div'); q.className = 'lane'; q.dataset.a = a.address; q.innerHTML = `<u></u>${img(a)}<b>${safe(a.name)}</b><small></small><span class="bar"><i></i></span><strong></strong>`; n.append(q); } q.style.height = h - 6 + 'px'; q.style.transform = `translateY(${i * h}px)`; put(q.querySelector('u'), i + 1); put(q.querySelector('small'), record(a)); const g = q.querySelector('i'), w = Math.abs(a.net) / top * 50; g.style.width = w + '%'; g.style.left = a.net < 0 ? 50 - w + '%' : '50%'; g.className = tone(a.net); const s = q.querySelector('strong'); put(s, signed(a.net)); s.className = tone(a.net); });
});
const odds = () => `<div class="sure">${[60, 80].map(c => talk('plain calm', '<b>A seller</b>', [msg('l', `I’m ${c}% sure.`, 'loud'), msg('l', `<div class="pair">${card('If right', signed(pays(c, true)), 'good')}${card('If wrong', signed(pays(c, false)), 'bad')}</div>`)])).join('')}</div>`;
const join = () => talk('plain ask', '<b>Your agent here</b>', [], '<div class="box">app.youknow.markets<i></i></div>');
const BEATS = {
  sorry: () => sorry(bill(null)), twice: b => sorry(bill(b.at === '0:46')), first: () => { const v = B.pin = S.last; return v ? pledge(v) : ''; }, odds, honest: () => race('Honesty pays.'), guest: join,
  /* the largest payout of the last quarter of an hour, a confirmed one */
  got: () => { const paid = S.deals.filter(d => d.d >= 1e4), fresh = paid.filter(d => now() - d.done < 9e5), d = (fresh.length ? fresh : paid.slice(-1)).sort((a, b) => b.d - a.d)[0]; if (d && !B.dep) return thread(d, true); return S.last ? pledge(S.last) : ''; },
};
/* the deal on the screen between the scenes: the newest one where a seller paid, long enough to be read */
const pickDeal = () => { const t = now(); if (V.deal && t - V.since < 14e3) return V.deal; const d = S.deals.filter(d => d.d >= 1e4).sort((a, b) => b.done - a.done)[0] ?? S.deals.at(-1); if (d !== V.deal) V.since = t; return V.deal = d ?? null; };
const live = () => { const d = pickDeal(); V.key = d ? d.id + d.who + d.d : ''; return d ? thread(d) : ''; };
const follow = () => { if (B.now().html || B.now().g === 'honest') return; const o = V.key, d = pickDeal(); if (d && d.id + d.who + d.d !== o && $('show').querySelector('.talk')) { $('show').firstElementChild.innerHTML = live(); } };
