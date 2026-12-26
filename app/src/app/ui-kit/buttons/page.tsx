import type { Metadata } from "next";
import { Besley, DM_Mono, Schibsted_Grotesk } from "next/font/google";
import { ButtonsScreen } from "#/screens/ui-kit/buttons-screen";

const heading = Besley({ subsets: ["latin"], variable: "--besley" });
const mono = DM_Mono({
	weight: "400",
	subsets: ["latin"],
	variable: "--dm-mono",
});
const sans = Schibsted_Grotesk({ subsets: ["latin"] });

export const metadata: Metadata = {
	title: "Buttons · YouKnow UI Kit",
	robots: { index: false },
};

export default function ButtonsPage() {
	return (
		<div
			data-layout="standalone"
			className={`${heading.variable} ${mono.variable} ${sans.className}`}
		>
			<ButtonsScreen />
		</div>
	);
}
