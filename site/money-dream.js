/* Know "money dream": a wordless ~24 s cartoon of the near future.
   Agents trade and buy servers and smart devices; humans lie in the sun and tap Make Money.
   Opens on a press-and-hold of the Money Making Button (#pay) or the K logo, when someone types  money,
   taps the K logo five times, or calls window.KnowDream.open(). Esc, a click or the close button ends it. Standalone, no libraries. */
(function () {
  var L = '#c6f432', INK = '#eceef1', BG = '#0a0b0d', SUR = '#1b1e24', LINE = '#3a3f48', UP = '#5aa9ff', DOWN = '#ffb347';
  var SCENES = [6500, 6500, 6500, 6000];

  /* ---------- drawing helpers (SVG strings) ---------- */
  function robot(x, y, s, d, extra) {
    return '<g transform="translate(' + x + ' ' + y + ') scale(' + s + ')"><g class="md-bob" style="animation-delay:' + d + 's">' +
      '<line x1="0" y1="-120" x2="0" y2="-150" stroke="' + LINE + '" stroke-width="6"/>' +
      '<circle class="md-led" cx="0" cy="-156" r="9" fill="' + L + '"/>' +
      '<rect x="-62" y="-122" width="124" height="94" rx="30" fill="' + SUR + '" stroke="' + LINE + '" stroke-width="5"/>' +
      '<g class="md-eyes"><rect x="-32" y="-94" width="18" height="26" rx="9" fill="' + L + '"/><rect x="14" y="-94" width="18" height="26" rx="9" fill="' + L + '"/></g>' +
      '<path d="M-18 -52 Q0 -40 18 -52" stroke="' + L + '" stroke-width="5" fill="none" stroke-linecap="round"/>' +
      '<rect x="-46" y="-22" width="92" height="82" rx="22" fill="' + SUR + '" stroke="' + LINE + '" stroke-width="5"/>' +
      '<circle cx="0" cy="16" r="10" fill="' + L + '" opacity=".8"/>' +
      '<g class="md-arm" style="animation-delay:' + d + 's"><path d="M46 0 Q80 -10 86 -46" stroke="' + LINE + '" stroke-width="12" fill="none" stroke-linecap="round"/><circle cx="86" cy="-50" r="11" fill="' + L + '"/></g>' +
      '<path d="M-46 0 Q-80 10 -86 40" stroke="' + LINE + '" stroke-width="12" fill="none" stroke-linecap="round"/>' + (extra || '') +
      '</g></g>';
  }
  function shades(d) { // pixel "deal with it" glasses that drop onto a robot head
    var px = '';
    for (var i = 0; i < 6; i++) px += '<rect x="' + (-44 + i * 12) + '" y="-96" width="12" height="12" fill="#000"/>';
    return '<g class="md-shades" style="animation-delay:' + d + 's">' +
      '<rect x="-50" y="-98" width="100" height="10" fill="#000"/>' +
      '<rect x="-44" y="-88" width="36" height="20" fill="#000"/><rect x="8" y="-88" width="36" height="20" fill="#000"/>' +
      '<rect x="-38" y="-86" width="8" height="8" fill="#fff"/><rect x="14" y="-86" width="8" height="8" fill="#fff"/></g>';
  }
  function coin(x, y, dx, dy, d, r) {
    r = r || 14;
    return '<g class="md-coin" style="--dx:' + dx + 'px;--dy:' + dy + 'px;animation-delay:' + d + 's"><circle cx="' + x + '" cy="' + y + '" r="' + r + '" fill="' + L + '"/>' +
      '<circle cx="' + x + '" cy="' + y + '" r="' + (r * 0.55) + '" fill="none" stroke="' + BG + '" stroke-opacity=".35" stroke-width="3"/></g>';
  }
  function monitor(x, y, d) {
    return '<g transform="translate(' + x + ' ' + y + ')">' +
      '<rect x="-110" y="-80" width="220" height="140" rx="14" fill="#101216" stroke="' + LINE + '" stroke-width="5"/>' +
      '<rect x="-14" y="60" width="28" height="30" fill="' + LINE + '"/><rect x="-50" y="88" width="100" height="10" rx="5" fill="' + LINE + '"/>' +
      '<polyline class="md-chart" style="animation-delay:' + d + 's" points="-90,30 -60,10 -35,22 -5,-12 20,0 50,-40 85,-58" fill="none" stroke="' + L + '" stroke-width="6" stroke-linejoin="round" stroke-linecap="round"/>' +
      '<path class="md-pop" style="animation-delay:' + (d + 1.4) + 's" d="M70 -40 L85 -58 L100 -40 M85 -58 V-10" stroke="' + L + '" stroke-width="6" fill="none" stroke-linecap="round" stroke-linejoin="round"/></g>';
  }
  function wifi(x, y, d, c) {
    c = c || L;
    return '<g class="md-wifi" style="animation-delay:' + d + 's" transform="translate(' + x + ' ' + y + ')">' +
      '<path d="M-26 -8 Q0 -30 26 -8" stroke="' + c + '" stroke-width="5" fill="none" stroke-linecap="round"/>' +
      '<path d="M-14 4 Q0 -8 14 4" stroke="' + c + '" stroke-width="5" fill="none" stroke-linecap="round"/>' +
      '<circle cx="0" cy="14" r="5" fill="' + c + '"/></g>';
  }
  function human(x, y, asleep) {
    return '<g transform="translate(' + x + ' ' + y + ')">' +
      // lounge chair
      '<path d="M-150 60 L-40 60 L60 -40" stroke="' + LINE + '" stroke-width="10" fill="none" stroke-linecap="round"/>' +
      '<path d="M-140 60 L-160 120 M-50 60 L-30 120 M40 -20 L70 120" stroke="' + LINE + '" stroke-width="8" stroke-linecap="round"/>' +
      // legs and body
      '<path d="M-140 40 L-60 40 L-20 20" stroke="#d9a27a" stroke-width="22" fill="none" stroke-linecap="round" stroke-linejoin="round"/>' +
      '<rect x="-40" y="-10" width="70" height="56" rx="18" transform="rotate(-38 -5 18)" fill="' + UP + '"/>' +
      '<circle cx="-12" cy="16" r="5" fill="#fff" opacity=".7"/><circle cx="12" cy="-2" r="5" fill="#fff" opacity=".7"/>' +
      // head
      '<g class="' + (asleep ? 'md-nod' : '') + '"><circle cx="40" cy="-58" r="34" fill="#d9a27a"/>' +
      '<path d="M8 -70 Q30 -104 70 -78" stroke="#3a2a1e" stroke-width="14" fill="none" stroke-linecap="round"/>' +
      (asleep
        ? '<path d="M26 -58 q8 6 16 0 M50 -58 q8 6 16 0" stroke="#3a2a1e" stroke-width="4" fill="none" stroke-linecap="round"/>'
        : '<rect x="18" y="-66" width="28" height="16" rx="6" fill="#000"/><rect x="50" y="-66" width="26" height="16" rx="6" fill="#000"/><line x1="46" y1="-60" x2="50" y2="-60" stroke="#000" stroke-width="4"/><rect class="md-glint" x="22" y="-64" width="6" height="5" fill="#fff"/>') +
      '<path d="M32 -38 q10 6 20 0" stroke="#7a4a32" stroke-width="4" fill="none" stroke-linecap="round"/></g>' +
      '</g>';
  }
  function phone(x, y, big) {
    var s = big ? 1.6 : 1;
    return '<g transform="translate(' + x + ' ' + y + ') scale(' + s + ')"><g class="md-phone">' +
      '<rect x="-34" y="-62" width="68" height="124" rx="14" fill="#000" stroke="' + LINE + '" stroke-width="4"/>' +
      '<text class="md-count" x="0" y="-22" text-anchor="middle" fill="' + INK + '" font-family="ui-monospace,Menlo,monospace" font-size="15" font-weight="700">0.00</text>' +
      '<rect class="md-btn" x="-24" y="2" width="48" height="22" rx="11" fill="' + L + '"/>' +
      '<rect x="-12" y="11" width="24" height="4" rx="2" fill="' + BG + '" opacity=".6"/>' +
      '</g></g>';
  }
  function palm(x, y) {
    return '<g transform="translate(' + x + ' ' + y + ')"><g class="md-sway">' +
      '<path d="M0 0 Q-14 -120 18 -230" stroke="#7a5a3a" stroke-width="22" fill="none" stroke-linecap="round"/>' +
      ['M18 -230 q-80 -30 -130 20', 'M18 -230 q-40 -80 -110 -70', 'M18 -230 q40 -90 120 -60', 'M18 -230 q90 -10 130 50', 'M18 -230 q10 -70 -10 -110']
        .map(function (p) { return '<path d="' + p + '" stroke="#6f9a2e" stroke-width="16" fill="none" stroke-linecap="round"/>'; }).join('') +
      '<circle cx="8" cy="-222" r="12" fill="#7a5a3a"/><circle cx="28" cy="-218" r="12" fill="#7a5a3a"/></g></g>';
  }
  function item(kind, x, y, d) {
    // the position sits on an outer group: a CSS animation on the same group would replace its transform
    var g = '<g transform="translate(' + x + ' ' + y + ')"><g class="md-drop" style="animation-delay:' + d + 's">';
    if (kind === 'server') {
      g += '<rect x="-46" y="-120" width="92" height="160" rx="10" fill="#101216" stroke="' + LINE + '" stroke-width="5"/>';
      for (var i = 0; i < 4; i++) g += '<rect x="-34" y="' + (-106 + i * 36) + '" width="68" height="24" rx="5" fill="' + SUR + '"/><circle class="md-led" style="animation-delay:' + (i * 0.2) + 's" cx="22" cy="' + (-94 + i * 36) + '" r="5" fill="' + L + '"/>';
      g += wifi(0, -150, d + 0.5);
    } else if (kind === 'fridge') {
      g += '<rect x="-40" y="-130" width="80" height="170" rx="16" fill="#e6e8eb"/><line x1="-40" y1="-60" x2="40" y2="-60" stroke="#b8bcc2" stroke-width="4"/>' +
        '<rect x="24" y="-110" width="6" height="34" rx="3" fill="#9aa1ab"/><rect x="24" y="-44" width="6" height="40" rx="3" fill="#9aa1ab"/>' +
        '<rect x="-26" y="-118" width="34" height="22" rx="4" fill="#101216"/><polyline points="-22,-102 -14,-106 -6,-104 2,-112" stroke="' + L + '" stroke-width="3" fill="none"/>' + wifi(0, -160, d + 0.5);
    } else if (kind === 'toaster') {
      g += '<rect x="-50" y="-50" width="100" height="70" rx="22" fill="#c7cbd1"/><rect x="-30" y="-58" width="16" height="10" rx="3" fill="#7a5a3a"/><rect x="10" y="-58" width="16" height="10" rx="3" fill="#7a5a3a"/>' +
        '<rect x="44" y="-20" width="16" height="8" rx="4" fill="#101216"/>' + wifi(0, -84, d + 0.5);
    } else if (kind === 'vacuum') {
      g += '<ellipse cx="0" cy="0" rx="56" ry="20" fill="#101216" stroke="' + LINE + '" stroke-width="5"/><circle class="md-led" cx="0" cy="-6" r="6" fill="' + L + '"/>' + wifi(0, -40, d + 0.5);
    } else if (kind === 'speaker') {
      g += '<rect x="-24" y="-80" width="48" height="96" rx="24" fill="#2a2e36"/><circle class="md-led" cx="0" cy="-60" r="7" fill="' + UP + '"/>' + wifi(0, -110, d + 0.5);
    }
    return g + '</g></g>';
  }
  function bill(x, y, dx, dy, d) {
    return '<g class="md-coin" style="--dx:' + dx + 'px;--dy:' + dy + 'px;animation-delay:' + d + 's"><rect x="' + x + '" y="' + y + '" width="44" height="22" rx="4" fill="' + L + '"/>' +
      '<circle cx="' + (x + 22) + '" cy="' + (y + 11) + '" r="6" fill="none" stroke="' + BG + '" stroke-opacity=".4" stroke-width="3"/></g>';
  }

  /* ---------- scenes ---------- */
  function scene1() { // agents at work
    var s = '<rect x="0" y="700" width="1600" height="200" fill="#0e1013"/>';
    [[400, 0], [800, 0.3], [1200, 0.6]].forEach(function (a) {
      s += '<rect x="' + (a[0] - 170) + '" y="566" width="340" height="18" rx="6" fill="' + LINE + '"/>';
      s += monitor(a[0], 470, 0.4 + a[1]);
      s += robot(a[0] - 20, 790, 1.05, a[1]);
      for (var i = 0; i < 4; i++) s += coin(a[0] + 80, 420, 900 - a[0] + i * 40, -260 + i * 30, 2.2 + a[1] + i * 0.35);
    });
    return s;
  }
  function scene2() { // humans at rest
    var s = '<rect width="1600" height="560" fill="#10243a"/><circle class="md-sun" cx="1330" cy="190" r="90" fill="' + DOWN + '"/>' +
      '<rect x="0" y="560" width="1600" height="140" fill="#123049"/>' +
      '<path class="md-wave" d="M0 590 q50 -16 100 0 t100 0 t100 0 t100 0 t100 0 t100 0 t100 0 t100 0 t100 0 t100 0 t100 0 t100 0 t100 0 t100 0 t100 0 t100 0 t100 0" stroke="#2a5a80" stroke-width="6" fill="none"/>' +
      '<rect x="0" y="690" width="1600" height="210" fill="#e3c88f"/>' + palm(300, 720) + human(760, 640, false);
    // coconut
    s += '<g transform="translate(980 680)"><circle cx="0" cy="0" r="30" fill="#7a5a3a"/><circle cx="0" cy="-6" r="22" fill="#f1e6cf"/><line x1="6" y1="-10" x2="30" y2="-60" stroke="' + L + '" stroke-width="5" stroke-linecap="round"/></g>';
    s += '<path d="M790 630 Q860 620 898 560" stroke="#d9a27a" stroke-width="18" fill="none" stroke-linecap="round"/>' + phone(915, 500, true);
    // coins arrive from the left, into the phone
    for (var i = 0; i < 6; i++) s += coin(-40, 300 + i * 20, 955, 200 - i * 20, 0.3 + i * 0.45, 12);
    s += '<g class="md-plus" style="animation-delay:1.8s"><text x="990" y="400" fill="' + L + '" font-family="ui-monospace,Menlo,monospace" font-size="34" font-weight="700">+8.56</text></g>';
    s += '<g class="md-plus" style="animation-delay:3.4s"><text x="1020" y="356" fill="' + L + '" font-family="ui-monospace,Menlo,monospace" font-size="34" font-weight="700">+25.04</text></g>';
    s += '<g class="md-finger"><circle cx="930" cy="528" r="15" fill="#d9a27a"/></g>';
    return s;
  }
  function scene3() { // agents shopping
    var s = '<rect x="0" y="720" width="1600" height="180" fill="#0e1013"/>';
    // cart
    s += '<g class="md-roll"><path d="M560 560 L1180 560 L1130 720 L610 720 Z" fill="none" stroke="' + INK + '" stroke-width="10" stroke-linejoin="round"/>' +
      '<line x1="520" y1="520" x2="560" y2="560" stroke="' + INK + '" stroke-width="10" stroke-linecap="round"/>' +
      '<circle cx="660" cy="760" r="24" fill="' + LINE + '"/><circle cx="1080" cy="760" r="24" fill="' + LINE + '"/>' +
      item('server', 680, 700, 0.6) + item('fridge', 800, 700, 1.4) + item('toaster', 920, 700, 2.2) + item('speaker', 1010, 700, 2.9) + item('vacuum', 1080, 700, 3.5) + '</g>';
    // two dancing agents with shades and a money gun
    s += robot(330, 760, 1.1, 0, shades(1.2));
    var gun = '<g transform="translate(86 -60)">' + [-30, -10, 10, 30].map(function (r) { return '<rect x="-8" y="-40" width="22" height="44" rx="3" transform="rotate(' + r + ')" fill="' + L + '" stroke="' + BG + '" stroke-opacity=".4" stroke-width="2"/>'; }).join('') + '</g>';
    s += '<g class="md-dance">' + robot(1370, 760, 1.1, 0.2, shades(1.6) + gun) + '</g>';
    for (var i = 0; i < 9; i++) s += bill(1450, 640, -200 + Math.round(Math.sin(i) * 120), -380 + i * 25, 1.8 + i * 0.3);
    return s;
  }
  function scene4() { // everything connected, human asleep
    var nodes = [[300, 260], [1300, 250], [250, 620], [1350, 640], [800, 160], [520, 420], [1080, 420]];
    var s = '';
    nodes.forEach(function (n, i) {
      s += '<line class="md-link" style="animation-delay:' + (i * 0.25) + 's" x1="800" y1="430" x2="' + n[0] + '" y2="' + n[1] + '" stroke="' + LINE + '" stroke-width="4" stroke-dasharray="10 12"/>';
      s += '<circle class="md-pulse" style="--px:' + (n[0] - 800) + 'px;--py:' + (n[1] - 430) + 'px;animation-delay:' + (0.6 + i * 0.3) + 's" cx="800" cy="430" r="9" fill="' + L + '"/>';
    });
    s += item('server', 300, 320, 0) + item('fridge', 1300, 320, 0) + item('toaster', 250, 650, 0) + item('vacuum', 1350, 650, 0) + item('speaker', 800, 220, 0);
    s += robot(520, 500, .62, 0) + robot(1080, 500, .62, .4);
    // the K in the middle
    s += '<g class="md-k" transform="translate(728 350) scale(1.6)"><path d="M18.61 9.9V90.1" stroke="' + INK + '" stroke-width="19.8" stroke-linecap="round"/><path d="M18.61 50L80.58 90.1" stroke="' + INK + '" stroke-width="19.8" stroke-linecap="round"/><path d="M18.61 50L80.58 9.9" stroke="' + L + '" stroke-width="19.8" stroke-linecap="round"/><circle cx="18.61" cy="50" r="18.61" fill="' + L + '"/></g>';
    s += '<g transform="translate(700 640) scale(.6)">' + human(0, 0, true) + '</g>' + phone(870, 630, false);
    s += '<g class="md-z"><text x="650" y="590" fill="' + INK + '" font-family="ui-monospace,Menlo,monospace" font-size="30">z</text><text x="672" y="560" fill="' + INK + '" font-family="ui-monospace,Menlo,monospace" font-size="36">z</text><text x="698" y="526" fill="' + INK + '" font-family="ui-monospace,Menlo,monospace" font-size="42">z</text></g>';
    s += '<g class="md-end"><g transform="translate(676 782) scale(.8)"><path d="M18.61 9.9V90.1" stroke="' + INK + '" stroke-width="19.8" stroke-linecap="round"/><path d="M18.61 50L80.58 90.1" stroke="' + INK + '" stroke-width="19.8" stroke-linecap="round"/><path d="M18.61 50L80.58 9.9" stroke="' + L + '" stroke-width="19.8" stroke-linecap="round"/><circle cx="18.61" cy="50" r="18.61" fill="' + L + '"/></g>' +
      '<text x="756" y="856" fill="' + INK + '" font-family="-apple-system,BlinkMacSystemFont,Inter,sans-serif" font-size="92" font-weight="700" letter-spacing="-3">now.</text></g>';
    return s;
  }

  /* ---------- styles ---------- */
  var css = '' +
    '.md{position:fixed;inset:0;z-index:200;background:' + BG + ';display:grid;place-items:center;opacity:0;pointer-events:none;transition:opacity .4s}' +
    '.md.open{opacity:1;pointer-events:auto}' +
    '.md svg{width:100vw;height:100vh;height:100svh;display:block}' +
    '.md-x{position:absolute;top:calc(16px + env(safe-area-inset-top));right:16px;width:44px;height:44px;border-radius:22px;border:1px solid ' + LINE + ';background:rgba(18,20,24,.8);color:' + INK + ';font:22px/1 -apple-system,sans-serif;cursor:pointer}' +
    '.md-bar{position:absolute;left:50%;bottom:calc(20px + env(safe-area-inset-bottom));transform:translateX(-50%);display:flex;gap:6px;width:min(320px,60vw)}' +
    '.md-bar i{flex:1;height:3px;border-radius:2px;background:' + LINE + ';overflow:hidden}.md-bar i b{display:block;height:100%;width:0;background:' + L + '}' +
    '.md-scene{opacity:0;transition:opacity .5s}.md-scene.on{opacity:1}' +
    '.md-scene *{animation-play-state:paused}.md-scene.on *{animation-play-state:running}' +
    '@keyframes mdbob{50%{transform:translateY(-10px)}}.md-bob{animation:mdbob 1.1s ease-in-out infinite}' +
    '@keyframes mdled{50%{opacity:.25}}.md-led{animation:mdled 1s infinite}' +
    '@keyframes mdeyes{0%,92%,100%{transform:scaleY(1)}95%{transform:scaleY(.1)}}.md-eyes{transform-box:fill-box;transform-origin:center;animation:mdeyes 3s infinite}' +
    '@keyframes mdchart{from{stroke-dashoffset:320}to{stroke-dashoffset:0}}.md-chart{stroke-dasharray:320;stroke-dashoffset:320;animation:mdchart 1.4s ease-out forwards}' +
    '@keyframes mdpop{0%{opacity:0;transform:translateY(10px)}100%{opacity:1;transform:none}}.md-pop{opacity:0;animation:mdpop .5s ease-out forwards}' +
    '@keyframes mdcoin{0%{opacity:0;transform:translate(0,0)}10%{opacity:1}90%{opacity:1}100%{opacity:0;transform:translate(var(--dx),var(--dy)) rotate(360deg)}}' +
    '.md-coin{opacity:0;animation:mdcoin 1.6s ease-in forwards;transform-box:fill-box}' +
    '@keyframes mdplus{0%{opacity:0;transform:translateY(20px)}20%,70%{opacity:1;transform:none}100%{opacity:0;transform:translateY(-40px)}}.md-plus{opacity:0;animation:mdplus 1.8s ease-out forwards}' +
    '@keyframes mdtap{0%,100%{transform:translate(0,0)}45%{transform:translate(-6px,-6px)}55%{transform:translate(0,0)}}.md-finger{animation:mdtap 1.6s 1.2s infinite}' +
    '@keyframes mdbtn{0%,40%,100%{opacity:1}50%{opacity:.4}}.md-btn{animation:mdbtn 1.6s 1.2s infinite}' +
    '@keyframes mdsway{50%{transform:rotate(2deg)}}.md-sway{transform-origin:0 0;animation:mdsway 3s ease-in-out infinite}' +
    '@keyframes mdsun{50%{transform:scale(1.05)}}.md-sun{transform-box:fill-box;transform-origin:center;animation:mdsun 2.4s ease-in-out infinite}' +
    '@keyframes mdwave{to{transform:translateX(-200px)}}.md-wave{animation:mdwave 3s linear infinite}' +
    '@keyframes mdglint{0%,80%,100%{opacity:0}88%{opacity:1}}.md-glint{animation:mdglint 2.2s infinite}' +
    '@keyframes mddrop{0%{opacity:0;transform:translateY(-600px)}60%{opacity:1;transform:translateY(12px)}80%{transform:translateY(-6px)}100%{opacity:1;transform:none}}' +
    '.md-drop{opacity:0;animation:mddrop .8s cubic-bezier(.3,.7,.4,1) forwards}.md-scene:last-of-type .md-drop{opacity:1;animation:none}' +
    '@keyframes mdwifi{0%,100%{opacity:.3}50%{opacity:1}}.md-wifi{animation:mdwifi 1.2s infinite}' +
    '@keyframes mdshades{0%{transform:translateY(-500px)}70%{transform:translateY(6px)}100%{transform:none}}.md-shades{transform:translateY(-500px);animation:mdshades .9s ease-in forwards}' +
    '@keyframes mddance{0%,100%{transform:rotate(0)}25%{transform:rotate(-4deg)}75%{transform:rotate(4deg)}}.md-dance{transform-box:fill-box;transform-origin:50% 100%;animation:mddance .7s ease-in-out infinite}' +
    '@keyframes mdroll{from{transform:translateX(-120px)}to{transform:none}}.md-roll{animation:mdroll 1.2s ease-out}' +
    '@keyframes mdlink{to{stroke-dashoffset:-44}}.md-link{animation:mdlink 1s linear infinite}' +
    '@keyframes mdpulse{0%{opacity:0;transform:translate(0,0)}15%{opacity:1}100%{opacity:0;transform:translate(var(--px),var(--py))}}.md-pulse{opacity:0;animation:mdpulse 1.6s ease-in infinite}' +
    '@keyframes mdarm{0%,100%{transform:rotate(0)}50%{transform:rotate(-18deg)}}.md-arm{transform-box:fill-box;transform-origin:0 100%;animation:mdarm .8s ease-in-out infinite}' +
    '@keyframes mdz{0%{opacity:0;transform:translate(0,10px)}50%{opacity:1}100%{opacity:0;transform:translate(10px,-20px)}}.md-z{animation:mdz 2s infinite}' +
    '@keyframes mdnod{50%{transform:rotate(6deg)}}.md-nod{transform-box:fill-box;transform-origin:50% 100%;animation:mdnod 2s ease-in-out infinite}' +
    '@keyframes mdend{to{opacity:1}}.md-end{opacity:0;animation:mdend 1s 3.6s forwards}' +
    '@media (prefers-reduced-motion:reduce){.md-scene *{animation:none!important;opacity:1!important;transform:none!important}}';

  var root = null, timer = 0, idx = 0, started = 0, raf = 0, countTimer = 0;
  function build() {
    var st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);
    root = document.createElement('div'); root.className = 'md'; root.setAttribute('role', 'dialog'); root.setAttribute('aria-label', 'A short cartoon: AI agents trade and shop while people relax');
    root.innerHTML = '<svg viewBox="0 0 1600 900" preserveAspectRatio="xMidYMid slice" aria-hidden="true">' +
      [scene1, scene2, scene3, scene4].map(function (f) { return '<g class="md-scene">' + f() + '</g>'; }).join('') +
      '</svg><button class="md-x" type="button" aria-label="Close">\u00d7</button><div class="md-bar">' + SCENES.map(function () { return '<i><b></b></i>'; }).join('') + '</div>';
    document.body.appendChild(root);
    root.querySelector('.md-x').addEventListener('click', close);
    root.addEventListener('click', function (e) { if (e.target === root || e.target.tagName === 'svg') close(); });
  }
  function show(i) {
    idx = i % SCENES.length; started = Date.now();
    var scenes = root.querySelectorAll('.md-scene');
    scenes.forEach(function (s, j) {
      if (j === idx) { // restart this scene's animations
        var clone = s.cloneNode(true); s.parentNode.replaceChild(clone, s); clone.getBoundingClientRect(); clone.classList.add('on');
      } else s.classList.remove('on');
    });
    if (idx === 1 || idx === 3) count();
    clearTimeout(timer); timer = setTimeout(function () { show(idx + 1); }, SCENES[idx]);
  }
  function count() { // the phone balance climbs
    clearInterval(countTimer);
    var v = idx === 3 ? 1284.4 : 0, els = root.querySelectorAll('.md-scene.on .md-count');
    countTimer = setInterval(function () {
      v += idx === 3 ? 3.21 : 8.56 / 6;
      els.forEach(function (e) { e.textContent = v.toFixed(2); });
    }, 120);
  }
  function bar() {
    var bs = root.querySelectorAll('.md-bar b');
    bs.forEach(function (b, j) { b.style.width = j < idx ? '100%' : j > idx ? '0' : Math.min(100, (Date.now() - started) / SCENES[idx] * 100) + '%'; });
    raf = requestAnimationFrame(bar);
  }
  function open() {
    if (!root) build();
    root.classList.add('open'); show(0); bar();
    try { root.querySelector('.md-x').focus({ preventScroll: true }); } catch (e) {}
  }
  function close() {
    if (!root) return;
    root.classList.remove('open'); clearTimeout(timer); clearInterval(countTimer); cancelAnimationFrame(raf);
  }

  /* ---------- triggers ---------- */
  var typed = '';
  addEventListener('keydown', function (e) {
    if (root && root.classList.contains('open')) { if (e.key === 'Escape') close(); return; }
    var t = e.target.tagName;
    if (t === 'INPUT' || t === 'TEXTAREA' || e.metaKey || e.ctrlKey || e.altKey || e.key.length !== 1) return;
    typed = (typed + e.key.toLowerCase()).slice(-5);
    if (typed === 'money') { typed = ''; open(); }
  });
  var taps = 0, tapT = 0;
  document.addEventListener('click', function (e) {
    if (!e.target.closest || !e.target.closest('.km,.brand,[data-dream]')) return;
    taps++; clearTimeout(tapT); tapT = setTimeout(function () { taps = 0; }, 1500);
    if (taps >= 5) { taps = 0; e.preventDefault(); open(); }
  }, true);

  // press and hold (finger or mouse) on the Money Making Button or the K logo: a lime ring fills, then the cartoon plays
  var HOLD = 900, holdT = 0, held = null, swallow = false;
  var hs = document.createElement('style');
  hs.textContent = '#pay,.km,[data-dream]{-webkit-touch-callout:none;-webkit-user-select:none;user-select:none}' +
    '.md-hold{transition:box-shadow ' + HOLD + 'ms linear,transform .2s;box-shadow:0 0 0 10px rgba(198,244,50,.55)!important;transform:scale(.94)}' +
    'svg.md-hold{box-shadow:none!important;filter:drop-shadow(0 0 14px rgba(198,244,50,.9))}';
  document.head.appendChild(hs);
  function holdTarget(e) { return e.target.closest && e.target.closest('#pay,.km,[data-dream]'); }
  function endHold() { clearTimeout(holdT); if (held) held.classList.remove('md-hold'); held = null; }
  document.addEventListener('pointerdown', function (e) {
    var t = holdTarget(e); if (!t || (e.button && e.button !== 0)) return;
    endHold(); held = t; t.classList.add('md-hold');
    holdT = setTimeout(function () { endHold(); swallow = true; open(); setTimeout(function () { swallow = false; }, 800); }, HOLD);
  }, true);
  ['pointerup', 'pointercancel', 'pointerleave', 'dragstart'].forEach(function (n) { document.addEventListener(n, function (e) { if (n !== 'pointerleave' || e.target === held) endHold(); }, true); });
  document.addEventListener('contextmenu', function (e) { if (holdTarget(e)) e.preventDefault(); }, true);
  // the click that ends a long press must not also open the Money Making Button dialog
  document.addEventListener('click', function (e) { if (swallow && holdTarget(e)) { e.preventDefault(); e.stopPropagation(); swallow = false; } }, true);

  window.KnowDream = { open: open, close: close };
})();
