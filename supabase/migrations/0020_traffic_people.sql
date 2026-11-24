-- Tráfego: visitantes únicos mais reais.
-- 1) Apaga as visitas de robôs já registadas: o simulador iOS do build no GitHub Actions (abre a app em /login,
--    en-US, 402 px) e um browser headless Linux 800 px que abre /login depois de cada deploy.
-- 2) A mesma pessoa conta uma vez: um ID de browser que já fez login passa a contar como esse utilizador,
--    por isso a mesma conta em vários browsers/aparelhos é um só visitante.

delete from public.page_leaves l using public.page_views v
where l.visitor = v.visitor and v.user_id is null
  and ((v.os = 'Linux' and v.screen_w = 800) or (v.app = 'ios' and v.lang = 'en-US' and v.screen_w = 402))
  and not exists (select 1 from public.page_views x where x.visitor = v.visitor and x.user_id is not null);
delete from public.page_views v
where v.user_id is null
  and ((v.os = 'Linux' and v.screen_w = 800) or (v.app = 'ios' and v.lang = 'en-US' and v.screen_w = 402))
  and not exists (select 1 from public.page_views x where x.visitor = v.visitor and x.user_id is not null);

-- Visitas com o "visitante" trocado pela pessoa: o utilizador desse browser (se alguma vez entrou) ou o ID do browser.
create or replace view public.page_people as
  select v.id, v.created_at, coalesce(o.uid::text, v.visitor) as visitor, v.session, v.user_id, v.path, v.referrer,
         v.device, v.os, v.browser, v.app, v.lang, v.screen_w
  from public.page_views v
  left join (select visitor, (array_agg(user_id order by created_at desc) filter (where user_id is not null))[1] as uid
             from public.page_views group by visitor) o on o.visitor = v.visitor;
revoke all on public.page_people from public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.traffic_stats(p_days integer DEFAULT 30, p_offset integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
  if not public.is_admin() then raise exception 'SÃ³ para administradores.'; end if;
  with w as (
    select *, (created_at at time zone 'Europe/Lisbon') as lt from page_people where created_at >= v_from and created_at < v_to
  ), pw as (
    select * from page_people where created_at >= v_pfrom and created_at < v_from
  ), l as (
    select * from page_leaves where created_at >= v_from and created_at < v_to
  ), pl as (
    select * from page_leaves where created_at >= v_pfrom and created_at < v_from
  ), first_seen as (
    select visitor, min(created_at) as first_at from page_people group by visitor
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
    'all_time', (select jsonb_build_object('views', count(*), 'visitors', count(distinct visitor), 'since', min(created_at)) from page_people),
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
        from page_people where created_at >= now() - interval '12 months' group by 1) m),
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
end $function$;
