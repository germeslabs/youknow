import type { PreparedOrder } from "../domain/prepared-order";

export type OrderStore = {
	add: (order: PreparedOrder, createdAt: Date) => Promise<void>;
	get: (orderId: string) => Promise<PreparedOrder | undefined>;
};
