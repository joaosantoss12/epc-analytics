-- Chat: só escreve quem tem um plano ativo (PRO/MASTER/ELITE) ou é admin. Ler continua aberto a todos.
drop policy if exists chat_insert on public.chat_messages;
create policy chat_insert on public.chat_messages for insert to authenticated
  with check (
    user_id = auth.uid()
    and exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.nickname is not null
        and (coalesce(p.is_admin, false) or p.pro_until > now())
    )
  );
