import { expect, it } from "vitest";
import { findTestWallet } from "../src";

it("finds a test wallet in any case, and nobody else", () => {
	expect(findTestWallet("0x7430adAFCaf53b3a4D988e4F009FC4830D0e36a8")).toBe("youknow test seller");
	expect(findTestWallet("0x07105F1C3F779B55F997FB32d8D436F200A2Dbb0")).toBe("youknow test buyer 2");
	expect(findTestWallet(`0x${"1".repeat(40)}`)).toBeUndefined();
	expect(findTestWallet("constructor")).toBeUndefined();
});
