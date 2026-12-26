import type { Member } from "../../domain/member";
import type { ListMembersFn } from "../../ports/member-directory";

/** Active members first, then alphabetically. */
export async function listMembers(deps: {
	listMembers: ListMembersFn;
}): Promise<Member[]> {
	const members = await deps.listMembers();
	return members.toSorted(
		(a, b) =>
			a.status.localeCompare(b.status) ||
			a.displayName.localeCompare(b.displayName),
	);
}
