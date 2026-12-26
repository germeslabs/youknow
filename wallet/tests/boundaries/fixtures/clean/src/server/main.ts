import { connect } from "node:net";
import { state } from "#/contracts/public/state";

export const server = [connect, state];
