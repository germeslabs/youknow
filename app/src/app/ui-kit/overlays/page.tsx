import type { Metadata } from "next";
import { OverlaysScreen } from "#/screens/ui-kit/overlays-screen";

export const metadata: Metadata = { title: "Overlays · YouKnow UI Kit" };

export default function OverlaysPage() {
	return <OverlaysScreen />;
}
