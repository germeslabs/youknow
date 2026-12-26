import { expect, it } from "vitest";
import { readLaunch, serviceAddress } from "#/config/launch";

const installationId = "0123456789abcdef".repeat(2);

it("reads the profile that the desktop app has written into the settings of the client", () => {
  expect(readLaunch(["--profile", `${installationId}-buyer`])).toEqual({
    installationId,
    profileId: "buyer",
  });
  expect(readLaunch(["--profile", `${installationId}-my-second_1`])?.profileId).toBe("my-second_1");
});

it.each([
  [],
  ["--profile"],
  [`--profile=${installationId}-buyer`],
  ["--profile", "buyer"],
  ["--profile", installationId],
  ["--profile", `${installationId}-`],
  ["--profile", `${installationId}-../buyer`],
  ["--profile", `../${installationId}-buyer`],
  ["--profile", `${installationId}-buyer`, "--endpoint", "https://example.com"],
])("offers no wallet with other arguments: %j %j %j %j", (...args) => {
  expect(readLaunch(args.filter((one) => one !== undefined))).toBeUndefined();
});

it("finds the service where the desktop app listens", () => {
  const launch = { installationId, profileId: "buyer" };
  // The same addresses are in the tests of desktop/crates/ipc/src/endpoint.rs.
  expect(serviceAddress(launch, { platform: "linux", home: "/home/ann" })).toBe(
    `/home/ann/.youknow/run/${installationId}.sock`,
  );
  expect(serviceAddress(launch, { platform: "win32", home: "C:\\Users\\ann" })).toBe(
    `\\\\.\\pipe\\youknow-wallet-${installationId}`,
  );
});
