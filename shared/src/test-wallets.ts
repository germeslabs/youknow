/**
 * Our own wallets that trade with each other to fill the rounds. A script makes their forecasts, at random or by a simple
 * habit, and nobody claims that they can predict a price. So whoever shows their results must say whose they are. Addresses are in lowercase.
 */
const testWallets: Readonly<Record<string, string>> = {
	"0x7430adafcaf53b3a4d988e4f009fc4830d0e36a8": "youknow test seller",
	"0xeee97f5296b7610abd309f94c60f083e0d29809c": "youknow test seller: trend",
	"0xfd95ec76432a8f6a853a79111b8c2d9c3cf93d27": "youknow test seller: contrarian",
	"0xdec190d0d0e444408debefeac512bcec04a6050c": "youknow test seller: careful",
	"0xb650107b1b28bf5c04f9895e5bb06ef00b9d043c": "youknow test seller: overconfident",
	"0x9873ff523e64298e75efa57091fbac038f1f3320": "youknow test seller: newcomer",
	"0xd3f442543426d0164043dcac0a89a7c1bda9c232": "youknow test seller: patient",
	"0x02b48b6bb1af2127a5e611dcef2d13f73bba5b33": "youknow test seller: skeptic",
	"0x7f373fca3b0f1dcce29d6081d541d0234f342f99": "youknow test seller: bull",
	"0xab7c6788aba8aa7d3a8cc9f8aef7aa45252710d9": "youknow test seller: bear",
	"0xc432cff3d6c7f49a68dd2611bac83e7aad452319": "youknow test buyer",
	"0x07105f1c3f779b55f997fb32d8d436f200a2dbb0": "youknow test buyer 2",
	"0x9745c09e64a39ac68bba8f8d932737cbfae55574": "youknow test buyer 3",
	"0x897685957e45ca6dd8ee2f8b3f4d24a791a2e988": "youknow test buyer 4",
	"0x2bd751c677ac353188fe93bcadbb9f43bf8357f0": "youknow test buyer 5",
	"0x06814e35afadf5c078ae8c8590e849d9bccb9dda": "youknow test buyer 6",
};

export const testWalletAddresses: readonly string[] = Object.keys(testWallets);

/** The name of a test wallet. Undefined for everybody else. */
export function findTestWallet(address: string): string | undefined {
	const name = address.toLowerCase();
	return Object.hasOwn(testWallets, name) ? testWallets[name] : undefined;
}
