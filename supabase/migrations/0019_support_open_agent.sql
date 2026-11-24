-- Novo pedido em estilo chat: a app já mostra a saudação do agente antes de o pedido existir,
-- por isso passa o agente escolhido (se ainda estiver ativo é esse que fica; senão escolhe outro ao acaso).
drop function if exists public.support_open(text, text);

create or replace function public.support_open(p_subject text, p_body text, p_agent uuid default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  a record;
  tid uuid;
begin
  if auth.uid() is null then raise exception 'Sessão inválida.'; end if;
  if (select count(*) from support_tickets where user_id = auth.uid() and created_at > now() - interval '1 hour') >= 5 then
    raise exception 'Muitos pedidos seguidos. Tenta daqui a pouco.';
  end if;
  if p_agent is not null then
    select id, name into a from support_agents where id = p_agent and active;
  end if;
  if a.id is null then
    select id, name into a from support_agents where active order by random() limit 1;
  end if;
  insert into support_tickets (user_id, subject, agent_id, agent_name)
  values (auth.uid(), left(trim(p_subject), 120), a.id, coalesce(a.name, 'Equipa EPC'))
  returning id into tid;
  insert into support_messages (ticket_id, author, body)
  values (tid, 'system', format('Olá, sou o %s e estou aqui para te ajudar.', coalesce(a.name, 'Equipa EPC')));
  insert into support_messages (ticket_id, author, sender, body) values (tid, 'user', auth.uid(), left(trim(p_body), 4000));
  return tid;
end $$;

revoke execute on function public.support_open(text, text, uuid) from public, anon;
grant execute on function public.support_open(text, text, uuid) to authenticated;
