-- Run once in the Supabase SQL editor (project stock-intelligence-sg).
-- Power BI reads ONLY these views, never the app tables.
create schema if not exists analytics;

-- 1. Companies added to Power BI ------------------------------------------
create or replace view analytics.dim_company as
select c.company_id, c.company_name, c.sector, c.industry,
       nse.symbol                      as nse_symbol,
       bse.exchange_code               as bse_code,
       coalesce(nse.symbol, bse.symbol) as display_symbol,
       c.tracked_via,
       (c.tracked_at at time zone 'Asia/Kolkata')::date as tracked_on
from app.companies c
left join app.company_listings nse
       on nse.company_id = c.company_id and nse.exchange = 'NSE' and nse.is_active
left join app.company_listings bse
       on bse.company_id = c.company_id and bse.exchange = 'BSE' and bse.is_active
where c.is_tracked and c.is_active;

-- 2. Data sources --------------------------------------------------------
create or replace view analytics.dim_source as
select source_id, source_code, source_name, source_type, attribution_text
from app.data_sources;

-- 3. Daily prices: one listing per company (NSE first, else BSE) ---------
create or replace view analytics.fact_prices as
with ranked as (
  select l.company_id, l.listing_id, l.exchange,
         row_number() over (partition by l.company_id
                            order by (l.exchange = 'NSE') desc, l.listed_on nulls last) as rn
  from app.company_listings l
  where l.is_active
    and exists (select 1 from app.daily_prices p where p.listing_id = l.listing_id)
)
select r.company_id, r.exchange, p.trade_date,
       p.open_price, p.high_price, p.low_price, p.close_price, p.volume,
       p.close_price / nullif(lag(p.close_price) over w, 0) - 1 as daily_return,
       p.source_id, p.price_basis
from ranked r
join app.daily_prices p on p.listing_id = r.listing_id
join analytics.dim_company c on c.company_id = r.company_id
where r.rn = 1
window w as (partition by r.company_id order by p.trade_date);

-- 4. Financial results, one row per company per period (wide) ------------
create or replace view analytics.fact_financials as
with best as (
  select distinct on (fp.company_id, fp.period_type, fp.period_end)
         fp.period_id, fp.company_id, fp.period_type, fp.period_end,
         fp.fiscal_year, fp.fiscal_quarter, fp.consolidation
  from app.financial_periods fp
  join analytics.dim_company c on c.company_id = fp.company_id
  order by fp.company_id, fp.period_type, fp.period_end,
           (fp.consolidation = 'consolidated') desc, fp.revision desc, fp.fetched_at desc
)
select b.company_id, b.period_type, b.period_end, b.fiscal_year, b.consolidation,
       case when b.period_type = 'quarterly'
            then 'Q' || b.fiscal_quarter || ' FY' || right(b.fiscal_year::text, 2)
            else 'FY' || right(b.fiscal_year::text, 2) end            as period_label,
       (extract(year from b.period_end) * 100
        + extract(month from b.period_end))::int                     as period_sort,
       max(m.value) filter (where m.metric_code = 'total_revenue')       as revenue,
       max(m.value) filter (where m.metric_code = 'net_profit')          as net_profit,
       max(m.value) filter (where m.metric_code = 'eps')                 as eps,
       max(m.value) filter (where m.metric_code = 'shareholders_equity') as equity,
       max(m.value) filter (where m.metric_code = 'shares_outstanding')  as shares_outstanding
from best b
join app.financial_metrics m on m.period_id = b.period_id
group by b.company_id, b.period_type, b.period_end, b.fiscal_year, b.fiscal_quarter,
         b.consolidation;

-- 5. Daily news tone (latest methodology only) ---------------------------
create or replace view analytics.fact_sentiment_daily as
select s.company_id, s.as_of_date, s.article_count, s.positive_count,
       s.neutral_count, s.negative_count, s.sentiment_score
from app.sentiment_history s
join analytics.dim_company c on c.company_id = s.company_id
where s.methodology_version = (select max(methodology_version) from app.sentiment_history);

-- 6. Headlines with their AI tone (last 180 days) ------------------------
create or replace view analytics.fact_news as
select ac.company_id, a.article_id,
       (coalesce(a.published_at, a.collected_at) at time zone 'Asia/Kolkata')::date as published_date,
        coalesce(a.published_at, a.collected_at) at time zone 'Asia/Kolkata'        as published_at_ist,
       a.headline, a.publisher, a.canonical_url,
       ac.relevance_score, ac.mention_type,
       ai.sentiment_label, ai.sentiment_score, ai.summary as tone_reason
from app.article_companies ac
join app.news_articles a      on a.article_id = ac.article_id
join analytics.dim_company c  on c.company_id = ac.company_id
left join lateral (
  select x.sentiment_label, x.sentiment_score, x.summary
  from app.ai_analyses x
  where x.article_id = a.article_id and x.company_id = ac.company_id
    and x.analysis_type = 'article_sentiment' and x.status = 'completed'
  order by x.created_at desc
  limit 1
) ai on true
where coalesce(a.published_at, a.collected_at) >= now() - interval '180 days';

-- 7. Latest annual-report summary per company ----------------------------
create or replace view analytics.ai_summary as
select distinct on (x.company_id)
       x.company_id, x.analysis_id, d.document_title, d.document_type,
       d.fiscal_period, d.publication_date, x.summary, x.model, x.prompt_version,
       x.created_at at time zone 'Asia/Kolkata' as analysed_at_ist
from app.ai_analyses x
join app.company_documents d  on d.document_id = x.document_id
join analytics.dim_company c  on c.company_id = x.company_id
where x.analysis_type = 'document_summary' and x.status = 'completed'
order by x.company_id, d.publication_date desc nulls last, x.created_at desc;

-- 8. Its key points and risks, one row each, with page numbers -----------
create or replace view analytics.ai_points as
select s.company_id, 'Key point' as kind, k.ord::int as ord,
       k.item ->> 'point' as point_text,
       'p. ' || (select string_agg(pg, ', ')
                 from jsonb_array_elements_text(k.item -> 'pages') pg) as pages
from analytics.ai_summary s
join app.ai_analyses x on x.analysis_id = s.analysis_id
cross join lateral jsonb_array_elements(x.key_points) with ordinality k(item, ord)
union all
select s.company_id, 'Risk', r.ord::int, r.item ->> 'point',
       'p. ' || (select string_agg(pg, ', ')
                 from jsonb_array_elements_text(r.item -> 'pages') pg)
from analytics.ai_summary s
join app.ai_analyses x on x.analysis_id = s.analysis_id
cross join lateral jsonb_array_elements(x.risks) with ordinality r(item, ord);

-- 9. Pipeline jobs and their steps (last 90 days) ------------------------
create or replace view analytics.fact_jobs as
select j.job_id, j.job_type, j.company_id, j.triggered_by, j.status, j.attempts,
       j.requested_at at time zone 'Asia/Kolkata'          as requested_at_ist,
       (j.requested_at at time zone 'Asia/Kolkata')::date  as requested_date,
       extract(epoch from (j.finished_at - coalesce(j.started_at, j.requested_at)))
                                                           as duration_sec,
       j.error
from app.collection_jobs j
where j.requested_at >= now() - interval '90 days';

create or replace view analytics.fact_job_steps as
select j.job_id, s.key as step, s.value ->> 'status' as step_status
from app.collection_jobs j
cross join lateral jsonb_each(j.steps) s
where j.requested_at >= now() - interval '90 days';

-- 10. Provider health and AI usage ---------------------------------------
create or replace view analytics.fact_provider_fetches as
select f.company_id, ds.source_name, f.what,
       f.last_attempt_at at time zone 'Asia/Kolkata' as last_attempt_ist,
       f.last_success_at at time zone 'Asia/Kolkata' as last_success_ist,
       f.attempts, f.last_error,
       (f.last_success_at is null or f.last_success_at < f.last_attempt_at) as last_attempt_failed
from app.provider_fetches f
join app.data_sources ds on ds.source_id = f.source_id;

create or replace view analytics.fact_ai_runs as
select x.analysis_id, x.company_id, x.analysis_type, x.status, x.model,
       (x.created_at at time zone 'Asia/Kolkata')::date as run_date,
       coalesce(x.input_tokens, 0)  as input_tokens,
       coalesce(x.output_tokens, 0) as output_tokens
from app.ai_analyses x
where x.created_at >= now() - interval '90 days';

-- 11. Read-only login for Power BI ---------------------------------------
-- Pick the password yourself in the editor; never commit it.
create role powerbi_reader login password 'Rohin123';
grant usage  on schema analytics to powerbi_reader;
grant select on all tables in schema analytics to powerbi_reader;
alter default privileges in schema analytics grant select on tables to powerbi_reader;

-- Quick check: every view should return rows
select 'companies' v, count(*) from analytics.dim_company
union all select 'prices',     count(*) from analytics.fact_prices
union all select 'financials', count(*) from analytics.fact_financials
union all select 'sentiment',  count(*) from analytics.fact_sentiment_daily
union all select 'news',       count(*) from analytics.fact_news
union all select 'ai points',  count(*) from analytics.ai_points
union all select 'jobs',       count(*) from analytics.fact_jobs;
