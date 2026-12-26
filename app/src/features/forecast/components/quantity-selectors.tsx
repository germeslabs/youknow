import { Heading } from "@/components/ui/heading";
import { NumberStepper } from "@/components/ui/number-stepper";
import { saleLimits } from "../domain/sale";

type Quantity = { value: number; onChange: (value: number) => void };

function QuantitySelector({
	title,
	hint,
	limits,
	value,
	onChange,
}: Quantity & {
	title: string;
	hint: string;
	limits: { min: number; max: number };
}) {
	return (
		<div className="@container min-w-0">
			<div className="grid items-center gap-3 @[280px]:grid-cols-[minmax(0,1fr)_164px] @[420px]:grid-cols-[minmax(0,1fr)_190px]">
				<div className="min-w-0">
					<Heading level={3}>{title}</Heading>
					<p className="text-sm text-ink-soft">{hint}</p>
				</div>
				<NumberStepper
					aria-label={title}
					inputLabel={`${title}, ${limits.min} to ${limits.max}`}
					decreaseLabel={`${title}: less`}
					increaseLabel={`${title}: more`}
					min={limits.min}
					max={limits.max}
					value={value}
					onValueChange={onChange}
				/>
			</div>
		</div>
	);
}

/** Whole USDC for one copy. */
export function PriceSelector(props: Quantity) {
	return (
		<QuantitySelector
			title="Price"
			hint="Whole USDC for one copy"
			limits={saleLimits.price}
			{...props}
		/>
	);
}

export function CopiesSelector(props: Quantity) {
	return (
		<QuantitySelector
			title="Copies"
			hint="One for each buyer"
			limits={saleLimits.copies}
			{...props}
		/>
	);
}
