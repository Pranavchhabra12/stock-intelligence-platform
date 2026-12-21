# Power BI dashboard

The Power BI report for the platform, saved as a Power BI project (PBIP) so every page, visual and measure is plain text that works with git. It is a work in progress.

**Pages:** Company deep-dive, Compare companies, Pipeline health.

## What's here

- `stock-intelligence-powerbi.pbip`: open this in Power BI Desktop.
- `stock-intelligence-powerbi.Report/`: pages and visuals.
- `stock-intelligence-powerbi.SemanticModel/`: tables, relationships and the DAX measures (`tables/_Measures.tmdl`).

## Data

Power BI reads only the views in the `analytics` schema, never the app tables. Create them once in the Supabase SQL editor with [`database/views/analytics.sql`](../database/views/analytics.sql). Tables load in Import mode over a PostgreSQL connection; when Power BI Desktop asks, sign in with a database user's credentials. No credentials are stored in this project.

The cached data and local settings are excluded by `.gitignore`, so a fresh clone opens empty until you refresh.
