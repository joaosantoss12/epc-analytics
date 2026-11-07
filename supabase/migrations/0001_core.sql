-- Stakely — núcleo: perfis, bancas, movimentos, apostas e listas do utilizador.
-- Tudo é privado por utilizador (RLS: auth.uid() = user_id).

create extension if not exists pgcrypto;

-- ── Perfis ─────────────────────────────────────────────────────────────
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  nickname text unique,
  favorite_team text,
  favorite_league text,
  is_public boolean not null default false,
  display_mode text not null default 'eur' check (display_mode in ('eur', 'units')),
  unit_value numeric(12, 2) not null default 10 check (unit_value > 0),
  onboarded boolean not null default false,
  created_at timestamptz not null default now()
);

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer set search_path = public
as $$
begin
  insert into public.profiles (id) values (new.id) on conflict do nothing;
  insert into public.bankrolls (user_id, name, initial_amount) values (new.id, 'Principal', 0);
  return new;
end;
$$;

-- ── Bancas ─────────────────────────────────────────────────────────────
create table public.bankrolls (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null,
  initial_amount numeric(12, 2) not null default 0,
  goal numeric(12, 2),
  created_at timestamptz not null default now()
);
create index on public.bankrolls (user_id);

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Depósitos e levantamentos (não contam como lucro).
create table public.bankroll_movements (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  bankroll_id uuid not null references public.bankrolls (id) on delete cascade,
  kind text not null check (kind in ('deposit', 'withdraw')),
  amount numeric(12, 2) not null check (amount > 0),
  happened_on date not null default current_date,
  note text,
  created_at timestamptz not null default now()
);
create index on public.bankroll_movements (bankroll_id);

-- ── Apostas ────────────────────────────────────────────────────────────
create table public.bets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  bankroll_id uuid not null references public.bankrolls (id) on delete cascade,
  event_date date not null default current_date,
  sport text not null default 'football',
  competition text,
  home text,
  away text,
  market text,
  selection text,
  player text,
  odd numeric(8, 3) not null check (odd >= 1),
  stake numeric(12, 2) not null check (stake > 0),
  bookmaker text,
  strategy text,
  bet_type text not null default 'single' check (bet_type in ('single', 'multiple', 'betbuilder', 'player')),
  moment text not null default 'pre' check (moment in ('pre', 'live')),
  status text not null default 'pending'
    check (status in ('pending', 'green', 'red', 'half_green', 'half_red', 'void', 'cashout')),
  cashout_amount numeric(12, 2),
  note text,
  profit numeric(12, 2) generated always as (
    case status
      when 'green' then round(stake * (odd - 1), 2)
      when 'half_green' then round(stake * (odd - 1) / 2, 2)
      when 'red' then -stake
      when 'half_red' then round(-stake / 2, 2)
      when 'cashout' then coalesce(cashout_amount, stake) - stake
      else 0
    end
  ) stored,
  created_at timestamptz not null default now()
);
create index on public.bets (user_id, event_date desc);
create index on public.bets (bankroll_id);

-- ── Listas do utilizador (casas, estratégias, competições, mercados) ─────
create table public.user_lists (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  kind text not null check (kind in ('bookmaker', 'strategy', 'competition', 'market')),
  name text not null,
  created_at timestamptz not null default now(),
  unique (user_id, kind, name)
);

-- ── RLS ────────────────────────────────────────────────────────────────
alter table public.profiles enable row level security;
alter table public.bankrolls enable row level security;
alter table public.bankroll_movements enable row level security;
alter table public.bets enable row level security;
alter table public.user_lists enable row level security;

create policy "own profile" on public.profiles
  for all using (auth.uid() = id) with check (auth.uid() = id);
-- Perfis públicos visíveis na Comunidade (sem valores em euros: só a vista abaixo os expõe).
create policy "public profiles readable" on public.profiles
  for select using (is_public);

create policy "own bankrolls" on public.bankrolls
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "own movements" on public.bankroll_movements
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "own bets" on public.bets
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "own lists" on public.user_lists
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
