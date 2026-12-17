import Flash from "@/components/Flash";
import type { PriceSnapshot } from "@/lib/api";
import { fmtDate, rupees, signed } from "@/lib/format";

/** The big price with its day move and 52-week range. Used for stored prices and for a live look. */
export default function QuoteBlock({ price, exchange }: { price: PriceSnapshot; exchange: string | undefined }) {
  const move = price.change != null && price.change_pct != null
    ? `${price.change >= 0 ? "▲" : "▼"} ${signed(price.change)} (${signed(price.change_pct)}%)` : null;
  const moveClass = price.change == null ? "" : price.change >= 0 ? "up" : "down";
  const range = price.high_52w && price.low_52w && price.high_52w > price.low_52w
    ? ((price.close - price.low_52w) / (price.high_52w - price.low_52w)) * 100 : null;
  return (
    <div className="quote" id="quote-anchor">
      <div>
        <p className="num last"><Flash value={rupees(price.close)} /></p>
        <p className="when">Close on {fmtDate(price.trade_date)}, {exchange}</p>
      </div>
      {move && (
        <p className={`num move ${moveClass}`}>
          <Flash value={move} />
          <span className="visually-hidden"> from the previous close</span>
        </p>
      )}
      {range != null && (
        <div className="range52">
          <span className="small muted">52-week range</span>
          <div className="bar" role="img"
               aria-label={`Current price is ${Math.round(range)}% of the way from the 52-week low to the high`}>
            <i style={{ left: `calc(${range}% - 1.5px)` }} />
          </div>
          <div className="ends num">
            <span>{rupees(price.low_52w, 0)}</span><span>{rupees(price.high_52w, 0)}</span>
          </div>
        </div>
      )}
    </div>
  );
}
