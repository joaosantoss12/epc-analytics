-- Admin mete tips no histórico (com data e resultado à escolha) e corrige o resultado de qualquer tip.
-- As que o admin mete marcam `history: true`: aparecem só no histórico, não na lista do chat.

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
    where auth.uid() is not null and m.room = p_room
      and (p_before is null or m.id < p_before) and (p_after is null or m.id > p_after)
      and not (m.room = 'tips' and (coalesce(m.tip->>'status', '') = 'red' or coalesce(m.tip->>'history', '') = 'true'))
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
      and not (m.room = 'tips' and (coalesce(m.tip->>'status', '') = 'red' or coalesce(m.tip->>'history', '') = 'true'))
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


create or replace function public.chat_tip_admin_add(p_tip jsonb, p_at timestamptz default null)
returns bigint language plpgsql security definer set search_path = public as $$
declare v_id bigint;
begin
  if not exists (select 1 from profiles where id = auth.uid() and coalesce(is_admin, false)) then
    raise exception 'Só para admins.';
  end if;
  if p_tip is null or jsonb_typeof(p_tip->'legs') <> 'array' or jsonb_array_length(p_tip->'legs') = 0 then
    raise exception 'A tip precisa de pelo menos um jogo.';
  end if;
  insert into chat_messages (user_id, room, tip, created_at)
  values (auth.uid(), 'tips', p_tip || '{"history": true}'::jsonb, least(coalesce(p_at, now()), now()))
  returning id into v_id;
  return v_id;
end $$;
revoke all on function public.chat_tip_admin_add(jsonb, timestamptz) from public, anon;
grant execute on function public.chat_tip_admin_add(jsonb, timestamptz) to authenticated;

-- Resultado à mão (green/red/void/pending); `manual` impede o cron de mexer outra vez.
create or replace function public.chat_tip_admin_status(p_id bigint, p_status text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v jsonb;
begin
  if not exists (select 1 from profiles where id = auth.uid() and coalesce(is_admin, false)) then
    raise exception 'Só para admins.';
  end if;
  if p_status not in ('green', 'red', 'void', 'pending') then raise exception 'Resultado inválido.'; end if;
  update chat_messages
     set tip = tip || jsonb_build_object('status', p_status, 'manual', p_status <> 'pending', 'settled_at', case when p_status = 'pending' then null else now() end)
   where id = p_id and room = 'tips' and tip is not null
  returning tip into v;
  if v is null then raise exception 'Tip não encontrada.'; end if;
  return v;
end $$;
revoke all on function public.chat_tip_admin_status(bigint, text) from public, anon;
grant execute on function public.chat_tip_admin_status(bigint, text) to authenticated;
