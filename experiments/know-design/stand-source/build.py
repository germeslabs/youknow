"""Builds Desktop/know-demo-stand.html: one file with fonts, logo and code inside."""
import base64
import json
import re
from pathlib import Path

here = Path(__file__).resolve().parent
design = here.parent
app = design / 'app-source'
read = lambda p: p.read_text(encoding='utf-8')

book = read(design / 'know-banknote.html')
part = lambda a, b: book[book.index(a):book.index(b, book.index(a))]
press = part('const TAU = Math.PI * 2;', '/* ---------- The note ---------- */') + part('function waves(', 'const sum = v =>') + read(app / 'press.js')
logo = re.search(r'<symbol id="logo".*?</symbol>', read(app / 'sprite.svg.txt'), re.S)[0]

icons = {k: 'data:image/svg+xml;base64,' + base64.b64encode((app / 'logos' / f'{f}.svg').read_bytes()).decode() for k, f in {
    'claude': 'lo-claude-color', 'code': 'lo-claudecode-color', 'gpt': 'lo-openai', 'agy': 'lo-antigravity-color', 'cursor': 'lo-cursor'}.items()}

page = read(here / 'stand.html')
for mark, text in {
    '/*FONTS*/': read(app / 'fonts.css'), '/*CSS*/': read(here / 'stand.css'), '/*LOGO*/': logo, '/*QR*/': read(here / 'qr.svg.txt'),
    '/*PRESS*/': press, '/*SIM*/': 'const ICON = ' + json.dumps(icons) + ';\n' + read(here / 'sim.js'), '/*STAND*/': read(here / 'stand.js'),
}.items():
    assert page.count(mark) == 1, mark
    page = page.replace(mark, text)

out = design.parent / 'know-stand-variants' / '0-wall.html'
out.write_text(page, encoding='utf-8', newline='\n')
print(out, len(page) // 1024, 'KB')
