import Flash from "@/components/Flash";
import type { KeyMetric } from "@/lib/api";
import { metricValue } from "@/lib/format";

const KEY_ORDER = ["market_cap", "pe_ratio", "pb_ratio", "dividend_yield", "roe", "eps_ttm", "revenue_ttm",
  "net_profit_ttm", "revenue_growth_yoy", "profit_growth_yoy"];

/** The key-numbers list, from stored results or from a live look. */
export default function KeyNumbers({ metrics }: { metrics: KeyMetric[] }) {
  const byCode = new Map(metrics.map((m) => [m.code, m]));
  return (
    <dl className="metrics">
      {KEY_ORDER.map((code) => byCode.get(code)).filter((m): m is KeyMetric => Boolean(m)).map((m) => (
        <div key={m.code}>
          <dt>{m.label}</dt>
          <dd className="num"><Flash value={metricValue(m.unit, m.value)} /></dd>
          {(m.basis || m.note) && (
            <span className="basis">{m.value == null ? m.note : `Based on ${m.basis}`}</span>
          )}
        </div>
      ))}
    </dl>
  );
}
