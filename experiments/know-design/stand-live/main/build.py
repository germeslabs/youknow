"""Builds the stand: Desktop/know-live-stand/stand.html, also copied to Desktop/know-demo-stand.html"""
from pathlib import Path
here=Path(__file__).resolve().parent; b=here.parent/'build.py'; src=b.read_text(encoding='utf-8'); env={'__file__':str(b)}
exec(src[:src.index("out = design.parent")],env)
read,app,design=env['read'],env['app'],env['design']
import re
qrs=read(design/'stand-source'/'qr-site.svg.txt'); code='<svg viewBox="0 0 29 29" aria-hidden="true"><use href="#qr-code"/></svg>'; assert 'id="qr"' in qrs
import json
ag=design.parent/'know-live-stand'/'agents'; play=json.loads(read(ag/'strategies-default.json')); plan={n:f"Hi, I'm {o}. {t} {play[n]}" for n,(o,t) in json.loads(read(ag/'legends.json')).items()}
page=f'''<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>Know live</title><meta name="viewport" content="width=device-width,initial-scale=1">
<style>
{read(app/'fonts.css')}{read(here/'main.css')}</style></head><body>
<svg width="0" height="0" style="position:absolute" aria-hidden="true">{env['logo']}{qrs.replace('id="qr"','id="qr-code"')}</svg>
<main id="stage" class="sim"><div id="top"><svg class="logo" viewBox="1960 0 2728 830" role="img" aria-label="Know"><use href="#logo" width="4688" height="1024"/></svg><p><i></i><span id="label">Connecting</span></p><span id="who"></span></div>
<canvas id="plot"></canvas><section id="show"></section><button id="qr" aria-label="Show a large QR code">{code}<span><b>Scan to join</b><small>youknow.markets</small></span></button>
<nav id="nav"><button id="prev" aria-label="Previous slide"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7"/></svg></button><button id="next" aria-label="Next slide"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M9 5l7 7-7 7"/></svg></button><button id="more" aria-label="What is on this slide"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg></button></nav><div id="menu" role="menu" hidden></div><div id="wins"></div><section id="all"><div class="row" id="sellers"></div><div class="row" id="buyers"></div></section><div id="flow" aria-hidden="true"></div><div id="frame" hidden><i data-x="0" data-y="0"></i><i data-x="1" data-y="0"></i><i data-x="0" data-y="1"></i><i data-x="1" data-y="1"></i></div><button id="big" hidden aria-label="Close the large QR code">{code}<span><b>Scan to join</b><small>youknow.markets</small></span></button></main>
<script>
const ICON = {env['icons']};
globalThis.PLAN = {json.dumps(plan)};
{read(here/'main.js')}{read(here/'sim.js')}</script></body></html>
'''
import hashlib; page=page.replace('globalThis.PLAN =',f"globalThis.BUILD='{hashlib.md5(page.encode()).hexdigest()[:10]}'; globalThis.PLAN =",1)
for p in (design.parent/'know-live-stand'/'stand.html',): p.write_text(page,encoding='utf-8',newline='\n')
print(len(page))
