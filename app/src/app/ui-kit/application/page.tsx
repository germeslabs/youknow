import type { Metadata } from "next";
import { ApplicationScreen } from "#/screens/ui-kit/application-screen";

export const metadata: Metadata = { title: "Application · YouKnow UI Kit" };

export default function ApplicationPage() {
	return <ApplicationScreen />;
}
