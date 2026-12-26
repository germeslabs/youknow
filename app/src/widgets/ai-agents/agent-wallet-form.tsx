"use client";

import { type ComponentProps, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";

const isAddress = (text: string) => /^0x[0-9a-fA-F]{40}$/.test(text);

/** The field gets its name and error from `FormField`, the button stays next to it. */
function AddressInput({
	submitLabel,
	...props
}: ComponentProps<typeof Input> & { submitLabel: string }) {
	return (
		<div className="grid min-w-0 gap-2.5 md:grid-cols-[minmax(0,1fr)_auto]">
			<Input
				placeholder="0x…"
				autoComplete="off"
				autoCapitalize="off"
				spellCheck={false}
				className="h-12 bg-ground font-mono"
				{...props}
			/>
			<Button type="submit">{submitLabel}</Button>
		</div>
	);
}

/** Asks for the public address of the agent's wallet. It checks only the form of the address. */
function AgentWalletForm({
	name,
	onAdd,
}: {
	name: string;
	onAdd: (address: string) => void;
}) {
	const [address, setAddress] = useState("");
	const [wrong, setWrong] = useState(false);
	const input = useRef<HTMLInputElement>(null);
	return (
		<form
			noValidate
			onSubmit={(event) => {
				event.preventDefault();
				const value = address.trim();
				if (isAddress(value)) return onAdd(value);
				setWrong(true);
				input.current?.focus();
			}}
		>
			<FormField
				label={`Wallet address of ${name}`}
				error={
					wrong ? (
						<span role="alert">
							This is not a wallet address. It starts with 0x and has 42
							characters.
						</span>
					) : undefined
				}
			>
				<AddressInput
					ref={input}
					value={address}
					onChange={(event) => {
						setAddress(event.target.value);
						setWrong(false);
					}}
					submitLabel={`Add ${name}`}
				/>
			</FormField>
		</form>
	);
}

export { AgentWalletForm };
