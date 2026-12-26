import type * as React from "react";
import { cn } from "@/lib/utils";
import { DisplayText } from "./display-text";

/** Keep the digits together. The unit may wrap or sit below a large coupon value. */
export function MoneyAmount({
	value,
	unit,
	size = "amount",
	...props
}: Omit<React.ComponentProps<typeof DisplayText>, "children"> & {
	value: React.ReactNode;
	unit: string;
}) {
	return (
		<DisplayText size={size} {...props}>
			<span className="whitespace-nowrap">{value}</span>{" "}
			<small
				className={cn(
					"font-sans font-normal tracking-normal",
					size === "coupon"
						? "ml-0.5 text-sm lg:mt-1.5 lg:ml-0 lg:block"
						: "text-[15px]",
				)}
			>
				{unit}
			</small>
		</DisplayText>
	);
}
