import type { Metadata } from "next";

import WakeUp from "@/components/WakeUp";

// A private warm-up page: open it a minute before showing the site to someone.
export const metadata: Metadata = { title: "Wake up", robots: { index: false, follow: false } };

export default function WakeUpPage() {
  return (
    <div className="status-page">
      <h1>Get the site ready</h1>
      <p className="lede muted">
        The free API host falls asleep when nobody visits and takes up to a minute to wake. Keep this page open
        until both lines below say Working, then everything loads quickly.
      </p>
      <WakeUp />
    </div>
  );
}
