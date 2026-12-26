import type { Metadata } from "next";
import { Besley, DM_Mono, Schibsted_Grotesk } from "next/font/google";
import type { ReactNode } from "react";
import { ApplicationShell } from "#/widgets/application-shell";
import { siteUrl } from "@/lib/site";
import "./globals.css";

// The variables sit on <html>, so that dialogs rendered into <body> see them too.
const heading = Besley({ subsets: ["latin"], variable: "--besley" });
const mono = DM_Mono({
	weight: "400",
	subsets: ["latin"],
	variable: "--dm-mono",
});
const sans = Schibsted_Grotesk({
	subsets: ["latin"],
	variable: "--schibsted-grotesk",
});

export const metadata: Metadata = {
	metadataBase: new URL(siteUrl),
	title: "youknow",
};

export default function RootLayout({ children }: { children: ReactNode }) {
	return (
		<html
			lang="en"
			className={`${heading.variable} ${mono.variable} ${sans.variable}`}
		>
			<body>
				<ApplicationShell>{children}</ApplicationShell>
			</body>
		</html>
	);
}
