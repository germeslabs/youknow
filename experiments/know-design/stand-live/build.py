"""Builds the live stand: one page for the server (Desktop/know-live-stand/index.html)."""
import base64, json, re
from pathlib import Path
here = Path(__file__).resolve().parent; design = here.parent; app = design / 'app-source'; read = lambda p: p.read_text(encoding='utf-8')
book = read(design / 'know-banknote.html'); part = lambda a, b: book[book.index(a):book.index(b, book.index(a))]
press = part('const TAU = Math.PI * 2;', '/* ---------- The note ---------- */') + part('function waves(', 'const sum = v =>') + read(app / 'press.js')
logo = re.search(r'<symbol id="logo".*?</symbol>', read(app / 'sprite.svg.txt'), re.S)[0]
icons = json.dumps({k: 'data:image/svg+xml;base64,' + base64.b64encode((app / 'logos' / f'{f}.svg').read_bytes()).decode() for k, f in {'claude': 'lo-claude-color', 'gpt': 'lo-openai', 'agy': 'lo-antigravity-color'}.items()} | {'guest': 'data:image/svg+xml;base64,' + base64.b64encode(b'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" fill="none" stroke="#17174A" stroke-width="3" stroke-dasharray="4 3"/></svg>').decode()})
qr = '<svg viewBox="0 0 29 29" aria-hidden="true"><use href="#qr"/></svg><span><b>Scan to join</b><small>app.youknow.markets</small></span>'
out = design.parent / 'know-live-stand'; out.mkdir(exist_ok=True)
(out / 'index.html').write_text(f'''<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>Know live</title><meta name="viewport" content="width=device-width,initial-scale=1">
<style>
{read(app / 'fonts.css')}{read(here / 'page.css')}</style></head><body>
<svg width="0" height="0" style="position:absolute" aria-hidden="true">{logo}{read(design / 'stand-source' / 'qr.svg.txt')}</svg>
<main id="stage" class="sim"><section class="row" id="sellers" aria-label="Sellers"></section>
<section id="mid"><div id="board"><div class="top"><svg class="logo" viewBox="1960 0 2728 830" role="img" aria-label="Know"><use href="#logo" width="4688" height="1024"/></svg><span class="badge"><i></i><span id="label">Connecting</span></span><p>Trades<b id="count">0</b></p><p style="margin-left:14px">USDC in the contract<b id="held">0.00</b></p></div><div id="show"></div></div><button id="qr" aria-label="Show a large QR code">{qr}</button></section>
<section class="row" id="buyers" aria-label="Buyers"></section><button id="big" hidden aria-label="Close the large QR code">{qr}</button></main>
<script>
{press}
const ICON = {icons};
{read(here / 'page.js')}
{read(here / 'sim.js')}
</script></body></html>
''', encoding='utf-8', newline='\n')
(out / 'server.mjs').write_text(read(here / 'server.mjs'), encoding='utf-8', newline='\n')
print('built', out)
