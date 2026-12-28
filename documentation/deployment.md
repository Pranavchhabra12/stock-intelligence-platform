# Deployment

Everything runs on free plans.

- Website: https://pranav-stock-intelligence.vercel.app
- API: https://stock-intelligence-api-qjn3.onrender.com (interactive docs at `/docs`)

| Part | Host | Notes |
|---|---|---|
| Website | Vercel (Hobby) | Next.js, root directory `frontend`, deploys on every push to `main` |
| API | Render (free web service), Singapore | FastAPI; kept awake around the clock by `keep-awake.yml` (Render's free plan otherwise sleeps after 15 minutes idle) |
| Database | Supabase (free), Sydney | Reached through the session pooler (IPv4) |
| Daily and hourly data runs | GitHub Actions | `run_once` pipeline; doesn't depend on the API being awake |

```
browser ──► Vercel (Next.js) ──/api/* proxy──► Render (FastAPI) ──► Supabase Postgres
                 │ page renders (with X-Internal-Key) ──┘                 ▲
GitHub Actions (daily 16:00 IST, hourly feeds) ──────────────────────────┘
```

## Settings

**Render** (`render.yaml` holds the same configuration as a Blueprint):

| Variable | Value |
|---|---|
| `DATABASE_URL` | Supabase **Session pooler** connection string with the password (secret) |
| `GEMINI_API_KEY` | From Google AI Studio (secret) |
| `INDIANAPI_KEY` | From indianapi.in (secret, optional): company results. Free plan is 500 requests a month; results are fetched only when due |
| `INTERNAL_API_KEY` | A long random string, the same as on Vercel (secret) |
| `APP_ENV`, `LOG_LEVEL`, `API_RATE_LIMIT_PER_MINUTE`, `DB_POOL_SIZE`, `PYTHON_VERSION` | `prod`, `INFO`, `60`, `5`, `3.12.8` |

**Vercel** (project root directory `frontend`):

| Variable | Value |
|---|---|
| `API_URL` | The Render service URL |
| `INTERNAL_API_KEY` | The same random string as on Render (sensitive) |

**GitHub Actions secrets:** `DATABASE_URL`, `GEMINI_API_KEY`, and optionally `INDIANAPI_KEY` and `EODHD_API_KEY`.

## Why the shared key

Pages are rendered on Vercel's servers, so every page render reaches the API from the same few
IPs and would share one visitor's rate limit. Those requests send `X-Internal-Key`; the API
compares it in constant time and skips the limit only when it matches. Browser requests through
`/api/*` carry the visitor's own IP and stay limited.

## Sleeping and waking

Render's free plan stops the API after 15 minutes without traffic, and the next request waits
about a minute for it to start. An earlier scheduled workflow pinged `/health` to keep it awake,
but GitHub ran the schedule only every 40 to 50 minutes, so each ping hit a sleeping API, and
Render began answering those wake-ups with 429 (`hibernate-rate-limited`). The workflow was
removed. Visits to the site wake the API on demand.

`keep-awake.yml` now keeps the API awake around the clock. Each run stays up for almost six hours
and pings `/health` every 5 minutes itself, and a new run takes over every 3 hours, so late cron
starts don't matter. Running 24/7 uses 672-744 of Render's 750 free hours a month, which fits only
while this is the workspace's one running free web service; if the hours run out, Render pauses the
API until the next month. The site's own wake-up handling (the warm-up ping and the status page)
stays in place as a fallback.

## Updating

Merging to `main` redeploys both the website and the API. Database migrations run in the daily
GitHub Actions job (`alembic upgrade head`), before any collection.
