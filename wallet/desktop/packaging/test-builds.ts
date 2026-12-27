import { readFileSync } from "node:fs";

/** Words that only the features of the app for tests bring in: `markers` and `simulation` in `src-tauri/Cargo.toml`. */
export const testBuildWords = [
  "TEST BUILD FOR MADE-UP KEYS",
  "YOUKNOW_WALLET_MARKERS",
  "YOUKNOW_WALLET_VIEW",
  "YOUKNOW_WALLET_ASK",
];

export function wordsOfTestBuild(program: string): string[] {
  const content = readFileSync(program);
  return testBuildWords.filter((word) => content.includes(word));
}
