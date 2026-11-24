-- Apoio sem agentes com nome: quem responde é sempre "Apoio EPC" e a saudação é genérica.
-- (O valor 'agent' em support_messages.author continua a querer dizer "resposta da equipa".)

update public.support_messages
set body = 'Envia o teu problema neste chat e em breve vais receber ajuda!'
where author = 'system' and body like 'Olá, sou o % e estou aqui para te ajudar.';

drop function if exists public.support_open(text, text, uuid);
drop function if exists public.support_open(text, text);
drop function if exists public.support_admin_list();

alter table public.support_tickets drop column if exists agent_id, drop column if exists agent_name;
drop table if exists public.support_agents;

create or replace function public.support_open(p_subject text, p_body text)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  tid uuid;
begin
  if auth.uid() is null then raise exception 'Sessão inválida.'; end if;
  if (select count(*) from support_tickets where user_id = auth.uid() and created_at > now() - interval '1 hour') >= 5 then
    raise exception 'Muitos pedidos seguidos. Tenta daqui a pouco.';
  end if;
  insert into support_tickets (user_id, subject) values (auth.uid(), left(trim(p_subject), 120)) returning id into tid;
  insert into support_messages (ticket_id, author, body) values (tid, 'system', 'Envia o teu problema neste chat e em breve vais receber ajuda!');
  insert into support_messages (ticket_id, author, sender, body) values (tid, 'user', auth.uid(), left(trim(p_body), 4000));
  return tid;
end $$;

create or replace function public.support_admin_list()
returns table (id uuid, user_id uuid, subject text, status text, created_at timestamptz, updated_at timestamptz, nickname text, email text, messages bigint)
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Só para administradores.'; end if;
  return query
    select t.id, t.user_id, t.subject, t.status, t.created_at, t.updated_at, p.nickname, u.email::text,
      (select count(*) from support_messages m where m.ticket_id = t.id)
    from support_tickets t
    left join profiles p on p.id = t.user_id
    left join auth.users u on u.id = t.user_id
    order by t.updated_at desc
    limit 300;
end $$;

revoke execute on function public.support_open(text, text) from public, anon;
revoke execute on function public.support_admin_list() from public, anon;
grant execute on function public.support_open(text, text) to authenticated;
grant execute on function public.support_admin_list() to authenticated;
