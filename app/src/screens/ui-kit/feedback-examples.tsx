"use client";

import { useState } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { ButtonGroup } from "@/components/ui/button-group";
import { Spinner } from "@/components/ui/spinner";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/state";
import { Text } from "@/components/ui/text";
import { Toast } from "@/components/ui/toast";
import { Example } from "./example";

const results = {
	empty: "Empty",
	loading: "Loading",
	error: "Failed",
} as const;

function FeedbackExamples() {
	const [note, setNote] = useState({ id: 0, text: "" });
	const [failed, setFailed] = useState(false);
	const [result, setResult] = useState<keyof typeof results>("empty");

	return (
		<>
			<Toast noteId={note.id} onDismiss={() => setNote({ ...note, text: "" })}>
				{note.text}
			</Toast>
			<div className="grid gap-5 md:grid-cols-2">
				<Example number="01" title="Toast">
					<Text tone="muted">
						A short note leaves after five seconds. It waits while the pointer
						is on it.
					</Text>
					<Button
						variant="secondary"
						onClick={() =>
							setNote({ id: note.id + 1, text: "Filters are saved" })
						}
					>
						Save the filters
					</Button>
				</Example>
				<Example number="02" title="Spinner">
					<div className="flex items-center gap-3.5">
						<Spinner />
						<Text>Waiting for the wallet</Text>
					</div>
					<Text tone="muted">
						It turns slowly when the system asks for less motion.
					</Text>
				</Example>
			</div>
			<Example
				number="03"
				title="Alert"
				controls={
					<Button
						size="sm"
						variant="secondary"
						onClick={() => setFailed(!failed)}
					>
						{failed ? "Hide the refusal" : "Simulate a refusal"}
					</Button>
				}
			>
				<div className="grid gap-3">
					{failed ? (
						<Alert
							live
							tone="bad"
							title="Nothing was charged"
							action={
								<Button size="sm" onClick={() => setFailed(false)}>
									Try again
								</Button>
							}
						>
							The payment was refused.
						</Alert>
					) : null}
					<Alert title="This is test USDC">It has no value.</Alert>
					<Alert tone="good" title="The money is in the agent’s wallet" />
					<Alert tone="warning" title="This page shows old data">
						Buying is off until the data is up to date.
					</Alert>
				</div>
			</Example>
			<Example
				number="04"
				title="EmptyState, LoadingState and ErrorState"
				controls={
					<ButtonGroup variant="segmented" aria-label="Result of a search">
						{(Object.keys(results) as Array<keyof typeof results>).map(
							(item) => (
								<Button
									key={item}
									size="sm"
									variant="ghost"
									aria-pressed={result === item}
									onClick={() => setResult(item)}
								>
									{results[item]}
								</Button>
							),
						)}
					</ButtonGroup>
				}
			>
				{result === "empty" ? (
					<EmptyState
						level={3}
						title="No seller fits these filters"
						action={
							<Button size="sm" onClick={() => setResult("loading")}>
								Reset the filters
							</Button>
						}
					>
						Try a higher price or another name.
					</EmptyState>
				) : null}
				{result === "loading" ? (
					<LoadingState level={3} title="Your payment is on its way">
						You can close this window. The page will find the purchase.
					</LoadingState>
				) : null}
				{result === "error" ? (
					<ErrorState
						level={3}
						title="We can’t check it now"
						retryLabel="Check again"
						onRetry={() => setResult("loading")}
						action={
							<Button asChild size="sm" variant="secondary">
								<a href="/prototype.html?s=g2">Back to the market</a>
							</Button>
						}
					>
						Your payment may still be on its way. Do not pay again.
					</ErrorState>
				) : null}
			</Example>
		</>
	);
}

export { FeedbackExamples };
