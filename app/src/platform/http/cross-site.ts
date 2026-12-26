import { forbidden, wrongType } from "#/core/errors/app-error";

/**
 * Refuses a request that a page of another site sent from the browser of its visitor. A browser always names the site
 * in `Origin` on a POST to another one. Agents and scripts send no `Origin` and pass.
 */
export function refuseOtherSites(request: Request): void {
	const origin = request.headers.get("origin");
	if (origin === null) return;
	// Behind nginx the address of the request is local, the public one is in `Host`.
	const host = request.headers.get("host") ?? new URL(request.url).host;
	if (URL.canParse(origin) && new URL(origin).host === host) return;
	throw forbidden(
		"Requests from pages of other sites are not accepted",
		"requests.other_site",
	);
}

/** Another site can send plain text or a form without asking us first, but not JSON. */
export function requireJson(request: Request): void {
	const type = request.headers.get("content-type")?.split(";")[0];
	if (type?.trim().toLowerCase() === "application/json") return;
	throw wrongType(
		"Send the body as JSON, with the header Content-Type: application/json",
		"requests.not_json_type",
	);
}
