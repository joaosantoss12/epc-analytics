-- ───────────── Bots de alertas (marcador + minuto, mercado, push) ─────────────
-- Corre depois de 0002. Idempotente.

alter table public.alert_rules
  add column if not exists market text not null default 'none',
  add column if not exists config jsonb not null default '{}',
  add column if not exists push boolean not null default true;
alter table public.alert_rules alter column telegram set default false;

-- Cada disparo guarda o mercado e, quando o jogo acaba, o resultado (para a % de acerto do bot).
-- `n` = n.º do disparo no mesmo jogo (reenvio com cooldown).
alter table public.alert_hits
  add column if not exists n int not null default 1,
  add column if not exists market text,
  add column if not exists result text check (result in ('win', 'loss', 'void')),
  add column if not exists settled_at timestamptz;
alter table public.alert_hits drop constraint if exists alert_hits_rule_id_fixture_id_key;
do $$ begin
  alter table public.alert_hits add constraint alert_hits_rule_fixture_n unique (rule_id, fixture_id, n);
exception when duplicate_object or duplicate_table then null; end $$;
create index if not exists alert_hits_pending on public.alert_hits (fixture_id) where result is null and market is not null;

-- Subscrições de Web Push (uma por browser/telemóvel).
create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  user_agent text,
  created_at timestamptz not null default now()
);
alter table public.push_subscriptions enable row level security;
drop policy if exists "own push" on public.push_subscriptions;
create policy "own push" on public.push_subscriptions for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- Toast na app quando um bot dispara (Realtime respeita o RLS "own hits read").
do $$ begin
  alter publication supabase_realtime add table public.alert_hits;
exception when duplicate_object then null; end $$;
