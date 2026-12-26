import type * as React from "react";

import {
	SortableHeader,
	type SortDirection,
} from "@/components/ui/sortable-header";
import { cn } from "@/lib/utils";

type DataTableSort = { column: string; direction: SortDirection };

type DataTableColumn<Row> = {
	key: string;
	header: React.ReactNode;
	cell: (row: Row) => React.ReactNode;
	align?: "left" | "right";
	/** Shows a sort button in the header. The caller sorts the rows. */
	sortable?: boolean;
	/** Leave the column out below 768 px. Repeat what matters in another cell. */
	hideOnPhone?: boolean;
};

function DataTable<Row>({
	caption,
	columns,
	rows,
	rowKey,
	sort,
	onSortChange,
	className,
	...props
}: Omit<React.ComponentProps<"table">, "children"> & {
	/** The name of the table for screen readers. */
	caption: string;
	/** The first column names the row. */
	columns: readonly DataTableColumn<Row>[];
	rows: readonly Row[];
	rowKey: (row: Row) => string;
	sort?: DataTableSort;
	onSortChange?: (sort: DataTableSort) => void;
}) {
	const cellClass = (column: DataTableColumn<Row>) =>
		cn(
			"py-3 pr-4 last:pr-0",
			column.align === "right" && "text-right",
			column.hideOnPhone && "max-md:hidden",
		);
	return (
		// A table that is still too wide scrolls inside its own box, not the page.
		<div className="min-w-0 overflow-x-auto">
			<table
				data-slot="data-table"
				className={cn(
					"w-full border-collapse text-left wrap-break-word",
					className,
				)}
				{...props}
			>
				<caption className="sr-only">{caption}</caption>
				<thead className="border-b-[1.5px] border-ink text-sm text-ink-soft">
					<tr>
						{columns.map((column) =>
							column.sortable && onSortChange ? (
								<SortableHeader
									key={column.key}
									align={column.align}
									direction={
										sort?.column === column.key ? sort.direction : undefined
									}
									onSort={(direction) =>
										onSortChange({ column: column.key, direction })
									}
									className={cn(cellClass(column), "py-0")}
								>
									{column.header}
								</SortableHeader>
							) : (
								<th
									key={column.key}
									scope="col"
									className={cn(cellClass(column), "py-2 font-normal")}
								>
									{column.header}
								</th>
							),
						)}
					</tr>
				</thead>
				<tbody>
					{rows.map((row) => (
						<tr key={rowKey(row)} className="border-b border-line">
							{columns.map((column, index) =>
								index === 0 ? (
									<th
										key={column.key}
										scope="row"
										className={cn(cellClass(column), "font-semibold")}
									>
										{column.cell(row)}
									</th>
								) : (
									<td key={column.key} className={cellClass(column)}>
										{column.cell(row)}
									</td>
								),
							)}
						</tr>
					))}
				</tbody>
			</table>
		</div>
	);
}

export { DataTable, type DataTableColumn, type DataTableSort };
