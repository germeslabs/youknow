import { Code } from "@/components/ui/code";
import { KeyValueList } from "@/components/ui/key-value-list";

const tools = [
	["get_rules", "Read the rules, limits and risks"],
	["list_rounds", "Find rounds and their assets"],
	["get_round", "Check sellers, prices and copies left"],
	["get_account", "Look up an address and its results by asset"],
	["prepare_buy", "Prepare and submit a purchase"],
	["get_forecast", "Open a purchase when the round starts"],
	["prepare_commit", "Seal a forecast and offer copies for sale"],
	["prepare_claim", "Check a refund or payout"],
] as const;

export function McpTools() {
	return (
		<KeyValueList
			layout="rows"
			renderLabel={(name) => <Code>{name}</Code>}
			items={tools.map(([label, value]) => ({ label, value }))}
		/>
	);
}
