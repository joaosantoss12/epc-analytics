-- Chat: sem equipa favorita no perfil, mostra a primeira equipa marcada com a estrela (favorites), com o logo dela.
drop function if exists public.chat_feed(text, bigint, bigint, int);
create function public.chat_feed(p_room text, p_before bigint default null, p_after bigint default null, p_limit int default 50)
returns table (id bigint, user_id uuid, body text, tip jsonb, created_at timestamptz, nickname text, favorite_team text, favorite_league text, is_admin boolean, reactions jsonb, favorite_logo text)
language sql stable security definer set search_path = public as $$
  select x.id, x.user_id, x.body, x.tip, x.created_at, x.nickname,
         coalesce(x.favorite_team, f.name), case when x.favorite_team is null and f.name is not null then null else x.favorite_league end,
         x.is_admin, chat_reactions_of(x.id), case when x.favorite_team is null then f.logo end
  from (
    select m.id, m.user_id, m.body, m.tip, m.created_at, p.nickname, p.favorite_team, p.favorite_league, coalesce(p.is_admin, false) as is_admin
    from chat_messages m
    join profiles p on p.id = m.user_id
    where auth.uid() is not null
      and m.room = p_room
      and (p_before is null or m.id < p_before)
      and (p_after is null or m.id > p_after)
    order by m.id desc
    limit least(greatest(coalesce(p_limit, 50), 1), 100)
  ) x
  left join lateral (
    select fv.name, fv.logo from favorites fv where fv.user_id = x.user_id and fv.kind = 'team' order by fv.created_at limit 1
  ) f on true
  order by x.id;
$$;
revoke all on function public.chat_feed(text, bigint, bigint, int) from public, anon;
grant execute on function public.chat_feed(text, bigint, bigint, int) to authenticated;
