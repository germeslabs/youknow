/** Time of this computer, in Unix seconds. Deadlines of the contract use the time of a block instead, see `ChainHead`. */
export type Clock = { now: () => bigint };
