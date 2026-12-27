/* Shows a real market on the stand. Reads the events of the contract from a public node, sends nothing, holds no keys.
   RPC, MARKET, FROM (first block), LABEL and PORT come from the environment; the defaults are the market on Base Sepolia. */
import { readFileSync, watchFile } from 'node:fs';
import { createServer } from 'node:http';
import { createPublicClient, decodeEventLog, http } from 'viem';
const { RPC = 'https://base-sepolia-rpc.publicnode.com', MARKET = '0xbc998949ca83db2b051a9fe3d9332c66830d9093', FROM = process.env.RPC ? undefined : '76808478', LABEL = 'Base Sepolia', PORT = '4600', STEP = '10000' } = process.env;
const file = n => new URL(n, import.meta.url), abi = JSON.parse(readFileSync(file('abi.json'))), chain = createPublicClient({ transport: http(RPC, { timeout: 10_000, retryCount: 2 }) });
/* after a pause the agents' market has a clock of its own, and their words come from a file */
const clock = () => Date.now() - n(process.env.SKEW ?? 0);
const events = [], pages = new Set(), agents = () => { try { return JSON.parse(readFileSync(file(process.env.AGENTS ?? 'agents.json'))); } catch { return []; } };
const send = v => { if (v.key) { const i = events.findLastIndex(e => e.key === v.key); if (i < 0) events.push(v); else events[i] = v; } else if (v.type !== 'Price') events.push(v); else prices.push(v), prices.length > 2500 && prices.shift(); const s = `data: ${JSON.stringify(v)}\n\n`; for (const p of pages) p.write(s); }, prices = [];
const n = Number, low = s => s.toLowerCase();
/* the arguments of a contract event in the words of the page */
const SHAPE = {
  RoundOpened: a => ({ start: n(a.start) * 1e3, end: n(a.end) * 1e3, coins: a.assets.length }),
  ForecastCommitted: a => ({ id: n(a.entryId), who: low(a.seller), price: n(a.price), collateral: n(a.collateral), copies: n(a.maxCopies) }),
  ForecastBought: a => ({ id: n(a.entryId), who: low(a.buyer), price: n(a.price), sold: n(a.sold) }),
  RoundSettled: a => ({ up: (n(a.outcomes) & 1) === 1 }), RoundVoided: () => ({}),
  ForecastRevealed: a => ({ id: n(a.entryId), who: low(a.seller), prob: n(a.probs[0]) }),
  MarkedUnrevealed: a => ({ id: n(a.entryId), who: low(a.seller) }),
  RefundClaimed: a => ({ id: n(a.entryId), who: low(a.buyer), amount: n(a.amount) }),
  PayoutClaimed: a => ({ id: n(a.entryId), who: low(a.seller), amount: n(a.amount) }),
};
const times = new Map(), timeOf = async b => { if (!times.has(b)) { times.set(b, n((await chain.getBlock({ blockNumber: b })).timestamp) * 1e3); if (times.size > 500) times.delete(times.keys().next().value); } return times.get(b); };
let next = FROM ? BigInt(FROM) : null, trouble = '';
async function read() {
  const head = await chain.getBlockNumber({ cacheTime: 0 }); next ??= head > 5000n ? head - 5000n : 0n;
  while (next <= head) {
    const to = next + BigInt(STEP) - 1n < head ? next + BigInt(STEP) - 1n : head, logs = await chain.getLogs({ address: MARKET, fromBlock: next, toBlock: to }), found = [];
    for (const l of logs) { let e; try { e = decodeEventLog({ abi, data: l.data, topics: l.topics }); } catch { continue; } const f = SHAPE[e.eventName]; if (f) found.push({ type: e.eventName, at: l.blockTimestamp ? n(l.blockTimestamp) * 1e3 : await timeOf(l.blockNumber), r: n(e.args.roundId), tx: l.transactionHash, ...f(e.args) }); }
    found.forEach(send); next = to + 1n; /* only after the whole range is read, so an error loses nothing */
  }
}
if (process.env.SAID) { try { for (const v of JSON.parse(readFileSync(file(process.env.SAID)))) events.push({ type: 'Say', done: true, ...v }); await read(); } catch (e) { console.log('no saved words:', e.message); } }
(async function loop() { try { await read(); if (trouble) console.log('node answers again'); trouble = ''; } catch (e) { const m = e.shortMessage ?? e.message; if (m !== trouble) console.log('node:', trouble = m); } setTimeout(loop, 1000); })();
/* the line before the start comes from one minute candles, the rest from live prices */
try { const r = await fetch('https://api.exchange.coinbase.com/products/ETH-USD/candles?granularity=60', { signal: AbortSignal.timeout(5000) }); for (const c of (await r.json()).slice(0, 120).reverse()) send({ type: 'Price', at: c[0] * 1e3, v: c[3] }); } catch { console.log('no price history, the line starts now'); }
(async function price() { try { const r = await fetch('https://api.exchange.coinbase.com/products/ETH-USD/ticker', { signal: AbortSignal.timeout(4000) }), v = n((await r.json()).price); if (v > 0) send({ type: 'Price', at: clock(), v }); } catch { } setTimeout(price, 1500); })();
/* a new version of the page opens by itself on every screen; the market goes on */
const build = () => readFileSync(file('stand.html'), 'utf8').match(/BUILD='(\w+)'/)?.[1]; watchFile(file('stand.html'), { interval: 1000 }, () => { try { const b = build(); if (b) for (const p of pages) p.write(`data: ${JSON.stringify({ type: 'Hello', build: b })}\n\n`); } catch { } });
createServer((q, a) => {
  const path = new URL(q.url, 'http://x').pathname;
  if (path === '/events') { a.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' }); a.write(`retry: 1000\ndata: ${JSON.stringify({ type: 'Hello', sim: false, paused: !!process.env.PAUSED, label: LABEL, now: clock(), build: build(), agents: agents(), events: [...prices, ...process.env.SAID ? events.toSorted((x, y) => x.at - y.at) : events] })}\n\n`); pages.add(a); q.on('close', () => pages.delete(a)); }
  /* the agents on this computer tell what they think; a seller's words wait until the round starts, or they would give the forecast away */
  else if (path === '/say' && q.method === 'POST') { let s = ''; q.on('data', d => { s += d; if (s.length > 2000) q.destroy(); }); q.on('end', () => { try { const { who, text, after = 0, key, done } = JSON.parse(s); setTimeout(() => send({ type: 'Say', at: clock(), who: low(String(who)), text: String(text).slice(0, 170), key, done }), Math.max(0, after - clock())); a.end('ok'); } catch { a.writeHead(400).end(); } }); }
  else if (path === '/') a.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }).end(readFileSync(file('stand.html')));
  else if (/^\/(v([1-5]|5[abc])|c[1-3]|r[12]|stand)$/.test(path)) a.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }).end(readFileSync(file(path.slice(1) + '.html')));
  else a.writeHead(404).end();
}).listen(n(PORT), '127.0.0.1', () => console.log(`http://localhost:${PORT} shows ${MARKET} on ${LABEL}`));
