-- Configure public.unicorns as a dummy table for analyst-agent RLS checks.
-- Expected visibility:
-- - user 11111111-1111-1111-1111-111111111111 sees Alpha + Public
-- - user 22222222-2222-2222-2222-222222222222 sees Beta + Public
-- - any other authenticated user sees Public only

alter table public.unicorns
  add column if not exists owner_user_id uuid,
  add column if not exists is_public boolean not null default false;

comment on column public.unicorns.owner_user_id is
  'Dummy RLS test owner. Used by the analyst agent RLS integration check.';
comment on column public.unicorns.is_public is
  'Dummy RLS test visibility flag. Public rows are visible to all authenticated users.';

create index if not exists unicorns_owner_user_id_idx
  on public.unicorns(owner_user_id);

create index if not exists unicorns_is_public_idx
  on public.unicorns(is_public)
  where is_public;

delete from public.unicorns
where company in (
  'RLS Test Alpha Unicorn',
  'RLS Test Beta Unicorn',
  'RLS Test Public Unicorn'
);

insert into public.unicorns (
  company,
  valuation,
  date_joined,
  country,
  city,
  industry,
  select_investors,
  owner_user_id,
  is_public
) values
  (
    'RLS Test Alpha Unicorn',
    1000000.00,
    current_date,
    'United States',
    'San Francisco',
    'Testing',
    'Alpha Ventures',
    '11111111-1111-1111-1111-111111111111'::uuid,
    false
  ),
  (
    'RLS Test Beta Unicorn',
    2000000.00,
    current_date,
    'United States',
    'New York',
    'Testing',
    'Beta Ventures',
    '22222222-2222-2222-2222-222222222222'::uuid,
    false
  ),
  (
    'RLS Test Public Unicorn',
    3000000.00,
    current_date,
    'United States',
    'Austin',
    'Testing',
    'Public Ventures',
    null,
    true
  );

alter table public.unicorns enable row level security;

revoke all on public.unicorns from anon;
grant select, insert, update, delete on public.unicorns to authenticated;
grant usage, select on sequence public.unicorns_id_seq to authenticated;

drop policy if exists unicorns_select_own_or_public on public.unicorns;
drop policy if exists unicorns_insert_own_rows on public.unicorns;
drop policy if exists unicorns_update_own_rows on public.unicorns;
drop policy if exists unicorns_delete_own_rows on public.unicorns;
drop policy if exists unicorns_service_role_full_access on public.unicorns;

create policy unicorns_select_own_or_public
on public.unicorns
for select
to authenticated
using (
  is_public
  or owner_user_id = (select auth.uid())
);

create policy unicorns_insert_own_rows
on public.unicorns
for insert
to authenticated
with check (
  owner_user_id = (select auth.uid())
);

create policy unicorns_update_own_rows
on public.unicorns
for update
to authenticated
using (
  owner_user_id = (select auth.uid())
)
with check (
  owner_user_id = (select auth.uid())
);

create policy unicorns_delete_own_rows
on public.unicorns
for delete
to authenticated
using (
  owner_user_id = (select auth.uid())
);

create policy unicorns_service_role_full_access
on public.unicorns
for all
to service_role
using (true)
with check (true);

-- Manual verification after applying:
--
-- begin;
--   set local role authenticated;
--   select set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', true);
--   select set_config('request.jwt.claim.role', 'authenticated', true);
--   select set_config(
--     'request.jwt.claims',
--     '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}',
--     true
--   );
--   select company, owner_user_id, is_public
--   from public.unicorns
--   order by company;
-- rollback;
--
-- begin;
--   set local role authenticated;
--   select set_config('request.jwt.claim.sub', '22222222-2222-2222-2222-222222222222', true);
--   select set_config('request.jwt.claim.role', 'authenticated', true);
--   select set_config(
--     'request.jwt.claims',
--     '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated"}',
--     true
--   );
--   select company, owner_user_id, is_public
--   from public.unicorns
--   order by company;
-- rollback;
--
-- Optional rollback:
--
-- drop policy if exists unicorns_select_own_or_public on public.unicorns;
-- drop policy if exists unicorns_insert_own_rows on public.unicorns;
-- drop policy if exists unicorns_update_own_rows on public.unicorns;
-- drop policy if exists unicorns_delete_own_rows on public.unicorns;
-- drop policy if exists unicorns_service_role_full_access on public.unicorns;
-- delete from public.unicorns
-- where company in (
--   'RLS Test Alpha Unicorn',
--   'RLS Test Beta Unicorn',
--   'RLS Test Public Unicorn'
-- );
-- alter table public.unicorns
--   drop column if exists owner_user_id,
--   drop column if exists is_public;
