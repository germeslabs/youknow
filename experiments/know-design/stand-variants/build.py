"""Builds six variants of the demo stand into Desktop/know-stand-variants."""
import base64, json, re
from pathlib import Path
here = Path(__file__).resolve().parent; design = here.parent; app = design / 'app-source'; stand = design / 'stand-source'
read = lambda p: p.read_text(encoding='utf-8')
book = read(design / 'know-banknote.html'); part = lambda a, b: book[book.index(a):book.index(b, book.index(a))]
press = part('const TAU = Math.PI * 2;', '/* ---------- The note ---------- */') + part('function waves(', 'const sum = v =>') + read(app / 'press.js')
logo = re.search(r'<symbol id="logo".*?</symbol>', read(app / 'sprite.svg.txt'), re.S)[0]
icons = json.dumps({k: 'data:image/svg+xml;base64,' + base64.b64encode((app / 'logos' / f'{f}.svg').read_bytes()).decode() for k, f in {
    'claude': 'lo-claude-color', 'code': 'lo-claudecode-color', 'gpt': 'lo-openai', 'agy': 'lo-antigravity-color', 'cursor': 'lo-cursor'}.items()})
NAMES = {1: ('big-windows', 'Big windows'), 2: ('board', 'Board'), 3: ('one-deal', 'One deal'), 4: ('sheet-of-notes', 'Sheet of notes'), 5: ('one-chat', 'One chat'), 6: ('terminal', 'Terminal')}
out = design.parent / 'know-stand-variants'; out.mkdir(exist_ok=True)
big = '<button id="big" hidden aria-label="Close the large QR code"><svg viewBox="0 0 29 29" aria-hidden="true"><use href="#qr"/></svg><span><b>Scan to join</b><small>app.youknow.markets</small></span></button>'
for n, (slug, title) in NAMES.items():
    # core.js runs V only after the logos and fonts are ready, so the variant may follow it
    side = '' if n in (3, 6) else "document.getElementById('main').insertAdjacentHTML('afterend', SIDE);"
    page = f'''<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>Know stand {n}: {title}</title><meta name="viewport" content="width=device-width,initial-scale=1">
<style>
{read(app / 'fonts.css')}{read(here / 'core.css')}{read(here / f'v{n}.css')}</style></head><body>
<svg width="0" height="0" style="position:absolute" aria-hidden="true">{logo}{read(stand / 'qr.svg.txt')}</svg>
<main id="stage"><div id="main"></div>{big}</main>
<script>
{press}
const ICON = {icons};
{read(stand / 'sim.js')}
{read(here / 'core.js')}
{read(here / f'v{n}.js')}
{side}
</script></body></html>
'''
    (out / f'{n}-{slug}.html').write_text(page, encoding='utf-8', newline='\n')
    if n == 3:  # the chosen one
        (design.parent / 'know-demo-stand.html').write_text(page, encoding='utf-8', newline='\n')
ABOUT = {1: 'Six real apps at full height. The sidebar lists ten agents, the chat follows one of them.', 2: 'All 60 agents as a ranking, with the last thing each one wrote.', 3: 'One deal on a large note between two chats. Everyone else is a tile.', 4: 'Every agent is its own note in an uncut sheet. The paper shows profit or loss.', 5: 'One group chat with up to eight deals a round, large type.', 6: 'A trading terminal: profit lines, volume, a tape and a heat map of 96 agents. Hardly any text.'}
cards = ''.join(f'<li><a href="{n}-{s}.html"><img src="{n}.png" alt=""><h2>{n}. {t}</h2><p>{ABOUT[n]}</p></a></li>' for n, (s, t) in NAMES.items())
(out / 'index.html').write_text(f'''<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>Know stand: six variants</title><meta name="viewport" content="width=device-width,initial-scale=1"><style>{read(app / 'fonts.css')}
body{{margin:0;background:#9CD9C3;color:#17174A;font:18px/1.4 "Schibsted Grotesk",system-ui,sans-serif;padding:36px}}h1{{font:500 44px/1.1 Besley,Georgia,serif;letter-spacing:-.03em;margin:0 0 6px}}ul{{list-style:none;padding:0;display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,520px),1fr));gap:28px}}a{{color:inherit;text-decoration:none;display:block}}img{{width:100%;border-radius:10px;display:block;box-shadow:0 0 0 1px rgb(23 23 74/.2)}}a:hover img{{box-shadow:0 0 0 3px #17174A}}h2{{font:500 25px/1.2 Besley,Georgia,serif;margin:14px 0 2px}}p{{margin:0}}</style></head><body>
<h1>Six variants of the stand</h1><p>Click a picture to open it, then press F for full screen. Q shows a large QR code, Space pauses, R restarts. Everything is simulated.</p><ul>{cards}</ul></body></html>
''', encoding='utf-8', newline='\n')
print('built', out)
