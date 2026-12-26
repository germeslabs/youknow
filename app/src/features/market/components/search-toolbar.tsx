import type { ReactNode } from "react";
import { SearchInput } from "@/components/ui/search-input";
import { cn } from "@/lib/utils";

/** Search and filters on one line. `lead` is what decides the list first, such as the choice of a round. */
export function SearchToolbar({
	query,
	onQueryChange,
	label = "Find a coin or a seller by address",
	placeholder = "Coin or seller",
	lead,
	filters,
}: {
	query: string;
	onQueryChange: (query: string) => void;
	label?: string;
	placeholder?: string;
	lead?: ReactNode;
	filters?: ReactNode;
}) {
	return (
		<search
			className={cn(
				"flex min-w-0 flex-col gap-3 md:flex-row md:items-start",
				lead ? "md:justify-between" : "md:justify-end",
			)}
		>
			{lead}
			<div className="flex min-w-0 gap-2.5">
				<SearchInput
					value={query}
					onChange={(event) => onQueryChange(event.target.value)}
					aria-label={label}
					placeholder={placeholder}
					autoComplete="off"
					spellCheck={false}
					className="min-w-0 flex-1 md:w-60 md:flex-none"
				/>
				{filters}
			</div>
		</search>
	);
}
