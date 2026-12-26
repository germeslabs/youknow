import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import settings from "../../desktop/packaging/tauri.package.json" with { type: "json" };
import manifest from "../../package.json" with { type: "json" };

/** The packages have to follow the crates of other tickets. Each of these tests waits for the crate and then demands it. */
const path = (file: string) => fileURLToPath(new URL(`../../desktop/${file}`, import.meta.url));

const policy = "crates/store-linux/polkit/markets.youknow.wallet.policy";
it.runIf(existsSync(path(policy)))("the Linux package installs the question to the owner", () => {
  const { deb } = settings.bundle.linux;
  expect("files" in deb && deb.files).toMatchObject({
    "/usr/share/polkit-1/actions/markets.youknow.wallet.policy": `../${policy}`,
  });
});

const release = "crates/coinbase/release.json";
it.runIf(existsSync(path(release)))("the app expects the Coinbase CLI that is packed", () => {
  const { version } = JSON.parse(readFileSync(path(release), "utf8")) as { version: string };
  expect(manifest.devDependencies["@coinbase/cdp-cli"]).toBe(version);
});
