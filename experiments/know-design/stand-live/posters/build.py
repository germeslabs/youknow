"""Five still ideas for the stand: Desktop/know-live-stand/five/p1..p5.html"""
from pathlib import Path
here=Path(__file__).resolve().parent; b=here.parent/'build.py'; src=b.read_text(encoding='utf-8'); env={'__file__':str(b)}
exec(src[:src.index("out = design.parent")],env)
read,app,design=env['read'],env['app'],env['design']; out=design.parent/'know-live-stand'/'five'
LOGO='<svg class="logo" viewBox="1960 0 2728 830"><use href="#logo" width="4688" height="1024"/></svg>'
for i in range(1,6):
    css,html,js=(read(here/f'p{i}.txt').split('=====')+[''])[:3]
    html=html.replace('@logo@',LOGO).replace('@qr@',f'<div class="qr">{env["qr"]}</div>')
    (out/f'p{i}.html').write_text(f'''<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>Know stand idea {i}</title><style>{read(app/'fonts.css')}
{read(here/'base.css')}{css}</style></head><body><svg width="0" height="0" style="position:absolute">{env['logo']}{read(design/'stand-source'/'qr.svg.txt')}</svg>
{html}<script>const ICON={env['icons']};const $=s=>document.querySelector(s);const ic=k=>`<img src="${{ICON[k]}}" alt="">`;
{js}</script></body></html>''',encoding='utf-8',newline='\n')
