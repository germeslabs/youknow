/* Six app windows. The sidebar of a window lists its ten agents, the chat follows one of them for a round. */
const SET = ['claude', 'gpt', 'agy', 'cursor', 'code', 'claude'];
const V = {
  app: a => SET[(a.sells ? 0 : 3) + Math.floor(a.i / 10)],
  start() {
    $('main').innerHTML = SET.map((app, w) => { const list = (w < 3 ? M.sellers : M.buyers).slice(w % 3 * 10, w % 3 * 10 + 10); return `<article class="app ${app}" id="w${w}">
      <nav><h2><img src="${ICON[app]}" alt="">${APPS[app][0]}</h2><ul>${list.map(a => `<li id="${a.id}"><span>${a.n}</span><b class="net"></b></li>`).join('')}</ul></nav>
      <div class="pane"><header><b></b><span></span></header><div class="log"><ul></ul></div><div class="ask"><span>${APPS[app][1] || '&gt;'}</span><i>↑</i></div></div></article>`; }).join('');
    V.on = SET.map((_, w) => null); V.set = {};
    for (let w = 0; w < 6; w++) V.focus((w < 3 ? M.sellers : M.buyers)[w % 3 * 10]);
  },
  win: a => (a.sells ? 0 : 3) + Math.floor(a.i / 10),
  focus(a) {
    const w = V.win(a), n = $('w' + w); V.set[w] = cur?.r; if (V.on[w] === a) return;
    if (V.on[w]) $(V.on[w].id).classList.remove('on'); V.on[w] = a; $(a.id).classList.add('on');
    n.querySelector('header b').textContent = a.n; n.querySelector('.log ul').innerHTML = lines(a); fade(n.querySelector('.pane'), 700);
  },
  line(a, m, v) {
    if (v.type === 'ForecastBought' && v.t > 5 * PACE && m.cls !== 'me' && V.set[V.win(a)] !== v.r) V.focus(a);
    else if (V.on[V.win(a)] === a) add($('w' + V.win(a)).querySelector('.log ul'), m);
  },
  nets() {
    for (const a of M.agents) { const n = $(a.id).querySelector('.net'); put(n, signed(a.net)); n.className = 'net ' + sign(a); }
    V.on.forEach((a, w) => put($('w' + w).querySelector('header span'), `${a.sells ? 'Seller' : 'Buyer'}, ${usd(a.wallet)} USDC in wallet`));
  },
};
