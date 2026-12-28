"""Builds the five variants of the live stand (Desktop/know-live-stand/v1.html ... v5.html)."""
from pathlib import Path
import re
here = Path(__file__).resolve().parent; src = (here.parent / 'build.py').read_text(encoding='utf-8'); env = {'__file__': str(here.parent / 'build.py')}
exec(src[:src.index("out = design.parent")], env)
read, app, design = env['read'], env['app'], env['design']; out = design.parent / 'know-live-stand'
BADGE = '<span class="badge"><i></i><span id="label">Connecting</span></span><span id="who"></span>'; LOGO = '<svg class="logo" viewBox="1960 0 2728 830" role="img" aria-label="Know"><use href="#logo" width="4688" height="1024"/></svg>'
for i in (1, 2, 3, 4, 5, '5a', '5b', '5c', 'c1', 'c2', 'c3', 'r1', 'r2'):
    f = i if str(i)[0] in 'cr' else f'v{i}'; css = read(here / 'real.css') if str(i)[0] == 'r' else read(here / 'chat.css') + read(here / f'{f}.css') if str(i)[0] == 'c' else read(here / f'v{str(i)[0]}.css')
    js = read(here / f'{f}.js').replace('/*chat*/', read(here / 'chat.js')).replace('/*real*/', read(here / 'real.js')).replace('/*lib*/', read(here / 'lib5.js'))
    body = re.search(r'html: `(.*?)`', js, re.S)[1].replace('@brand@', LOGO + BADGE).replace('@badge@', BADGE).replace('@qr@', f'<button id="qr" aria-label="Show a large QR code">{env["qr"]}</button>')
    js = re.sub(r'\s*html: `.*?`,', '', js, count=1, flags=re.S)
    (out / f'{f}.html').write_text(f'''<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>Know live, variant {i}</title><meta name="viewport" content="width=device-width,initial-scale=1">
<style>
{read(app / 'fonts.css')}{read(here.parent / 'page.css')}{read(here / 'common.css')}{css}</style></head><body>
<svg width="0" height="0" style="position:absolute" aria-hidden="true">{env['logo']}{read(design / 'stand-source' / 'qr.svg.txt')}</svg>
<main id="stage" class="sim">{body}<button id="big" hidden aria-label="Close the large QR code">{env['qr']}</button></main>
<script>
{env['press']}
const ICON = {env['icons']};
{js}
{read(here / 'core.js')}
{read(here.parent / 'sim.js')}
</script></body></html>
''', encoding='utf-8', newline='\n')
print('built 5 variants')
