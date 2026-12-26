import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";

/** The next rows of a list. Leave the button out when there are none. */
export function LoadMoreButton({
	onLoadMore,
	next,
	loading = false,
}: {
	onLoadMore: () => void;
	/** How many rows the press brings. Leave out when only the server knows it. */
	next?: number;
	loading?: boolean;
}) {
	return (
		<Button
			variant="secondary"
			// Still in focus while the rows are on their way, so the keyboard keeps its place.
			aria-disabled={loading}
			onClick={() => loading || onLoadMore()}
			className="w-full justify-self-center aria-disabled:cursor-progress md:w-auto md:min-w-52"
		>
			{loading ? (
				<>
					<Spinner />
					Loading…
				</>
			) : (
				`Show ${next === undefined ? "" : `${next} `}more`
			)}
		</Button>
	);
}
