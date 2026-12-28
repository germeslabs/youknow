# Deep links: ?s=<step id> opens the prototype in the state of that step.
import json
from screens import S
def add(app):
    tab='{'+','.join('%s:[%s,{%s},%s]'%(k,json.dumps(v[0]),v[1],json.dumps(v[2])) for k,v in S.items())+'}'
    a=app.replace('<head>','<head><script>/* ?s=<step> opens the app in the state of that step of journey.html */\nconst STEPS='+tab+';\nconst STEP=STEPS[new URLSearchParams(location.search).get("s")],OWN=STEP&&(!location.hash||location.hash==="#"+STEP[0]);if(OWN)location.hash=STEP[0]</script>',1)
    assert a!=app; i=a.rindex('</body>')
    return a[:i]+'<script>if(OWN){const T=setTimeout;window.setTimeout=()=>0;__t.set(STEP[1]);for(const c of STEP[2])document.querySelector(c).click();window.setTimeout=T}</script>\n'+a[i:]
