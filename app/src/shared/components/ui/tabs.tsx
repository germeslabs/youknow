"use client";

import { Tabs as TabsPrimitive } from "radix-ui";
import type * as React from "react";

import { cn } from "@/lib/utils";

/** Views of one page. Arrow keys move between the tabs. For the value of a form use radio buttons instead. */
function Tabs({
	className,
	...props
}: React.ComponentProps<typeof TabsPrimitive.Root>) {
	return (
		<TabsPrimitive.Root
			data-slot="tabs"
			className={cn("grid min-w-0 gap-4", className)}
			{...props}
		/>
	);
}

function TabsList({
	className,
	...props
}: React.ComponentProps<typeof TabsPrimitive.List> & {
	"aria-label": string;
}) {
	return (
		<TabsPrimitive.List
			data-slot="tabs-list"
			className={cn(
				"grid w-full min-w-0 auto-cols-fr grid-flow-col gap-0.5 rounded-lg bg-tint p-[3px] md:max-w-[420px]",
				className,
			)}
			{...props}
		/>
	);
}

function TabsTrigger({
	className,
	...props
}: React.ComponentProps<typeof TabsPrimitive.Trigger>) {
	return (
		<TabsPrimitive.Trigger
			data-slot="tabs-trigger"
			className={cn(
				"min-h-[42px] min-w-0 cursor-pointer rounded-[6px] px-1 leading-tight hover:not-data-[state=active]:bg-ink/8 focus-visible:relative focus-visible:z-1 focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-brand-blue disabled:cursor-not-allowed disabled:opacity-45 data-[state=active]:bg-ink data-[state=active]:font-semibold data-[state=active]:text-white",
				className,
			)}
			{...props}
		/>
	);
}

function TabsContent({
	className,
	...props
}: React.ComponentProps<typeof TabsPrimitive.Content>) {
	return (
		<TabsPrimitive.Content
			data-slot="tabs-content"
			className={cn(
				"min-w-0 rounded-[6px] focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-brand-blue",
				className,
			)}
			{...props}
		/>
	);
}

export { Tabs, TabsContent, TabsList, TabsTrigger };
