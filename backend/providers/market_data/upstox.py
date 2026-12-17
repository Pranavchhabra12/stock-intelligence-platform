"""Upstox historical candles. First choice for prices.

The Historical Candle Data V3 endpoint answers without an account, and also with an Analytics
Token (sent as a Bearer header when one is configured). It is keyed by exchange segment + ISIN, e.g. NSE_EQ|INE002A01018.

Price basis, checked against Yahoo on five years of data (Nov 2026): closes
agree to ~0.04% on average across bonus issues (e.g. Reliance's 1:1 bonus in
2024), so Upstox candles are split/bonus-adjusted like Yahoo's. One known
difference: before July 2023 Reliance's closes are a constant ~3.3% apart,
because only one of the two providers adjusted for the Jio Financial demerger.

Docs: https://upstox.com/developer/api-documentation/v3/get-historical-candle-data
"""

from __future__ import annotations

import time
from collections.abc import Callable
from datetime import date, datetime, timedelta
from urllib.parse import quote

import httpx

from backend.providers.market_data.base import (
    ListingKey,
    MarketDataProvider,
    NotSupportedError,
    PriceHistory,
    ProviderError,
)
from backend.providers.market_data.validation import make_bar
from backend.providers.retry import CallPolicy

BASE_URL = "https://api.upstox.com/v3/historical-candle"
CHUNK_DAYS = 3650  # daily candles: the endpoint returns up to ten years in one request (checked: 5 years, 0.14 s)
_SEGMENT = {"NSE": "NSE_EQ", "BSE": "BSE_EQ"}


class UpstoxMarketDataAdapter(MarketDataProvider):
    source_code = "upstox"
    price_basis = "split_adjusted"

    def __init__(
        self, client: httpx.Client | None = None, min_interval_seconds: float = 0.5, max_attempts: int = 3,
        sleep: Callable[[float], None] = time.sleep, token: str | None = None,
    ) -> None:
        headers = {"Accept": "application/json"}
        if token:
            headers["Authorization"] = f"Bearer {token}"
        self.client = client or httpx.Client(timeout=20, headers=headers)
        self.policy = CallPolicy(self.source_code, min_interval_seconds, max_attempts, sleep)

    def instrument_key(self, listing: ListingKey) -> str:
        if self.source_code in listing.overrides:
            return listing.overrides[self.source_code]
        if listing.exchange not in _SEGMENT or not listing.isin:
            raise NotSupportedError("upstox needs an NSE/BSE listing with an ISIN")
        return f"{_SEGMENT[listing.exchange]}|{listing.isin}"

    def _fetch(self, key: str, start: date, end: date) -> list[list]:
        url = f"{BASE_URL}/{quote(key, safe='')}/days/1/{end.isoformat()}/{start.isoformat()}"
        response = self.client.get(url)
        if response.status_code in (401, 403) and "Authorization" in self.client.headers:
            # An expired or revoked token must not stop prices: the endpoint also answers anonymously.
            del self.client.headers["Authorization"]
            response = self.client.get(url)
        if response.status_code in (400, 404):
            raise ProviderError(f"upstox rejected {key}: HTTP {response.status_code}")
        response.raise_for_status()  # 429 / 5xx -> retried by the policy
        payload = response.json()
        if payload.get("status") != "success":
            raise ProviderError(f"upstox error for {key}: {str(payload)[:200]}")
        return payload.get("data", {}).get("candles", []) or []

    def get_price_history(self, listing: ListingKey, start: date, end: date) -> PriceHistory:
        key = self.instrument_key(listing)
        bars = {}
        chunk_start = start
        while chunk_start <= end:
            chunk_end = min(end, chunk_start + timedelta(days=CHUNK_DAYS - 1))
            candles = self.policy.call(
                "historical-candle", key,
                lambda s=chunk_start, e=chunk_end: self._fetch(key, s, e),
            )
            # Each candle: [timestamp, open, high, low, close, volume, open_interest]
            for candle in candles:
                if len(candle) < 6:
                    continue
                day = datetime.fromisoformat(str(candle[0])).date()
                if start <= day <= end:
                    bar = make_bar(day, *candle[1:6])
                    if bar:
                        bars[day] = bar
            chunk_start = chunk_end + timedelta(days=1)
        return PriceHistory(self.source_code, self.price_basis, [bars[d] for d in sorted(bars)])
