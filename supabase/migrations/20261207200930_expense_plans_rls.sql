-- expense_plans had four policies but row level security was never enabled, and
-- anon and authenticated held every grant on it: anyone with the publishable key
-- could read and change every user's plans through the Data API.

alter table public.expense_plans enable row level security;

-- Signed-out visitors have no business with expense plans.
revoke all on table public.expense_plans from anon;

-- The policies applied to PUBLIC. They now apply to signed-in users only, and the
-- update policy states its WITH CHECK instead of relying on USING being reused.
drop policy "Users can view own expense plans" on public.expense_plans;
drop policy "Users can insert own expense plans" on public.expense_plans;
drop policy "Users can update own expense plans" on public.expense_plans;
drop policy "Users can delete own expense plans" on public.expense_plans;

create policy "Users can view own expense plans" on public.expense_plans
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

create policy "Users can insert own expense plans" on public.expense_plans
  for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

create policy "Users can update own expense plans" on public.expense_plans
  for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "Users can delete own expense plans" on public.expense_plans
  for delete
  to authenticated
  using ((select auth.uid()) = user_id);
