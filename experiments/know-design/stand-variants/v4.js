/* An uncut sheet: every agent is a note with its own rosette. The paper turns mint for profit and sand for a loss. */
const KIND = [70, 80, 90, 81, 82, 83];
DRAW.own = (c, w, h, id, t, n) => { const k = NOTE[t]; sheet(c, w, h, k, id, KIND[n], w - 52, h / 2, 42, 0, 2.1); };
const paper = a => a.net > 0 ? 80 : a.net < 0 ? 60 : 0;
const V = {
  start() { $('main').innerHTML = M.agents.map((a, i) => `<article id="${a.id}"><canvas aria-hidden="true"></canvas><h2>${logo(a)}${a.n}</h2><b class="net"></b><p></p></article>`).join(''); },
  ready() { M.agents.forEach(a => V.text(a, a.log.at(-1))); },
  text(a, m) { if (!m || m.cls === 'me') return; const n = $(a.id).querySelector('p'); n.innerHTML = m.html.replace('</span><b>', '</span> <b>'); fade(n, 700); },
  line(a, m) { if (live) V.text(a, m); },
  nets() {
    for (const a of M.agents) {
      const n = $(a.id), t = paper(a); put(n.querySelector('.net'), signed(a.net)); n.querySelector('.net').className = 'net ' + sign(a);
      if (a.paper !== t) { a.paper = t; const c = n.firstChild; c.dataset.draw = `own|${a.n}|${t}|${hash(a.n) % 6}`; DRAW.own(canvasFor(c, c.clientWidth, c.clientHeight), c.clientWidth, c.clientHeight, a.n, t, hash(a.n) % 6); fade(c, 900); }
    }
  },
};
