-- Stakely — histórico das tips do modelo na conta (antes ficava só em cada dispositivo).
-- Uma linha por utilizador e jogo (chave primária): as tips vão em `log.tips`, com a chave "origem:mercado",
-- por isso a mesma tip nunca fica repetida, venha de que dispositivo vier.

create table public.tip_logs (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  fixture bigint not null,
  log jsonb not null,
  -- Última vez que o jogo teve tips novas (sai ao fim de 180 dias).
  logged_at timestamptz not null default now(),
  -- Hora do servidor de cada escrita: os outros dispositivos só descem o que mudou desde a última vez.
  updated_at timestamptz not null default now(),
  primary key (user_id, fixture)
);
create index tip_logs_user_updated on public.tip_logs (user_id, updated_at);

create or replace function public.tip_logs_touch()
returns trigger language plpgsql set search_path = public as $$
begin
  new.updated_at := now();
  return new;
end $$;
create trigger tip_logs_touch before insert or update on public.tip_logs
  for each row execute function public.tip_logs_touch();

alter table public.tip_logs enable row level security;
create policy "own tip logs" on public.tip_logs for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
