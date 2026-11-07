-- Craques: modo temporada. Uma temporada por jogador ativa de cada vez, com o estado todo (calendário, sorteios,
-- resultados) num jsonb. Só a função `game` lê e escreve (service role), como nas outras tabelas do jogo.

alter table public.game_matches drop constraint game_matches_kind_check;
alter table public.game_matches add constraint game_matches_kind_check check (kind in ('ai', 'pvp', 'season'));

create table public.game_seasons (
  id bigserial primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  num int not null,
  league int not null,
  status text not null default 'active' check (status in ('active', 'done', 'quit')),
  -- Versão para os jogos não se pisarem (dois cliques seguidos, dois separadores).
  v int not null default 0,
  data jsonb not null,
  created_at timestamptz not null default now(),
  finished_at timestamptz
);

create unique index game_seasons_active on public.game_seasons (user_id) where status = 'active';
create index game_seasons_user on public.game_seasons (user_id, id desc);

alter table public.game_seasons enable row level security;
