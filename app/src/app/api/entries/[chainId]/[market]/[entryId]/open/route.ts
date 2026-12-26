import { getApplication } from "#/composition/application";
import { postOpen } from "#/features/envelopes/api/post-open";

export function POST(
	request: Request,
	{ params }: { params: Promise<unknown> },
) {
	return postOpen(getApplication(), request, params);
}
