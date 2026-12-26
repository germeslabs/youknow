import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { pageWidth } from "@/components/ui/container";
import { Logo } from "@/components/ui/logo";
import { cn } from "@/lib/utils";

function HeaderEngraving() {
	return (
		<svg
			aria-hidden="true"
			className="pointer-events-none absolute top-1/2 -right-32 max-sm:opacity-30 h-full -translate-y-1/2 mask-l-from-30% mask-l-to-55% sm:-right-16 lg:right-0 lg:mask-none"
			viewBox="0 0 550 172"
			fill="none"
			strokeWidth=".8"
		>
			<defs>
				<linearGradient id="ink">
					<stop stopColor="#2b34b5" />
					<stop offset="1" stopColor="#db4527" />
				</linearGradient>
				<linearGradient id="lines">
					<stop stopColor="#2b34b5" stopOpacity="0" />
					<stop offset=".44" stopColor="#2b34b5" />
					<stop offset="1" stopColor="#db4527" />
				</linearGradient>
			</defs>
			<g stroke="url(#lines)" opacity=".55">
				{Array.from({ length: 42 }, (_, i) => i * 5 - 15).map((y) => (
					<path
						key={y}
						d={`M0 ${y} q100 ${(Math.sin(y / 30) * 36).toFixed(2)} 200 0 t200 0 t200 0`}
					/>
				))}
			</g>
			<g transform="translate(375 86)" stroke="url(#ink)">
				{Array.from({ length: 24 }, (_, i) => i * 15).map((angle) => (
					<ellipse
						key={angle}
						rx="68"
						ry="29"
						transform={`rotate(${angle}) translate(12 0)`}
					/>
				))}
			</g>
		</svg>
	);
}

/** The page every group of the kit is shown on. */
function UiKitPage({
	title,
	description,
	children,
}: {
	title: string;
	description: string;
	children: ReactNode;
}) {
	return (
		<div className="min-h-dvh bg-ground text-ink antialiased scheme-light">
			<header className="border-b border-line">
				<div
					className={cn(
						pageWidth,
						"flex min-h-[60px] items-center gap-2 sm:gap-5 md:min-h-[72px]",
					)}
				>
					<a href="/" className="focus-visible:outline-offset-4">
						<Logo
							label="youknow home"
							className="h-5 w-[91px] min-[360px]:h-6 min-[360px]:w-28 sm:h-7 sm:w-32"
						/>
					</a>
					<a
						href="/ui-kit"
						className="border-l border-[#b0bfbb] pl-2 whitespace-nowrap font-medium underline-offset-4 hover:underline focus-visible:outline-offset-4 sm:pl-5"
					>
						UI Kit
					</a>
					<Button
						asChild
						size="sm"
						variant="ghost"
						className="ml-auto px-0 text-sm sm:px-3.5 sm:text-base"
					>
						<a href="/prototype.html">
							Prototype
							<svg
								aria-hidden="true"
								viewBox="0 0 24 24"
								className="size-4"
								fill="none"
								stroke="currentColor"
								strokeWidth="2"
							>
								<path d="M5 19 19 5M5 5h14v14" />
							</svg>
						</a>
					</Button>
				</div>
			</header>
			<div className={cn(pageWidth, "grid gap-5 py-6 sm:py-8 *:min-w-0")}>
				<div className="relative isolate overflow-hidden rounded-lg bg-mint-strong px-5 py-6 sm:px-9 sm:py-8">
					<HeaderEngraving />
					<div className="relative">
						<h1 className="font-[family-name:var(--besley)] text-[36px] wrap-break-word font-medium leading-tight tracking-[-.028em] sm:text-[56px]">
							{title}
						</h1>
						<p className="mt-2 max-w-[18ch] sm:max-w-none">{description}</p>
					</div>
				</div>
				{children}
			</div>
		</div>
	);
}

export { UiKitPage };
