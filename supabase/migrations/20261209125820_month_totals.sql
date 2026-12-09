-- What the movements of a period add up to, for the agent (lib/agent/tools/supabase-finance.ts):
-- by type, by currency as they were paid, by category and by month, in whole cents, from the
-- same columns that lib/agent/tools/totals.ts adds up in memory. One answer for any period,
-- instead of reading every movement page by page.
--
-- `transactions.date` is the day of the movement in Argentina, as the app writes it, and
-- `period_key` its month: nothing here goes through UTC. The caller chooses the period in
-- the calendar of Argentina (lib/agent/tools/local-time.ts).
--
-- It runs as its caller and only adds up the caller's own movements: the policies of
-- `transactions` apply, and it names the person of the session besides.

create function public.month_totals(
  period_from date,
  period_to date,
  movement_type text default null,
  movement_category text default null,
  description_text text default null
)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  with mine as (
    select
      movements.type::text as type,
      movements.currency,
      movements.category::text as category,
      movements.period_key as month,
      -- numeric(18, 2): whole cents, without rounding.
      movements.amount * 100 as cents,
      movements.original_amount * 100 as original_cents
    from public.transactions as movements
    where movements.user_id = (select auth.uid())
      and movements.date between period_from and period_to
      and (movement_type is null or movements.type = movement_type)
      and (movement_category is null or movements.category = movement_category)
      -- Part of the description, whatever its case: the text is not a pattern.
      and (
        description_text is null
        or pg_catalog.strpos(
          pg_catalog.lower(movements.description),
          pg_catalog.lower(description_text)
        ) > 0
      )
  ),
  sums as (
    select
      mine.type,
      mine.currency,
      mine.category,
      mine.month,
      -- Which of the three is not grouped: 7 by type, 3 by currency, 5 by category, 6 by month.
      grouping(mine.currency, mine.category, mine.month) as level,
      pg_catalog.sum(mine.cents)::bigint as cents,
      pg_catalog.sum(mine.original_cents)::bigint as original_cents
    from mine
    group by grouping sets (
      (mine.type),
      (mine.type, mine.currency),
      (mine.type, mine.category),
      (mine.type, mine.month)
    )
  )
  select pg_catalog.jsonb_build_object(
    'count', (select pg_catalog.count(*) from mine),
    'by_type', coalesce(
      (
        select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('type', sums.type, 'cents', sums.cents))
        from sums
        where sums.level = 7
      ),
      '[]'::jsonb
    ),
    'by_currency', coalesce(
      (
        select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
          'type', sums.type, 'currency', sums.currency, 'cents', sums.original_cents
        ))
        from sums
        where sums.level = 3
      ),
      '[]'::jsonb
    ),
    'by_category', coalesce(
      (
        select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
          'type', sums.type, 'category', sums.category, 'cents', sums.cents
        ))
        from sums
        where sums.level = 5
      ),
      '[]'::jsonb
    ),
    'by_month', coalesce(
      (
        select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
          'type', sums.type, 'month', sums.month, 'cents', sums.cents
        ))
        from sums
        where sums.level = 6
      ),
      '[]'::jsonb
    )
  );
$$;

revoke all on function public.month_totals(date, date, text, text, text)
  from public, anon, authenticated, service_role;
grant execute on function public.month_totals(date, date, text, text, text)
  to authenticated, service_role;
