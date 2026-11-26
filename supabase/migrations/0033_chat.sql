-- Chat da app: separador "Conversa" (texto) e "Tips" (apostas partilhadas, em jsonb).
-- Tempo real sem carga na base de dados: quem envia avisa num canal Broadcast e os outros pedem só as mensagens novas.

create table if not exists public.chat_messages (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  room text not null check (room in ('chat', 'tips')),
  body text check (char_length(body) between 1 and 500),
  tip jsonb check (tip is null or octet_length(tip::text) <= 20000),
  created_at timestamptz not null default now(),
  check ((room = 'chat' and body is not null and tip is null) or (room = 'tips' and tip is not null))
);
create index if not exists chat_messages_room_id on public.chat_messages (room, id desc);
create index if not exists chat_messages_user_at on public.chat_messages (user_id, created_at desc);

alter table public.chat_messages enable row level security;

drop policy if exists chat_insert on public.chat_messages;
create policy chat_insert on public.chat_messages for insert to authenticated
  with check (user_id = auth.uid() and exists (select 1 from public.profiles p where p.id = auth.uid() and p.nickname is not null));

drop policy if exists chat_delete on public.chat_messages;
create policy chat_delete on public.chat_messages for delete to authenticated
  using (user_id = auth.uid() or exists (select 1 from public.profiles p where p.id = auth.uid() and p.is_admin));
-- Sem política de select: a leitura é só pela função chat_feed (junta o nickname e a equipa favorita).

-- Contra spam: 1 mensagem a cada 2 segundos e no máximo 20 por minuto.
create or replace function public.chat_rate_limit() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from chat_messages where user_id = new.user_id and created_at > now() - interval '2 seconds') then
    raise exception 'Estás a escrever muito depressa. Espera um pouco.';
  end if;
  if (select count(*) from chat_messages where user_id = new.user_id and created_at > now() - interval '1 minute') >= 20 then
    raise exception 'Muitas mensagens seguidas. Espera um minuto.';
  end if;
  return new;
end $$;
drop trigger if exists chat_rate_limit on public.chat_messages;
create trigger chat_rate_limit before insert on public.chat_messages for each row execute function public.chat_rate_limit();

-- Feed: as últimas p_limit mensagens (ou as anteriores a p_before, ou só as novas depois de p_after), da mais antiga para a mais recente.
create or replace function public.chat_feed(p_room text, p_before bigint default null, p_after bigint default null, p_limit int default 50)
returns table (id bigint, user_id uuid, body text, tip jsonb, created_at timestamptz, nickname text, favorite_team text, favorite_league text, is_admin boolean)
language sql stable security definer set search_path = public as $$
  select * from (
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
