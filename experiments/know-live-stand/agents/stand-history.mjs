// Export only settled, public results. Never embed a saved chain, an open order or a chat.
import { readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { decodeEventLog } from 'viem';
import assert from 'node:assert/strict';
const read = path => JSON.parse(readFileSync(new URL(path, import.meta.url)));
const abi = read('../abi.json'), live = read('../agents-now.json');
const model = { cc: { fast: 'Haiku', slow: 'Sonnet' }, codex: { fast: 'Luna', slow: 'Astra' }, agy: { fast: 'Helium', slow: 'Neon' } };
const seen = new Set();
function extract(file, current = false) {
  const save = read(file), { transactions } = JSON.parse(gunzipSync(Buffer.from(save.chain.slice(2), 'hex')));
  // The local stand assigns wallet slots by roster index. Names, not slots, follow agents between runs.
  const team = save.team.map((a, i) => ({
    name: a.name, sells: a.sells, model: model[a.app][a.tier], trades: 0, deltas: [],
    address: live[i].address.toLowerCase()
  }));
  const roster = new Map(team.map(t => [t.address, t]));
  const entries = new Map(), rounds = new Map(), sales = new Set(), elapsed = [0];
  let first, paid = 0, closed = 0;
  transactions.sort((a,b) => a.block_number - b.block_number || a.info.transaction_index - b.info.transaction_index);
  for (const t of transactions) for (const log of t.receipt.logs) {
    if (log.address.toLowerCase() !== save.market.toLowerCase()) continue;
    const {eventName: type, args: e} = decodeEventLog({abi, topics:log.topics, data:log.data});
    if (type === 'RoundOpened') {
      first ??= t.info.transaction_hash;
      assert(!seen.has(t.info.transaction_hash), 'Overlapping runs');
      seen.add(t.info.transaction_hash);
      if (current) return first;
      const start = Number(e.start), end = Number(e.end);
      const previous = [...rounds.values()].at(-1);
      assert(end > start && (!previous || end > previous.end));
      // Count the active timeline once, even when rounds overlap or a run pauses.
      elapsed.push(elapsed.at(-1) + end - Math.max(start, previous?.end ?? start));
      rounds.set(e.roundId, {index:rounds.size, end});
    }
    const id = e.entryId;
    if (type === 'ForecastCommitted') entries.set(id, e);
    if (type === 'ForecastBought') {
      const entry = entries.get(id);
      assert.equal(entry.price,e.price);
      roster.get(entry.seller.toLowerCase()).trades++;
      roster.get(e.buyer.toLowerCase()).trades++;
      sales.add(id + '/' + e.buyer);
    }
    if (type !== 'RefundClaimed' && type !== 'PayoutClaimed') continue;
    const seller = type === 'PayoutClaimed', agent = roster.get((e.seller ?? e.buyer).toLowerCase());
    assert.equal(agent.sells,seller);
    const entry = entries.get(id), r = rounds.get(e.roundId)?.index;
    assert.equal(e.roundId,entry.roundId);
    assert(r !== undefined);
    const delta = Number(e.amount - (seller ? entry.collateral : entry.price));
    if (!seller) {
      assert(sales.delete(id + '/' + e.buyer));
      closed++;
      if (delta > 0) paid++;
    }
    agent.deltas[r] = (agent.deltas[r] || 0) + delta;
  }
  assert(!current && first);
  assert.equal(sales.size,0);
  assert.equal(closed,save.S.sales);
  assert.equal(paid,save.S.paid);
  assert.equal(rounds.size,save.S.rounds);
  for (const [i,a] of team.entries()) {
    delete a.address;
    a.deltas = Array.from({length:rounds.size},(_,j)=>a.deltas[j] || 0);
    assert.equal(a.deltas.reduce((x,y)=>x+y,0),Math.round((save.team[i].wallet-save.start)*1e6),a.name);
    assert(live.some(b => b.name === a.name && b.sells === a.sells));
  }
  for (let r=0;r<rounds.size;r++) assert.equal(team.reduce((n,a)=>n+a.deltas[r],0),0);
  console.log(file,rounds.size,closed,paid,'balanced');
  return {end:file.slice(-13,-8).replace('-',':'),elapsed,rounds:rounds.size,closed,paid,team};
}
const runs = process.argv.slice(2).sort().map(id => {
  assert(/^\d{4}(-\d\d){5}$/.test(id));
  return extract('saves/'+id+'.json');
});
assert(runs.length);
const target = extract('saved.json',true);
writeFileSync(new URL('../../know-design/stand-live/main/stand-history.json',import.meta.url),JSON.stringify({target,runs}));
