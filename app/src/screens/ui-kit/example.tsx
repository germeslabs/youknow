import type { ReactNode } from "react";

/** One numbered card of a kit page. */
function Example({
	number,
	title,
	controls,
	children,
}: {
	number: string;
	title: string;
	controls?: ReactNode;
	children: ReactNode;
}) {
	return (
		<section className="grid min-w-0 content-start gap-6 rounded-lg border border-[#d3dbd9] bg-white p-5 sm:p-7">
			<div className="flex flex-wrap items-center justify-between gap-3">
				<h2 className="flex items-center gap-3 font-[family-name:var(--besley)] text-[21px] font-medium tracking-tight">
					<span className="font-[family-name:var(--dm-mono)] text-sm text-[#4f5370]">
						{number}
					</span>
					{title}
				</h2>
				{controls}
			</div>
			{children}
		</section>
	);
}

export { Example };
