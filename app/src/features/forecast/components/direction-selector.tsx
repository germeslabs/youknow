import { Button } from "@/components/ui/button";

const directions = [
	{ rises: true, arrow: "↑", label: "Will rise" },
	{ rises: false, arrow: "↓", label: "Won’t rise" },
];

/** The answer for one coin. `rises` is null until the person chooses. */
export function DirectionSelector({
	coin,
	rises,
	onChange,
}: {
	coin: string;
	rises: boolean | null;
	onChange: (rises: boolean) => void;
}) {
	return (
		<fieldset
			aria-label={`What will ${coin} do?`}
			className="grid min-w-0 grid-cols-2 gap-2"
		>
			{directions.map((direction) => (
				<Button
					key={direction.label}
					variant={rises === direction.rises ? "primary" : "secondary"}
					aria-pressed={rises === direction.rises}
					className="min-h-14 gap-2 rounded-lg border-ink px-2 font-semibold"
					onClick={() => onChange(direction.rises)}
				>
					<span aria-hidden="true">{direction.arrow}</span>
					{direction.label}
				</Button>
			))}
		</fieldset>
	);
}
