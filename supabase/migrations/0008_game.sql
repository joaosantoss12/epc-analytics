-- Stakely — Craques, o jogo de cartas: packs, plantel, jogos contra a IA e contra outros clubes do site.
-- Tudo passa pela Edge Function `game` (service role), que decide packs, prémios e resultados; por isso
-- nenhuma tabela tem políticas e as funções só correm com a service role. As fichas são só do jogo:
-- não se compram nem valem dinheiro.

-- ───────────── Jogadores: o "pool" de onde saem as cartas ─────────────
-- Montado pela função a partir das estatísticas reais da época (API-Football), uma liga de cada vez,
-- e refeito todas as semanas: as cartas são "vivas", o OVR sobe e desce com a forma do jogador.
create table public.game_players (
  id int primary key,               -- id do jogador na API-Football
  name text not null,
  photo text,
  nat text not null default '',     -- nacionalidade em português (conta para o entrosamento)
  nat_code text,                    -- código da bandeira (flagcdn)
  age int,
  club_id int not null,
  club text not null,
  club_logo text,
  league int not null,
  pos text not null check (pos in ('GR', 'DEF', 'MED', 'AV')),
  ovr int not null,
  attrs int[] not null,
  rarity smallint not null,         -- 0 Comum, 1 Rara, 2 Épica, 3 Lendária
  stats jsonb,                      -- época, jogos, minutos, golos, assistências, nota média
  updated_at timestamptz not null default now()
);
create index game_players_draw on public.game_players (rarity, league);
create index game_players_club on public.game_players (club_id);

-- ───────────── Clubes dos utilizadores ─────────────
create table public.game_profiles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  club text not null,
  crest jsonb not null default '{}',
  coins int not null default 0 check (coins >= 0),
  -- Elo e divisão só mexem nos jogos online.
  elo int not null default 1000,
  best_elo int not null default 1000,
  -- Registo de todos os jogos feitos (IA e online); `pvp` conta só os online.
  w int not null default 0,
  d int not null default 0,
  l int not null default 0,
  gf int not null default 0,
  ga int not null default 0,
  pvp int not null default 0,
  -- Jogos em que o clube foi desafiado (o onze guardado defende sozinho).
  dw int not null default 0,
  dd int not null default 0,
  dl int not null default 0,
  -- Prémio diário: série de 1 a 7 e o último dia recebido (hora de Lisboa).
  streak int not null default 0,
  last_daily date,
  -- Jogos feitos hoje: os primeiros dão prémio inteiro, e há um teto diário.
  day date,
  day_matches int not null default 0,
  -- Clubes da IA já vencidos (a primeira vitória contra cada um dá bónus).
  beaten int[] not null default '{}',
  -- Onze guardado: { formation, style, slots: [id da carta | null] × 11 }.
  squad jsonb not null default '{}',
  -- Força do onze guardado (0 se estiver incompleto: assim não aparece como adversário).
  squad_ovr int not null default 0,
  created_at timestamptz not null default now()
);
create unique index game_profiles_club on public.game_profiles (lower(club));
create index game_profiles_elo on public.game_profiles (elo desc);

-- Uma carta é uma cópia de um jogador na coleção de alguém (pode haver repetidas).
create table public.game_cards (
  id bigserial primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  player_id int not null references public.game_players (id),
  created_at timestamptz not null default now()
);
create index game_cards_user on public.game_cards (user_id, id);

-- Packs ganhos e ainda por abrir (o de boas-vindas, o do 7.º dia seguido).
create table public.game_packs (
  id bigserial primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  kind text not null,
  created_at timestamptz not null default now()
);
create index game_packs_user on public.game_packs (user_id);

-- Jogos feitos. `home` é sempre quem jogou; `away` é o clube desafiado (online) ou null (IA).
-- `data` guarda os dois onzes como estavam e o relato completo, para se poder rever o jogo.
create table public.game_matches (
  id bigserial primary key,
  kind text not null check (kind in ('ai', 'pvp')),
  home uuid not null references auth.users (id) on delete cascade,
  away uuid references auth.users (id) on delete set null,
  away_club int,
  hg int not null,
  ag int not null,
  seed bigint not null,
  data jsonb not null,
  home_elo int not null default 0,
  away_elo int not null default 0,
  reward int not null default 0,
  away_reward int not null default 0,
  -- Falso enquanto o clube desafiado não viu o resultado.
  seen boolean not null default true,
  created_at timestamptz not null default now()
);
create index game_matches_home on public.game_matches (home, created_at desc);
create index game_matches_away on public.game_matches (away, created_at desc) where away is not null;

alter table public.game_players enable row level security;
alter table public.game_profiles enable row level security;
alter table public.game_cards enable row level security;
alter table public.game_packs enable row level security;
alter table public.game_matches enable row level security;

-- ───────────── Operações atómicas (só a função `game` as chama) ─────────────

-- Mexe nas fichas sem nunca as deixar negativas; devolve o saldo novo, ou null se não chegam.
create or replace function public.game_coins(p_user uuid, p_delta int)
returns int language sql security definer set search_path = public as $$
  update game_profiles set coins = coins + p_delta
  where user_id = p_user and coins + p_delta >= 0
  returning coins;
$$;

-- Conta mais um jogo no dia (hora de Lisboa); devolve quantos já leva hoje, ou null no teto.
create or replace function public.game_tick(p_user uuid, p_cap int)
returns int language sql security definer set search_path = public as $$
  update game_profiles set
    day_matches = case when day = (now() at time zone 'Europe/Lisbon')::date then day_matches + 1 else 1 end,
    day = (now() at time zone 'Europe/Lisbon')::date
  where user_id = p_user
    and (day is distinct from (now() at time zone 'Europe/Lisbon')::date or day_matches < p_cap)
  returning day_matches;
$$;

-- Prémio diário: série de 7 dias (falhar um dia recomeça do 1). Ao 7.º dia vem também um pack Estádio.
-- Os valores repetem `DAILY` do gamecore.ts.
create or replace function public.game_daily(p_user uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_today date := (now() at time zone 'Europe/Lisbon')::date;
  v_last date;
  v_streak int;
  v_reward int;
  v_coins int;
begin
  select last_daily, streak into v_last, v_streak from game_profiles where user_id = p_user for update;
  if not found or v_last = v_today then
    return null;
  end if;
  v_streak := case when v_last = v_today - 1 then v_streak % 7 + 1 else 1 end;
  v_reward := (array[200, 250, 300, 400, 500, 650, 800])[v_streak];
  update game_profiles set coins = coins + v_reward, streak = v_streak, last_daily = v_today
    where user_id = p_user
    returning coins into v_coins;
  if v_streak = 7 then
    insert into game_packs (user_id, kind) values (p_user, 'estadio');
  end if;
  return jsonb_build_object('coins', v_coins, 'streak', v_streak, 'reward', v_reward, 'pack', v_streak = 7);
end $$;

-- Regista um jogo de quem jogou: fichas, Elo, registo e clube da IA vencido, tudo de uma vez.
create or replace function public.game_record(
  p_user uuid, p_res text, p_gf int, p_ga int, p_elo int, p_coins int, p_pvp boolean, p_beat int default null
)
returns setof game_profiles language sql security definer set search_path = public as $$
  update game_profiles g set
    coins = g.coins + p_coins,
    elo = greatest(100, g.elo + p_elo),
    best_elo = greatest(g.best_elo, g.elo + p_elo),
    w = g.w + (p_res = 'W')::int,
    d = g.d + (p_res = 'D')::int,
    l = g.l + (p_res = 'L')::int,
    gf = g.gf + p_gf,
    ga = g.ga + p_ga,
    pvp = g.pvp + p_pvp::int,
    beaten = case when p_beat is null or p_beat = any (g.beaten) then g.beaten else g.beaten || p_beat end
  where g.user_id = p_user
  returning g.*;
$$;

-- O lado de quem foi desafiado: Elo (metade do peso), registo de defesas e um pequeno prémio.
create or replace function public.game_defend(p_user uuid, p_res text, p_elo int, p_coins int)
returns void language sql security definer set search_path = public as $$
  update game_profiles set
    coins = coins + p_coins,
    elo = greatest(100, elo + p_elo),
    best_elo = greatest(best_elo, elo + p_elo),
    dw = dw + (p_res = 'W')::int,
    dd = dd + (p_res = 'D')::int,
    dl = dl + (p_res = 'L')::int
  where user_id = p_user;
$$;

-- Sorteia um jogador por carta, com a raridade pedida (ou a mais alta que houver abaixo dela),
-- opcionalmente de uma liga e de uma posição por carta. Prefere jogadores atualizados há pouco.
create or replace function public.game_draw(p_rarities int[], p_league int default null, p_pos text[] default null)
returns setof game_players language sql security definer set search_path = public as $$
  select g.* from unnest(p_rarities) with ordinality as r (rar, i)
  cross join lateral (
    select * from game_players gp
    where gp.rarity <= r.rar
      and (p_league is null or gp.league = p_league)
      and (p_pos is null or gp.pos = p_pos[r.i::int])
    order by (gp.updated_at > now() - interval '45 days') desc, gp.rarity desc, random()
    limit 1
  ) g
  order by r.i;
$$;

revoke execute on function public.game_coins(uuid, int) from public, anon, authenticated;
revoke execute on function public.game_tick(uuid, int) from public, anon, authenticated;
revoke execute on function public.game_daily(uuid) from public, anon, authenticated;
revoke execute on function public.game_record(uuid, text, int, int, int, int, boolean, int) from public, anon, authenticated;
revoke execute on function public.game_defend(uuid, text, int, int) from public, anon, authenticated;
revoke execute on function public.game_draw(int[], int, text[]) from public, anon, authenticated;
