import { readFile } from "node:fs/promises";
import { Command } from "@tauri-apps/plugin-shell";
import { state } from "../../src/contracts/public/state";

export const page = [readFile, Command, state];
