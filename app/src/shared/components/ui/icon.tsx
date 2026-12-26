import type * as React from "react";

import { cn } from "@/lib/utils";

const icons = {
	"arrow-left": <path d="M20 12H4m7-7-7 7 7 7" />,
	"arrow-right": <path d="M4 12h16m-7-7 7 7-7 7" />,
	"arrow-up-right": <path d="M5 19 19 5M5 5h14v14" />,
	"chevron-down": <path d="m6 9 6 6 6-6" />,
	alert: <path d="M12 3 2 20.5h20ZM12 9.5v5M12 17.5v.1" />,
	bookmark: <path d="M6 4q0-1 1-1h10q1 0 1 1v17l-6-4-6 4Z" />,
	check: <path d="m5 12.5 4.5 4.500L19 7.5" />,
	close: <path d="m6 6 12 12M18 6 6 18" />,
	copy: <path d="M9 9h12v12H9ZM15 6V3H3v12h3" />,
	filters: (
		<path d="M3 7h9M18 7h3M3 17h3M12 17h9M15 4.500a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5ZM9 14.500a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5Z" />
	),
	info: (
		<path d="M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18ZM12 11v5.500M12 7.500v.1" />
	),
	minus: <path d="M4 12h16" />,
	plus: <path d="M4 12h16M12 4v16" />,
	reset: <path d="M3 4v6h6M3 10a9 9 0 1 1 2 8" />,
	search: (
		<path d="M10.5 4a6.5 6.5 0 1 1 0 13 6.5 6.5 0 0 1 0-13ZM15.5 15.5 20 20" />
	),
	// The five sections of the site, as drawn in the prototype.
	agent: (
		<path d="M7.5 9h9A2.5 2.5 0 0 1 19 11.500v6a2.5 2.5 0 0 1-2.5 2.500h-9A2.5 2.5 0 0 1 5 17.500v-6A2.5 2.5 0 0 1 7.5 9ZM12 9V5M9.5 14v1.500M14.5 14v1.5" />
	),
	deals: <path d="M6 4h12v17l-3-2-3 2-3-2-3 2ZM9.5 9h5M9.5 13h5" />,
	forecast: <path d="M12 4a8 8 0 1 1 0 16 8 8 0 0 1 0-16ZM12 8v8M8 12h8" />,
	market: <path d="m4 18 5-6 4 3 7-9M15 6h5v5" />,
	sellers: (
		<path d="M10 5.500a3.5 3.5 0 1 1 0 7 3.5 3.5 0 0 1 0-7ZM3.5 20c.6-3.6 3-5.5 6.5-5.500s5.9 1.9 6.5 5.500M17 5.800a3.5 3.5 0 0 1 0 6.400M19 15c2 .8 3.2 2.5 3.5 5" />
	),
};

type IconName = keyof typeof icons;

/** Decorative unless it has a `label`. Buttons set their own icon size. */
function Icon({
	name,
	label,
	className,
	...props
}: Omit<React.ComponentProps<"svg">, "name" | "children"> & {
	name: IconName;
	label?: string;
}) {
	return (
		<svg
			data-slot="icon"
			role={label ? "img" : undefined}
			aria-label={label}
			aria-hidden={label ? undefined : true}
			viewBox="0 0 24 24"
			width="22"
			height="22"
			fill="none"
			stroke="currentColor"
			strokeWidth="1.75"
			strokeLinecap="round"
			strokeLinejoin="round"
			className={cn("shrink-0", className)}
			{...props}
		>
			{icons[name]}
		</svg>
	);
}

export { Icon, type IconName };
