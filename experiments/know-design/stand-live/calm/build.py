"""Interfaces: five layouts with real looking app windows, Desktop/know-live-stand/ui30/u1..u5.html"""
from pathlib import Path
import json,base64
here=Path(__file__).resolve().parent; b=here.parent/'build.py'; src=b.read_text(encoding='utf-8'); env={'__file__':str(b)}
exec(src[:src.index("out = design.parent")],env)
read,app,design=env['read'],env['app'],env['design']; out=design.parent/'know-live-stand'/'calm'
LOGO='<svg class="logo" viewBox="1960 0 2728 830"><use href="#logo" width="4688" height="1024"/></svg>'
eth='<img src="data:image/svg+xml;base64,'+base64.b64encode((app/'logos'/'w3-ETH.svg').read_bytes()).decode()+'" alt="">'
for i in range(1,5):
    css,js=read(here/f'u{i}.txt').split('=====')
    (out/f'u{i}.html').write_text(f'''<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>Know stand, interface {i}</title><style>{read(app/'fonts.css')}
{read(here/'kit.css')}{read(here/'calm.css')}{css}</style></head><body><svg width="0" height="0" style="position:absolute">{env['logo']}{read(design/'stand-source'/'qr.svg.txt')}</svg>
<script>const ICON={env['icons']};const ic=k=>`<img src="${{ICON[k]}}" alt="">`,ETH={json.dumps(eth)},LOGO={json.dumps(LOGO)},QR=c=>`<div class="qr" style="${{c||''}}">`+{json.dumps(env['qr'])}+'</div>';
{read(here/'kit.js')}{read(here/'calm.js')}{js}</script></body></html>''',encoding='utf-8',newline='\n')
