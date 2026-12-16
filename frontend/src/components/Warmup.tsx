"use client";

import { useEffect } from "react";

/** The free API host sleeps when idle and takes up to a minute to wake. Pinging it as soon as
 * anyone opens the site lets it wake while they type, instead of when they open a company. */
export default function Warmup() {
  useEffect(() => {
    fetch("/api/health", { cache: "no-store" }).catch(() => undefined);
  }, []);
  return null;
}
