import { expect, it, vi } from "vitest";
import { GET } from "./route";

it("reports that a variable is set without exposing its value", async () => {
	vi.stubEnv("DEPLOY_CHECK", "some-value");

	expect(await GET().json()).toEqual({ status: "ok", deployCheck: true });
});
