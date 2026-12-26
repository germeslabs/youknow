import { expect, it } from "vitest";
import type { Member } from "../../domain/member";
import { listMembers } from "./list-members";

it("lists active members first, then by name", async () => {
	const members: Member[] = [
		{ memberId: "1", displayName: "Alan", status: "away" },
		{ memberId: "2", displayName: "Grace", status: "active" },
		{ memberId: "3", displayName: "Ada", status: "active" },
	];

	const result = await listMembers({ listMembers: async () => members });

	expect(result.map((member) => member.displayName)).toEqual([
		"Ada",
		"Grace",
		"Alan",
	]);
});
