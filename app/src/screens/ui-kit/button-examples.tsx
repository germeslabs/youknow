"use client";

import type { ComponentProps, ReactNode } from "react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { ButtonGroup } from "@/components/ui/button-group";
import { CopyButton } from "@/components/ui/copy-button";
import { IconButton } from "@/components/ui/icon-button";

const address = "https://app.youknow.markets/api/mcp";
const markets = {
	"On sale": "Forecasts available to buy.",
	Running: "Rounds in progress.",
	Finished: "Rounds with a result.",
} as const;

const paths = {
	arrow: "M4 12h16m-7-7 7 7-7 7",
	bookmark: "M6 4q0-1 1-1h10q1 0 1 1v17l-6-4-6 4Z",
	reset: "M3 4v6h6M3 10a9 9 0 1 1 2 8",
	plus: "M4 12h16M12 4v16",
	minus: "M4 12h16",
	copy: "M9 9h12v12H9ZM15 6V3H3v12h3",
};

function Icon({ name }: { name: keyof typeof paths }) {
	return (
		<svg
			aria-hidden="true"
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			strokeWidth="1.75"
			strokeLinecap="round"
			strokeLinejoin="round"
		>
			<path d={paths[name]} />
		</svg>
	);
}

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

function ExampleLink({
	href,
	children,
	disabled,
	...props
}: ComponentProps<typeof Button> & { href: string }) {
	if (disabled)
		return (
			<Button {...props} disabled>
				{children}
			</Button>
		);
	return (
		<Button {...props} asChild>
			<a href={href}>{children}</a>
		</Button>
	);
}

async function denyCopy() {
	throw new Error("Clipboard access denied");
}

function ButtonExamples() {
	const [compact, setCompact] = useState(false);
	const [disabled, setDisabled] = useState(false);
	const [saved, setSaved] = useState(false);
	const [denied, setDenied] = useState(false);
	const [copies, setCopies] = useState(3);
	const [market, setMarket] = useState<keyof typeof markets>("On sale");
	const size = compact ? "sm" : "default";

	function reset() {
		setSaved(false);
		setMarket("On sale");
		setCopies(3);
		setDenied(false);
		setCompact(false);
	}

	const sample = {
		size,
		disabled,
		fullWidth: true,
		className: "max-lg:px-2 md:w-auto",
	} as const;
	const variants = {
		Primary: (
			<ExampleLink {...sample} href="/prototype.html?s=g6">
				Open market <Icon name="arrow" />
			</ExampleLink>
		),
		Outline: (
			<ExampleLink {...sample} variant="outline" href="/prototype.html?s=s1">
				Make a forecast
			</ExampleLink>
		),
		Secondary: (
			<Button
				{...sample}
				variant="secondary"
				aria-pressed={saved}
				onClick={() => setSaved(!saved)}
			>
				<Icon name="bookmark" />
				{saved ? "Saved" : "Save"}
			</Button>
		),
		Ghost: (
			<Button {...sample} variant="ghost" onClick={reset}>
				<Icon name="reset" />
				Reset
			</Button>
		),
		Link: (
			<ExampleLink {...sample} variant="link" href="/journey.html">
				Journey map
			</ExampleLink>
		),
	};

	return (
		<>
			<Example
				number="01"
				title="Button"
				controls={
					<div className="flex gap-5 text-sm accent-[#17174a]">
						<label className="flex cursor-pointer items-center gap-2">
							<input
								type="checkbox"
								className="size-4"
								checked={compact}
								onChange={(e) => setCompact(e.target.checked)}
							/>
							Compact
						</label>
						<label className="flex cursor-pointer items-center gap-2">
							<input
								type="checkbox"
								className="size-4"
								checked={disabled}
								onChange={(e) => setDisabled(e.target.checked)}
							/>
							Disabled
						</label>
					</div>
				}
			>
				<div className="grid gap-3 md:flex md:items-start md:justify-around lg:gap-5">
					{Object.entries(variants).map(([name, button]) => (
						<div
							key={name}
							className="grid items-center gap-2 max-md:grid-cols-[4.5rem_1fr] md:justify-items-center md:gap-3"
						>
							{button}
							<span className="text-sm text-[#4f5370] max-md:order-first">
								{name}
							</span>
						</div>
					))}
				</div>
			</Example>
			<div className="grid gap-5 md:grid-cols-2">
				<Example number="02" title="IconButton">
					<div className="grid gap-3">
						<ButtonGroup
							aria-label="Number of copies"
							className="justify-between"
						>
							<IconButton
								variant="outline"
								aria-label="Remove a copy"
								disabled={copies === 1}
								onClick={() => setCopies(copies - 1)}
							>
								<Icon name="minus" />
							</IconButton>
							<output className="font-[family-name:var(--besley)] text-2xl">
								{copies} {copies === 1 ? "copy" : "copies"}
							</output>
							<IconButton
								variant="outline"
								aria-label="Add a copy"
								disabled={copies === 5}
								onClick={() => setCopies(copies + 1)}
							>
								<Icon name="plus" />
							</IconButton>
						</ButtonGroup>
						<p className="text-center text-sm text-[#4f5370]">
							Choose between 1 and 5 copies.
						</p>
					</div>
				</Example>
				<Example number="03" title="ButtonGroup">
					<div className="grid gap-3">
						<ButtonGroup variant="segmented" aria-label="Market status">
							{(Object.keys(markets) as Array<keyof typeof markets>).map(
								(item) => (
									<Button
										key={item}
										variant="ghost"
										size="sm"
										className="text-sm sm:text-base"
										aria-pressed={market === item}
										onClick={() => setMarket(item)}
									>
										{item}
									</Button>
								),
							)}
						</ButtonGroup>
						<p
							aria-live="polite"
							className="text-center text-sm text-[#4f5370]"
						>
							{markets[market]}
						</p>
					</div>
				</Example>
			</div>
			<Example
				number="04"
				title="CopyButton"
				controls={
					<label className="flex cursor-pointer items-center gap-2 text-sm accent-[#17174a]">
						<input
							type="checkbox"
							className="size-4"
							checked={denied}
							onChange={(e) => setDenied(e.target.checked)}
						/>
						Simulate denied access
					</label>
				}
			>
				<div className="flex flex-col gap-3 rounded-lg border border-[#d3dbd9] bg-[#f4f7f6] p-3 sm:flex-row sm:items-center sm:justify-between">
					<code className="font-[family-name:var(--dm-mono)] text-sm wrap-anywhere sm:pl-2">
						{address}
					</code>
					<CopyButton
						key={String(denied)}
						text={address}
						writeText={denied ? denyCopy : undefined}
						className="min-w-32 data-[state=success]:text-[#0b6a55] data-[state=error]:text-[#b5331a]"
					>
						<Icon name="copy" />
						Copy
					</CopyButton>
				</div>
			</Example>
		</>
	);
}

export { ButtonExamples };
