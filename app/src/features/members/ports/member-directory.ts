import type { Member } from "../domain/member";

export type LoadMemberFn = (memberId: string) => Promise<Member | null>;
export type ListMembersFn = () => Promise<Member[]>;

export interface IMemberDirectory {
	load: LoadMemberFn;
	list: ListMembersFn;
}
