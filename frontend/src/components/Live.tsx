"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";

import { browserApi, type LiveFinancials, type LivePrices } from "@/lib/api";

type Part<T> = { status: "loading" } | { status: "error" } | { status: "ready"; data: T };

interface LiveState {
  prices: Part<LivePrices>;
  results: Part<LiveFinancials>;
  retry: () => void;
}

const Live = createContext<LiveState | null>(null);

/** The live look at a company that isn't in Power BI: the price is asked for first and shown as soon
 * as it arrives, the results follow. Nothing is stored; the API only passes the providers' answers on. */
export function LiveProvider({ ticker, enabled, children }: { ticker: string; enabled: boolean; children: ReactNode }) {
  const [prices, setPrices] = useState<Part<LivePrices>>({ status: "loading" });
  const [results, setResults] = useState<Part<LiveFinancials>>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  const base = `/stocks/${encodeURIComponent(ticker)}/live`;
  const started = useRef("");

  useEffect(() => {
    if (!enabled) return;
    // Strict mode runs effects twice in development; one fetch per attempt is enough.
    const id = `${ticker}:${attempt}`;
    if (started.current === id) return;
    started.current = id;
    setPrices({ status: "loading" });
    setResults({ status: "loading" });
    // Both are asked for at once, so the results are not held up behind the price; the price is quick
    // (about a tenth of a second) and shows first, the results arrive a few seconds later.
    browserApi<LivePrices>(`${base}/prices`).then((data) => setPrices({ status: "ready", data }))
      .catch(() => setPrices({ status: "error" }));
    browserApi<LiveFinancials>(`${base}/financials`).then((data) => setResults({ status: "ready", data }))
      .catch(() => setResults({ status: "error" }));
  }, [enabled, ticker, attempt, base]);

  return <Live.Provider value={{ prices, results, retry }}>{children}</Live.Provider>;
}

export function useLive(): LiveState {
  const state = useContext(Live);
  if (!state) throw new Error("useLive needs a LiveProvider");
  return state;
}
