-- Chat para muita gente: as últimas mensagens de uma sala, iguais para todos (sem "mine" nas reações), servidas pela
-- cache da Vercel (/api/chat). Milhares de pessoas com o chat aberto dão ~1 pedido por segundo à base de dados, sem
-- ligações Realtime (a Supabase cortava às ~350). O "mine" de cada um fica no cliente.
create or replace function public.chat_recent(p_room text)
returns table (id bigint, user_id uuid, body text, tip jsonb, created_at timestamptz, nickname text, favorite_team text, favorite_league text, is_admin boolean, reactions jsonb, favorite_logo text)
language sql stable security definer set search_path = public as $$
  select x.id, x.user_id, x.body, x.tip, x.created_at, x.nickname,
         coalesce(x.favorite_team, f.name), case when x.favorite_team is null and f.name is not null then null else x.favorite_league end,
         x.is_admin, chat_reactions_of(x.id), case when x.favorite_team is null then f.logo end
  from (
    select m.id, m.user_id, m.body, m.tip, m.created_at, p.nickname, p.favorite_team, p.favorite_league, coalesce(p.is_admin, false) as is_admin
    from chat_messages m
    join profiles p on p.id = m.user_id
    where p_room in ('chat', 'tips') and m.room = p_room
    order by m.id desc
    limit 40
  ) x
  left join lateral (
    select fv.name, fv.logo from favorites fv where fv.user_id = x.user_id and fv.kind = 'team' order by fv.created_at limit 1
  ) f on true
  order by x.id;
$$;
revoke all on function public.chat_recent(text) from public;
grant execute on function public.chat_recent(text) to anon, authenticated;
