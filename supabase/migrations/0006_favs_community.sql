-- Stakely — jogos, mercados e desportos favoritos + apostas de bancas públicas na Comunidade.

-- 1) Favoritos: além de ligas e equipas, jogos (ID da API) e mercados/desportos (hash do nome).
alter table public.favorites drop constraint if exists favorites_kind_check;
alter table public.favorites add constraint favorites_kind_check
  check (kind in ('league', 'team', 'fixture', 'market', 'sport'));

-- 2) Apostas de uma banca pública (sem euros: só odd, resultado, ROI e stake em % da banca).
create or replace function public.community_bets(p_nickname text)
returns table (
  id uuid, event_date date, sport text, competition text, home text, away text,
  market text, selection text, player text, odd numeric, bet_type text, moment text,
  status text, roi numeric, stake_pct numeric
)
language sql stable security definer set search_path = public as $$
  with p as (
    select id from profiles where is_public and nickname = p_nickname limit 1
  ), cap as (
    select sum(k.initial_amount) as initial from bankrolls k where k.user_id = (select id from p)
  )
  select x.id, x.event_date, x.sport, x.competition, x.home, x.away,
         x.market, x.selection, x.player, x.odd, x.bet_type, x.moment, x.status,
         case when x.status in ('pending', 'void') then null else round(x.profit / x.stake * 100, 1) end,
         round(x.stake / nullif((select initial from cap), 0) * 100, 2)
  from bets x
  where x.user_id = (select id from p)
  order by (x.status = 'pending') desc, x.event_date desc, x.created_at desc
  limit 300;
$$;
revoke execute on function public.community_bets(text) from public, anon;
grant execute on function public.community_bets(text) to authenticated;
