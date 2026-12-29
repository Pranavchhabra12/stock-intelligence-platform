import type { MetadataRoute } from "next";

import { maybe, OVERVIEW_TAG } from "@/lib/api";
import { SITE_URL } from "@/lib/site";

interface Overview { companies: { symbol: string; trade_date: string | null }[] }

// Lists the companies in Power BI, whose pages have stored data. Any other company's page is fetched
// live from rationed sources, so those are left for people to search for.
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const overview = await maybe<Overview>("/stocks", 300, [OVERVIEW_TAG]);
  return [
    { url: `${SITE_URL}/` },
    { url: `${SITE_URL}/about` },
    ...(overview?.companies ?? []).map((c) => ({
      url: `${SITE_URL}/stocks/${encodeURIComponent(c.symbol)}`,
      ...(c.trade_date ? { lastModified: c.trade_date } : {}),
    })),
  ];
}
