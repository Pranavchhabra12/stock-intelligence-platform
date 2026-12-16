import Link from "next/link";

import CountUp from "@/components/reactbits/CountUp";
import StarBorder from "@/components/reactbits/StarBorder";
import SearchBox from "@/components/SearchBox";
import ToneLegend from "@/components/ToneLegend";
import ToneStrip from "@/components/ToneStrip";
import { maybe, OVERVIEW_TAG } from "@/lib/api";
import { fmtDate, plain, signed } from "@/lib/format";

interface Overview {
  count: number;
  cap: number;
  tone_days: number;
  companies: {
    company_id: string;
    company_name: string;
    sector: string | null;
    exchange: string;
    symbol: string;
    trade_date: string | null;
    close: number | null;
    change_pct: number | null;
    tone_30d: { date: string; score: number; article_count: number }[];
  }[];
}

export default async function Home() {
  const overview = await maybe<Overview>("/stocks", 300, [OVERVIEW_TAG]);
  const latest = overview?.companies.map((c) => c.trade_date).filter(Boolean).sort().at(-1);
  // The frosted tag on the orb shows the biggest mover on the latest day.
  const mover = (overview?.companies ?? [])
    .filter((c) => c.close != null && c.change_pct != null)
    .sort((a, b) => Math.abs(b.change_pct!) - Math.abs(a.change_pct!))[0];

  return (
    <>
      <section className="hero" aria-labelledby="hero-h">
        <div className="hero-inner">
          <p className="hero-badge rise" style={{ "--d-i": 0 } as React.CSSProperties}>
            <span className="dot" aria-hidden="true" />
            NSE · BSE · every listed company
          </p>
          <h1 id="hero-h">
            <span className="rise" style={{ "--d-i": 1 } as React.CSSProperties}>Research any company</span>{" "}
            <span className="rise" style={{ "--d-i": 2 } as React.CSSProperties}>listed on NSE and BSE</span>
          </h1>
          <p className="hero-lede rise" style={{ "--d-i": 3 } as React.CSSProperties}>
            Prices, quarterly results, exchange filings and AI-rated news tone, in one place.
          </p>
          <div className="hero-search rise" style={{ "--d-i": 4 } as React.CSSProperties}>
            <StarBorder as="div" radius={26} thickness={1.5} duration={6} glow={0.5} trailLength={0.3}
                        theme="light" color="#0b52e6" trailColor="#7aa2ff" hover="none" clickPulse={false}
                        backgroundColor="transparent" borderColor="transparent">
              <SearchBox autoFocus />
            </StarBorder>
            <p className="hero-hint">All NSE-listed companies. Try “Tata Motors”, “ITC” or “RIL”.</p>
          </div>
          <p className="hero-links rise" style={{ "--d-i": 5 } as React.CSSProperties}>
            <a href="#board-h">See what’s in Power BI</a>
            <Link href="/about">How it works</Link>
          </p>
        </div>

        <div className="hero-stage">
          <span className="word word-a" aria-hidden="true">STOCK</span>
          <span className="word word-b" aria-hidden="true">INTEL</span>
          <span className="ped" aria-hidden="true" />
          <div className="orb" aria-hidden="true">
            <svg viewBox="0 0 280 280" preserveAspectRatio="xMidYMid meet">
              <path className="line" pathLength={1}
                    d="M30 150 L52 124 L70 140 L94 96 L116 118 L140 80 L160 110 L184 92 L206 132 L226 118 L250 160" />
            </svg>
          </div>
          <span className="drop drop-a" aria-hidden="true" />
          <span className="drop drop-b" aria-hidden="true" />
          {mover ? (
            <Link prefetch={false} className="tag" href={`/stocks/${encodeURIComponent(mover.symbol)}`}
                  aria-label={`Biggest move on the latest day: ${mover.company_name}, ${signed(mover.change_pct)}%`}>
              <span className="num px">{plain(mover.close!)}</span>
              <span className="sym">{mover.symbol}</span>
              <span className={`num small ${mover.change_pct! >= 0 ? "up" : "down"}`}>
                {mover.change_pct! >= 0 ? "▲" : "▼"} {signed(mover.change_pct)}%
              </span>
            </Link>
          ) : (
            <div className="tag"><span className="sym">NSE · BSE</span></div>
          )}
        </div>

        <a className="hero-scroll" href="#board-h">
          {overview ? (
            <><CountUp to={overview.count} duration={1.2} delay={0.6} /> of {overview.cap} companies in Power BI ↓</>
          ) : "Companies in Power BI ↓"}
        </a>
      </section>

      <section aria-labelledby="board-h">
        <div className="board-head">
          <div>
            <h2 id="board-h">In Power BI</h2>
            <p className="small muted">
              {overview ? `${overview.count} of ${overview.cap} companies, collected every day. ` : ""}Open any other
              company from search and add it with “Add to Power BI”.
            </p>
          </div>
          {latest && <p className="small muted">Closing prices for {fmtDate(latest)}</p>}
        </div>
        {!overview ? (
          <p className="empty-state">The data service isn’t answering right now, so prices can’t be shown. Search
            still works once it’s back.</p>
        ) : (
          <>
            <table className="board">
              <thead>
                <tr>
                  <th scope="col">Company</th>
                  <th scope="col" className="right">Last close</th>
                  <th scope="col" className="right">Day</th>
                  <th scope="col" className="tone-cell">News tone, last {overview.tone_days} days</th>
                </tr>
              </thead>
              <tbody>
                {overview.companies.map((c) => (
                  <tr key={c.company_id}>
                    <td className="company">
                      <Link prefetch={false} href={`/stocks/${encodeURIComponent(c.symbol)}`}>{c.company_name}</Link>
                      <span className="sub">{c.exchange}: {c.symbol}<span className="hide-sm">{c.sector ? `, ${c.sector}` : ""}</span></span>
                    </td>
                    <td className="right num price">{c.close != null ? plain(c.close) : "—"}</td>
                    <td className={`right num ${c.change_pct == null ? "" : c.change_pct >= 0 ? "up" : "down"}`}>
                      {c.change_pct == null ? "—" : `${signed(c.change_pct)}%`}
                    </td>
                    <td className="tone-cell">
                      <ToneStrip history={c.tone_30d} days={overview.tone_days}
                                 label={`${c.company_name}: news tone by day`} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <ToneLegend />
          </>
        )}
      </section>
    </>
  );
}
