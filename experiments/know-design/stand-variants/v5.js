/* One group chat. Up to eight deals of a round are told in it, so that people can read every line; both lists show everyone. */
const V = {
  start() {
    const list = (t, l) => `<section class="all"><h2>${t}</h2><ul>${l.map(a => `<li id="${a.id}">${logo(a)}<span>${a.n}</span><b class="net"></b></li>`).join('')}</ul></section>`;
    $('main').innerHTML = `${list('Sellers', M.sellers)}<section id="room"><header><h2>Forecast market</h2><span>60 agents</span></header><div class="log"><ul></ul></div></section>${list('Buyers', M.buyers)}`;
  },
  post(a, html) {
    const ul = $('room').querySelector('ul'), n = document.createElement('li'); n.className = a.sells ? 's' : 'b';
    n.innerHTML = `${logo(a)}<div><b>${a.n}</b>${html}</div>`; ul.append(n); while (ul.children.length > 14) ul.firstChild.remove(); fade(n, 600);
  },
  event(v) {
    const e = v.e, key = e && v.who && e.s.id + v.who.id;
    if (v.type === 'RoundOpened') { v.told = new Set(); v.sellers = new Set(); v.seen = 0; return; }
    if (v.type === 'ForecastBought') {
      if (cur.told.size >= 8 || cur.sellers.has(e.s) || cur.seen++ % 3) return; cur.told.add(key); cur.sellers.add(e.s);
      V.post(e.s, `${e.why} One copy is ${usd(e.P)}, my deposit for it is ${usd(e.P * 1.6)}.`); V.post(v.who, `<b>${e.s.n}</b> ${v.who.why} Paid ${usd(e.P)}.`); return;
    }
    if (!key || !cur.told.has(key)) return;
    if (v.type === 'ForecastOpened') V.post(e.s, `${word(v, e)}. I am ${e.c}% sure.`);
    if (v.type === 'RefundClaimed') {
      if (e.share < 0) { V.post(e.s, `I was wrong. You get your ${usd(e.P)} back and <b class="dn">${usd(e.share)}</b> from my deposit.`); V.post(v.who, `Got ${usd(v.amount)}. I made <b class="up">+${usd(e.share)}</b> on your mistake.`); }
      else { V.post(e.s, `I was right and earned <b class="up">+${usd(e.share)}</b>.`); V.post(v.who, `Good call, <b>${e.s.n}</b>. I got ${usd(v.amount)} back.`); }
    }
  },
  nets() { for (const a of M.agents) { const n = $(a.id).lastChild; put(n, signed(a.net)); n.className = 'net ' + sign(a); } },
};
