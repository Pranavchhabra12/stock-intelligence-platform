"use client";

import dynamic from "next/dynamic";

import type { Prices } from "@/lib/api";

// Recharts is the heaviest script on the page. Loading it after the numbers and text appear
// means the company page is readable sooner; the box below keeps the layout from jumping.
const PriceChart = dynamic(() => import("./PriceChart"), {
  ssr: false,
  loading: () => (
    <section className="section" aria-busy="true" aria-label="Price chart loading" style={{ minHeight: "22rem" }} />
  ),
});

export default function PriceChartLazy(props: { ticker: string; initial: Prices | null; live?: boolean }) {
  return <PriceChart {...props} />;
}
