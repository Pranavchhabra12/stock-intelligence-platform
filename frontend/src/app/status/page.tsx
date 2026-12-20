import type { Metadata } from "next";

import StatusLive from "@/components/StatusLive";

export const metadata: Metadata = { title: "Status" };

// A static shell: the checks run in the browser so the page opens at once and fills in live.
export default function StatusPage() {
  return (
    <div className="status-page">
      <StatusLive />
      <p className="small muted" style={{ marginTop: "1.5rem", maxWidth: "60ch" }}>
        These checks read the platform’s own records, so loading this page never spends a data provider’s quota.
        The outside providers themselves (Yahoo, Upstox, the news feeds and Gemini) are called once a day by an
        automated check on GitHub.
      </p>
    </div>
  );
}
