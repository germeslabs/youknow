import Link from "next/link";
import { Button } from "@/components/ui/button";
import type { Member } from "../domain/member";

/** The selection lives in the URL, so each option is a link rather than client state. */
export function MemberFilter({
	members,
	selectedMemberId,
	hrefFor,
}: {
	members: Member[];
	selectedMemberId?: string;
	hrefFor: (memberId?: string) => string;
}) {
	const options = [
		{ memberId: undefined, label: "Everyone" },
		...members.map((member) => ({
			memberId: member.memberId,
			label:
				member.status === "away"
					? `${member.displayName} (away)`
					: member.displayName,
		})),
	];

	return (
		<nav aria-label="Filter by member" className="flex flex-wrap gap-2">
			{options.map(({ memberId, label }) => {
				const isSelected = memberId === selectedMemberId;
				return (
					<Button
						key={memberId ?? "everyone"}
						asChild
						variant={isSelected ? "secondary" : "ghost"}
					>
						<Link
							href={hrefFor(memberId)}
							aria-current={isSelected ? "page" : undefined}
						>
							{label}
						</Link>
					</Button>
				);
			})}
		</nav>
	);
}
