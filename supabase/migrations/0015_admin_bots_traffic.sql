-- Stakely — administradores, bots partilhados/clonáveis na Comunidade e estatísticas de tráfego.
-- Idempotente.

-- ───────────── 1) Administradores ─────────────
alter table public.profiles add column if not exists is_admin boolean not null default false;

-- O utilizador edita o próprio perfil, mas não pode dar-se PRO, admin nem mexer em ligações externas.
create or replace function public.protect_profile_fields()
returns trigger language plpgsql as $$
begin
  if current_user in ('authenticated', 'anon') then
    new.pro_until := old.pro_until;
    new.stripe_customer_id := old.stripe_customer_id;
    new.telegram_chat_id := old.telegram_chat_id;
    new.telegram_link_code := old.telegram_link_code;
    new.is_admin := old.is_admin;
  end if;
  return new;
end $$;

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select is_admin from profiles where id = auth.uid()), false);
$$;
revoke execute on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated;

-- ───────────── 2) Bots na Comunidade ─────────────
-- `shared`: o dono deixa o bot aparecer no ranking (só conta se a banca dele for pública).
-- `cloned_from`: bot original de onde esta cópia veio (para contar quem o está a usar).
alter table public.alert_rules
  add column if not exists shared boolean not null default true,
  add column if not exists cloned_from uuid references public.alert_rules on delete set null;
create index if not exists alert_rules_cloned_from on public.alert_rules (cloned_from) where cloned_from is not null;

-- Ranking de bots originais (cópias não entram) num período, pela % de acerto dos disparos liquidados.
create or replace function public.bot_leaderboard(p_from timestamptz default null, p_to timestamptz default null, p_min int default 5)
returns table (
  id uuid, name text, nickname text, market text, leagues int[], config jsonb,
  fires int, wins int, losses int, hit_rate numeric, clones int, users int, mine boolean, cloned boolean
)
language sql stable security definer set search_path = public as $$
  with h as (
    select x.rule_id,
           count(*) filter (where x.result is not null)::int as fires,
           count(*) filter (where x.result = 'win')::int as wins,
           count(*) filter (where x.result = 'loss')::int as losses
    from alert_hits x
    where x.market is not null
      and (p_from is null or x.created_at >= p_from)
      and (p_to is null or x.created_at < p_to)
    group by x.rule_id
  ), c as (
    select k.cloned_from as id, count(*)::int as clones, count(distinct k.user_id) filter (where k.active)::int as users
    from alert_rules k where k.cloned_from is not null group by k.cloned_from
  )
  select r.id, r.name, p.nickname, r.market, r.leagues, r.config,
         h.fires, h.wins, h.losses,
         round(h.wins::numeric / nullif(h.wins + h.losses, 0) * 100, 1),
         coalesce(c.clones, 0), coalesce(c.users, 0),
         r.user_id = auth.uid(),
         exists (select 1 from alert_rules m where m.user_id = auth.uid() and m.cloned_from = r.id)
  from alert_rules r
  join profiles p on p.id = r.user_id and p.is_public and p.nickname is not null
  join h on h.rule_id = r.id
  left join c on c.id = r.id
  where r.shared and r.cloned_from is null and r.market <> 'none' and h.wins + h.losses >= p_min
  order by round(h.wins::numeric / nullif(h.wins + h.losses, 0) * 100, 1) desc nulls last, h.wins desc, coalesce(c.clones, 0) desc
  limit 50;
$$;
revoke execute on function public.bot_leaderboard(timestamptz, timestamptz, int) from public, anon;
grant execute on function public.bot_leaderboard(timestamptz, timestamptz, int) to authenticated;

-- Clonar um bot do ranking: cria uma cópia na conta de quem pede (ligada, só com push).
create or replace function public.clone_bot(p_id uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_src alert_rules;
  v_id uuid;
begin
  if auth.uid() is null then raise exception 'Sessão inválida.'; end if;
  select r.* into v_src from alert_rules r join profiles p on p.id = r.user_id
   where r.id = p_id and r.shared and r.cloned_from is null and p.is_public;
  if not found then raise exception 'Este bot já não está disponível.'; end if;
  if v_src.user_id = auth.uid() then raise exception 'Este bot já é teu.'; end if;
  select id into v_id from alert_rules where user_id = auth.uid() and cloned_from = p_id limit 1;
  if v_id is not null then return v_id; end if;
  if (select count(*) from alert_rules where user_id = auth.uid()) >= 30 then raise exception 'Já tens 30 bots: apaga algum primeiro.'; end if;
  insert into alert_rules (user_id, name, active, leagues, conditions, telegram, market, config, push, shared, cloned_from)
  values (auth.uid(), v_src.name, true, v_src.leagues, v_src.conditions, false, v_src.market, v_src.config, true, false, p_id)
  returning id into v_id;
  return v_id;
end $$;
revoke execute on function public.clone_bot(uuid) from public, anon;
grant execute on function public.clone_bot(uuid) to authenticated;

-- ───────────── 3) Tráfego (só administradores leem) ─────────────
create table if not exists public.page_views (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  visitor text not null check (length(visitor) between 8 and 64),
  session text not null check (length(session) between 8 and 64),
  user_id uuid default auth.uid() references auth.users on delete set null,
  path text not null check (length(path) between 1 and 200),
  referrer text check (length(referrer) <= 200),
  device text check (device in ('mobile', 'tablet', 'desktop')),
  os text check (length(os) <= 20),
  browser text check (length(browser) <= 20),
  app text check (app in ('web', 'pwa', 'android', 'ios')),
  lang text check (length(lang) <= 12),
  screen_w int check (screen_w between 0 and 10000)
);
create index if not exists page_views_created on public.page_views (created_at desc);
create index if not exists page_views_visitor on public.page_views (visitor, created_at);
alter table public.page_views enable row level security;
drop policy if exists "insert views" on public.page_views;
create policy "insert views" on public.page_views for insert to anon, authenticated
  with check (user_id is null or user_id = auth.uid());
drop policy if exists "admins read views" on public.page_views;
create policy "admins read views" on public.page_views for select to authenticated using (public.is_admin());

-- Resumo para a página de tráfego (horas e dias em Lisboa).
create or replace function public.traffic_stats(p_days int default 30)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_from timestamptz := date_trunc('day', now() at time zone 'Europe/Lisbon') at time zone 'Europe/Lisbon' - make_interval(days => greatest(1, least(p_days, 366)) - 1);
  v jsonb;
begin
  if not public.is_admin() then raise exception 'Só para administradores.'; end if;
  with w as (
    select *, (created_at at time zone 'Europe/Lisbon') as lt from page_views where created_at >= v_from
  ), first_seen as (
    select visitor, min(created_at) as first_at from page_views group by visitor
  ), s as (
    select session, count(*) as views, extract(epoch from max(created_at) - min(created_at)) as secs from w group by session
  )
  select jsonb_build_object(
    'from', v_from,
    'totals', (select jsonb_build_object(
        'views', count(*), 'visitors', count(distinct visitor), 'users', count(distinct user_id),
        'sessions', count(distinct session)) from w),
    'all_time', (select jsonb_build_object('views', count(*), 'visitors', count(distinct visitor), 'since', min(created_at)) from page_views),
    'today', (select jsonb_build_object('views', count(*), 'visitors', count(distinct visitor))
              from w where lt::date = (now() at time zone 'Europe/Lisbon')::date),
    'sessions', (select jsonb_build_object(
        'bounce', round(100.0 * count(*) filter (where views = 1) / nullif(count(*), 0), 1),
        'pages', round(avg(views), 2),
        'secs', round(avg(secs) filter (where views > 1))) from s),
    'daily', (select coalesce(jsonb_agg(d order by d.day), '[]') from (
        select g::date as day,
               (select count(*) from w where lt::date = g::date) as views,
               (select count(distinct visitor) from w where lt::date = g::date) as visitors,
               (select count(distinct user_id) from w where lt::date = g::date) as users,
               (select count(*) from first_seen f where (f.first_at at time zone 'Europe/Lisbon')::date = g::date) as new_visitors
        from generate_series((v_from at time zone 'Europe/Lisbon')::date, (now() at time zone 'Europe/Lisbon')::date, interval '1 day') g) d),
    'monthly', (select coalesce(jsonb_agg(m order by m.month), '[]') from (
        select to_char(date_trunc('month', created_at at time zone 'Europe/Lisbon'), 'YYYY-MM') as month,
               count(*) as views, count(distinct visitor) as visitors, count(distinct user_id) as users
        from page_views where created_at >= now() - interval '12 months' group by 1) m),
    'hours', (select coalesce(jsonb_agg(h order by h.hour), '[]') from (
        select extract(hour from lt)::int as hour, count(*) as views from w group by 1) h),
    'weekdays', (select coalesce(jsonb_agg(x order by x.dow), '[]') from (
        select extract(isodow from lt)::int as dow, count(*) as views from w group by 1) x),
    'pages', (select coalesce(jsonb_agg(p), '[]') from (
        select path, count(*) as views, count(distinct visitor) as visitors from w group by path order by 2 desc limit 15) p),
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
revoke execute on function public.traffic_stats(int) from public, anon;
grant execute on function public.traffic_stats(int) to authenticated;
