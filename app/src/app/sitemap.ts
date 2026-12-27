import type { MetadataRoute } from "next";
import { siteUrl } from "@/lib/site";

/** Every page that a search engine should show. */
export default function sitemap(): MetadataRoute.Sitemap {
	return [{ url: `${siteUrl}/` }, { url: `${siteUrl}/docs/mcp` }];
}
