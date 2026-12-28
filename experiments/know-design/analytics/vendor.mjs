// Takes the fonts, the logo, the coin marks and the drawing code out of the current prototype. Run it once.
import fs from 'fs';
const L=fs.readFileSync(process.argv[2],'utf8').split(/\r?\n/),dir=new URL('./vendor/',import.meta.url);
const at=(re,from=0)=>{const i=L.findIndex((s,k)=>k>=from&&re.test(s));if(i<0)throw Error(String(re));return i};
fs.writeFileSync(new URL('fonts.css',dir),L.filter(s=>/^@font-face/.test(s)).join('\n'));
const svg=L[at(/<symbol id="logo"/)],sym=svg.match(/<symbol id="logo"[\s\S]*?<\/symbol>/);if(!sym)throw Error('logo');
fs.writeFileSync(new URL('logo.svg.html',dir),`<svg width="0" height="0" style="position:absolute" aria-hidden="true">${sym[0]}</svg>`);
const a=at(/^const TAU = /),b=at(/^const cv=/),lg=L.find(s=>/LG=\{/.test(s)),m=lg.match(/LG=(\{[^}]*\})/);
const bv=L.map(s=>s.match(/\bbv\(c,w,h[\s\S]*/)).find(Boolean);
fs.writeFileSync(new URL('press.js',dir),`const LG=${m[1]};\n${L.slice(a,b).join('\n')}\n`);
console.log(a,b,Object.keys(JSON.parse(m[1])).join(),bv?'bv inside: '+bv[0].slice(0,300):'no bv');
