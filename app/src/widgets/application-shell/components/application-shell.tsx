import Link from "next/link";
import type { ReactNode } from "react";
import { Logo } from "@/components/ui/logo";

export function ApplicationShell({ children }: { children: ReactNode }) {
	return (
		<div className="min-h-dvh bg-background">
			<a
				href="#main-content"
				className="sr-only focus:not-sr-only focus:absolute focus:z-10 focus:bg-background focus:p-4"
			>
				Skip to content
			</a>
			<header className="border-b bg-card has-[+main_[data-layout=standalone]]:hidden">
				<div className="mx-auto flex h-[60px] max-w-[1280px] items-center px-5 md:h-[72px] md:px-10">
					<Link href="/" className="py-2">
						<Logo
							label="youknow, home"
							className="h-[25px] w-28 md:h-7 md:w-32"
						/>
					</Link>
				</div>
			</header>
			<main
				id="main-content"
				tabIndex={-1}
				className="mx-auto max-w-[1280px] px-5 py-12 md:px-10 has-[[data-layout=standalone]]:max-w-none has-[[data-layout=standalone]]:p-0"
			>
				{children}
			</main>
		</div>
	);
}
