import { SegmentedControl } from "@/components/ui/segmented-control";

const levels = [
	{ value: "60", label: "60% sure", tone: "sand" },
	{ value: "70", label: "70% sure", tone: "lilac" },
	{ value: "80", label: "80% sure", tone: "mint" },
] as const;

export type ConfidenceLevel = (typeof levels)[number]["value"];

/** Three examples to try. The real level of a sealed forecast is unknown and is never passed here. */
export function ConfidenceSelector({
	value,
	onChange,
}: {
	value: ConfidenceLevel;
	onChange: (value: ConfidenceLevel) => void;
}) {
	return (
		<SegmentedControl
			aria-label="Try how sure the seller could be"
			options={levels}
			value={value}
			onValueChange={onChange}
		/>
	);
}
