import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = { robots: { index: false } };

export default function UiKitLayout({ children }: { children: ReactNode }) {
	return <div data-layout="standalone">{children}</div>;
}
