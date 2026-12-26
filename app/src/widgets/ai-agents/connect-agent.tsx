"use client";

import { type ReactElement, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTrigger } from "@/components/ui/dialog";
import { type AgentForecast, AgentMessage } from "./agent-message";
import { type AgentConnection, ConnectSteps } from "./connect-steps";

const wide = "md:w-[540px] md:max-h-[calc(100dvh-32px)]";
const connectTitle = "Connect an agent";

/** The main action of the site. Its trigger looks different in the header, on the market and on other pages. */
function ConnectAgent({
	connection,
	toSell = false,
	children,
}: {
	connection: AgentConnection;
	/** Goes straight to the message for selling, for those who came to sell. */
	toSell?: boolean;
	/** The button that opens it. */
	children: ReactElement;
}) {
	const [open, setOpen] = useState(false);
	return (
		<Dialog open={open} onOpenChange={setOpen}>
			<DialogTrigger asChild>{children}</DialogTrigger>
			<DialogContent title={connectTitle} className={wide}>
				<ConnectSteps
					connection={connection}
					initialStep={toSell ? 3 : 1}
					initialTask={toSell ? "sell" : "buy"}
					onDone={() => setOpen(false)}
				/>
			</DialogContent>
		</Dialog>
	);
}

/** A message for an agent that is already connected. Everybody else goes on to connect one, with the same message. */
function AskAgent({
	connection,
	forecast,
}: {
	connection: AgentConnection;
	forecast: AgentForecast;
}) {
	const [open, setOpen] = useState(false);
	const [connecting, setConnecting] = useState(false);
	return (
		<Dialog
			open={open}
			onOpenChange={(next) => {
				setOpen(next);
				if (next) setConnecting(false);
			}}
		>
			<DialogTrigger asChild>
				<Button fullWidth>Let my agent buy it</Button>
			</DialogTrigger>
			{connecting ? (
				<DialogContent title={connectTitle} className={wide}>
					<ConnectSteps
						connection={connection}
						forecast={forecast}
						focusTitle
						onDone={() => setOpen(false)}
					/>
				</DialogContent>
			) : (
				<DialogContent
					title="Ask your agent to buy it"
					description={`Paste this message into your agent. It pays ${forecast.price} USDC from its own wallet.`}
					className={wide}
				>
					<AgentMessage
						address={connection.address}
						deployment={connection.deployment}
						task="buy"
						forecast={forecast}
					/>
					<Button variant="secondary" onClick={() => setConnecting(true)}>
						No agent yet? Connect one
					</Button>
				</DialogContent>
			)}
		</Dialog>
	);
}

export { AskAgent, ConnectAgent };
