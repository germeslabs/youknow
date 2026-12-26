import { getApplication } from "#/composition/application";
import { postEnvelope } from "#/features/envelopes/api/post-envelope";

export function POST(request: Request) {
	return postEnvelope(getApplication().submitEnvelope, request);
}
