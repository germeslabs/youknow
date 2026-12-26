import Link from "next/link";
import { Button } from "@/components/ui/button";

export default function NotFound() {
	return (
		<section className="space-y-4">
			<h1 className="text-3xl font-semibold">Page not found</h1>
			<Button asChild>
				<Link href="/">Back to tasks</Link>
			</Button>
		</section>
	);
}
