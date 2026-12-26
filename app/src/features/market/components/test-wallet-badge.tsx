import { Badge } from "@/components/ui/badge";
import type { SellerRecord } from "../domain/records";

/** Our own wallet sells to test the market. Everybody must see that next to its name. */
export function TestWalletBadge({ record }: { record?: SellerRecord }) {
	return record?.testWallet ? (
		<Badge tone="sand" className="align-middle">
			Test wallet
		</Badge>
	) : null;
}
