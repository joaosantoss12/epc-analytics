-- Stakely — ligas e equipas favoritas (IDs da API-Football).

create table public.favorites (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kind text not null check (kind in ('league', 'team')),
  ref_id integer not null,
  name text not null,
  logo text,
  created_at timestamptz not null default now(),
  unique (user_id, kind, ref_id)
);

alter table public.favorites enable row level security;
create policy "own favorites" on public.favorites for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
