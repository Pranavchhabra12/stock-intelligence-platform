import type { MetadataRoute } from "next";

import { SITE_URL } from "@/lib/site";

// /api is the data service and /warm reloads cached pages; neither is a page to search for.
export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", allow: "/", disallow: ["/api/", "/warm"] },
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
