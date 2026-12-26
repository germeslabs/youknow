export type Member = {
	memberId: string;
	displayName: string;
	status: "active" | "away";
};

export function isMemberActive(member: Member): boolean {
	return member.status === "active";
}
