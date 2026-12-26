"use client";

import { Button } from "@/components/ui/button";

export default function ErrorBoundary({ retry }: { retry: () => void }) {
	return (
		<section role="alert" className="space-y-4">
			<h1 className="text-3xl font-semibold">Something went wrong</h1>
			<Button onClick={() => retry()}>Try again</Button>
		</section>
	);
}
