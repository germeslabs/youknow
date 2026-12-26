import type { NextConfig } from "next";

const nextConfig: NextConfig = {
	experimental: {
		// Keep `next dev` from adding upgrade instructions to AGENTS.md.
		agentUpgrade: false,
	},
};

export default nextConfig;
