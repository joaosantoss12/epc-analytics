-- Chat: apagar por função (sem política de select o DELETE pelo PostgREST não via a linha e não apagava nada)
-- e reações às mensagens (sobretudo às tips).

create or replace function public.chat_delete(p_id bigint) returns boolean
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  delete from chat_messages m
  where m.id = p_id
    and (m.user_id = auth.uid() or exists (select 1 from profiles p where p.id = auth.uid() and p.is_admin));
  get diagnostics n = row_count;
  return n > 0;
end $$;
revoke all on function public.chat_delete(bigint) from public, anon;
grant execute on function public.chat_delete(bigint) to authenticated;

create table if not exists public.chat_reactions (
  message_id bigint not null references public.chat_messages on delete cascade,
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  emoji text not null check (emoji in ('🔥', '💰', '👍', '👎', '😂')),
  created_at timestamptz not null default now(),
  primary key (message_id, user_id, emoji)
);
alter table public.chat_reactions enable row level security;
-- Sem políticas: tudo passa pelas funções abaixo.

-- Reações de uma mensagem: [{e, n, mine}] pela ordem em que apareceram.
create or replace function public.chat_reactions_of(p_id bigint) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('e', emoji, 'n', n, 'mine', mine) order by first), '[]'::jsonb)
  from (
    select emoji, count(*) as n, bool_or(user_id = auth.uid()) as mine, min(created_at) as first
    from chat_reactions where message_id = p_id group by emoji
  ) r;
$$;
revoke all on function public.chat_reactions_of(bigint) from public, anon, authenticated;

-- Liga/desliga a reação de quem chama e devolve as reações atualizadas da mensagem.
create or replace function public.chat_react(p_id bigint, p_emoji text) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Sem sessão.'; end if;
  if not exists (select 1 from chat_messages where id = p_id) then raise exception 'Mensagem apagada.'; end if;
  if exists (select 1 from chat_reactions where message_id = p_id and user_id = auth.uid() and emoji = p_emoji) then
    delete from chat_reactions where message_id = p_id and user_id = auth.uid() and emoji = p_emoji;
  else
    insert into chat_reactions (message_id, user_id, emoji) values (p_id, auth.uid(), p_emoji);
  end if;
  return chat_reactions_of(p_id);
end $$;
revoke all on function public.chat_react(bigint, text) from public, anon;
grant execute on function public.chat_react(bigint, text) to authenticated;

-- Reações de várias mensagens (para atualizar quando outra pessoa reage).
create or replace function public.chat_reacts(p_ids bigint[]) returns table (id bigint, reactions jsonb)
language sql stable security definer set search_path = public as $$
  select x.id, chat_reactions_of(x.id) from unnest(p_ids[1:100]) as x(id) where auth.uid() is not null;
$$;
revoke all on function public.chat_reacts(bigint[]) from public, anon;
grant execute on function public.chat_reacts(bigint[]) to authenticated;

-- O feed passa a trazer as reações.
drop function if exists public.chat_feed(text, bigint, bigint, int);
create function public.chat_feed(p_room text, p_before bigint default null, p_after bigint default null, p_limit int default 50)
returns table (id bigint, user_id uuid, body text, tip jsonb, created_at timestamptz, nickname text, favorite_team text, favorite_league text, is_admin boolean, reactions jsonb)
language sql stable security definer set search_path = public as $$
  select x.*, chat_reactions_of(x.id) from (
    select m.id, m.user_id, m.body, m.tip, m.created_at, p.nickname, p.favorite_team, p.favorite_league, coalesce(p.is_admin, false)
    from chat_messages m
    join profiles p on p.id = m.user_id
    where auth.uid() is not null
      and m.room = p_room
      and (p_before is null or m.id < p_before)
      and (p_after is null or m.id > p_after)
    order by m.id desc
    limit least(greatest(coalesce(p_limit, 50), 1), 100)
  ) x order by x.id;
$$;
revoke all on function public.chat_feed(text, bigint, bigint, int) from public, anon;
grant execute on function public.chat_feed(text, bigint, bigint, int) to authenticated;
