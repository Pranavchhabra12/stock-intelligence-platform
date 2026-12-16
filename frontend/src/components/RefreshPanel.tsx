"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";

import { showFreshData } from "@/app/actions";
import { ApiError, browserApi, type Job, type RefreshResponse } from "@/lib/api";
import { JOB_STARTED_EVENT, type JobStartedDetail } from "@/lib/events";
import { ago, fmtDateTime } from "@/lib/format";

const STEP_NAMES: Record<string, string> = {
  prices: "Prices and results",
  news: "News and filings",
  documents: "Reports",
  analysis: "AI tone and summaries",
};
const STATE_WORDS: Record<string, string> = {
  running: "Working…",
  completed: "Done",
  completed_with_errors: "Partly done",
  failed: "Failed",
  skipped: "Skipped",
};
const ACTIVE = new Set(["pending", "running"]);
const POLL_MS = 1500;

export default function RefreshPanel({ ticker, lastJob, lastRefreshed, autoStart = false }: {
  ticker: string;
  lastJob: Job | null;
  /** when the company's data was last updated (its own refreshes and the daily runs) */
  lastRefreshed: string | null;
  /** fetch straight away: a company being opened for the first time */
  autoStart?: boolean;
}) {
  const router = useRouter();
  const [job, setJob] = useState<Job | null>(lastJob && ACTIVE.has(lastJob.status) ? lastJob : null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [doneAt, setDoneAt] = useState<string | null>(null);   // a refresh that finished on this visit
  const [, tick] = useState(0);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const following = useRef<string | null>(null);
  const shown = useRef(new Set<string>());   // steps whose results the page already shows

  /** Follow one job: update the page as each step finishes, and again when the job is done,
   * so nothing needs a manual reload. */
  const follow = useCallback((id: string) => {
    if (following.current === id) return;
    following.current = id;
    setBusy(true);
    const poll = async () => {
      if (following.current !== id) return;
      try {
        const next = await browserApi<Job>(`/jobs/${id}`);
        if (following.current !== id) return;
        setJob(next);
        const finishedSteps = Object.entries(next.steps)
          .filter(([, s]) => s.status !== "running")
          .map(([name, s]) => `${id}:${name}:${s.status}`)
          .filter((key) => !shown.current.has(key));
        finishedSteps.forEach((key) => shown.current.add(key));
        const over = !ACTIVE.has(next.status);
        if (finishedSteps.length > 0 || over) {
          await showFreshData(ticker, id).catch(() => false);
          router.refresh();
        }
        if (over) {
          following.current = null;
          setBusy(false);
          if (next.status !== "failed" && next.finished_at) setDoneAt(next.finished_at);
          setMessage(next.status === "failed"
            ? "The refresh failed. The page still shows the last stored data."
            : next.status === "completed_with_errors"
              ? "Updated, but some sources didn’t answer. Their data is unchanged."
              : "Updated. Changed figures are highlighted.");
          return;
        }
      } catch {
        // a missed poll isn't a failed job; try again
      }
      timer.current = setTimeout(poll, POLL_MS);
    };
    void poll();
  }, [ticker, router]);

  const start = useCallback(async () => {
    setBusy(true);
    setMessage(null);
    try {
      const res = await browserApi<RefreshResponse>(`/stocks/${encodeURIComponent(ticker)}/refresh`, { method: "POST" });
      setJob(res);
      if (ACTIVE.has(res.status)) {
        follow(res.job_id);
      } else {
        setBusy(false);
        if (res.finished_at) setDoneAt(res.finished_at);
        setMessage(`Already refreshed ${res.finished_at ? ago(res.finished_at) : "moments ago"}; showing that update.`);
        if (await showFreshData(ticker, res.job_id).catch(() => false)) router.refresh();
      }
    } catch (err) {
      setBusy(false);
      setMessage(err instanceof ApiError && err.status === 429
        ? "Several refreshes are running. Try again in a few minutes."
        : "Couldn’t start a refresh. Try again shortly.");
    }
  }, [ticker, router, follow]);

  // A refresh already running when the page loads, or one that starts later (the page gets a
  // new last job after "Add to Power BI"), is followed straight away.
  useEffect(() => {
    if (lastJob && ACTIVE.has(lastJob.status)) follow(lastJob.job_id);
  }, [lastJob?.job_id, lastJob?.status, follow]); // eslint-disable-line react-hooks/exhaustive-deps

  // A company opened for the first time is fetched at once.
  useEffect(() => {
    if (autoStart && !(lastJob && Date.now() - Date.parse(lastJob.requested_at) < 15 * 60 * 1000)) void start();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A refresh started elsewhere on the page, such as "Add to Power BI".
  useEffect(() => {
    const onStarted = (e: Event) => {
      const { ticker: t, jobId } = (e as CustomEvent<JobStartedDetail>).detail;
      if (t.toUpperCase() === ticker.toUpperCase()) follow(jobId);
    };
    window.addEventListener(JOB_STARTED_EVENT, onStarted);
    return () => window.removeEventListener(JOB_STARTED_EVENT, onStarted);
  }, [ticker, follow]);

  // Keep "x min ago" honest while the page stays open.
  useEffect(() => {
    const id = setInterval(() => tick((n) => n + 1), 30000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => () => {
    following.current = null;
    clearTimeout(timer.current);
  }, []);

  const refreshedAt = doneAt ?? lastRefreshed;

  return (
    <section className="section refresh" aria-labelledby="refresh-h">
      <header><h2 id="refresh-h">Update</h2></header>
      <p className="small muted" style={{ marginBottom: "0.9rem" }}>
        {refreshedAt ? (
          <>
            Last refreshed <strong suppressHydrationWarning>{fmtDateTime(refreshedAt)} IST</strong>{" "}
            <span suppressHydrationWarning>({ago(refreshedAt)})</span>.{" "}
          </>
        ) : "Not refreshed yet. "}
        Data also updates every weekday evening, and news every hour during market hours.
      </p>
      <button type="button" className="button" onClick={start} disabled={busy}>
        {busy ? "Refreshing…" : "Refresh this company"}
      </button>
      {job && Object.keys(job.steps).length > 0 && (
        <ol aria-live="polite">
          {Object.entries(job.steps).map(([name, step]) => (
            <li key={name}>
              <span>{STEP_NAMES[name] ?? name}</span>
              <span className="state" data-s={step.status}>{STATE_WORDS[step.status] ?? step.status}</span>
            </li>
          ))}
        </ol>
      )}
      {busy && job && Object.keys(job.steps).length === 0 && <p className="status-line">Starting…</p>}
      {message && <p className="status-line" role="status">{message}</p>}
    </section>
  );
}
