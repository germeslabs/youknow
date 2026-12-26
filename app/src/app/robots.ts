import type { MetadataRoute } from "next";
import { siteUrl } from "@/lib/site";

/**
 * Search engines and AI crawlers may read every page. The prototype and the UI kit stay open here because a crawler has
 * to fetch them to see their `noindex`.
 */
export default function robots(): MetadataRoute.Robots {
	return {
		rules: { userAgent: "*", allow: "/", disallow: "/api/" },
		sitemap: `${siteUrl}/sitemap.xml`,
	};
}
