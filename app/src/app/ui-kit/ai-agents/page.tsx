import type { Metadata } from "next";
import { AiAgentsScreen } from "#/screens/ui-kit/ai-agents-screen";

export const metadata: Metadata = { title: "AI agents · YouKnow UI Kit" };

export default function AiAgentsPage() {
	return <AiAgentsScreen />;
}
