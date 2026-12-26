import { type SellerRecord, shareRight } from "../domain/records";
import { RowFact } from "./market-row";
import { PerformanceGrid } from "./performance-grid";

/** What is known about a seller, in a row. It takes the same columns for a new seller, so the rows stay in line. */
export function RecordFacts({ record }: { record: SellerRecord }) {
	return (
		<>
			{record.calls > 0 ? (
				<RowFact value={`${Math.round(shareRight(record) * 100)}% right`}>
					<span className="max-md:sr-only">
						{record.right} of {record.calls} calls
					</span>
				</RowFact>
			) : (
				<RowFact value="New">
					<span className="max-md:sr-only">no results yet</span>
				</RowFact>
			)}
			<span className="max-md:hidden md:w-[110px] md:shrink-0">
				<PerformanceGrid rounds={record.recent} />
			</span>
		</>
	);
}
