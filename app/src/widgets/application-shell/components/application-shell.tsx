import Link from "next/link";
import type { ReactNode } from "react";

export function ApplicationShell({ children }: { children: ReactNode }) {
	return (
		<div className="min-h-dvh bg-background">
			<a
				href="#main-content"
				className="sr-only focus:not-sr-only focus:absolute focus:z-10 focus:bg-background focus:p-4"
			>
				Skip to content
			</a>
			<header className="border-b bg-card">
				<div className="mx-auto max-w-3xl px-6 py-5">
					<Link href="/" className="font-semibold tracking-tight">
						youknow
					</Link>
				</div>
			</header>
			<main
				id="main-content"
				tabIndex={-1}
				className="mx-auto max-w-3xl px-6 py-12"
			>
				{children}
			</main>
		</div>
	);
}
