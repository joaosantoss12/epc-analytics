-- Carreira de treinador: uma carreira ativa por utilizador, com o estado todo (plantel, contratos, orçamento,
-- temporada em curso, notícias) num jsonb. Só a função `game` lê e escreve (service role).

alter table public.game_matches drop constraint game_matches_kind_check;
alter table public.game_matches add constraint game_matches_kind_check check (kind in ('ai', 'pvp', 'season', 'career'));

create table public.game_careers (
  id bigserial primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  club int not null,
  num int not null default 1,
  status text not null default 'active' check (status in ('active', 'fired', 'quit')),
  -- Versão para os jogos e as transferências não se pisarem (dois cliques seguidos, dois separadores).
  v int not null default 0,
  data jsonb not null,
  created_at timestamptz not null default now(),
  finished_at timestamptz
);

create unique index game_careers_active on public.game_careers (user_id) where status = 'active';
create index game_careers_user on public.game_careers (user_id, id desc);

alter table public.game_careers enable row level security;
