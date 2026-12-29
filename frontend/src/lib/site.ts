/** The address people should find this site at. Vercel also serves it at a second address (its
 * VERCEL_PROJECT_PRODUCTION_URL), so the main one is written here. SITE_URL overrides it. */
export const SITE_URL = (process.env.SITE_URL
  ?? (process.env.VERCEL_PROJECT_PRODUCTION_URL ? "https://pranav-stock-intelligence.vercel.app" : "http://localhost:3000")
).replace(/\/$/, "");
