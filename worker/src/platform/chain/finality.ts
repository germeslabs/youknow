/** The `safe` block was 27 to 129 seconds behind the latest one, see docs/specs/worker-events.md, section 3. */
const FINAL_AFTER_S = 300n;

/**
 * Tells when something that happened on the chain can be remembered instead of read again. A chain reorganization can
 * undo a new block: a settled round is then open again and needs all its work. So whoever remembers must have seen it in
 * every reading that checked it, for 5 minutes of block time.
 */
export function createFinality<Key>() {
  const since = new Map<Key, bigint>();
  /** Call it with every reading. Returns whether the reading is final. `time` is the time of the block. */
  return (key: Key, isDone: boolean, time: bigint): boolean => {
    if (!isDone) {
      since.delete(key);
      return false;
    }
    const first = since.get(key) ?? time;
    since.set(key, first);
    return time - first >= FINAL_AFTER_S;
  };
}
