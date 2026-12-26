import type { ReactNode } from "react";
import { AddressDisplay, type Asset } from "#/features/product-display";
import { SellerAvatar } from "#/widgets/banknotes";

/** A seller is an address and a drawing made from it. There are no names. */
export function sellerCells(address: string): {
	avatar: ReactNode;
	seller: ReactNode;
} {
	return {
		// The address stands next to the drawing, so a screen reader does not need it twice.
		avatar: (
			<span aria-hidden="true" className="flex shrink-0">
				<SellerAvatar address={address} />
			</span>
		),
		seller: (
			<span className="max-md:text-[15px]">
				<AddressDisplay address={address} compact />
			</span>
		),
	};
}

export function symbolsOf(assets: readonly Asset[]): string[] {
	return assets.map((asset) => asset.symbol);
}
