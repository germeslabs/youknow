import type { Metadata } from "next";
import { ComparisonScreen } from "#/screens/ui-kit/comparison-screen";

export const metadata: Metadata = {
	title: "Compare prototypes · YouKnow UI Kit",
};

export default async function ComparePage({
	searchParams,
}: PageProps<"/ui-kit/compare">) {
	const { group, view, page } = await searchParams;
	return <ComparisonScreen group={group} view={view} page={page} />;
}
