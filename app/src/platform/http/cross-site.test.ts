import { expect, it } from "vitest";
import { refuseOtherSites, requireJson } from "./cross-site";

const from = (headers: Record<string, string>) =>
	new Request("http://127.0.0.1:3000/api", { method: "POST", headers });

it.each([
	["an agent without Origin", {}],
	[
		"our own page behind nginx",
		{ origin: "https://app.example", host: "app.example" },
	],
	[
		"our own page in development",
		{ origin: "http://localhost:3000", host: "localhost:3000" },
	],
])("accepts %s", (_, headers) => {
	expect(() => refuseOtherSites(from(headers))).not.toThrow();
});

it.each([
	["another site", "https://evil.example"],
	["a site whose name starts like ours", "https://app.example.evil.example"],
	["another port", "https://app.example:8443"],
	["a sandboxed frame", "null"],
])("refuses %s", (_, origin) => {
	expect(() => refuseOtherSites(from({ origin, host: "app.example" }))).toThrow(
		expect.objectContaining({
			kind: "forbidden",
			code: "requests.other_site",
		}),
	);
});

it.each(["application/json", "Application/JSON; charset=utf-8"])(
	"accepts a body of type %s",
	(type) => {
		expect(() => requireJson(from({ "content-type": type }))).not.toThrow();
	},
);

it.each([
	"text/plain",
	"application/x-www-form-urlencoded",
	"multipart/form-data; boundary=application/json",
	"text/plain; application/json",
	"",
])("refuses a body of type %j", (type) => {
	expect(() => requireJson(from(type ? { "content-type": type } : {}))).toThrow(
		expect.objectContaining({ code: "requests.not_json_type" }),
	);
});
