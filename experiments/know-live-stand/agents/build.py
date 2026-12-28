"""Puts the fonts, the logo and the app icons into panel.html, so that it needs no internet"""
from pathlib import Path
here=Path(__file__).resolve().parent; b=here.parents[1]/'know-design'/'stand-live'/'build.py'; src=b.read_text(encoding='utf-8'); env={'__file__':str(b)}; exec(src[:src.index("out = design.parent")],env)
t=(here/'panel-source.html').read_text(encoding='utf-8')
for a,v in (('/*FONTS*/',env['read'](env['app']/'fonts.css')),('<!--LOGO-->',env['logo']),('/*ICONS*/{}',env['icons'])): assert t.count(a)==1,a; t=t.replace(a,v)
(here/'panel.html').write_text(t,encoding='utf-8',newline='\n')
