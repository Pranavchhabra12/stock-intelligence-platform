"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";

import { showRemovedCompany, showTrackedCompany } from "@/app/actions";
import { ApiError, browserApi, type TrackResponse, type UntrackResponse } from "@/lib/api";
import { JOB_STARTED_EVENT, type JobStartedDetail } from "@/lib/events";

/** "Add to Power BI": the company is then collected daily, rated by AI and included in the
 * dashboard data. Adding, up to the demo's cap, and removing need the owner's password.
 * The starting companies stay, so the dashboard is never empty. */
export default function TrackButton({ ticker, name, tracked, canRemove, count, cap }: {
  ticker: string;
  name: string;
  tracked: boolean;
  canRemove: boolean;
  count: number;
  cap: number;
}) {
  const router = useRouter();
  const [isTracked, setTracked] = useState(tracked);
  // A company added on this visit can be removed again straight away.
  const [removable, setRemovable] = useState(canRemove);
  const [tracking, setTracking] = useState(count);
  const [busy, setBusy] = useState<"add" | "remove" | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [asking, setAsking] = useState(false);
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const removeRef = useRef<HTMLButtonElement>(null);
  const full = !isTracked && tracking >= cap;
  const path = `/stocks/${encodeURIComponent(ticker)}/track`;

  // Encoded, because a header can't carry every character a password can.
  const auth = () => ({ "X-Powerbi-Password": encodeURIComponent(password) });
  const refused = (err: unknown) => {
    if (!(err instanceof ApiError)) return null;
    if (err.status === 401) return "Wrong password.";
    if (err.status === 429) return err.message;
    if (err.status === 503) return "Adding and removing companies is switched off right now.";
    return null;
  };
  const passwordInput = (
    <input type="password" className="track-password" value={password} autoFocus required
           aria-label="Password" placeholder="Password" autoComplete="current-password"
           onChange={(e) => setPassword(e.target.value)} />
  );

  const add = async () => {
    setBusy("add");
    setMessage(null);
    try {
      const res = await browserApi<TrackResponse>(path, { method: "POST", headers: auth() });
      setTracked(true);
      setAsking(false);
      setRemovable(true);
      setTracking(res.tracked_count);
      setMessage(res.created
        ? `Added. Power BI now follows ${res.tracked_count} of ${res.cap} companies; AI news tone is being added now.`
        : "Already in Power BI.");
      // Tell the Update panel to follow the refresh this started, so the tone and summaries
      // appear on their own as they're ready.
      if (res.job_id) {
        window.dispatchEvent(new CustomEvent<JobStartedDetail>(JOB_STARTED_EVENT, {
          detail: { ticker, jobId: res.job_id },
        }));
      }
      await showTrackedCompany(ticker).catch(() => false);
      router.refresh();
    } catch (err) {
      setMessage(refused(err) ?? (err instanceof ApiError && err.status === 409
        ? `Power BI already follows ${cap} companies, the most this free demo allows.`
        : "Couldn’t add it right now. Try again in a moment."));
    } finally {
      setBusy(null);
    }
  };

  const remove = async () => {
    setBusy("remove");
    setMessage(null);
    try {
      const res = await browserApi<UntrackResponse>(path, { method: "DELETE", headers: auth() });
      setTracked(false);
      setConfirming(false);
      setTracking(res.tracked_count);
      setMessage(`Removed. Power BI now follows ${res.tracked_count} of ${res.cap} companies.`);
      await showRemovedCompany(ticker).catch(() => false);
      router.refresh();
    } catch (err) {
      if (refused(err)) {
        setMessage(refused(err));
        return;
      }
      setConfirming(false);
      if (err instanceof ApiError && err.status === 409) {
        setRemovable(false);
        setMessage("This is one of the starting companies, so it stays in Power BI.");
      } else {
        setMessage("Couldn’t remove it right now. Try again in a moment.");
      }
    } finally {
      setBusy(null);
    }
  };

  if (isTracked) {
    return (
      <span className="track">
        <span className="track-tag" title="Collected daily, rated by AI and included in the Power BI dashboard">
          <svg aria-hidden="true" viewBox="0 0 16 16" width="14" height="14"><path d="M3 8.5 6.5 12 13 4.5"
            fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
          In Power BI
        </span>
        {removable && !confirming && (
          <button type="button" className="track-remove" ref={removeRef}
                  onClick={() => { setMessage(null); setConfirming(true); }}>
            Remove
          </button>
        )}
        {confirming && (
          <form className="track-confirm" aria-label={`Remove ${name} from Power BI?`}
                onSubmit={(e) => { e.preventDefault(); remove(); }}>
            <span className="small">Stop updating {name} every day? Its data so far is kept.</span>
            {passwordInput}
            <button type="submit" className="track-button danger" disabled={busy !== null}>
              {busy === "remove" ? "Removing…" : "Remove from Power BI"}
            </button>
            <button type="button" className="track-remove" disabled={busy !== null}
                    onClick={() => { setConfirming(false); requestAnimationFrame(() => removeRef.current?.focus()); }}>
              Keep it
            </button>
          </form>
        )}
        {message && <span className="small muted" role="status">{message}</span>}
      </span>
    );
  }
  return (
    <span className="track">
      {asking ? (
        <form className="track-confirm" onSubmit={(e) => { e.preventDefault(); add(); }}>
          {passwordInput}
          <button type="submit" className="track-button" disabled={busy !== null}>
            {busy === "add" ? "Adding…" : "Add"}
          </button>
          <button type="button" className="track-remove" disabled={busy !== null}
                  onClick={() => { setAsking(false); setMessage(null); }}>
            Cancel
          </button>
        </form>
      ) : (
        <button type="button" className="track-button" disabled={full}
                onClick={() => { setMessage(null); setAsking(true); }}>
          Add to Power BI
        </button>
      )}
      {(message || full) && (
        <span className="small muted" role="status">
          {message ?? `Power BI already follows ${cap} companies, the most this free demo allows.`}
        </span>
      )}
    </span>
  );
}
