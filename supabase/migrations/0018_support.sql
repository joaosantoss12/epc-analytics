-- Apoio: pedidos (tickets) com conversa. Cada pedido fica com um agente (nome configurável no painel de admin),
-- que se apresenta numa mensagem do sistema logo ao abrir.
-- Estados: 'waiting' = a aguardar resposta da equipa · 'open' = aberto (a equipa respondeu) · 'closed' = fechado.

create table if not exists public.support_agents (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 40),
  active boolean not null default true,
  created_at timestamptz not null default now()
);
insert into public.support_agents (name)
select n from (values ('Pedrito'), ('Goja')) v(n)
where not exists (select 1 from public.support_agents);

create table if not exists public.support_tickets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  subject text not null check (char_length(subject) between 1 and 120),
  status text not null default 'waiting' check (status in ('waiting', 'open', 'closed')),
  agent_id uuid references public.support_agents (id) on delete set null,
  -- Nome do agente guardado no pedido (mudar o nome no painel não muda os pedidos antigos).
  agent_name text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists support_tickets_user on public.support_tickets (user_id, updated_at desc);
create index if not exists support_tickets_status on public.support_tickets (status, updated_at desc);

create table if not exists public.support_messages (
  id bigint generated always as identity primary key,
  ticket_id uuid not null references public.support_tickets (id) on delete cascade,
  author text not null check (author in ('user', 'agent', 'system')),
  sender uuid references auth.users (id) on delete set null,
  body text not null check (char_length(body) between 1 and 4000),
  created_at timestamptz not null default now()
);
create index if not exists support_messages_ticket on public.support_messages (ticket_id, id);

alter table public.support_agents enable row level security;
alter table public.support_tickets enable row level security;
alter table public.support_messages enable row level security;

drop policy if exists "agents read" on public.support_agents;
create policy "agents read" on public.support_agents for select to authenticated using (true);
drop policy if exists "agents admin" on public.support_agents;
create policy "agents admin" on public.support_agents for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- Ler: o dono ou um admin. Escrever: só pelas funções abaixo.
drop policy if exists "tickets read" on public.support_tickets;
create policy "tickets read" on public.support_tickets for select to authenticated using (user_id = auth.uid() or public.is_admin());
drop policy if exists "messages read" on public.support_messages;
create policy "messages read" on public.support_messages for select to authenticated
  using (exists (select 1 from public.support_tickets t where t.id = ticket_id and (t.user_id = auth.uid() or public.is_admin())));

-- Abrir um pedido: escolhe um agente ativo ao calhas, que se apresenta, e junta a primeira mensagem.
create or replace function public.support_open(p_subject text, p_body text)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  a record;
  tid uuid;
begin
  if auth.uid() is null then raise exception 'Sessão inválida.'; end if;
  if (select count(*) from support_tickets where user_id = auth.uid() and created_at > now() - interval '1 hour') >= 5 then
    raise exception 'Muitos pedidos seguidos. Tenta daqui a pouco.';
  end if;
  select id, name into a from support_agents where active order by random() limit 1;
  insert into support_tickets (user_id, subject, agent_id, agent_name)
  values (auth.uid(), left(trim(p_subject), 120), a.id, coalesce(a.name, 'Equipa EPC'))
  returning id into tid;
  insert into support_messages (ticket_id, author, body)
  values (tid, 'system', format('Olá, sou o %s e estou aqui para te ajudar.', coalesce(a.name, 'Equipa EPC')));
  insert into support_messages (ticket_id, author, sender, body) values (tid, 'user', auth.uid(), left(trim(p_body), 4000));
  return tid;
end $$;

-- Responder: o dono escreve como utilizador (fica a aguardar resposta, e reabre se estava fechado);
-- um admin que não é o dono escreve como agente (fica aberto).
create or replace function public.support_reply(p_ticket uuid, p_body text)
returns void language plpgsql security definer set search_path = public as $$
declare
  t record;
  staff boolean;
begin
  select * into t from support_tickets where id = p_ticket;
  if t is null then raise exception 'Pedido não encontrado.'; end if;
  staff := t.user_id <> auth.uid() and public.is_admin();
  if t.user_id <> auth.uid() and not staff then raise exception 'Sem acesso.'; end if;
  insert into support_messages (ticket_id, author, sender, body)
  values (p_ticket, case when staff then 'agent' else 'user' end, auth.uid(), left(trim(p_body), 4000));
  update support_tickets set status = case when staff then 'open' else 'waiting' end, updated_at = now() where id = p_ticket;
end $$;

-- Mudar o estado: o dono só pode fechar; um admin pode pôr qualquer estado.
create or replace function public.support_set_status(p_ticket uuid, p_status text)
returns void language plpgsql security definer set search_path = public as $$
declare
  t record;
begin
  select * into t from support_tickets where id = p_ticket;
  if t is null then raise exception 'Pedido não encontrado.'; end if;
  if p_status not in ('waiting', 'open', 'closed') then raise exception 'Estado inválido.'; end if;
  if not public.is_admin() and (t.user_id <> auth.uid() or p_status <> 'closed') then raise exception 'Sem acesso.'; end if;
  update support_tickets set status = p_status, updated_at = now() where id = p_ticket;
end $$;

-- Admin: todos os pedidos com o nickname e o email de quem pediu.
create or replace function public.support_admin_list()
returns table (id uuid, user_id uuid, subject text, status text, agent_name text, created_at timestamptz, updated_at timestamptz, nickname text, email text, messages bigint)
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Só para administradores.'; end if;
  return query
    select t.id, t.user_id, t.subject, t.status, t.agent_name, t.created_at, t.updated_at, p.nickname, u.email::text,
      (select count(*) from support_messages m where m.ticket_id = t.id)
    from support_tickets t
    left join profiles p on p.id = t.user_id
    left join auth.users u on u.id = t.user_id
    order by t.updated_at desc
    limit 300;
end $$;

revoke execute on function public.support_open(text, text) from public, anon;
revoke execute on function public.support_reply(uuid, text) from public, anon;
revoke execute on function public.support_set_status(uuid, text) from public, anon;
revoke execute on function public.support_admin_list() from public, anon;
grant execute on function public.support_open(text, text) to authenticated;
grant execute on function public.support_reply(uuid, text) to authenticated;
grant execute on function public.support_set_status(uuid, text) to authenticated;
grant execute on function public.support_admin_list() to authenticated;
