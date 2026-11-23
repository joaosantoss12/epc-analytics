-- Stakely — tráfego por página: tempo visível e pedidos ao servidor. Idempotente.

-- Uma linha por "estadia" numa página: enviada ao sair dela (ou quando o separador fica escondido).
-- `secs`: tempo com a página visível (máx. 30 min); `requests`: pedidos ao servidor feitos nesse tempo.
create table if not exists public.page_leaves (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  visitor text not null check (length(visitor) between 8 and 64),
  session text not null check (length(session) between 8 and 64),
  path text not null check (length(path) between 1 and 200),
  secs int not null default 0 check (secs between 0 and 1800),
  requests int not null default 0 check (requests between 0 and 5000)
);
create index if not exists page_leaves_created on public.page_leaves (created_at desc);
alter table public.page_leaves enable row level security;
drop policy if exists "insert leaves" on public.page_leaves;
create policy "insert leaves" on public.page_leaves for insert to anon, authenticated with check (true);
drop policy if exists "admins read leaves" on public.page_leaves;
create policy "admins read leaves" on public.page_leaves for select to authenticated using (public.is_admin());

-- O resumo passa a aceitar um desvio em dias (p_offset 1 + p_days 1 = ontem) e traz o período anterior, para comparar.
drop function if exists public.traffic_stats(int);
create or replace function public.traffic_stats(p_days int default 30, p_offset int default 0)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_days int := greatest(1, least(p_days, 366));
  v_off int := greatest(0, least(p_offset, 366));
  v_today date := (now() at time zone 'Europe/Lisbon')::date;
  v_last date := v_today - v_off;
  v_first date := v_last - (v_days - 1);
  v_from timestamptz := v_first::timestamp at time zone 'Europe/Lisbon';
  v_to timestamptz := (v_last + 1)::timestamp at time zone 'Europe/Lisbon';
  v_pfrom timestamptz := (v_first - v_days)::timestamp at time zone 'Europe/Lisbon';
  v jsonb;
begin
  if not public.is_admin() then raise exception 'Só para administradores.'; end if;
  with w as (
    select *, (created_at at time zone 'Europe/Lisbon') as lt from page_views where created_at >= v_from and created_at < v_to
  ), pw as (
    select * from page_views where created_at >= v_pfrom and created_at < v_from
  ), l as (
    select * from page_leaves where created_at >= v_from and created_at < v_to
  ), pl as (
    select * from page_leaves where created_at >= v_pfrom and created_at < v_from
  ), first_seen as (
    select visitor, min(created_at) as first_at from page_views group by visitor
  ), s as (
    select session, count(*) as views from w group by session
  ), st as (
    select session, sum(secs) as secs from l group by session
  ), pst as (
    select session, sum(secs) as secs from pl group by session
  )
  select jsonb_build_object(
    'from', v_from,
    'to', v_to,
    'days', v_days,
    'totals', (select jsonb_build_object(
        'views', count(*), 'visitors', count(distinct visitor), 'users', count(distinct user_id),
        'sessions', count(distinct session)) from w),
    'prev', (select jsonb_build_object(
        'views', count(*), 'visitors', count(distinct visitor), 'users', count(distinct user_id), 'sessions', count(distinct session),
        'requests', (select coalesce(sum(requests), 0) from pl),
        'secs', (select round(avg(secs)) from pst where secs > 0)) from pw),
    'all_time', (select jsonb_build_object('views', count(*), 'visitors', count(distinct visitor), 'since', min(created_at)) from page_views),
    'requests', (select coalesce(sum(requests), 0) from l),
    'tracked_since', (select min(created_at) from page_leaves),
    'sessions', (select jsonb_build_object(
        'bounce', round(100.0 * count(*) filter (where views = 1) / nullif(count(*), 0), 1),
        'pages', round(avg(views), 2),
        'secs', (select round(avg(secs)) from st where secs > 0)) from s),
    'daily', (select coalesce(jsonb_agg(d order by d.day), '[]') from (
        select g::date as day,
               (select count(*) from w where lt::date = g::date) as views,
               (select count(distinct visitor) from w where lt::date = g::date) as visitors,
               (select count(distinct user_id) from w where lt::date = g::date) as users,
               (select count(*) from first_seen f where (f.first_at at time zone 'Europe/Lisbon')::date = g::date) as new_visitors
        from generate_series(v_first, v_last, interval '1 day') g) d),
    'monthly', (select coalesce(jsonb_agg(m order by m.month), '[]') from (
        select to_char(date_trunc('month', created_at at time zone 'Europe/Lisbon'), 'YYYY-MM') as month,
               count(*) as views, count(distinct visitor) as visitors, count(distinct user_id) as users
        from page_views where created_at >= now() - interval '12 months' group by 1) m),
    'hours', (select coalesce(jsonb_agg(h order by h.hour), '[]') from (
        select extract(hour from lt)::int as hour, count(*) as views, count(distinct visitor) as visitors from w group by 1) h),
    'weekdays', (select coalesce(jsonb_agg(x order by x.dow), '[]') from (
        select extract(isodow from lt)::int as dow, count(*) as views from w group by 1) x),
    'pages', (select coalesce(jsonb_agg(p order by p.views desc), '[]') from (
        select v.path, v.views, v.visitors,
               coalesce(t.secs, 0) as secs, coalesce(t.requests, 0) as requests, coalesce(t.stays, 0) as stays
        from (select path, count(*) as views, count(distinct visitor) as visitors from w group by path) v
        left join (select path, sum(secs) as secs, sum(requests) as requests, count(*) as stays from l group by path) t using (path)
        order by v.views desc limit 40) p),
    'referrers', (select coalesce(jsonb_agg(r), '[]') from (
        select coalesce(nullif(referrer, ''), 'Direto') as source, count(distinct session) as sessions from w group by 1 order by 2 desc limit 10) r),
    'devices', (select coalesce(jsonb_agg(x), '[]') from (select coalesce(device, '?') as k, count(distinct visitor) as n from w group by 1 order by 2 desc) x),
    'os', (select coalesce(jsonb_agg(x), '[]') from (select coalesce(os, '?') as k, count(distinct visitor) as n from w group by 1 order by 2 desc limit 8) x),
    'browsers', (select coalesce(jsonb_agg(x), '[]') from (select coalesce(browser, '?') as k, count(distinct visitor) as n from w group by 1 order by 2 desc limit 8) x),
    'apps', (select coalesce(jsonb_agg(x), '[]') from (select coalesce(app, '?') as k, count(distinct visitor) as n from w group by 1 order by 2 desc) x),
    'langs', (select coalesce(jsonb_agg(x), '[]') from (select coalesce(split_part(lang, '-', 1), '?') as k, count(distinct visitor) as n from w group by 1 order by 2 desc limit 8) x),
    'returning', (select jsonb_build_object(
        'new', count(*) filter (where f.first_at >= v_from),
        'returning', count(*) filter (where f.first_at < v_from))
      from (select distinct visitor from w) v join first_seen f using (visitor))
  ) into v;
  return v;
end $$;
revoke execute on function public.traffic_stats(int, int) from public, anon;
grant execute on function public.traffic_stats(int, int) to authenticated;
