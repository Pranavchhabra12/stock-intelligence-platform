import type { Metadata } from "next";
import { notFound } from "next/navigation";

import FinancialsTable from "@/components/FinancialsTable";
import KeyNumbers from "@/components/KeyNumbers";
import { LiveProvider } from "@/components/Live";
import { LiveFinancials, LiveKeyNumbers, LivePriceChart, LiveQuote } from "@/components/LiveParts";
import NewsList from "@/components/NewsList";
import PriceChart from "@/components/PriceChartLazy";
import QuoteBar from "@/components/QuoteBar";
import QuoteBlock from "@/components/QuoteBlock";
import RefreshPanel from "@/components/RefreshPanel";
import TrackButton from "@/components/TrackButton";
import ToneLegend from "@/components/ToneLegend";
import ToneStrip from "@/components/ToneStrip";
import { toneWord } from "@/lib/tone";
import { ApiError, type CompanyPage as PageData, companyTag, maybe, PAGE_REVALIDATE, pagePath } from "@/lib/api";
import { fmtDate, rupees, signed } from "@/lib/format";

type Params = { params: Promise<{ ticker: string }> };

const DOC_TYPES: Record<string, string> = {
  annual_report: "Annual report",
  quarterly_results: "Quarterly results",
  investor_presentation: "Investor presentation",
  exchange_filing: "Exchange filing",
  earnings_transcript: "Earnings call transcript",
  other_disclosure: "Disclosure",
};

async function load(ticker: string) {
  // One request for the whole page; the API reads it all over one database connection.
  try {
    const page = await maybe<PageData>(pagePath(ticker), PAGE_REVALIDATE, [companyTag(ticker)]);
    if (!page) return null;
    return {
      ...page,
      jobs: { jobs: page.last_job ? [page.last_job] : [] },
    };
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) return "missing" as const;
    throw err;
  }
}

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { ticker } = await params;
  const data = await load(ticker);
  if (!data || data === "missing") return { title: ticker.toUpperCase() };
  return {
    title: `${data.company.company_name} (${ticker.toUpperCase()})`,
    description: `Price, results, filings and news tone for ${data.company.company_name}.`,
  };
}

export default async function CompanyPage({ params }: Params) {
  const { ticker } = await params;
  const data = await load(ticker);
  if (data === "missing") notFound();
  if (!data) {
    return (
      <div className="prose">
        <h1>{ticker.toUpperCase()}</h1>
        <p>The data service isn’t answering right now. Reload the page in a minute.</p>
      </div>
    );
  }

  const { company, summary, prices, quarterly, annual, news, sentiment, analysis, reports, jobs, tracking } = data;
  const price = summary?.price ?? null;
  // A company that isn't in Power BI is never stored: its price and results are fetched live, price first.
  // A company just added has nothing stored until its first refresh finishes, so it is shown live meanwhile.
  const live = !company.is_tracked || !price;
  const exchange = summary?.listing.exchange ?? company.listings.find((l) => l.exchange === "NSE")?.exchange
    ?? company.listings[0]?.exchange;
  const report = analysis?.reports[0];
  const moveText = price?.change != null && price.change_pct != null
    ? `${price.change >= 0 ? "▲" : "▼"} ${signed(price.change)} (${signed(price.change_pct)}%)` : null;
  const moveClass = price?.change == null ? "" : price.change >= 0 ? "up" : "down";
  const totals = sentiment?.history.reduce((acc, d) => ({
    pos: acc.pos + d.positive, neu: acc.neu + d.neutral, neg: acc.neg + d.negative,
  }), { pos: 0, neu: 0, neg: 0 });

  return (
    <LiveProvider ticker={ticker} enabled={live}>
      <QuoteBar name={company.company_name} price={price ? rupees(price.close) : null} move={moveText}
                moveClass={moveClass} />
      <section className="company-head">
        <div>
          <div className="company-title">
            <h1>{company.company_name}</h1>
            <div className="listings">
              {company.listings.map((l) => (
                <span className="listing-tag" key={l.listing_id}>
                  {l.exchange} {l.exchange === "BSE" ? l.exchange_code ?? l.symbol : l.symbol}
                </span>
              ))}
            </div>
            <TrackButton ticker={ticker} name={company.company_name} tracked={company.is_tracked}
                         canRemove={company.can_remove} count={tracking.tracked_count} cap={tracking.cap} />
          </div>
          {(company.sector || company.industry) && (
            <p className="company-sub">{[company.sector, company.industry].filter(Boolean).join(", ")}</p>
          )}
        </div>

        {live ? <LiveQuote exchange={exchange} /> : <QuoteBlock price={price!} exchange={exchange} />}

        <div className="tone-block">
          <div className="tone-caption">
            <span>
              News tone, last 30 days:{" "}
              <strong>{sentiment?.overall_score != null
                ? `${toneWord(sentiment.overall_score)} (${signed(sentiment.overall_score)})`
                : company.is_tracked ? "not enough news yet" : "starts once it’s added to Power BI"}</strong>
            </span>
            {totals && sentiment && sentiment.article_count > 0 && (
              <span className="small muted">
                {sentiment.article_count} articles: {totals.pos} positive, {totals.neu} neutral, {totals.neg} negative
              </span>
            )}
          </div>
          <ToneStrip large history={sentiment?.history ?? []} label={`${company.company_name}: news tone for each of the last 30 days`} />
          <ToneLegend />
        </div>

        <nav className="jump" aria-label="Jump to a section">
          <a href="#price-h">Price</a>
          <a href="#fin-h">Results</a>
          <a href="#report-h">Report</a>
          <a href="#news-h">News</a>
        </nav>
      </section>

      <div className="layout">
        <div>
          {/* Starts over when a refresh brings a new price, so the chart doesn't keep showing the old end date. */}
          {live ? <LivePriceChart ticker={ticker} /> : (
            <PriceChart key={`${prices?.count}-${prices?.prices.at(-1)?.trade_date}-${prices?.prices.at(-1)?.close}`}
                        ticker={ticker} initial={prices} />
          )}
          {live ? <LiveFinancials /> : <FinancialsTable quarterly={quarterly} annual={annual} />}

          <section className="section report" aria-labelledby="report-h">
            <header><h2 id="report-h">From the annual report</h2></header>
            {report ? (
              <>
                <p className="small muted" style={{ marginBottom: "0.75rem" }}>
                  <a href={report.url} target="_blank" rel="noopener noreferrer">{report.title}</a>
                  {report.fiscal_period ? `, ${report.fiscal_period}` : ""}
                </p>
                <p className="summary">{report.summary}</p>
                {report.key_points.length > 0 && (
                  <>
                    <h3>Key points</h3>
                    <ul>
                      {report.key_points.map((p) => (
                        <li key={p.point}>{p.point} <span className="pages">{pageRef(p.pages)}</span></li>
                      ))}
                    </ul>
                  </>
                )}
                {report.risks.length > 0 && (
                  <>
                    <h3>Risks the company describes</h3>
                    <ul>
                      {report.risks.map((p) => (
                        <li key={p.point}>{p.point} <span className="pages">{pageRef(p.pages)}</span></li>
                      ))}
                    </ul>
                  </>
                )}
                <p className="ai-note">
                  Summarised by AI from the report’s own text. Every figure above appears in the report, and page
                  numbers refer to the PDF. Check the report before relying on it.
                </p>
              </>
            ) : (
              <p className="empty-state">No report has been summarised for this company yet.</p>
            )}
          </section>

          <NewsList ticker={ticker} initial={news} />
        </div>

        <aside className="aside" aria-label="Key numbers and update">
          <section className="section" aria-labelledby="key-h">
            <header><h2 id="key-h">Key numbers</h2></header>
            {live ? <LiveKeyNumbers /> : summary ? <KeyNumbers metrics={summary.metrics} /> : (
              <p className="empty-state">Key numbers aren’t available right now.</p>
            )}
            <p className="source">
              {live ? "Worked out from the latest price and reported results, fetched just now."
                : "Worked out from the latest stored price and reported results."}
            </p>
          </section>

          {company.is_tracked ? (
            <RefreshPanel ticker={ticker} lastJob={jobs?.jobs[0] ?? null} lastRefreshed={data.last_refreshed_at} />
          ) : (
            <section className="section" aria-labelledby="live-h">
              <header><h2 id="live-h">Live view</h2></header>
              <p className="small">
                This company isn’t in Power BI, so its price and results are fetched fresh each time you open
                the page. Nothing is saved.
              </p>
              <p className="source">
                Add it to Power BI to keep its data, update it every day and get news tone and an AI summary.
              </p>
            </section>
          )}

          {reports && reports.documents.length > 0 && (
            <section className="section" aria-labelledby="docs-h">
              <header><h2 id="docs-h">Reports and filings</h2></header>
              <ul className="docs">
                {reports.documents.slice(0, 8).map((d) => (
                  <li key={d.document_id}>
                    <a href={d.url} target="_blank" rel="noopener noreferrer">{d.title}</a>
                    <span className="muted">
                      {DOC_TYPES[d.document_type] ?? d.document_type}
                      {d.publication_date ? `, ${fmtDate(d.publication_date)}` : ""}
                      {d.page_count ? `, ${d.page_count} pages` : ""}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </aside>
      </div>
    </LiveProvider>
  );
}

function pageRef(pages: number[]): string {
  if (pages.length === 0) return "";
  const lo = Math.min(...pages), hi = Math.max(...pages);
  return lo === hi ? `(p. ${lo})` : pages.length === hi - lo + 1 ? `(pp. ${lo}–${hi})` : `(pp. ${pages.join(", ")})`;
}
