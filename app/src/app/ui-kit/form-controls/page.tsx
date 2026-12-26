import type { Metadata } from "next";
import { FormControlsScreen } from "#/screens/ui-kit/form-controls-screen";

export const metadata: Metadata = { title: "Form controls · YouKnow UI Kit" };

export default function FormControlsPage() {
	return <FormControlsScreen />;
}
