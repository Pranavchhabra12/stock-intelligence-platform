export default function Loading() {
  return (
    <div className="prose" aria-busy="true">
      <p className="muted">Loading company data…</p>
      <p className="small muted">If the site has been idle, the data service can take up to a minute to wake up.</p>
    </div>
  );
}
