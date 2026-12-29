"""A live look at a company that is not in Power BI.

Prices and results are fetched from the providers when asked for and handed straight back:
nothing is written to the database, and IndianAPI (500 requests a month) is never used. Adding a
company to Power BI is what makes it stored, collected every day and analysed by AI.
"""

from __future__ import annotations

import logging
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import date, timedelta

from sqlalchemy.engine import Connection

from backend.core.errors import NotFoundError, ServiceUnavailableError
from backend.database.market_repository import MarketDataRepository, indian_fiscal_period
from backend.database.repositories import CompanyRepository
from backend.providers.market_data.base import FinancialPeriodData, ListingKey, ProviderError
from backend.providers.market_data.fallback import FallbackMarketDataProvider
from backend.schemas.market import (
    FinancialPeriod,
    FinancialsResponse,
    KeyMetric,
    ListingRef,
    LiveFinancialsResponse,
    LivePricesResponse,
    MetricInfo,
    PriceHistoryResponse,
    PriceRow,
    PriceSnapshot,
    SourceInfo,
)
from backend.services import key_metrics
from backend.services.market_query_service import HEADLINE_METRICS

logger = logging.getLogger(__name__)

HISTORY_DAYS = 365 * 5 + 2
RATIONED_RESULTS = "indianapi"
# IndianAPI's free plan is 500 requests a month, so its answers are kept in memory (not the database)
# for a few hours, and it is asked only about companies Yahoo can't give in rupees.
RUPEE_RESULTS_TTL = 6 * 3600
RUPEE_RESULTS_MAX = 200
_rupee_results: dict[tuple[str, str], tuple[float, str, list[FinancialPeriodData]]] = {}
_rupee_lock = threading.Lock()
# Anyone can open any company's page, so without a daily limit a script walking through the company list
# would use up the month's allowance in minutes and leave the daily run with none. Past it, visitors see
# Yahoo's converted figures.
RUPEE_LOOKUPS_PER_DAY = 8
_rupee_spent: dict[date, int] = {}
QUARTERS_SHOWN = 8
YEARS_SHOWN = 5


class LiveService:
    def __init__(self, conn: Connection, chain: FallbackMarketDataProvider, today: date | None = None) -> None:
        self.conn = conn
        self.chain = chain
        self.today = today or date.today()
        self.market = MarketDataRepository(conn)

    def _listing(self, ticker: str) -> tuple:
        companies = CompanyRepository(self.conn)
        company_id = companies.find_company_id_by_ticker(ticker.strip(), None)
        if company_id is None:
            raise NotFoundError(f"No company found for ticker '{ticker}'.")
        name = companies.get_company(company_id)["company_name"]
        listings = self.market.listing_keys(company_id)
        if not listings:
            raise NotFoundError(f"No active listing for '{ticker}'.")
        listing_id, key = listings[0]   # NSE first when the company has both
        return company_id, name, listing_id, key

    def _source(self, code: str | None) -> SourceInfo | None:
        if code is None:
            return None
        source_id = self.market.source_ids().get(code)
        info = self.market.source_info(source_id) if source_id else None
        if not info:
            return None
        return SourceInfo(code=info["source_code"], name=info["source_name"], attribution=info["attribution_text"])

    # ---------- prices ----------

    def prices(self, ticker: str) -> LivePricesResponse:
        company_id, name, listing_id, key = self._listing(ticker)
        start = self.today - timedelta(days=HISTORY_DAYS)
        try:
            history = self.chain.get_price_history(key, start, self.today)
        except ProviderError as exc:
            logger.warning("live_prices_failed", extra={"ticker": ticker, "error": str(exc)})
            raise ServiceUnavailableError("The price providers aren't answering right now. Try again shortly.") \
                from exc

        bars = sorted(history.bars, key=lambda b: b.trade_date)
        source = self._source(history.source_code)
        listing = ListingRef(listing_id=listing_id, exchange=key.exchange, symbol=key.symbol,  # type: ignore[arg-type]
                             exchange_code=key.exchange_code)
        rows = [PriceRow(trade_date=b.trade_date, source=history.source_code, open=float(b.open),
                         high=float(b.high), low=float(b.low), close=float(b.close),
                         adj_close=float(b.adj_close) if b.adj_close is not None else None, volume=b.volume)
                for b in bars]

        snapshot = None
        if rows:
            last, prev = rows[-1], (rows[-2] if len(rows) > 1 else None)
            year = [r for r in rows if r.trade_date > self.today - timedelta(days=365)] or rows
            snapshot = PriceSnapshot(
                trade_date=last.trade_date, close=last.close, previous_close=prev.close if prev else None,
                change=round(last.close - prev.close, 2) if prev else None,
                change_pct=round((last.close - prev.close) / prev.close * 100, 2) if prev and prev.close else None,
                high_52w=max(r.high for r in year), low_52w=min(r.low for r in year), source=history.source_code)
        return LivePricesResponse(
            company_id=company_id, company_name=name, price=snapshot,
            history=PriceHistoryResponse(
                company_id=company_id, company_name=name, listing=listing, start=start, end=self.today,
                price_basis=history.price_basis if rows else None, sources=[source] if source else [],
                count=len(rows), prices=rows))

    # ---------- results and key numbers ----------

    def financials(self, ticker: str) -> LiveFinancialsResponse:
        company_id, name, _, key = self._listing(ticker)
        # The ratios need today's price; ask for it while the results are being fetched.
        with ThreadPoolExecutor(max_workers=2) as pool:
            latest = pool.submit(self._latest_close, key)
            source_code, periods = self._fetch_results(key, ticker)
            close = latest.result()
        source = self._source(source_code)
        definitions = self.market.metric_definitions(reported_only=True)

        quarters = self._periods(periods, "quarterly")[:QUARTERS_SHOWN]
        annuals = self._periods(periods, "annual")[:YEARS_SHOWN]

        def response(kind: str, rows: list[key_metrics.Period]) -> FinancialsResponse:
            return FinancialsResponse(
                company_id=company_id, company_name=name, period_type=kind,  # type: ignore[arg-type]
                source=source, metric_definitions={k: MetricInfo(**v) for k, v in definitions.items()},
                periods=[FinancialPeriod(
                    label=p.label, period_type=kind, period_end=p.period_end,  # type: ignore[arg-type]
                    fiscal_year=p.fiscal_year, fiscal_quarter=p.fiscal_quarter, consolidation="unknown",
                    metrics={code: p.metrics.get(code) for code in definitions}) for p in rows])

        return LiveFinancialsResponse(
            company_id=company_id, company_name=name, quarterly=response("quarterly", quarters),
            annual=response("annual", annuals), metrics=self._metrics(close, quarters, annuals))

    def _latest_close(self, key: ListingKey) -> float | None:
        try:
            bars = self.chain.get_price_history(key, self.today - timedelta(days=10), self.today).bars
        except ProviderError:
            return None
        return float(max(bars, key=lambda b: b.trade_date).close) if bars else None

    def _fetch_results(self, key: ListingKey, ticker: str) -> tuple[str, list[FinancialPeriodData]]:
        try:
            source, periods = self.chain.first_available(
                "financials", lambda p: p.get_financials(key), self.chain.financial_providers,
                frozenset({RATIONED_RESULTS}))
        except ProviderError as exc:
            logger.warning("live_results_failed", extra={"ticker": ticker, "error": str(exc)})
            raise ServiceUnavailableError("The results providers aren't answering right now.") from exc
        # Yahoo gives some companies (IT firms) in dollars, which it converts; the second provider
        # reports in rupees, so it is preferred for those, and for any company whose currency is unknown.
        if any(p.reported_currency != "INR" for p in periods):
            better = self._rupee_results(key, ticker)
            if better is not None:
                return better
        return source, periods

    def _rupee_results(self, key: ListingKey, ticker: str) -> tuple[str, list[FinancialPeriodData]] | None:
        cache_key = (key.exchange, key.symbol)
        now = time.monotonic()
        with _rupee_lock:
            hit = _rupee_results.get(cache_key)
            if hit and now - hit[0] < RUPEE_RESULTS_TTL:
                return hit[1], hit[2]
        rationed = [p for p in self.chain.results_first if p.source_code == RATIONED_RESULTS]
        if not rationed:
            return None
        with _rupee_lock:
            spent = _rupee_spent.get(self.today, 0)
            if spent >= RUPEE_LOOKUPS_PER_DAY:
                return None
            _rupee_spent.clear()
            _rupee_spent[self.today] = spent + 1
        try:
            source, periods = self.chain.first_available("financials", lambda p: p.get_financials(key), rationed)
        except ProviderError as exc:
            logger.warning("live_rupee_results_failed", extra={"ticker": ticker, "error": str(exc)})
            return None
        if not periods:
            return None
        with _rupee_lock:
            if len(_rupee_results) >= RUPEE_RESULTS_MAX:
                _rupee_results.pop(min(_rupee_results, key=lambda k: _rupee_results[k][0]))
            _rupee_results[cache_key] = (now, source, periods)
        return source, periods

    @staticmethod
    def _periods(periods: list[FinancialPeriodData], kind: str) -> list[key_metrics.Period]:
        out = []
        for p in periods:
            if p.period_type != kind:
                continue
            # Same rule as stored results: a column with no revenue or profit says nothing.
            if kind == "quarterly" and not any(k in p.metrics for k in HEADLINE_METRICS):
                continue
            fiscal_year, fiscal_quarter = indian_fiscal_period(p.period_end)
            out.append(key_metrics.Period(p.period_end, fiscal_year, fiscal_quarter if kind == "quarterly" else None,
                                          {k: float(v) for k, v in p.metrics.items() if v is not None}))
        return sorted(out, key=lambda x: x.period_end, reverse=True)

    def _metrics(self, close: float | None, quarters: list[key_metrics.Period],
                 annuals: list[key_metrics.Period]) -> list[KeyMetric]:
        values = key_metrics.compute(close, quarters, annuals, 0.0, self.today)
        # Dividends aren't fetched for a live look, so a yield of zero would be a wrong answer.
        values["dividend_yield"] = key_metrics.Value(None, note="dividend history is collected once the company is "
                                                                "in Power BI")
        definitions = self.market.metric_definitions(reported_only=False) | key_metrics.EXTRA_LABELS
        return [KeyMetric(code=code, label=definitions[code]["label"], unit=definitions[code]["unit"],
                          value=round(v.value, 4) if v.value is not None else None, basis=v.basis, note=v.note)
                for code, v in values.items()]
