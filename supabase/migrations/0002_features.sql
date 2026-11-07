-- Fase 2–5: cache da API-Football, PRO/Stripe, Telegram, alertas, quadro tático, comunidade.

-- ───────────── API-Football: cache partilhada + contador diário ─────────────
-- Só a Edge Function (service role) mexe nestas tabelas: sem políticas = fechadas ao cliente.
create table public.api_cache (
  key text primary key,
  data jsonb not null,
  fetched_at timestamptz not null default now()
);
alter table public.api_cache enable row level security;

create table public.api_usage (
  day date primary key default (now() at time zone 'utc')::date,
  calls int not null default 0,
  remaining int
);
alter table public.api_usage enable row level security;

-- Reserva um pedido do orçamento diário; devolve false se já não houver margem.
create or replace function public.api_reserve(p_limit int)
returns boolean language plpgsql security definer set search_path = public as $$
declare v int;
begin
  insert into api_usage (day, calls) values ((now() at time zone 'utc')::date, 1)
  on conflict (day) do update set calls = api_usage.calls + 1
  returning calls into v;
  if v > p_limit then
    update api_usage set calls = calls - 1 where day = (now() at time zone 'utc')::date;
    return false;
  end if;
  return true;
end $$;
revoke execute on function public.api_reserve(int) from public, anon, authenticated;

-- ───────────── Perfil: PRO, Stripe, Telegram ─────────────
alter table public.profiles
  add column pro_until timestamptz,
  add column stripe_customer_id text,
  add column telegram_chat_id bigint,
  add column telegram_link_code text default substr(md5(gen_random_uuid()::text), 1, 12);

-- O utilizador edita o próprio perfil, mas não pode dar-se PRO nem mexer em ligações externas.
create or replace function public.protect_profile_fields()
returns trigger language plpgsql as $$
begin
  if current_user in ('authenticated', 'anon') then
    new.pro_until := old.pro_until;
    new.stripe_customer_id := old.stripe_customer_id;
    new.telegram_chat_id := old.telegram_chat_id;
    new.telegram_link_code := old.telegram_link_code;
  end if;
  return new;
end $$;
create trigger profiles_protect before update on public.profiles
  for each row execute function public.protect_profile_fields();

-- Desligar o Telegram é permitido ao próprio (ligar só pelo bot).
create or replace function public.telegram_unlink()
returns void language sql security definer set search_path = public as $$
  update profiles set telegram_chat_id = null, telegram_link_code = substr(md5(gen_random_uuid()::text), 1, 12) where id = auth.uid();
$$;

-- ───────────── Alertas ao vivo ─────────────
create table public.alert_rules (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  name text not null check (length(name) between 1 and 60),
  active boolean not null default true,
  leagues int[] not null default '{}',
  conditions jsonb not null default '[]',
  telegram boolean not null default true,
  created_at timestamptz not null default now()
);
create table public.alert_hits (
  id uuid primary key default gen_random_uuid(),
  rule_id uuid not null references public.alert_rules on delete cascade,
  user_id uuid not null references auth.users on delete cascade,
  fixture_id int not null,
  payload jsonb not null,
  created_at timestamptz not null default now(),
  unique (rule_id, fixture_id)
);
alter table public.alert_rules enable row level security;
alter table public.alert_hits enable row level security;
create policy "own rules" on public.alert_rules for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "own hits read" on public.alert_hits for select using (auth.uid() = user_id);
create policy "own hits delete" on public.alert_hits for delete using (auth.uid() = user_id);
create index alert_hits_user on public.alert_hits (user_id, created_at desc);

-- ───────────── Filtros guardados (Planeamento Live, Value Bets…) ─────────────
create table public.saved_filters (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  kind text not null,
  name text not null,
  data jsonb not null,
  created_at timestamptz not null default now()
);
alter table public.saved_filters enable row level security;
create policy "own filters" on public.saved_filters for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- ───────────── Quadro tático ─────────────
create table public.tactic_boards (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  title text not null default 'Sem título',
  data jsonb not null default '{}',
  updated_at timestamptz not null default now()
);
alter table public.tactic_boards enable row level security;
create policy "own boards" on public.tactic_boards for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- ───────────── Comunidade / Desafios ─────────────
-- Só percentagens: os valores em euros nunca saem daqui.
create or replace function public.community_leaderboard(p_from date default null, p_to date default null, p_min_bets int default 10)
returns table (nickname text, favorite_team text, favorite_league text, bets int, wins int, losses int, roi numeric, growth numeric, hit_rate numeric)
language sql stable security definer set search_path = public as $$
  with b as (
    select x.user_id,
           count(*)::int as bets,
           count(*) filter (where x.status in ('green', 'half_green') or (x.status = 'cashout' and x.profit > 0))::int as wins,
           count(*) filter (where x.status in ('red', 'half_red') or (x.status = 'cashout' and x.profit < 0))::int as losses,
           sum(x.profit) as profit,
           sum(x.stake) as staked
    from bets x
    where x.status not in ('pending', 'void')
      and (p_from is null or x.event_date >= p_from)
      and (p_to is null or x.event_date <= p_to)
    group by x.user_id
  ), cap as (
    select k.user_id, sum(k.initial_amount) as initial from bankrolls k group by k.user_id
  )
  select p.nickname, p.favorite_team, p.favorite_league, b.bets, b.wins, b.losses,
         round(b.profit / nullif(b.staked, 0) * 100, 2) as roi,
         round(b.profit / nullif(cap.initial, 0) * 100, 2) as growth,
         round(b.wins::numeric / nullif(b.wins + b.losses, 0) * 100, 1) as hit_rate
  from b
  join profiles p on p.id = b.user_id
  left join cap on cap.user_id = b.user_id
  where p.is_public and p.nickname is not null and b.bets >= p_min_bets
  order by roi desc nulls last
  limit 100;
$$;
grant execute on function public.community_leaderboard(date, date, int) to authenticated;
