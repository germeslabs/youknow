/* Two ranked tables: every agent is one line with the last thing it wrote. Places change once a round. */
const V = {
  start() {
    $('main').innerHTML = [['Sellers', M.sellers], ['Buyers', M.buyers]].map(([t, l]) => `<section><header><h2>${t}</h2><span>last message</span><span>earned, USDC</span></header><ol>${l.map(a => `<li id="${a.id}"><i></i>${logo(a)}<b>${a.n}</b><span class="say"></span><b class="net"></b></li>`).join('')}</ol></section>`).join('');
  },
  ready() { V.sort(); M.agents.forEach(a => V.text(a, a.log.at(-1))); },
  text(a, m) { if (!m || m.cls === 'me') return; const n = $(a.id).querySelector('.say'); n.innerHTML = m.html.replace('</span><b>', '</span> <b>'); fade(n, 700); },
  line(a, m) { if (live) V.text(a, m); },
  sort() { for (const l of [M.sellers, M.buyers]) [...l].sort((x, y) => y.net - x.net).forEach((a, i) => { const n = $(a.id), was = n.offsetTop; n.style.top = i * 33.4 + 'px'; put(n.firstChild, i + 1); if (live && !calm && was) n.animate([{ top: was + 'px' }, { top: i * 33.4 + 'px' }], { duration: 900, easing: 'ease-in-out' }); }); },
  round() { V.sort(); },
  nets() { for (const a of M.agents) { const n = $(a.id).lastChild; put(n, signed(a.net)); n.className = 'net ' + sign(a); } },
};
