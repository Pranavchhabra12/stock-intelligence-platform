"""A live look at a company that is not in Power BI: fetched on request, never saved."""

from __future__ import annotations

from collections.abc import Iterator
from datetime import date
from decimal import Decimal

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, text

from backend.api.stocks import get_market_chain
from backend.providers.market_data.base import FinancialPeriodData
from backend.providers.market_data.fallback import FallbackMarketDataProvider
from backend.tests.fakes import FakeProvider

TABLES = ("daily_prices", "financial_periods", "financial_metrics", "news_articles", "collection_jobs",
          "corporate_actions")


def counts(engine: Engine) -> dict[str, int]:
    with engine.connect() as conn:
        return {t: conn.execute(text(f"select count(*) from app.{t}")).scalar_one() for t in TABLES}


RESULTS = [
    FinancialPeriodData("quarterly", date(2026, 9, 30), {"total_revenue": Decimal("2500000000000"),
                                                         "net_profit": Decimal("190000000000"),
                                                         "eps": Decimal("14")}),
    FinancialPeriodData("quarterly", date(2026, 6, 30), {"total_revenue": Decimal("2400000000000"),
                                                         "net_profit": Decimal("180000000000"),
                                                         "eps": Decimal("13")}),
    FinancialPeriodData("quarterly", date(2024, 6, 30), {"eps": Decimal("11.2")}),   # padding: dropped
    FinancialPeriodData("annual", date(2026, 3, 31), {"total_revenue": Decimal("9000000000000"),
                                                      "eps": Decimal("51.5")}),
]


@pytest.fixture
def untracked(client: TestClient, engine: Engine) -> Iterator[FakeProvider]:
    provider = FakeProvider(financials=RESULTS)
    client.app.dependency_overrides[get_market_chain] = lambda: FallbackMarketDataProvider([provider])
    with engine.begin() as conn:
        conn.execute(text("update app.companies set is_tracked = false where company_name = 'Reliance Industries'"))
    yield provider
    with engine.begin() as conn:
        conn.execute(text("update app.companies set is_tracked = true where company_name = 'Reliance Industries'"))
    client.app.dependency_overrides.pop(get_market_chain, None)


def test_live_prices_are_returned_and_not_saved(client: TestClient, engine: Engine, untracked: FakeProvider) -> None:
    before = counts(engine)
    r = client.get("/stocks/RELIANCE/live/prices")
    assert r.status_code == 200
    body = r.json()
    assert body["saved"] is False and r.headers["cache-control"] == "no-store"
    assert body["company_name"] == "Reliance Industries"
    assert body["history"]["count"] > 1000 and body["history"]["listing"]["exchange"] == "NSE"
    assert body["history"]["sources"][0]["code"] == "yfinance"
    price = body["price"]
    assert price["close"] == body["history"]["prices"][-1]["close"]
    assert price["change"] == round(price["close"] - price["previous_close"], 2)
    assert price["low_52w"] <= price["close"] <= price["high_52w"]
    assert counts(engine) == before


def test_live_financials_give_results_and_key_numbers_and_save_nothing(
        client: TestClient, engine: Engine, untracked: FakeProvider) -> None:
    before = counts(engine)
    r = client.get("/stocks/RELIANCE/live/financials")
    assert r.status_code == 200
    body = r.json()
    assert body["saved"] is False
    # newest first; the padded 2024 column is left out
    assert [p["label"] for p in body["quarterly"]["periods"]] == ["Q2 FY2027", "Q1 FY2027"]
    assert body["quarterly"]["periods"][0]["metrics"]["total_revenue"] == 2.5e12
    assert [p["label"] for p in body["annual"]["periods"]] == ["FY2026"]
    metrics = {m["code"]: m for m in body["metrics"]}
    assert metrics["eps_ttm"]["value"] == 51.5 and metrics["pe_ratio"]["value"] is not None
    # dividends aren't fetched, so a yield of 0% would be wrong; it is left blank with a reason
    assert metrics["dividend_yield"]["value"] is None and metrics["dividend_yield"]["note"]
    assert counts(engine) == before


def test_live_results_never_ask_the_rationed_provider(client: TestClient, engine: Engine,
                                                      untracked: FakeProvider) -> None:
    class Spy(FakeProvider):
        asked = 0

        def get_financials(self, listing):  # noqa: ANN001, ANN202
            Spy.asked += 1
            return super().get_financials(listing)

    rationed = Spy(source_code="indianapi", financials=RESULTS)
    chain = FallbackMarketDataProvider([untracked], results_first=[rationed])
    client.app.dependency_overrides[get_market_chain] = lambda: chain
    assert client.get("/stocks/RELIANCE/live/financials").status_code == 200
    assert chain.financial_providers[0] is rationed   # first in line for stored results...
    assert Spy.asked == 0                              # ...but never asked for a live look


def test_live_results_use_the_second_provider_when_yahoo_is_not_in_rupees(
        client: TestClient, engine: Engine, untracked: FakeProvider) -> None:
    from backend.services import live_service

    dollars = [FinancialPeriodData(p.period_type, p.period_end, p.metrics, reported_currency="USD")
               for p in RESULTS]
    rupees = [FinancialPeriodData("quarterly", date(2026, 9, 30), {"total_revenue": Decimal("111"),
                                                                    "net_profit": Decimal("11")})]

    class Spy(FakeProvider):
        asked = 0

        def get_financials(self, listing):  # noqa: ANN001, ANN202
            Spy.asked += 1
            return super().get_financials(listing)

    live_service._rupee_results.clear()
    yahoo, second = FakeProvider(financials=dollars), Spy(source_code="indianapi", financials=rupees)
    client.app.dependency_overrides[get_market_chain] = \
        lambda: FallbackMarketDataProvider([yahoo], results_first=[second])
    first = client.get("/stocks/RELIANCE/live/financials").json()
    assert first["quarterly"]["periods"][0]["metrics"]["total_revenue"] == 111.0   # IndianAPI's rupees
    client.get("/stocks/RELIANCE/live/financials")
    assert Spy.asked == 1                                    # the second look came from memory, not the API

    # rupee results from Yahoo never touch the rationed provider
    live_service._rupee_results.clear()
    Spy.asked = 0
    client.app.dependency_overrides[get_market_chain] = \
        lambda: FallbackMarketDataProvider([FakeProvider(financials=RESULTS)], results_first=[second])
    assert client.get("/stocks/RELIANCE/live/financials").status_code == 200 and Spy.asked == 0

    # if the second provider fails, Yahoo's converted figures are still shown
    live_service._rupee_results.clear()
    client.app.dependency_overrides[get_market_chain] = lambda: FallbackMarketDataProvider(
        [yahoo], results_first=[FakeProvider(source_code="indianapi", supports_fundamentals=False)])
    kept = client.get("/stocks/RELIANCE/live/financials").json()
    assert kept["quarterly"]["periods"][0]["metrics"]["total_revenue"] == 2.5e12


def test_live_errors(client: TestClient, engine: Engine, untracked: FakeProvider) -> None:
    assert client.get("/stocks/NOPE/live/prices").status_code == 404
    down = FakeProvider(fail_prices=True)
    client.app.dependency_overrides[get_market_chain] = lambda: FallbackMarketDataProvider([down])
    r = client.get("/stocks/RELIANCE/live/prices")
    assert r.status_code == 503 and r.json()["error"]["code"] == "service_unavailable"


def test_refresh_is_refused_for_a_company_not_in_power_bi(client: TestClient, engine: Engine,
                                                          untracked: FakeProvider) -> None:
    before = counts(engine)
    r = client.post("/stocks/RELIANCE/refresh")
    assert r.status_code == 409 and r.json()["error"]["code"] == "not_in_power_bi"
    assert counts(engine) == before
