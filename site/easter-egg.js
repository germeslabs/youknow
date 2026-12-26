/* Easter egg: a 15 second 3D cartoon. AI agents earn all the money there is and buy the Earth, the planets and the galaxies,
   because the prompt of the AGI behind them is missing the word "don't".
   Opens on a press-and-hold of the logo or of the Connect button in the header, when someone types  money,
   taps the logo five times, or calls window.KnowEgg.open(). Esc, a click or the close button ends it. Standalone, no libraries. */
(function () {
  var TARGET = '#pay,.brand,.km', HOLD = 900;
  var css = '.egg{position:fixed;inset:0;z-index:200;background:#0F0F36;opacity:0;visibility:hidden;pointer-events:none;transition:opacity .3s,visibility .3s}' +
    '.egg.open{opacity:1;visibility:visible;pointer-events:auto;transition:opacity .3s}' +
    '.egg video{width:100%;height:100%;object-fit:contain;display:block}' +
    '.egg button{position:absolute;top:calc(16px + env(safe-area-inset-top));right:16px;width:44px;height:44px;border-radius:22px;border:2px solid #17174A;background:#F4F7F6;color:#17174A;font:24px/1 sans-serif;cursor:pointer}' +
    TARGET + '{-webkit-touch-callout:none;-webkit-user-select:none;user-select:none}' +
    '.egg-hold{transform:scale(.94)!important;filter:drop-shadow(0 0 14px #F0A21E);transition:transform ' + HOLD + 'ms,filter ' + HOLD + 'ms!important}';
  var style = document.createElement('style'); style.textContent = css; document.head.appendChild(style);

  var root = null, video, silent = false, back = null, closing = 0, music = false;
  function isOpen() { return !!root && root.classList.contains('open'); }

  // Called early in a long press, so that the video loads while the finger is still down
  function prepare() {
    if (!root) {
      root = document.createElement('div'); root.className = 'egg';
      root.setAttribute('role', 'dialog'); root.setAttribute('aria-modal', 'true');
      root.setAttribute('aria-label', 'A short cartoon: AI agents buy the whole universe, because their prompt says Make money, buy everything. A human says: Oops, I forgot the word don\'t. The end card: youknow, prompt responsibly');
      root.innerHTML = '<video src="/video/easter-egg.mp4" playsinline preload="auto"></video><button type="button" aria-label="Close">\u00d7</button>';
      document.body.appendChild(root);
      video = root.querySelector('video');
      video.addEventListener('ended', function () { closing = setTimeout(close, 1500); });
      root.addEventListener('pointerdown', function () { silent = video.muted; });
      root.addEventListener('click', function (e) {
        // If the phone kept the video silent, the first tap turns the sound on instead of closing
        if (silent && e.target.tagName !== 'BUTTON') { silent = false; video.muted = false; } else close();
      });
    }
  }

  function open() {
    if (isOpen()) return;
    prepare(); clearTimeout(closing);
    back = document.activeElement;
    var sound = document.getElementById('sound');
    music = !!sound && sound.getAttribute('aria-pressed') === 'true';
    if (music) sound.click();
    document.querySelectorAll('video').forEach(function (v) { if (v !== video) v.pause(); });
    var pitch = document.querySelector('#pitch iframe'); // the pitch plays in a YouTube player
    if (pitch) pitch.contentWindow.postMessage('{"event":"command","func":"pauseVideo","args":[]}', 'https://www.youtube-nocookie.com');
    root.classList.add('open'); document.documentElement.style.overflow = 'hidden';
    root.querySelector('button').focus({ preventScroll: true });
    try { video.currentTime = 0; } catch (e) {}
    video.muted = false;
    video.play().catch(function () {
      // A phone allows sound only after the finger is lifted: start silent and turn the sound on then
      if (!isOpen()) return;
      video.muted = true;
      video.play().catch(function () {});
      addEventListener('pointerup', function () { if (isOpen()) video.muted = false; }, { once: true });
    });
  }

  function close() {
    if (!isOpen()) return;
    clearTimeout(closing); video.pause();
    root.classList.remove('open'); document.documentElement.style.overflow = '';
    if (back && back.focus) back.focus({ preventScroll: true });
    if (music) document.getElementById('sound').click();
  }

  var typed = '';
  // Before the page's own keys, which move between the slides
  addEventListener('keydown', function (e) {
    if (isOpen()) {
      if (e.key === 'Escape') close();
      if (e.key === 'Tab') { e.preventDefault(); root.querySelector('button').focus(); }
      if (!e.metaKey && !e.ctrlKey) e.stopPropagation();
      return;
    }
    if (/^(INPUT|TEXTAREA)$/.test(e.target.tagName) || e.metaKey || e.ctrlKey || e.altKey || e.key.length !== 1) return;
    typed = (typed + e.key.toLowerCase()).slice(-5);
    if (typed === 'money') { typed = ''; open(); }
  }, true);

  function target(e) { return e.target.closest && e.target.closest(TARGET); }
  var timer = 0, loading = 0, held = null, swallow = false, taps = 0, tapTimer = 0;
  function release() { clearTimeout(timer); clearTimeout(loading); if (held) held.classList.remove('egg-hold'); held = null; }
  document.addEventListener('pointerdown', function (e) {
    swallow = false;
    var t = target(e);
    if (!t || e.button || isOpen()) return;
    release(); held = t; t.classList.add('egg-hold');
    loading = setTimeout(prepare, 250); // an ordinary click does not load the video
    timer = setTimeout(function () { release(); swallow = true; open(); }, HOLD);
  }, true);
  ['pointerup', 'pointercancel'].forEach(function (n) {
    document.addEventListener(n, function () {
      if (!swallow) return;
      setTimeout(function () { swallow = false; if (isOpen()) root.querySelector('button').focus({ preventScroll: true }); }, 400);
    }, true);
  });
  ['pointerup', 'pointercancel', 'dragstart'].forEach(function (n) { document.addEventListener(n, release, true); });
  document.addEventListener('contextmenu', function (e) { if (held || swallow) e.preventDefault(); }, true);
  document.addEventListener('click', function (e) {
    // The click that ends a long press must not follow the link or close the video
    if (swallow && e.isTrusted && e.detail) { swallow = false; e.preventDefault(); e.stopPropagation(); return; }
    var t = target(e);
    if (!t || t.id === 'pay') return;
    taps++; clearTimeout(tapTimer); tapTimer = setTimeout(function () { taps = 0; }, 1500);
    if (taps >= 5) { taps = 0; e.preventDefault(); open(); }
  }, true);

  window.KnowEgg = { open: open, close: close };
})();
