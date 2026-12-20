const WORDS = { ok: "Working", warning: "Needs a look", failed: "Not working", checking: "Checking" };

export function StatusRow({ name, status, detail, when }: {
  name: string;
  status: "ok" | "warning" | "failed" | "checking";
  detail: string;
  when?: string | null;
}) {
  return (
    <li className="status-row" data-status={status}>
      <span className="status-mark" aria-hidden="true">
        {status === "ok" ? "✓" : status === "warning" ? "!" : status === "failed" ? "×" : "…"}
      </span>
      <div>
        <p className="status-name">{name} <span className="status-word">{WORDS[status]}</span></p>
        <p className="status-detail">{detail}{when ? ` Last worked ${when}.` : ""}</p>
      </div>
    </li>
  );
}
