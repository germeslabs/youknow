"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { count } from "./format";

/** There can be thousands of agents and deals, so a list shows the first ones and the rest in steps. */
const [FIRST, STEP] = [10, 50];

/** The part of a list that is on the page, and the button that adds the next part. */
export function useMore<Item>(items: readonly Item[]) {
	const [limit, setLimit] = useState(FIRST);
	const left = items.length - limit;
	return {
		shown: items.slice(0, limit),
		more:
			left > 0 ? (
				<div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
					<Button variant="outline" onClick={() => setLimit(limit + STEP)}>
						Show {count(Math.min(STEP, left))} more
					</Button>
					<span>
						{count(limit)} of {count(items.length)}
					</span>
				</div>
			) : null,
	};
}

/** So many from each end of an ordered list fit into a chart that is read at once. */
export const EDGE = 5;

/** The two ends of an ordered list, or all of it when it is short. */
export const edgesOf = <Item,>(items: readonly Item[]): readonly Item[] =>
	items.length > EDGE * 2
		? [...items.slice(0, EDGE), ...items.slice(-EDGE)]
		: items;
