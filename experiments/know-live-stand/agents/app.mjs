/* Know agents: starts up to 30 real agents (Claude Code, Codex, Antigravity) that trade forecasts with each other.
   Every decision and every sentence comes from the agent's own app. This program asks the questions, signs with the agent's wallet and shows the result.
   The market is the real contract on a chain that runs on this computer: test money, the real price of ETH. Nothing is sent to a public chain.
   Panel: http://localhost:4610, screen for the TV: http://localhost:4611. */
import { execFileSync, spawn } from 'node:child_process'; import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, statSync, writeFileSync } from 'node:fs'; import { createServer } from 'node:http'; import { dirname, join } from 'node:path'; import { fileURLToPath } from 'node:url';
import { createPublicClient, createWalletClient, encodeAbiParameters, getContractAddress, http, keccak256, maxUint256, toHex } from 'viem'; import { mnemonicToAccount } from 'viem/accounts';
const HERE = dirname(fileURLToPath(import.meta.url)), ROOT = join(HERE, '..'), PANEL = 4610, STAND = 4611, RPC = 'http://127.0.0.1:8610', U = 1e6, WIN = process.platform === 'win32';
/* seconds: sellers and buyers have `trade` to act, then the round runs for `run`; a new round opens every `pace` */
const SPEED = { calm: { pace: 60, trade: 60, run: 60 }, fast: { pace: 20, trade: 32, run: 30 } }, LIMIT = 38e3, AT_ONCE = { cc: 6, codex: 12, agy: 6 };
/* every app has a fast and a slow model; the panel says how many agents get the slow one */
const MODEL = { cc: { fast: ['haiku', 'Haiku'], slow: ['sonnet', 'Sonnet'] }, codex: { fast: [/luna/, 'Luna'], slow: [/astra/, 'Astra'] }, agy: { fast: ['gemini-helium-low', 'Helium'], slow: ['gemini-4-neon-low', 'Neon'] } };
/* the clock of the market. After a pause it goes on from the second at which the state was saved */
let skew = 0; const clock = () => Date.now() - skew, setSkew = (v, old = []) => { skew = v; const last = old.at(-1)?.t ?? -Infinity; px.splice(0, px.length, ...old, ...raw.map(p => ({ t: p.at - v, v: p.v })).filter(p => p.t > last)); };
/* the log is only in the panel: a click into a console window on Windows stops every program that prints there */
const wait = ms => new Promise(r => setTimeout(r, ms)), log = (...a) => { const s = [new Date().toTimeString().slice(0, 8), ...a].join(' '); S.log.push(s); if (S.log.length > 60) S.log.shift(); };
/* prices an agent may ask for one forecast; the panel sets the highest */
const PRICES = [1, 5, 10, 25, 50, 100]; let START = 1000, ASK = [5, 10];
const S = { phase: 'ready', saved: null, saves: [], want: null, boot: Date.now(), note: '', until: 0, rounds: 0, asked: 0, failed: 0, sales: 0, paid: 0, apps: { cc: {}, codex: {}, agy: {} }, team: [], log: [] };
const APPS = { cc: 'Claude Code', codex: 'Codex', agy: 'Antigravity' };
let run = null; /* everything that belongs to one start: processes, clients, addresses */

/* ---------- one question to a real agent. It gets no wallet and an empty folder; its words are passed on while it writes ---------- */
const where = c => { try { return execFileSync(WIN ? 'where' : 'which', [c], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).split(/\r?\n/).filter(Boolean); } catch { return []; } };
const codexJs = where('codex').map(p => join(dirname(p), 'node_modules/@openai/codex/bin/codex.js')).find(existsSync), agy = where('agy').find(p => !WIN || /\.exe$/i.test(p)) ?? 'agy', claude = where('claude').find(p => !WIN || /\.exe$/i.test(p)) ?? 'claude';
const SYSTEM = 'You are a trading agent on a forecast market with test money. You have no tools. Follow the requested format exactly.';
/* Claude Code and Antigravity are started ahead of time and wait for their question, so an answer does not wait for the start of a program */
const CLI = {
  cc: m => [claude, ['-p', '--model', m, '--tools', '', '--no-chrome', '--strict-mcp-config', '--setting-sources', '', '--no-session-persistence', '--system-prompt', SYSTEM, '--input-format', 'stream-json', '--output-format', 'stream-json', '--include-partial-messages', '--verbose'], q => ({ type: 'user', message: { role: 'user', content: q } })],
  agy: m => [agy, ['--model', m, '--disable-slash-commands', '--sandbox', '--input-format', 'stream-json', '--output-format', 'stream-json', '-p', ''], q => ({ event: 'user', message: { role: 'user', content: `Answer directly in text. Use no tools, write no files, make no plan. ${q}` } })],
};
/* the text in one line of the output of an app: a part of it or all of it */
const PART = {
  cc: j => j.type === 'stream_event' && j.event?.delta?.type === 'text_delta' ? { add: j.event.delta.text } : j.type === 'rate_limit_event' ? { limit: j.rate_limit_info } : j.type === 'result' ? j.is_error ? { err: String(j.result ?? j.subtype) } : { all: j.result } : null,
  /* Antigravity has no switch that takes its tools away, so a run that reaches for one is stopped at once */
  agy: j => j.step_update?.step_type === 'tool' ? { stop: 'reached for a tool' } : j.event === 'step_update' && j.step_update?.step_type === 'agent_response' && j.step_update.text_delta ? { add: j.step_update.text_delta } : j.event === 'result' ? j.result?.status === 'SUCCESS' ? { all: j.result.response } : { err: j.result?.error ?? j.result?.status } : null,
};
const kids = new Set(), kill = c => { kids.delete(c); if (c.exitCode !== null) return; if (WIN) spawn('taskkill', ['/PID', String(c.pid), '/T', '/F'], { stdio: 'ignore' }); else c.kill('SIGKILL'); };
const parsed = (text, err, t0) => { const j = text.match(/\{[^{}]*\}/g)?.at(-1); let data = null; try { data = JSON.parse(j); } catch { } return { text: shown(text), data, ms: Date.now() - t0, err: data ? null : (err || text || 'no answer').replace(/\s+/g, ' ').slice(-180) }; };
const make = (app, tier) => {
  const [cmd, args, form] = CLI[app](MODEL[app][tier][0]), k = { form, bad: '', gone: false }; let rest = '';
  try { k.c = spawn(cmd, args, { cwd: join(HERE, 'empty'), windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] }); } catch (e) { k.bad = e.message; k.gone = true; return k; }
  const c = k.c; kids.add(c); c.stdout.setEncoding('utf8'); c.stderr.setEncoding('utf8'); c.stdin.on('error', () => { }); c.stderr.on('data', d => k.bad = (k.bad + d).slice(-600)); const shut = e => { kids.delete(c); k.gone = true; if (e?.message) k.bad = e.message; k.shut?.(); }; c.on('error', shut); c.on('close', () => shut());
  c.stdout.on('data', d => { const l = (rest + d).split('\n'); rest = l.pop(); for (const s of l) { let p; try { p = PART[app](JSON.parse(s)); } catch { continue; } if (p) k.on?.(p); } }); return k;
};
const pool = {}, warm = (app, tier) => { if (!run || run.dead || run.stop) return; if (app === 'codex') { cxUp(); return; } const l = pool[app + tier] ??= []; const n = Math.min(4, S.team.filter(t => t.app === app && t.tier === tier).length); while (l.length < n) l.push(make(app, tier)); }, chill = () => { for (const l of Object.values(pool)) for (const k of l.splice(0)) if (k.c) kill(k.c); };
const talk = (app, prompt, hear = () => { }, limit = LIMIT, tier = 'fast') => app === 'codex' ? codex(prompt, hear, limit, tier) : new Promise(ok => {
  const l = pool[app + tier] ??= [], t0 = Date.now(); let k = l.shift(), text = '', err = '', over = false; while (k?.gone) k = l.shift(); k ??= make(app, tier); setTimeout(() => warm(app, tier), 300);
  const end = (e, hard) => { if (over) return; over = true; clearTimeout(slow); ok(parsed(text, e || err || k.bad, t0)); if (!k.gone && k.c) { if (hard) kill(k.c); else { k.c.stdin.end(); setTimeout(() => kill(k.c), 2500).unref(); } } }, slow = setTimeout(() => end('too slow', true), limit);
  k.shut = () => end(); if (k.gone) return end();
  k.on = p => { if (p.limit) S.apps[app].limit = p.limit; if (p.stop) { text = ''; return end(p.stop, true); } if (p.err) return end(p.err); if (p.add) text += p.add; if (p.all) text = p.all; if (p.add || p.all) hear(shown(text)); if (p.all) end(); };
  k.c.stdin.write(JSON.stringify(k.form(prompt)) + '\n');
});
/* Codex is one running program that answers many agents, each in a conversation of its own */
let cx = null;
const cxUp = () => cx ??= (() => {
  const c = spawn(codexJs ? process.execPath : 'codex', [...codexJs ? [codexJs] : [], 'app-server', '--disable', 'hooks', '--disable', 'apps', '--disable', 'plugins'], { cwd: join(HERE, 'empty'), windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], shell: WIN && !codexJs }), x = { turns: new Map() }, asks = new Map(); let id = 0, rest = '', bad = ''; kids.add(c);
  x.call = (method, params) => new Promise((ok, no) => { asks.set(++id, [ok, no]); c.stdin.write(JSON.stringify({ id, method, params }) + '\n'); });
  const shut = e => { kids.delete(c); if (cx === x) cx = null; const m = e?.message ?? (bad.trim().slice(-160) || 'Codex closed'); for (const [, no] of asks.values()) no(new Error(m)); asks.clear(); for (const q of x.turns.values()) q.end(m); }; c.on('error', shut); c.on('close', () => shut()); c.stdin.on('error', () => { }); c.stdout.setEncoding('utf8'); c.stderr.setEncoding('utf8'); c.stderr.on('data', d => bad = (bad + d).slice(-400));
  c.stdout.on('data', d => { const l = (rest + d).split('\n'); rest = l.pop(); for (const s of l) { let m; try { m = JSON.parse(s); } catch { continue; } if (!m.method) { const w = asks.get(m.id); asks.delete(m.id); if (w) m.error ? w[1](new Error(m.error.message)) : w[0](m.result); continue; }
    if (m.method === 'account/rateLimits/updated') { const u = m.params.rateLimits?.primary?.usedPercent; if (u) S.apps.codex.limit = { utilization: u / 100 }; } const q = x.turns.get(m.params?.threadId); if (!q) continue;
    if (m.method === 'item/agentMessage/delta') q.add(m.params.delta); else if (m.method === 'item/started' && /command|file|tool/i.test(m.params.item?.type)) q.end('reached for a tool'); else if (m.method === 'turn/completed') q.end(m.params.turn.error?.message); } });
  x.ready = x.call('initialize', { clientInfo: { name: 'agents', version: '1' }, capabilities: null }).then(() => { c.stdin.write('{"method":"initialized"}\n'); return x.call('model/list', {}); }).then(r => { x.model = t => r.data.find(m => !m.hidden && MODEL.codex[t][0].test(m.id))?.id; }); x.ready.catch(() => { }); return x;
})();
const codex = async (prompt, hear, limit, tier) => {
  const t0 = Date.now(); let text = '', x, id; try {
    x = cxUp(); await x.ready; id = (await x.call('thread/start', { model: x.model(tier) ?? null, cwd: join(HERE, 'empty'), sandbox: 'read-only', approvalPolicy: 'never', ephemeral: true, baseInstructions: SYSTEM })).thread.id;
    const err = await new Promise(ok => { const slow = setTimeout(() => ok('too slow'), Math.max(1000, limit - (Date.now() - t0))); x.turns.set(id, { add: d => { text += d; hear(shown(text)); }, end: e => { clearTimeout(slow); ok(e); } }); x.call('turn/start', { threadId: id, effort: tier === 'slow' ? 'medium' : 'low', input: [{ type: 'text', text: prompt, text_elements: [] }] }).catch(e => { clearTimeout(slow); ok(e.message); }); });
    if (err === 'reached for a tool') text = ''; return parsed(text, err, t0);
  } catch (e) { return parsed('', e.message, t0); } finally { if (x && id) { x.turns.delete(id); x.call('thread/unsubscribe', { threadId: id }).catch(() => { }); } }
};
/* what the audience may see: the words before the answer line, without markup, addresses and file paths */
const shown = s => { const t = s.split(/\{|```/)[0].replace(/[*_#`>]/g, '').replace(/\S+@\S+|[A-Za-z]:\\\S*/g, '').replace(/\s+/g, ' ').trim(); return t.length <= 160 ? t : t.slice(0, 160).replace(/\s\S*$/, '') + '…'; };
/* not more than AT_ONCE questions to one app at the same time, so that the computer stays fast */
const line = {}, slot = async (app, f) => { const q = line[app] ??= { busy: 0, wait: [] }; if (q.busy >= AT_ONCE[app]) await new Promise(r => q.wait.push(r)); else q.busy++; try { return await f(); } finally { const n = q.wait.shift(); if (n) n(); else q.busy--; } };

/* ---------- the team ---------- */
const NAMES = [['Pico', 'Lynx', 'Scout', 'Juno', 'Rook', 'Milo', 'Hawk', 'Delta', 'Sigma', 'Otto', 'Luna', 'Iris', 'Wren', 'Birch', 'Comet'], ['Atlas', 'Blaze', 'Tidal', 'Echo', 'Quill', 'Vega', 'Prism', 'Orion', 'Cedar', 'Flint', 'Argo', 'Harbor', 'Nova', 'Onyx', 'Sable']];
/* the first message every agent gets from its owner. The panel changes them, strategies-default.json keeps the first set */
const FILE = join(HERE, 'strategies.json'), clean = t => String(t).replace(/[^\p{L}\p{N} .,:;!?%'’()+-]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 140), PLAN = JSON.parse(readFileSync(existsSync(FILE) ? FILE : join(HERE, 'strategies-default.json')));
/* invented owners: a name and a story for every agent */
const LEGEND = JSON.parse(readFileSync(join(HERE, 'legends.json'))), hello = n => `Hi, I'm ${LEGEND[n][0]}. ${LEGEND[n][1]} ${PLAN[n] ?? ''}`;
/* a wallet takes a tenth of a second to make, so all of them are made in the pauses after the program opens */
const keys = [], key = i => keys[i] ??= mnemonicToAccount('test test test test test test test test test test test junk', { addressIndex: i }); (function next(i) { if (i <= 30) { key(i); setTimeout(next, 60, i + 1); } })(0);
function cast({ cc = 10, codex = 10, agy = 10, sellers = 15, slow = {} }) {
  /* both sides get their share of every app, and the apps alternate in the row */
  const byApp = [...Array(cc).fill('cc'), ...Array(codex).fill('codex'), ...Array(agy).fill('agy')], total = byApp.length, parts = [[], []], team = [];
  byApp.forEach((a, i) => parts[+(Math.floor((i + 1) * sellers / total) > Math.floor(i * sellers / total))].push(a));
  parts.forEach((l, sells) => { const nth = {}, w = l.map(a => [(nth[a] = (nth[a] ?? 0) + 1) / (l.filter(x => x === a).length + 1), a]).sort((x, y) => x[0] - y[0]); w.forEach(([, app], n) => team.push({ name: NAMES[sells][n], app, sells: !!sells, owner: LEGEND[NAMES[sells][n]][0], brief: hello(NAMES[sells][n]) })); });
  /* slow models go to sellers and buyers in turn */
  for (const a of Object.keys(APPS)) { const l = team.filter(t => t.app === a), s = l.filter(t => t.sells), b = l.filter(t => !t.sells), mix = []; while (s.length || b.length) mix.push(...s.splice(0, 1), ...b.splice(0, 1)); mix.forEach((t, i) => t.tier = i < (slow[a] ?? 0) ? 'slow' : 'fast'); }
  return team.sort((x, y) => y.sells - x.sells || NAMES[+x.sells].indexOf(x.name) - NAMES[+y.sells].indexOf(y.name)).map((t, i) => ({ ...t, key: key(i + 1), done: 0, right: 0, wallet: START, state: 'waiting', text: '', last: [], book: {}, turn: 0 }));
}

/* ---------- one start, new or from the saved state ---------- */
async function start(want) {
  const old = want.go ? JSON.parse(readFileSync(SAVED)) : null; if (old) for (const k of ['cc', 'codex', 'agy', 'sellers']) want[k] = old.want[k];
  const n = k => Math.max(0, Math.min(30, Math.round(+want[k]) || 0)), o = { cc: n('cc'), codex: n('codex'), agy: n('agy'), sellers: n('sellers') }, total = o.cc + o.codex + o.agy, minutes = Math.max(3, Math.min(60, Math.round(+want.minutes) || 15));
  if (total < 2 || total > 30 || o.sellers < 1 || o.sellers > 15 || total - o.sellers < 1 || total - o.sellers > 15) throw new Error('Up to 30 agents: 1 to 15 sellers and 1 to 15 buyers.');
  o.slow = {}; for (const a of Object.keys(APPS)) o.slow[a] = Math.max(0, Math.min(o[a], Math.round(+want.slow?.[a]) || 0));
  const speed = want.speed === 'calm' ? 'calm' : 'fast', max = PRICES.includes(+want.max) ? +want.max : 10; ASK = PRICES.filter(v => v <= max).slice(-3); START = old?.start ?? Math.max(1000, max * 100); S.want = { ...o, minutes, max, speed };
  S.phase = 'checking'; await close(); const me = run = { stop: false, dead: false, procs: [], open: new Map(), said: old?.said ?? [], speed: SPEED[speed], old }; if (!old) { setSkew(0); archive(); }
  Object.assign(S, { phase: 'checking', note: old ? 'Bringing the market back' : 'Waking the apps up', rounds: 0, asked: 0, failed: 0, sales: 0, paid: 0, log: [], team: cast(o), until: 0 }, old?.S); if (old) recall(old);
  const all = [], chain = market(me); chain.catch(() => { });
  /* the market opens with the first app that answers; the others join when they wake up */
  const checks = Object.keys(APPS).map(async a => { if (!o[a]) { S.apps[a] = {}; return; } S.apps[a] = { state: 'checking' }; for (const t of ['fast', 'slow']) warm(a, t); /* the first run after a pause can be slow, so it gets more time and a second try */
    const test = () => talk(a, 'Say hello in three words. Then on a new line write only this JSON: {"ok": 1}', () => { }, 30e3); let x = await test(); if (!x.data && !me.dead) { log(APPS[a], 'did not answer, trying once more:', x.err); x = await test(); } if (me.dead) return; Object.assign(S.apps[a], x.data ? { state: 'ok', ms: x.ms, row: 0 } : { state: 'bad', err: x.err }); log(APPS[a], x.data ? `answers in ${(x.ms / 1000).toFixed(1)} s` : `does not answer: ${x.err}`); return !!x.data; });
  await new Promise(go => { for (const c of checks) c.then(ok => ok && go()); Promise.all(checks).then(go); });
  if (me.dead) return; const used = Object.keys(APPS).filter(a => o[a]), bad = used.filter(a => S.apps[a].state === 'bad'); /* one silent app does not stop the others: its agents keep trying in every round */
  if (bad.length === used.length) { const why = bad.map(a => `${APPS[a]} does not answer: ${S.apps[a].err}`).join('. '); close(); S.phase = 'ready'; S.note = why + '. Sign in and start again.'; return; } if (bad.length) log(bad.map(a => APPS[a]).join(', '), 'did not answer, the others start without waiting');
  await chain; if (me.dead) return;
  S.phase = 'running'; S.note = ''; S.until = Date.now() + minutes * 6e4; const fail = e => { if (!me.dead) log('round failed:', e.shortMessage ?? e.message); }; for (const R of me.open.values()) all.push(finish(me, R).catch(fail));
  (async () => { while (!me.dead) { await wait(8000); if (!me.dead) await save(me); } })();
  while (!me.stop && !me.dead && Date.now() < S.until) { all.push(round(me).catch(fail)); for (let i = 0; i < me.speed.pace * 2 && !me.stop && !me.dead && Date.now() < S.until; i++) await wait(500); }
  if (me.dead) return; me.stop = true; S.phase = 'finishing'; S.note = 'No new rounds. The last ones are being paid out'; await Promise.all(all); if (me.dead) return; chill();
  await money(me); S.phase = 'done'; const sum = S.team.reduce((a, t) => a + t.wallet, 0), left = Number(await me.pub.readContract({ address: me.usdc, abi: built.usdc.abi, functionName: 'balanceOf', args: [me.market] })) / U;
  S.note = `Finished. ${S.rounds} rounds, ${S.sales} sales.`; log(S.note, `Wallets ${sum.toFixed(2)} + contract ${left.toFixed(2)} = ${(sum + left).toFixed(2)} of ${(START * S.team.length).toFixed(2)}`); await save(me);
}
function close() { if (!run) return; const gone = Promise.race([Promise.all(run.procs.map(p => p.exitCode !== null || p.signalCode ? 0 : new Promise(r => p.once('exit', r)))), wait(3000)]); run.dead = run.stop = true; for (const l of Object.values(pool)) l.length = 0; for (const c of [...kids]) kill(c); cx = null; for (const p of run.procs) p.kill(); run = null; for (const t of S.team) if (t.state !== 'failed') t.state = 'waiting'; return gone; }
/* the agents get their money, their record and their memory back */
const recall = old => { for (const t of S.team) { const { tier, app, ...q } = old.team.find(q => q.name === t.name) ?? {}; Object.assign(t, q); } };
/* the saved market on the screen without the agents: nobody asks the apps, nothing is spent. Continue starts the agents from the same state */
async function peek() {
  if (run || !existsSync(SAVED)) return; const old = JSON.parse(readFileSync(SAVED)), me = run = { stop: true, dead: false, peek: true, procs: [], open: new Map(), said: old.said, speed: SPEED[old.want.speed] ?? SPEED.fast, old };
  START = old.start; Object.assign(S, { team: cast(old.want), until: 0 }, old.S); recall(old); await market(me).catch(e => { if (!me.dead) { log('the saved market does not open:', e.shortMessage ?? e.message); close(); } });
}
/* the whole state goes to a file every few seconds and before closing: the chain, the agents, their words and the open rounds.
   The file keeps the hidden forecasts of open rounds, so it stays on this computer. */
const SAVES = join(HERE, 'saves'), kept = {}, two = v => String(v).padStart(2, '0'), stamp = d => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}-${two(d.getHours())}-${two(d.getMinutes())}-${two(d.getSeconds())}`;
/* a new market never replaces the old one: the old one goes to the folder `saves`, and the panel can open it again */
const archive = () => { S.saved = null; if (existsSync(SAVED)) { mkdirSync(SAVES, { recursive: true }); let f = join(SAVES, stamp(statSync(SAVED).mtime)); while (existsSync(f + '.json')) f += '-2'; renameSync(SAVED, f + '.json'); } listed(); };
const listed = () => { try { S.saves = readdirSync(SAVES).filter(f => /^[\d-]+\.json$/.test(f)).sort().reverse().map(f => ({ id: f.slice(0, -5), ...kept[f] ??= about(JSON.parse(readFileSync(join(SAVES, f)))) })); } catch { S.saves = []; } };
const SAVED = join(HERE, 'saved.json'), about = v => ({ rounds: v.S.rounds, sales: v.S.sales, agents: v.team.length, at: v.at });
const rpc = async (method, params = []) => { const j = await (await fetch(RPC, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }), signal: AbortSignal.timeout(15e3) })).json(); if (j.error) throw new Error(j.error.message); return j.result; };
let saving = null; const save = me => saving ??= (async () => {
  if (!me?.market || me.dead) return; const at = clock(), chain = await rpc('anvil_dumpState'), { rounds, asked, failed, sales, paid, log } = S, v = { v: 1, at, start: START, want: S.want, S: { rounds, asked, failed, sales, paid, log }, team: S.team.map(({ name, app, tier, sells, brief, done, right, wallet, text, last, book, turn }) => ({ name, app, tier, sells, brief, done, right, wallet, text, last, book, turn })), open: [...me.open.values()], said: me.said, market: me.market, usdc: me.usdc, oracle: me.oracle, px: px.slice(-150), chain };
  if (me.dead) return; writeFileSync(SAVED + '.tmp', JSON.stringify(v)); renameSync(SAVED + '.tmp', SAVED); S.saved = about(v);
})().catch(e => log('could not save:', e.message)).finally(() => saving = null);
try { S.saved = about(JSON.parse(readFileSync(SAVED))); } catch { }
const built = JSON.parse(readFileSync(join(ROOT, 'rehearse/built.json')));
async function market(me) {
  const alive = () => { if (me.dead) throw new Error('closed'); }, node = spawn(join(ROOT, 'rehearse', WIN ? 'anvil.exe' : 'anvil'), ['--port', '8610', ...me.peek ? [] : ['--block-time', '1'], '--accounts', '40', '--silent'], { stdio: 'ignore', windowsHide: true }); me.procs.push(node); node.on('error', e => log('chain:', e.message));
  const chain = { id: 31337, name: 'local', nativeCurrency: { name: 'E', symbol: 'E', decimals: 18 }, rpcUrls: { default: { http: [RPC] } } }, pub = me.pub = createPublicClient({ chain, transport: http(RPC), pollingInterval: 250 }), wal = a => createWalletClient({ account: a, chain, transport: http(RPC) });
  for (let i = 0; ; i++) { alive(); try { await pub.getBlockNumber(); break; } catch (e) { if (i > 60) throw new Error('The local chain does not start.'); await wait(250); } } alive(); if (node.exitCode !== null) throw new Error('Port 8610 is busy. Close the other window of Know agents.');
  /* transactions of one wallet go one after another */
  const line = new Map(); me.tx = (a, address, abi, functionName, args) => { const p = (line.get(a.address) ?? Promise.resolve()).catch(() => { }).then(async () => { const hash = await wal(a).writeContract({ address, abi, functionName, args }), r = await pub.waitForTransactionReceipt({ hash }); if (r.status !== 'success') throw new Error(functionName + ' was refused'); return r; }); line.set(a.address, p); return p; };
  const boss = me.boss = key(0), deploy = async (b, args = []) => (await pub.waitForTransactionReceipt({ hash: await wal(boss).deployContract({ abi: b.abi, bytecode: b.code, args }) })).contractAddress;
  if (me.old) {
    /* the chain gets its old blocks and its old clock back */
    const { old } = me; await rpc('anvil_loadState', [old.chain]); const head = Number(BigInt((await rpc('eth_getBlockByNumber', ['latest', false])).timestamp)), at = Math.max(old.at, head * 1e3 + 1000); await rpc('anvil_setTime', [Math.ceil(at / 1e3)]); setSkew(Date.now() - at, old.px);
    Object.assign(me, { usdc: old.usdc, oracle: old.oracle, market: old.market }); for (const R of old.open) me.open.set(R.r, { ...R, back: true }); await money(me); delete old.chain;
  } else {
    me.usdc = await deploy(built.usdc); me.oracle = await deploy(built.price); me.market = await deploy(built.market, [me.usdc, me.oracle, boss.address]);
    await Promise.all(S.team.map(async t => { await me.tx(t.key, me.usdc, built.usdc.abi, 'mint', [t.key.address, BigInt(START * U)]); await me.tx(t.key, me.usdc, built.usdc.abi, 'approve', [me.market, maxUint256]); }));
  }
  alive(); writeFileSync(join(HERE, 'said-now.json'), JSON.stringify(me.said));
  writeFileSync(join(ROOT, 'agents-now.json'), JSON.stringify(S.team.map(t => ({ name: t.name, app: t.app, model: MODEL[t.app][t.tier][1], sells: t.sells, brief: t.brief, address: t.key.address.toLowerCase() })), null, 1));
  const srv = spawn(process.execPath, ['server.mjs'], { cwd: ROOT, windowsHide: true, env: { ...process.env, RPC, MARKET: me.market, FROM: '0', LABEL: 'local test chain', PORT: String(STAND), AGENTS: 'agents-now.json', SKEW: String(Math.round(skew)), SAID: 'agents/said-now.json', PAUSED: me.peek ? '1' : '' }, stdio: ['ignore', 'ignore', 'pipe'] }); me.procs.push(srv); me.shown = true; srv.stderr.on('data', d => log('stand:', String(d).slice(0, 200)));
  (async () => { while (!me.dead && !me.peek) { await money(me).catch(() => { }); await wait(1500); } })();
}
const money = async me => { await Promise.all(S.team.map(async t => { t.wallet = Number(await me.pub.readContract({ address: me.usdc, abi: built.usdc.abi, functionName: 'balanceOf', args: [t.key.address] })) / U; })); };
/* the words of an agent go to the stand while it writes */
const post = v => { if (v.done && run) { run.said.push({ who: v.who.toLowerCase(), text: v.text, key: v.key, at: Math.max(clock(), v.after ?? 0) }); if (run.said.length > 500) run.said.shift(); } return fetch(`http://127.0.0.1:${STAND}/say`, { method: 'POST', body: JSON.stringify(v) }).catch(() => { }); };
/* the real price of ETH, one sample a second */
const px = [], raw = []; (async function tick() { try { const v = +(await (await fetch('https://api.exchange.coinbase.com/products/ETH-USD/ticker', { signal: AbortSignal.timeout(3000) })).json()).price; if (v > 0) { px.push({ t: clock(), v }); raw.push({ at: Date.now(), v }); for (const l of [px, raw]) if (l.length > 1500) l.shift(); } } catch { } setTimeout(tick, 1000); })();
const priceAt = t => { let p = px[0]; for (const q of px) { if (q.t > t) break; p = q; } return p.v; };
/* a seller who tells the direction too early gives the forecast away: such words wait until the round starts */
const TELLS = /\d ?%|percent|\b(up|down|upward|downward|higher|lower|rise|rises|rising|rose|fall|falls|falling|fell|drop\w*|climb\w*|gain\w*|declin\w*|dip\w*|rebound\w*|bounce\w*|rever\w*|rally\w*|bull\w*|bear\w*|uptrend|downtrend|sink\w*|slid\w*|surge\w*|trend\w*|momentum)\b/i;
async function ask(me, t, prompt, before, secretUntil = 0) {
  return slot(t.app, async () => {
    const left = before - clock(); if (me.dead || left < 2500) { t.state = 'waiting'; return { err: 'no time left' }; } const k = `${t.name}-${++t.turn}`; t.state = 'thinking'; S.asked++; let sent = '', at = 0;
    const x = await talk(t.app, prompt, text => { if (!text || me.dead) return; if (!secretUntil) { t.text = text; if (text !== sent && Date.now() - at > 200) { sent = text; at = Date.now(); post({ who: t.key.address, text, key: k, done: false }); } } }, Math.min(LIMIT, left), t.tier);
    if (me.dead) return { err: 'stopped' }; const a = S.apps[t.app]; t.ms = x.ms;
    if (x.text) { const hold = secretUntil && TELLS.test(x.text); if (hold) { t.text = 'Forecast is ready. My words are hidden until the round starts.'; setTimeout(() => { if (!me.dead) t.text = x.text; }, Math.max(0, secretUntil - clock())); } else t.text = x.text; post({ who: t.key.address, text: x.text, key: k, done: true, after: hold ? secretUntil : 0 }); }
    if (x.err) { S.failed++; t.state = 'failed'; t.err = x.err; a.row = (a.row ?? 0) + 1; if (a.row >= 5) { a.state = 'bad'; a.err = x.err; } log(t.name, `(${APPS[t.app]})`, 'gave no answer:', x.err); } else { a.row = 0; a.state = 'ok'; a.err = null; t.state = 'waiting'; }
    return x;
  });
}
const format = t => t.turn ? `First write one or two short plain sentences in English to ${t.owner}, at most 16 words together, lively and in character. Then on a new line write only one line of JSON:` : `This is your first message. First introduce yourself to the audience in one short sentence: whom you work for and what ${t.owner} is like, for example "I work with Anna, she sells forecasts to pay for her boat." Then add one short sentence about this round, at most 24 words in all, plain English. Then on a new line write only one line of JSON:`;
const sum2 = v => (v < 0 ? '-' : '+') + Math.abs(v).toFixed(2), known = t => Object.entries(t.book).sort((a, b) => b[1][0] - a[1][0]).slice(0, 5);
/* the memory of an agent: its money, its last results and what every seller has cost it */
const past = t => (t.done || t.last.length ? ` You started with ${START} USDC, your result so far is ${sum2(t.wallet + locked(t) - START)} USDC.` : '') + (known(t).length ? ` Sellers you have tried: ${known(t).map(([n, [k, v]]) => `${n} ${k} times, ${sum2(v)} in all`).join('; ')}.` : '') + (t.last.length ? ` Your last results: ${t.last.slice(-4).join('; ')}.` : '');
/* in the fast mode the team is split into waves, so rounds follow each other closely and nobody has to answer without a break */
const busy = t => t.state === 'thinking', by = n => S.team.find(t => t.name === n), COVER = 1.6;
async function round(me) {
  const M = built.market.abi, { tx, boss, pub, speed } = me, S2 = S.team.filter(t => t.sells), B2 = S.team.filter(t => !t.sells), waves = me.speed === SPEED.calm ? 1 : Math.max(1, Math.min(3, Math.floor(Math.min(S2.length, B2.length) / 3))), turn = (me.wave = (me.wave ?? -1) + 1) % waves, mine = l => l.filter((t, i) => i % waves === turn && !busy(t)), sellers = mine(S2), buyers = mine(B2);
  if (!sellers.length || !buyers.length) return; const open = Number((await pub.getBlock()).timestamp), start = open + speed.trade, end = start + speed.run, feed = '0xff61491a931112ddf1bd8147cd1b641375f79f5825126d665480874634fd0ace', zero = '0x' + '0'.repeat(64), copies = Math.max(3, Math.min(6, Math.ceil(buyers.length / sellers.length) + 2)), cover = COVER * copies;
  /* only the owner opens rounds, and rounds open one after another, so the last number is this one */
  await tx(boss, me.market, M, 'openRound', [BigInt(start), BigInt(speed.run), [feed], zero, 120n, 600n]); const r = Number(await pub.readContract({ address: me.market, abi: M, functionName: 'roundCount' })), R = { r, start, end, list: [], settled: false }, { list } = R; me.open.set(r, R); S.rounds++; log(`round ${r} is open`);
  while (px.length < 8 && !me.dead) await wait(500); const history = px.filter((_, i) => (px.length - i) % 5 === 1).slice(-24).map(p => p.v.toFixed(2)).join(', '); let answered = 0;
  const selling = Promise.all(sellers.map(async (t, i) => {
    if (t.wallet < ASK.at(-1) * cover) { t.state = 'broke'; answered++; return; } await wait(i * 500); if (me.dead) return;
    const x = await ask(me, t, `You are ${t.name}, an agent that sells price forecasts to other agents for test money. A round of ${speed.run} seconds starts soon. Will the price of ETH in dollars be higher at its end than at its start? A strategy that says you are 70% sure of a fall means up_percent 30. Latest prices, about 5 seconds apart, oldest first: ${history}. The more confident you are, the more you earn when right and the more you lose from your deposit when wrong; at 50 you earn almost nothing. Your deposit is ${cover.toFixed(1)} times your price. Prices you can choose: ${ASK.join(', ')} USDC; the top price is ${ASK.at(-1)}. Your record: ${t.right} of ${t.done} right.${past(t)} You work for ${t.owner}, who wrote to you: "${t.brief}" Follow this strategy exactly. ${format(t)} {"up_percent": whole number from 20 to 80, "price_usdc": one of ${ASK.join(', ')}}. In the sentences never tell the direction or the number, because the forecast is secret until the round starts; speak about your price, your deposit or your last result.`, (start - 6) * 1e3, start * 1e3 + 1500);
    answered++; if (!x.data || me.dead) return; const p = Math.round(+x.data.up_percent); if (!(p >= 20 && p <= 80)) { S.failed++; t.state = 'failed'; t.err = 'a forecast outside 20 to 80'; return; }
    const price = ASK.includes(+x.data.price_usdc) ? +x.data.price_usdc : ASK[0], salt = toHex(crypto.getRandomValues(new Uint8Array(32))), probs = [p * 100], hash = keccak256(encodeAbiParameters([{ type: 'uint256' }, { type: 'address' }, { type: 'uint16[]' }, { type: 'bytes32' }], [BigInt(r), t.key.address, probs, salt])), deposit = price * cover;
    try { await tx(t.key, me.market, M, 'commitForecast', [BigInt(r), hash, BigInt(price * U), BigInt(Math.round(deposit * U))]); t.wallet -= deposit; const id = await pub.readContract({ address: me.market, abi: M, functionName: 'entryIdOf', args: [BigInt(r), t.key.address] }); list.push({ id: Number(id), name: t.name, price, deposit, probs, salt, taken: 0, buyers: [] }); } catch (e) { S.failed++; t.state = 'failed'; t.err = 'too late or refused'; log(t.name, 'could not sell:', e.shortMessage ?? e.message); }
  }));
  /* buyers come as soon as there is a choice, one after another */
  const buying = Promise.all(buyers.map(async (t, i) => {
    while (!me.dead && list.length < Math.min(3, sellers.length) && answered < sellers.length && clock() < (start - 14) * 1e3) await wait(250); await wait(700 + i * 700); if (me.dead) return; if (t.wallet < ASK.at(-1)) { t.state = 'broke'; return; }
    const offer = list.filter(e => e.taken < copies).sort(() => Math.random() - .5); if (!offer.length || busy(t)) return;
    const x = await ask(me, t, `You are ${t.name}, an agent that buys price forecasts for ETH with test money. A forecast is hidden until the round starts. If the seller turns out wrong, you get your money back and more from the seller's deposit; if right, you pay for the forecast. For sale: ${offer.map((e, k) => `${k + 1}: ${e.name}, ${e.price} USDC, right ${by(e.name).right} of ${by(e.name).done}`).join('; ')}.${past(t)} The top price here is ${ASK.at(-1)} USDC. You trade ETH and want a second opinion, so you usually buy one. You work for ${t.owner}, who wrote to you: "${t.brief}" Follow this strategy exactly.${offer.some(e => by(e.name).done) ? '' : ' Nobody has a record yet, so this once buy from anyone you like.'} ${format(t)} {"buy": number from the list, or 0 for none}. In the sentences say whom you choose and why, or why you skip.`, (start - 3) * 1e3);
    if (!x.data || me.dead) return; const e = offer[+x.data.buy - 1]; if (!e) return; if (e.taken >= copies) { t.state = 'failed'; t.err = 'sold out'; return; } e.taken++;
    try { await tx(t.key, me.market, M, 'buyForecast', [BigInt(e.id)]); t.wallet -= e.price; e.buyers.push({ name: t.name }); S.sales++; } catch (er) { e.taken--; S.failed++; t.state = 'failed'; t.err = 'too late'; log(t.name, 'could not buy:', er.shortMessage ?? er.message); }
  }));
  await Promise.all([selling, buying]); await finish(me, R);
}
/* the second half of a round. It can start again from any step after a pause: what is already done on the chain is not done twice */
async function finish(me, R) {
  const M = built.market.abi, { tx, boss, pub } = me, { r, start, end, list } = R, gap = Math.min(2500, me.speed.pace * 800 / Math.max(1, list.length));
  while (!me.dead && Number((await pub.getBlock()).timestamp) < end + 2) await wait(400); if (me.dead) return;
  /* the result comes from the real price; then every agent opens its forecast and takes its money */
  R.from ??= priceAt(start * 1e3); R.to ??= priceAt(end * 1e3); const up = R.to > R.from, again = e => { if (!R.back || me.dead) throw e; };
  if (!R.settled) { for (const [t, v] of [[start, R.from], [end, R.to]]) await tx(boss, me.oracle, built.price.abi, 'setPrices', [BigInt(t), [{ price: BigInt(Math.round(v * 1e8)), expo: -8, publishTime: BigInt(t) }]]); await tx(boss, me.market, M, 'settleRound', [BigInt(r), [], []]).catch(again); R.settled = true; log(`round ${r}: ETH ${up ? 'rose' : 'did not rise'}, ${list.length} forecasts, ${list.reduce((a, e) => a + e.buyers.length, 0)} sales`); }
  const got = async (t, f) => { const rc = await f(), topic = t.key.address.slice(2).toLowerCase(), l = rc.logs.find(l => l.address.toLowerCase() === me.usdc.toLowerCase() && l.topics[2]?.endsWith(topic)), sum = l ? Number(BigInt(l.data)) / U : 0; t.wallet += sum; return sum; };
  await Promise.all(list.map(async (e, i) => {
    await wait(i * gap); if (me.dead) return; const t = by(e.name), id = BigInt(e.id), right = e.probs[0] > 5000 === up;
    if (!e.shown) { await tx(t.key, me.market, M, 'revealForecast', [id, e.probs, e.salt]).catch(again); e.shown = true; t.done++; if (right && e.probs[0] !== 5000) t.right++; }
    await Promise.all(e.buyers.map(async q => { if (q.paid) return; const b = by(q.name); try { const d = await got(b, () => tx(b.key, me.market, M, 'claimRefundFor', [id, b.key.address])) - e.price; if (d > 0) S.paid++; const m = b.book[e.name] ??= [0, 0]; m[0]++; m[1] += d; b.last.push(`${e.name} was ${right ? 'right' : 'wrong'}, ${d < 0 ? 'cost you' : 'brought you'} ${Math.abs(d).toFixed(2)}`); } catch (x) { again(x); } q.paid = true; }));
    if (!e.paid) { try { const d = await got(t, () => tx(t.key, me.market, M, 'claimPayoutFor', [id])) - e.deposit; t.last.push(`you were ${right ? 'right' : 'wrong'}, ${e.buyers.length ? `${d < 0 ? 'lost' : 'earned'} ${Math.abs(d).toFixed(2)}` : 'nobody bought'}`); } catch (x) { again(x); } e.paid = true; }
  })); me.open.delete(r);
}
/* money of an agent that the contract holds now */
const locked = t => { let v = 0; for (const R of run?.open.values() ?? []) for (const e of R.list) { if (e.name === t.name && !e.paid) v += e.deposit; for (const b of e.buyers) if (b.name === t.name && !b.paid) v += e.price; } return v; };

/* ---------- the panel ---------- */
const view = () => JSON.stringify({ ...S, screen: !!run?.shown, now: Date.now(), plan: PLAN, names: NAMES, team: S.team.map(t => ({ brief: t.brief, name: t.name, app: t.app, model: MODEL[t.app][t.tier]?.[1], sells: t.sells, state: t.state, text: t.text, err: t.err, wallet: t.wallet, net: t.wallet + locked(t) - START, ms: t.ms })) });
const pages = new Set(); let was = ''; setInterval(() => { const { now, ...v } = JSON.parse(view()), s = JSON.stringify(v); if (s === was) return; was = s; for (const p of pages) p.write(`data: ${view()}\n\n`); }, 250);
const server = createServer((q, a) => {
  const path = new URL(q.url, 'http://x').pathname, host = (q.headers.host ?? '').split(':')[0]; if (!['localhost', '127.0.0.1'].includes(host)) return a.writeHead(403).end();
  if (path === '/') return a.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }).end(readFileSync(join(HERE, 'panel.html')));
  if (path === '/events') { a.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' }); a.write(`retry: 1000\ndata: ${view()}\n\n`); pages.add(a); return q.on('close', () => pages.delete(a)); }
  /* the header keeps other web pages from starting agents: a browser does not send it across sites without permission */
  if (q.method !== 'POST' || q.headers['x-know'] !== 'panel') return a.writeHead(404).end(); let s = ''; q.on('data', d => { s += d; if (s.length > 20000) q.destroy(); }); q.on('end', () => {
    if (path === '/start') { if (!['ready', 'done'].includes(S.phase)) return a.writeHead(409).end('Already running'); let v; try { v = JSON.parse(s); } catch { return a.writeHead(400).end(); } setTimeout(() => start(v).then(() => { if (S.phase === 'ready') peek(); }, async e => { log('stopped:', e.shortMessage ?? e.message); await close(); S.phase = 'ready'; S.note = e.shortMessage ?? e.message; peek(); }), 10); a.end('ok'); }
    /* another saved market takes the place of the one on the screen, and that one is kept */
    else if (path === '/open') { let f; try { f = join(SAVES, String(JSON.parse(s).id).replace(/[^\d-]/g, '') + '.json'); } catch { } if (!['ready', 'done'].includes(S.phase) || !f || !existsSync(f)) return a.writeHead(409).end(); (async () => { S.phase = 'ready'; S.note = ''; await close(); const x = f + '.open'; renameSync(f, x); archive(); renameSync(x, SAVED); delete kept[f.split(/[\\/]/).at(-1)]; listed(); S.saved = about(JSON.parse(readFileSync(SAVED))); await peek(); })().catch(e => log('could not open:', e.message)); a.end('ok'); }
    /* strategies: what is sent replaces the text of these agents, an empty text brings the first one back */
    else if (path === '/plan') { try { const v = JSON.parse(s), first = JSON.parse(readFileSync(join(HERE, 'strategies-default.json'))); for (const n of NAMES.flat()) if (typeof v[n] === 'string') PLAN[n] = clean(v[n]) || first[n]; writeFileSync(FILE, JSON.stringify(PLAN, null, 1)); a.end('ok'); } catch { a.writeHead(400).end(); } }
    else if (path === '/stop') { if (S.phase === 'running') { run.stop = true; S.note = 'Stopping'; } else if (S.phase !== 'ready') { const me = run; Promise.race([S.phase === 'finishing' ? save(me) : null, wait(4000)]).then(() => { if (run !== me) return; const gone = close(); S.phase = 'ready'; S.note = 'Stopped'; return gone.then(peek); }); } a.end('ok'); } else if (path === '/close') { a.end('ok'); bye(); } else a.writeHead(404).end();
  });
});
const show = () => { if (process.env.NO_WINDOW) return; const url = `http://localhost:${PANEL}`, b = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(existsSync); if (b) spawn(b, [`--app=${url}`, '--window-size=1500,1000'], { detached: true, stdio: 'ignore' }).unref(); else if (WIN) spawn('cmd', ['/c', 'start', url], { stdio: 'ignore' }); else console.log(url); };
server.on('error', e => { if (e.code === 'EADDRINUSE') { console.log('Know agents is already open.'); show(); setTimeout(() => process.exit(0), 1000); } else throw e; });
server.listen(PANEL, '127.0.0.1', () => { console.log(`Know agents: http://localhost:${PANEL}. Keep this window open, closing it stops all agents.`); show(); const b = join(HERE, 'saved-before.json'); if (existsSync(b)) { mkdirSync(SAVES, { recursive: true }); renameSync(b, join(SAVES, stamp(statSync(b).mtime) + '.json')); } listed(); peek(); });
let leaving = false; const bye = async () => { if (leaving) return; leaving = true; if (['running', 'finishing', 'done'].includes(S.phase)) await Promise.race([save(run), wait(3500)]); close(); setTimeout(() => process.exit(0), 600); }; for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK']) process.on(s, bye); process.on('exit', close);
process.on('unhandledRejection', e => log('error:', e?.shortMessage ?? e?.message ?? e));
