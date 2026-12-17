"use client";

import FinancialsTable from "@/components/FinancialsTable";
import KeyNumbers from "@/components/KeyNumbers";
import { useLive } from "@/components/Live";
import PriceChart from "@/components/PriceChartLazy";
import QuoteBlock from "@/components/QuoteBlock";

/** The pieces of the company page that come from a live look. Each one shows what it is waiting for
 * and fills in as soon as its own data arrives, so the price isn't held up by the results. */

function Retry({ what }: { what: string }) {
  const { retry } = useLive();
  return (
    <p className="empty-state">
      Couldn’t fetch {what} just now.{" "}
      <button type="button" className="linklike" onClick={retry}>Try again</button>
    </p>
  );
}

export function LiveQuote({ exchange }: { exchange: string | undefined }) {
  const { prices } = useLive();
  if (prices.status === "ready" && prices.data.price) {
    return <QuoteBlock price={prices.data.price} exchange={exchange} />;
  }
  return (
    <div className="quote" id="quote-anchor" aria-busy={prices.status === "loading"}>
      {prices.status === "error" ? <Retry what="the price" />
        : prices.status === "loading" ? <p className="empty-state" role="status">Fetching today’s price…</p>
          : <p className="empty-state">The data providers had no price for this company.</p>}
    </div>
  );
}

export function LivePriceChart({ ticker }: { ticker: string }) {
  const { prices } = useLive();
  if (prices.status === "ready") {
    return <PriceChart key={prices.data.history.count} ticker={ticker} initial={prices.data.history} live />;
  }
  return (
    <section className="section" aria-labelledby="price-h" aria-busy={prices.status === "loading"}
             style={{ minHeight: "22rem" }}>
      <header><h2 id="price-h">Price</h2></header>
      {prices.status === "error" ? <Retry what="prices" /> : <p className="empty-state" role="status">Loading prices…</p>}
    </section>
  );
}

export function LiveFinancials() {
  const { results } = useLive();
  if (results.status === "ready") {
    return (
      <FinancialsTable quarterly={results.data.quarterly} annual={results.data.annual}
                       note="Fetched live. Companies Yahoo Finance reports in dollars, mostly IT firms, are taken from
                         IndianAPI in rupees; if that isn’t available, Yahoo’s figures are converted at today’s
                         exchange rate and are approximate." />
    );
  }
  return (
    <section className="section" aria-labelledby="fin-h" aria-busy={results.status === "loading"}>
      <header><h2 id="fin-h">Results</h2></header>
      {results.status === "error" ? <Retry what="the results" />
        : <p className="empty-state" role="status">Fetching the latest results. This takes a few seconds.</p>}
    </section>
  );
}

export function LiveKeyNumbers() {
  const { results } = useLive();
  if (results.status === "ready") return <KeyNumbers metrics={results.data.metrics} />;
  return results.status === "error"
    ? <Retry what="the key numbers" />
    : <p className="empty-state" role="status">Working out the key numbers…</p>;
}
