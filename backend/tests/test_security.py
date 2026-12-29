"""Rate limits, password guessing, unsafe links and keys kept out of the logs."""

from __future__ import annotations

import os
from collections.abc import Iterator
from datetime import date

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from backend.api.stocks import password_failures
from backend.core.config import get_settings
from backend.core.middleware import CONNECTION_LIMIT_FACTOR, FailureLimiter, install_middleware
from backend.providers.market_data.fallback import FallbackMarketDataProvider
from backend.providers.news.base import is_web_url
from backend.providers.news.rss import Feed, parse_feed
from backend.providers.retry import redact
from backend.services import live_service
from backend.services.live_service import LiveService


@pytest.fixture
def password(client: TestClient) -> Iterator[None]:
    os.environ["POWERBI_PASSWORD"] = "correct"
    get_settings.cache_clear()
    password_failures.reset()
    yield
    password_failures.reset()
    os.environ.pop("POWERBI_PASSWORD", None)
    get_settings.cache_clear()


def test_a_faked_forwarded_address_does_not_escape_the_rate_limit() -> None:
    app = FastAPI()
    install_middleware(app, rate_limit_per_minute=2)
    app.get("/ping")(lambda: {"ok": True})
    with TestClient(app) as c:
        codes = [c.get("/ping", headers={"x-forwarded-for": f"10.0.0.{i}", "cf-connecting-ip": "9.9.9.9"}).status_code
                 for i in range(2 * CONNECTION_LIMIT_FACTOR + 1)]
    assert codes[:-1] == [200] * (2 * CONNECTION_LIMIT_FACTOR) and codes[-1] == 429


def test_guessing_the_password_is_blocked_after_five_tries(client: TestClient, password: None) -> None:
    def attempt(guess: str, ip: str = "1.1.1.1") -> int:
        return client.post("/stocks/NOPE/track",
                           headers={"X-Powerbi-Password": guess, "x-forwarded-for": ip}).status_code

    assert [attempt("wrong") for _ in range(6)] == [401] * 5 + [429]
    assert attempt("correct") == 429                      # even the right one, until the time is up
    assert attempt("correct", ip="2.2.2.2") == 404        # someone else isn't affected (NOPE isn't a company)


def test_changing_address_for_every_guess_hits_the_overall_limit(client: TestClient, password: None) -> None:
    codes = [client.post("/stocks/NOPE/track", headers={"X-Powerbi-Password": "wrong",
                                                        "x-forwarded-for": f"10.1.0.{i}"}).status_code
             for i in range(31)]
    assert codes == [401] * 30 + [429]


def test_failures_are_forgotten_after_the_window(monkeypatch: pytest.MonkeyPatch) -> None:
    now = [100.0]
    monkeypatch.setattr("backend.core.middleware.time.monotonic", lambda: now[0])
    limiter = FailureLimiter(per_key=2, overall=10, window_seconds=60)
    limiter.record("a")
    limiter.record("a")
    assert limiter.retry_after("a") == 60 and limiter.retry_after("b") == 0
    now[0] += 60
    assert limiter.retry_after("a") == 0


def test_feed_links_that_are_not_web_pages_are_dropped() -> None:
    xml = b"""<rss><channel>
      <item><title>Bad</title><link>javascript:alert(1)</link></item>
      <item><title>Data</title><link>data:text/html,hi</link></item>
      <item><title>Good</title><link>https://example.com/a</link></item></channel></rss>"""
    assert [i.headline for i in parse_feed(xml, Feed("x", "https://example.com", "X"))] == ["Good"]
    assert not is_web_url("https://") and not is_web_url("//example.com/a") and is_web_url("HTTP://example.com")


def test_api_keys_in_urls_are_hidden_from_logs() -> None:
    message = redact("Client error '401' for url 'https://eodhd.com/api/eod/X?api_token=abc123&fmt=json'")
    assert "abc123" not in message and "api_token=***&fmt=json" in message


def test_visitors_cannot_use_up_the_rationed_results_provider(monkeypatch: pytest.MonkeyPatch) -> None:
    from backend.providers.market_data.base import ListingKey
    from backend.tests.fakes import FakeProvider

    class Spy(FakeProvider):
        asked = 0

        def get_financials(self, listing):  # noqa: ANN001, ANN202
            Spy.asked += 1
            return []

    monkeypatch.setattr(live_service, "_rupee_spent", {})
    chain = FallbackMarketDataProvider([FakeProvider()], results_first=[Spy(source_code="indianapi")])
    service = LiveService.__new__(LiveService)
    service.chain, service.today = chain, date(2026, 12, 29)
    for i in range(20):
        service._rupee_results(ListingKey("NSE", f"T{i}", None, None), f"T{i}")
    assert Spy.asked == live_service.RUPEE_LOOKUPS_PER_DAY
    service.today = date(2026, 12, 30)
    service._rupee_results(ListingKey("NSE", "NEXT", None, None), "NEXT")
    assert Spy.asked == live_service.RUPEE_LOOKUPS_PER_DAY + 1
