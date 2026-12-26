"use client";

import {
	PerformanceLegend,
	type SellerRecord,
	SellerRow,
} from "#/features/market";
import { type Asset, AssetPair } from "#/features/product-display";
import { EmptyState } from "@/components/ui/state";
import { sellerCells, symbolsOf } from "./cells";
import { type FilterState, MarketList } from "./market-list";

export type ListedSeller = {
	address: string;
	offer?: { assets: readonly Asset[]; price: bigint };
	record?: SellerRecord;
	boughtBefore?: boolean;
	href: string;
};

/** All sellers. Sorting by record is offered only when there are records. */
export function SellersList({
	sellers,
	knowsDeals = false,
	...state
}: FilterState & {
	sellers: readonly ListedSeller[];
	knowsDeals?: boolean;
}) {
	const records = sellers.some((seller) => seller.record !== undefined);
	return (
		<MarketList
			{...state}
			items={sellers.map((seller) => ({
				...seller,
				id: seller.address,
				seller: seller.address,
				symbols: symbolsOf(seller.offer?.assets ?? []),
				price: seller.offer?.price,
			}))}
			options={{
				sorts: records ? ["record", "price"] : ["price"],
				records,
				boughtBefore: knowsDeals,
			}}
			noun="sellers"
			label="Sellers"
			empty={
				<EmptyState title="No sellers yet" level={3}>
					The first forecast on sale brings the first seller.
				</EmptyState>
			}
			footer={records ? <PerformanceLegend /> : null}
			renderRow={({ address, offer, record, href }) => (
				<SellerRow
					key={address}
					{...sellerCells(address)}
					offer={
						offer && {
							coins: <AssetPair assets={offer.assets} />,
							price: offer.price,
						}
					}
					record={record}
					href={href}
				/>
			)}
		/>
	);
}
