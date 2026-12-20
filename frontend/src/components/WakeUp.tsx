"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";

import { StatusRow } from "@/components/LiveCheck";

type Phase = "waking" | "awake" | "stuck";
type Pages = "waiting" | "loading" | "done" | "skipped" | "failed";

const RETRY_MS = 5000;       // pause between attempts while the API is still waking
const ATTEMPT_MS = 30_000;   // give one attempt this long before trying again
const GIVE_UP_MS = 4 * 60_000;

/** Wakes the API by asking it for /health until it answers, then reloads the cached company pages. */
export default function WakeUp() {
  const [phase, setPhase] = useState<Phase>("waking");
  const [pages, setPages] = useState<Pages>("waiting");
  const [seconds, setSeconds] = useState(0);
  const [round, setRound] = useState(0);
  const runId = useRef(0);   // a newer run (or leaving the page) makes an older loop stop

  const run = useCallback(async () => {
    const id = ++runId.current;
    const stale = () => id !== runId.current;
    const started = Date.now();
    setPhase("waking");
    setPages("waiting");
    setSeconds(0);
    while (!stale()) {
      if (Date.now() - started > GIVE_UP_MS) { setPhase("stuck"); return; }
      const abort = new AbortController();
      const timer = setTimeout(() => abort.abort(), ATTEMPT_MS);
      try {
        const res = await fetch("/api/health", { cache: "no-store", signal: abort.signal });
        if (res.ok) { clearTimeout(timer); break; }
      } catch {
        // asleep, still starting, or timed out: try again
      }
      clearTimeout(timer);
      await new Promise((r) => setTimeout(r, RETRY_MS));
    }
    if (stale()) return;
    setPhase("awake");
    setPages("loading");
    try {
      const res = await fetch("/warm", { cache: "no-store" });
      const body = await res.json().catch(() => ({}));
      if (!stale()) setPages(!res.ok ? "failed" : body.skipped ? "skipped" : "done");
    } catch {
      if (!stale()) setPages("failed");
    }
  }, []);

  useEffect(() => {
    void run();
    return () => { runId.current += 1; };
  }, [run, round]);

  useEffect(() => {
    if (phase !== "waking") return;
    const tick = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(tick);
  }, [phase, round]);

  const apiRow = phase === "awake"
    ? <StatusRow name="API" status="ok" detail="Awake and answering." />
    : phase === "stuck"
      ? <StatusRow name="API" status="failed" detail="Still not answering after a few minutes. Try again, or check the Status page." />
      : <StatusRow name="API" status="checking" detail={`Waking up… ${seconds} s. This takes up to a minute.`} />;

  const pagesRow = {
    waiting: <StatusRow name="Company pages" status="checking" detail="Waiting for the API." />,
    loading: <StatusRow name="Company pages" status="checking" detail="Loading the latest copy of each company page…" />,
    done: <StatusRow name="Company pages" status="ok" detail="Loaded. Opening a company is instant." />,
    skipped: <StatusRow name="Company pages" status="ok" detail="Already loaded in the last few minutes." />,
    failed: <StatusRow name="Company pages" status="warning" detail="Couldn’t reload them, but the site still works." />,
  }[pages];

  const ready = phase === "awake" && pages !== "waiting" && pages !== "loading";

  return (
    <>
      <ul className="status-list" aria-live="polite">{apiRow}{pagesRow}</ul>
      <p style={{ marginTop: "1.5rem" }}>
        {ready && <Link href="/">Open the site →</Link>}
        {phase === "stuck" && <button type="button" onClick={() => setRound((n) => n + 1)}>Try again</button>}
      </p>
    </>
  );
}
