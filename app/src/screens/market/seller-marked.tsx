import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import styles from "./sellers.module.css";

/**
 * A number over a thin line. `value` goes from −1 to 1: blue is good, red is bad. The further from an average result,
 * the longer the line, and close to it there is none.
 */
export function Marked({
	value,
	children,
}: {
	value: number;
	children: ReactNode;
}) {
	const size = Math.min(1, Math.abs(value));
	return (
		<span className={styles.marked}>
			{children}
			<i
				aria-hidden="true"
				className={cn(value > 0 ? styles.up : styles.down)}
				style={{ width: size < 0.1 ? 0 : size * 44 }}
			/>
		</span>
	);
}
