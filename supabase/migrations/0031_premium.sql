-- Apostas Premium EPC: 1 aposta por dia (definida no painel de admin), desbloqueada com um pagamento único no Stripe.
-- O conteúdo só é lido por quem a comprou (ou admins); o resto (se há aposta hoje, liga, hora, odd, preço) vem da
-- função `premium`, com a service role.

create table if not exists public.premium_tips (
  id uuid primary key default gen_random_uuid(),
  day date not null unique,
  match text not null check (length(match) between 3 and 120),
  league text check (length(league) <= 80),
  kickoff timestamptz,
  pick text not null check (length(pick) between 2 and 160),
  odd numeric(6, 2) check (odd is null or odd between 1.01 and 1000),
  analysis text check (length(analysis) <= 4000),
  result text not null default 'pending' check (result in ('pending', 'won', 'lost', 'void')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.premium_purchases (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  tip_id uuid not null references public.premium_tips (id) on delete cascade,
  stripe_session_id text not null unique,
  amount_cents int not null,
  email text,
  emailed_at timestamptz,
  created_at timestamptz not null default now(),
  unique (user_id, tip_id)
);
create index if not exists premium_purchases_tip_idx on public.premium_purchases (tip_id);

alter table public.premium_tips enable row level security;
alter table public.premium_purchases enable row level security;

drop policy if exists "buyers read premium tips" on public.premium_tips;
create policy "buyers read premium tips" on public.premium_tips for select to authenticated
  using (public.is_admin() or exists (select 1 from public.premium_purchases p where p.tip_id = premium_tips.id and p.user_id = auth.uid()));

drop policy if exists "own premium purchases" on public.premium_purchases;
create policy "own premium purchases" on public.premium_purchases for select to authenticated
  using (user_id = auth.uid() or public.is_admin());

-- Escritas só pela service role (funções `admin`, `premium` e `stripe-webhook`).
revoke insert, update, delete on public.premium_tips, public.premium_purchases from anon, authenticated;

insert into public.app_settings (key, value) values ('premium_price', '15') on conflict do nothing;
