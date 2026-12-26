/**
 * Our own wallets that trade with each other to fill the rounds. Their forecasts are random numbers, so whoever shows their
 * results must say so. Addresses are in lowercase.
 */
const testWallets: Readonly<Record<string, string>> = {
	"0x7430adafcaf53b3a4d988e4f009fc4830d0e36a8": "youknow test seller",
	"0xc432cff3d6c7f49a68dd2611bac83e7aad452319": "youknow test buyer",
};

export const testWalletAddresses: readonly string[] = Object.keys(testWallets);

/** The name of a test wallet. Undefined for everybody else. */
export function findTestWallet(address: string): string | undefined {
	const name = address.toLowerCase();
	return Object.hasOwn(testWallets, name) ? testWallets[name] : undefined;
}
