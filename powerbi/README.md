# Power BI dashboard

The Power BI report for the platform, saved as a Power BI project (PBIP) so every page, visual and measure is plain text that works with git.

**Pages:** Company deep-dive, Compare companies, Pipeline health.

![Company deep-dive](screenshots/company-deep-dive.png)

| Compare companies | Pipeline health |
|---|---|
| ![Compare companies](screenshots/compare-companies.png) | ![Pipeline health](screenshots/pipeline-health.png) |

## What's here

- `stock-intelligence-dashboard.pbit`: a ready-to-use template. It has the pages, visuals and measures but no data.
- `stock-intelligence-powerbi.pbip`: open this in Power BI Desktop.
- `stock-intelligence-powerbi.Report/`: pages and visuals.
- `stock-intelligence-powerbi.SemanticModel/`: tables, relationships and the DAX measures (`tables/_Measures.tmdl`).

## Use the template

1. Run [`database/views/analytics.sql`](../database/views/analytics.sql) once in your Supabase SQL editor. It creates the `analytics` views the dashboard reads.
2. Open `stock-intelligence-dashboard.pbit` in Power BI Desktop.
3. Enter **Server** (your Supabase pooler host with port, e.g. `aws-0-ap-southeast-1.pooler.supabase.com:5432`) and **Database** (usually `postgres`), then click Load.
4. When asked, choose **Database** sign-in and enter your database user and password. Power BI keeps them on your computer; nothing is stored in the file.

You can change Server and Database later under Transform data > Edit parameters.

## Data

Power BI reads only the views in the `analytics` schema, never the app tables. Tables load in Import mode over a PostgreSQL connection. No credentials are stored in this project or the template.

The cached data and local settings are excluded by `.gitignore`, so a fresh clone opens empty until you refresh.
