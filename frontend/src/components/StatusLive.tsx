"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";

import { StatusRow } from "@/components/LiveCheck";
import { ago, fmtDateTime } from "@/lib/format";

type Level = "ok" | "warning" | "failed";
interface Status {
  status: Level;
  checked_at: string;
  api: { version: string; started_at: string; region: string | null };
  database_ms: number | null;
  companies: { listed: number | null; tracked: number | null; cap: number };
  checks: { name: string; status: Level; detail: string; last_success: string | null }[];
}
type Phase = "waking" | "awake" | "stuck";
type Pages = "waiting" | "loading" | "done" | "skipped" | "failed";

const RETRY_MS = 5000;       // pause between attempts while the API is still waking
const ATTEMPT_MS = 30_000;   // give one attempt this long before trying again
const GIVE_UP_MS = 4 * 60_000;

const HEADLINE = {
  ok: "Everything is working",
  warning: "Working, with something to look at",
  failed: "Something isn’t working",
};

/**
 * The status page, drawn at once and filled in as each check finishes: it wakes the API (asking
 * /health until it answers), then reads the platform's own status and reloads the cached company pages.
 */
export default function StatusLive() {
  const [phase, setPhase] = useState<Phase>("waking");
  const [wokeIn, setWokeIn] = useState<number | null>(null);
  const [status, setStatus] = useState<Status | null>(null);
  const [statusFailed, setStatusFailed] = useState(false);
  const [pages, setPages] = useState<Pages>("waiting");
  const [seconds, setSeconds] = useState(0);
  const [round, setRound] = useState(0);
  const runId = useRef(0);   // a newer run (or leaving the page) makes an older loop stop

  const run = useCallback(async () => {
    const id = ++runId.current;
    const stale = () => id !== runId.current;
    const started = Date.now();
    setPhase("waking");
    setWokeIn(null);
    setStatus(null);
    setStatusFailed(false);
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
    setWokeIn(Math.round((Date.now() - started) / 1000));
    setPhase("awake");

    // The two follow-ups run side by side, each showing up the moment it finishes.
    setPages("loading");
    const statusJob = fetch("/api/status", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : Promise.reject()))
      .then((body: Status) => { if (!stale()) setStatus(body); })
      .catch(() => { if (!stale()) setStatusFailed(true); });
    const pagesJob = fetch("/warm", { cache: "no-store" })
      .then(async (res) => {
        const body = await res.json().catch(() => ({}));
        if (!stale()) setPages(!res.ok ? "failed" : body.skipped ? "skipped" : "done");
      })
      .catch(() => { if (!stale()) setPages("failed"); });
    await Promise.all([statusJob, pagesJob]);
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
    ? <StatusRow name="API" status={wokeIn !== null && wokeIn > 4 ? "warning" : "ok"}
        detail={wokeIn !== null && wokeIn > 4
          ? `Woke up after ${wokeIn} s; it had been asleep. It’s quick now.`
          : "Awake and answering."} />
    : phase === "stuck"
      ? <StatusRow name="API" status="failed" detail="Still not answering after a few minutes. Try again." />
      : <StatusRow name="API" status="checking"
          detail={`Waking up… ${seconds} s. It sleeps when nobody visits and takes up to a minute to wake.`} />;

  const pagesRow = {
    waiting: <StatusRow name="Company pages" status="checking" detail="Waiting for the API." />,
    loading: <StatusRow name="Company pages" status="checking" detail="Loading the latest copy of each company page…" />,
    done: <StatusRow name="Company pages" status="ok" detail="Loaded. Opening a company is instant." />,
    skipped: <StatusRow name="Company pages" status="ok" detail="Already loaded in the last few minutes." />,
    failed: <StatusRow name="Company pages" status="warning" detail="Couldn’t reload them, but the site still works." />,
  }[pages];

  const headline = phase === "stuck" ? "The API isn’t answering"
    : status ? HEADLINE[status.status]
    : statusFailed ? "The API answered, but its status isn’t available"
    : phase === "awake" ? "Checking everything…"
    : "Waking the API…";

  const lede = status
    ? `Checked ${fmtDateTime(status.checked_at)} IST. Each part shows whether it works and how fresh its data is.`
    : phase === "stuck"
      ? "The website is up, but its API didn’t answer after four minutes."
      : "Rows fill in as each check finishes. Keep this page open until the API and company pages say Working.";

  const ready = phase === "awake" && pages !== "waiting" && pages !== "loading";

  return (
    <>
      <h1>{headline}</h1>
      <p className="lede muted">{lede}</p>

      <ul className="status-list" aria-live="polite">
        <StatusRow name="Website" status="ok" detail="You’re looking at it." />
        {apiRow}
        {pagesRow}
        {status?.checks.map((c) => (
          <StatusRow key={c.name} name={c.name} status={c.status} detail={c.detail}
                     when={c.status !== "ok" && c.last_success ? ago(c.last_success) : null} />
        ))}
        {phase === "awake" && !status && !statusFailed && (
          <StatusRow name="Data checks" status="checking" detail="Reading the platform’s records…" />
        )}
      </ul>

      <p style={{ marginTop: "1.5rem" }}>
        {ready && <Link href="/">Open the site →</Link>}
        {phase === "stuck" && <button type="button" onClick={() => setRound((n) => n + 1)}>Try again</button>}
      </p>

      {status && (
        <dl className="status-facts">
          <div><dt>Companies searchable</dt><dd className="num">{status.companies.listed?.toLocaleString("en-IN") ?? "—"}</dd></div>
          <div><dt>In Power BI</dt><dd className="num">{status.companies.tracked ?? "—"} of {status.companies.cap}</dd></div>
          <div><dt>API version</dt><dd className="num">{status.api.version}</dd></div>
          <div><dt>API running since</dt><dd>{ago(status.api.started_at)}</dd></div>
        </dl>
      )}
    </>
  );
}
