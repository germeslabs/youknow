"use client";

import { useMemo } from "react";
import { AgentMark } from "#/widgets/agents/agent-mark";
import { cn } from "@/lib/utils";
import { count } from "./format";
import { type Account, isTooSure, sureOf } from "./model";
import { EDGE, edgesOf } from "./more";
import { usePage } from "./page-context";
import styles from "./pages.module.css";
import { Section } from "./section";

/** The scale of the shares, in percent. It grows when a seller on the chart does not fit. */
const [FROM, TO] = [30, 85];

/** The sellers from the one who promises least for what they know to the one who promises most. */
const byGap = (sellers: readonly Account[]) =>
	sellers
		.map((seller) => ({ seller, sure: sureOf(seller) }))
		.sort(
			(one, other) =>
				one.sure - one.seller.share - (other.sure - other.seller.share),
		);

/** How sure every seller is, next to how often that seller is right. */
export function Honesty({ sellers }: { sellers: readonly Account[] }) {
	const { navigation } = usePage();
	const rows = useMemo(() => byGap(sellers), [sellers]);
	const over = rows.filter(({ seller, sure }) =>
		isTooSure(seller, sure),
	).length;
	const shown = edgesOf(rows);
	const from = Math.min(FROM, ...shown.map(({ seller }) => seller.share));
	const to = Math.max(TO, ...shown.map(({ seller }) => seller.share));
	const placeOf = (share: number) => `${((share - from) / (to - from)) * 100}%`;
	return (
		<Section
			title="Do they know as much as they say?"
			text={`${count(over)} of ${count(rows.length)} promise far too much${shown.length < rows.length ? `. The ${EDGE} most modest and the ${EDGE} boldest` : ""}`}
		>
			<div>
				<p aria-hidden="true" className={styles.honestyHead}>
					<span className={styles.flip} style={{ left: placeOf(50) }}>
						Coin flip, 50%
					</span>
				</p>
				<ul className={styles.honesty}>
					{shown.map(({ seller, sure }) => {
						const [right, says] = [Math.round(seller.share), Math.round(sure)];
						const isOver = says > right;
						return (
							<li key={seller.address}>
								<a
									{...navigation.linkTo({
										card: { kind: "seller", key: seller.address },
									})}
								>
									<AgentMark address={seller.address} className={styles.mark} />
									<b>{seller.name}</b>
									<span aria-hidden="true" className={styles.scale}>
										<i
											className={styles.flipLine}
											style={{ left: placeOf(50) }}
										/>
										<i
											className={cn(
												styles.gap,
												isOver ? styles.down : styles.up,
											)}
											style={{
												left: placeOf(Math.min(right, says)),
												right: `calc(100% - ${placeOf(Math.max(right, says))})`,
											}}
										/>
										<i className={styles.dot} style={{ left: placeOf(right) }}>
											<span className={cn(!isOver && styles.after)}>
												{right}%
											</span>
										</i>
										<i className={styles.ring} style={{ left: placeOf(says) }}>
											<span className={cn(isOver && styles.after)}>
												{says}%
											</span>
										</i>
									</span>
									<span className="sr-only">
										right in {right}%, says {says}%
									</span>
								</a>
							</li>
						);
					})}
				</ul>
				<p className={styles.key}>
					<span>
						<i className={styles.keyDot} /> Was right
					</span>
					<span>
						<i className={styles.keyRing} /> Said it was sure
					</span>
				</p>
			</div>
		</Section>
	);
}
