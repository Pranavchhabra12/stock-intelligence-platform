import type { Viewport } from "next";
import Link from "next/link";
import { preload } from "react-dom";

import HeroGlobe from "@/components/HeroGlobe";
import CountUp from "@/components/reactbits/CountUp";
import ShinyText from "@/components/reactbits/ShinyText";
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

// The browser bar matches the dark hero on this page.
export const viewport: Viewport = { themeColor: "#06070b" };

export default async function Home() {
  // Start the globe still with the stylesheet rather than after it; the video waits until the page is idle.
  preload("/hero/globe-1672.webp", {
    as: "image",
    fetchPriority: "high",
    imageSrcSet: "/hero/globe-828.webp 828w, /hero/globe-1672.webp 1672w",
    imageSizes: "(max-width: 48rem) 210vw, 100vw",
  });
  const overview = await maybe<Overview>("/stocks", 300, [OVERVIEW_TAG]);
  const latest = overview?.companies.map((c) => c.trade_date).filter(Boolean).sort().at(-1);
  // Real companies ride the light lines around the globe: the biggest movers on the latest day.
  const movers = (overview?.companies ?? [])
    .filter((c) => c.close != null && c.change_pct != null)
    .sort((a, b) => Math.abs(b.change_pct!) - Math.abs(a.change_pct!))
    .slice(0, 4);

  return (
    <>
      <section className="hero" aria-labelledby="hero-h">
        <HeroGlobe />
        <div className="hero-inner">
          <p className="hero-badge rise" style={{ "--d": 0 } as React.CSSProperties}>
            <span className="dot" aria-hidden="true" />
            <ShinyText color="rgb(255 255 255 / 0.7)" shineColor="#ffffff" speed={2.6} delay={3} shineWidth={30}>
              NSE · BSE · every listed company
            </ShinyText>
          </p>
          <h1 id="hero-h">
            <span className="rise" style={{ "--d": 1 } as React.CSSProperties}>Research any company</span>{" "}
            <span className="rise" style={{ "--d": 2 } as React.CSSProperties}>listed on NSE and BSE</span>
          </h1>
          <p className="hero-lede rise" style={{ "--d": 3 } as React.CSSProperties}>
            Prices, quarterly results, exchange filings and AI-rated news tone, in one place.
          </p>
          <div className="hero-search rise" style={{ "--d": 4 } as React.CSSProperties}>
            <StarBorder as="div" radius={14} thickness={1.5} duration={6} glow={0.9} trailLength={0.35}
                        color="#f0a8ff" trailColor="#6d7bff" hover="none" clickPulse={false}
                        backgroundColor="transparent" borderColor="rgb(255 255 255 / 0.16)">
              <SearchBox autoFocus />
            </StarBorder>
            <p className="hero-hint">All NSE-listed companies. Try “Tata Motors”, “ITC” or “RIL”.</p>
          </div>
          <p className="hero-links rise" style={{ "--d": 5 } as React.CSSProperties}>
            <a href="#board-h">See what’s in Power BI</a>
            <Link href="/about">How it works</Link>
          </p>
        </div>

        {movers.length > 0 && (
          <ul className="hero-chips" aria-label={`Biggest moves${latest ? ` on ${fmtDate(latest)}` : ""}`}>
            {movers.map((c, i) => (
              <li key={c.company_id} className={`chip chip-${i + 1}`} style={{ "--d": 6 + i * 0.5 } as React.CSSProperties}>
                <Link prefetch={false} href={`/stocks/${encodeURIComponent(c.symbol)}`}
                      aria-label={`${c.company_name}, ${signed(c.change_pct)}% on the day`}>
                  <span className="sym">{c.symbol}</span>
                  <span className={`num ${c.change_pct! >= 0 ? "up" : "down"}`}>
                    {c.change_pct! >= 0 ? "▲" : "▼"} {signed(c.change_pct)}%
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}

        <a className="hero-scroll" href="#board-h">
          <span className="mouse" aria-hidden="true"><i /></span>
          <span>
            {overview ? (
              <><CountUp to={overview.count} duration={1.2} delay={1.4} /> of {overview.cap} companies in Power BI</>
            ) : "Companies in Power BI"}
          </span>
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
