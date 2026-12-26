/**
 * The interface plus whatever only the contract has, such as errors of its libraries. Throws when the two disagree:
 * the contract does not inherit the interface yet, so the compiler does not compare them.
 */
export function mergeAbis(interfaceAbi, contractAbi, notBuiltYet) {
	const declared = new Map(interfaceAbi.map((item) => [signature(item), item]));
	const built = new Map(contractAbi.filter(({ type }) => type !== "constructor").map((item) => [signature(item), item]));

	const missing = [...declared].filter(([key, { name }]) => !built.has(key) && !notBuiltYet.includes(name));
	if (missing.length > 0) throw new Error(`The contract does not have: ${missing.map(([key]) => key).join(", ")}`);
	for (const [key, item] of declared) {
		const other = built.get(key);
		if (other && shape(item) !== shape(other)) throw new Error(`The contract and the interface differ in: ${key}`);
	}
	return [...interfaceAbi, ...[...built].filter(([key]) => !declared.has(key)).map(([, item]) => item)];
}

function signature({ type, name, inputs = [] }) {
	return `${type} ${name}(${inputs.map(typeOf).join(",")})`;
}

function typeOf({ type, components }) {
	return components ? `(${components.map(typeOf).join(",")})${type.slice("tuple".length)}` : type;
}

/** What callers depend on besides the signature. Names count in events, because the database stores them. */
function shape({ type, inputs, outputs, stateMutability }) {
	const event = type === "event" ? inputs.map(({ name, indexed }) => [name, indexed]) : undefined;
	return JSON.stringify([event, outputs?.map(typeOf), stateMutability]);
}
