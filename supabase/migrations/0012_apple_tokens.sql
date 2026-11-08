-- "Iniciar sessão com a Apple": refresh_token guardado pela função account (action apple-link)
-- para revogar o acesso na Apple quando a conta é apagada (exigido pela App Store).
create table if not exists public.apple_tokens (
  user_id uuid primary key references auth.users on delete cascade,
  refresh_token text not null,
  created_at timestamptz not null default now()
);
alter table public.apple_tokens enable row level security; -- sem políticas: só o service role (função account)
