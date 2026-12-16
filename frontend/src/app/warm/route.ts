import { revalidateTag } from "next/cache";

import { api, companyTag, OVERVIEW_TAG, PAGE_REVALIDATE, pagePath } from "@/lib/api";

// Called by the daily and hourly data runs once they finish. It reloads the cached page of every
// company in Power BI, so opening one is instant instead of waiting for the API.
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const MAX_COMPANIES = 60;   // the Power BI list is capped well below this
const PARALLEL = 3;         // gentle on the free API host
const BUDGET_MS = 50_000;   // stop starting new companies before the function times out
const MIN_GAP_MS = 5 * 60 * 1000;

interface Overview { companies: { symbol: string }[] }

let lastRun = 0;

export async function GET() {
  const now = Date.now();
  if (now - lastRun < MIN_GAP_MS) return Response.json({ skipped: true });
  lastRun = now;

  // Read the list first: if the API is down, the existing cached pages stay as they are.
  let symbols: string[];
  try {
    const overview = await api<Overview>("/stocks", 0);
    symbols = overview.companies.map((c) => c.symbol).slice(0, MAX_COMPANIES);
  } catch {
    return Response.json({ warmed: 0, error: "API unavailable" }, { status: 503 });
  }

  revalidateTag(OVERVIEW_TAG, { expire: 0 });
  await api("/stocks", 300, [OVERVIEW_TAG]).catch(() => undefined);

  const started = Date.now();
  let warmed = 0;
  let failed = 0;
  const queue = [...symbols];
  const worker = async () => {
    for (let symbol = queue.shift(); symbol; symbol = queue.shift()) {
      if (Date.now() - started > BUDGET_MS) return;
      try {
        // Fetch before expiring the old copy, so a failed call never leaves the page uncached.
        await api(pagePath(symbol), 0);
        revalidateTag(companyTag(symbol), { expire: 0 });
        await api(pagePath(symbol), PAGE_REVALIDATE, [companyTag(symbol)]);
        warmed += 1;
      } catch {
        failed += 1;
      }
    }
  };
  await Promise.all(Array.from({ length: PARALLEL }, worker));
  return Response.json({ warmed, failed, total: symbols.length });
}
