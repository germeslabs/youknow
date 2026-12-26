import type { Member } from "../../domain/member";
import type { IMemberDirectory } from "../../ports/member-directory";

export function createInMemoryMemberDirectory(
	seed: Member[],
): IMemberDirectory {
	const members = new Map(seed.map((member) => [member.memberId, member]));

	return {
		load: async (memberId) => {
			const member = members.get(memberId);
			return member ? { ...member } : null;
		},
		list: async () => [...members.values()].map((member) => ({ ...member })),
	};
}
