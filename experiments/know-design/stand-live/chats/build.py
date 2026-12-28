"""Chats and an empty stage: five layouts, Desktop/know-live-stand/chats/l1..l5.html (?s=hook changes the stage)"""
from pathlib import Path
here=Path(__file__).resolve().parent; b=here.parent/'build.py'; src=b.read_text(encoding='utf-8'); env={'__file__':str(b)}
exec(src[:src.index("out = design.parent")],env)
read,app,design=env['read'],env['app'],env['design']; out=design.parent/'know-live-stand'/'chats'
LOGO='<svg class="logo" viewBox="1960 0 2728 830"><use href="#logo" width="4688" height="1024"/></svg>'
import json
for i in range(1,6):
    css,js=read(here/f'l{i}.txt').split('=====')
    (out/f'l{i}.html').write_text(f'''<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>Know stand, chats {i}</title><style>{read(app/'fonts.css')}
{read(here/'base.css')}{read(here/'kit.css')}{css}</style></head><body><svg width="0" height="0" style="position:absolute">{env['logo']}{read(design/'stand-source'/'qr.svg.txt')}</svg>
<script>const ICON={env['icons']};const ic=k=>`<img src="${{ICON[k]}}" alt="">`;const LOGO={json.dumps(LOGO)},QR=x=>`<div class="qr ${{x||''}}">`+{json.dumps(env['qr'])}+'</div>';const S=d=>new URLSearchParams(location.search).get('s')||d;
{read(here/'kit.js')}{js}</script></body></html>''',encoding='utf-8',newline='\n')
