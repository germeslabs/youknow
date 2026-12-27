import path from "node:path";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
	// Only for the Docker image: a folder with the server and nothing that only the build needs. `next start` does not
	// support it.
	...(process.env.STANDALONE === "1" && {
		output: "standalone" as const,
		outputFileTracingRoot: path.join(import.meta.dirname, ".."),
	}),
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
