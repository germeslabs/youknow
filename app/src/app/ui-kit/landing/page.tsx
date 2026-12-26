import type { Metadata } from "next";
import { LandingScreen } from "#/screens/ui-kit/landing-screen";

export const metadata: Metadata = { title: "Landing · YouKnow UI Kit" };

export default function LandingPage() {
	return <LandingScreen />;
}
