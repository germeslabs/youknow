/**
 * The first block above `floor` in which `holds` is true. It has to be true in `known` and in every block after the first.
 *
 * Goes back in growing steps instead of halving the whole chain: what we look for is mostly recent, and the public node
 * has dropped its oldest blocks.
 */
export async function findFirstBlock(
  holds: (blockNumber: bigint) => Promise<boolean>,
  { known, floor }: { known: bigint; floor: bigint },
): Promise<bigint> {
  let after = known;
  let step = 1_024n;
  let before = after - step;
  while (before > floor && (await holds(before))) {
    after = before;
    step *= 2n;
    before -= step;
  }
  if (before < floor) before = floor;
  while (after - before > 1n) {
    const middle = (before + after) / 2n;
    if (await holds(middle)) after = middle;
    else before = middle;
  }
  return after;
}
