import {
	countRounds,
	percentRight,
	type SellerRecord,
} from "../domain/records";
import { RowFact } from "./market-row";
import { PerformanceGrid } from "./performance-grid";

/** What is known about a seller, in a row. It takes the same columns for a new seller, so the rows stay in line. */
export function RecordFacts({ record }: { record: SellerRecord }) {
	const { rounds, calls, right, neverOpened } = record;
	const percent = percentRight(record);
	return (
		<>
			{rounds > 0 ? (
				<RowFact
					value={percent === null ? "No calls" : `${percent}% right`}
					className="md:w-[164px]"
				>
					{percent === null ? null : (
						<span className="max-md:sr-only">
							{right} of {calls},{" "}
						</span>
					)}
					<span className="whitespace-nowrap">
						<span className="md:hidden">in </span>
						{countRounds(rounds)}
					</span>
					{neverOpened > 0 ? (
						<>
							,{" "}
							<span className="whitespace-nowrap">
								{neverOpened} never opened
							</span>
						</>
					) : null}
				</RowFact>
			) : (
				<RowFact value="New" className="md:w-[164px]">
					<span className="max-md:sr-only">no results yet</span>
				</RowFact>
			)}
			<span className="max-md:hidden md:w-[110px] md:shrink-0">
				<PerformanceGrid rounds={record.recent} />
			</span>
		</>
	);
}
