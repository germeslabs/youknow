import type { NextConfig } from "next";

const nextConfig: NextConfig = {
	headers() {
		return ["/prototype.html", "/journey.html"].map((source) => ({
			source,
			headers: [
				{ key: "X-Robots-Tag", value: "noindex" },
				// The demos are self-contained and must never send requests to the API.
				{
					key: "Content-Security-Policy",
					value:
						"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; font-src data:; img-src data:; base-uri 'none'; form-action 'none'",
				},
			],
		}));
	},
	experimental: {
		// Keep `next dev` from adding upgrade instructions to AGENTS.md.
		agentUpgrade: false,
	},
};

export default nextConfig;
