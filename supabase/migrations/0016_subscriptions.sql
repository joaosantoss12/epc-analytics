-- Stakely — subscrições mensais no Stripe (PRO / MASTER / ELITE). Idempotente.

-- `pro_plan`: o plano pago (o webhook do Stripe escreve-o). PRO ativo sem plano = acesso dado à mão → conta como ELITE.
-- `pro_cancel_at`: a subscrição foi cancelada e acaba nesta data (já não renova).
alter table public.profiles add column if not exists pro_plan text check (pro_plan in ('pro', 'master', 'elite'));
alter table public.profiles add column if not exists pro_cancel_at timestamptz;

-- O utilizador edita o próprio perfil, mas não pode dar-se PRO, admin nem mexer em ligações externas.
create or replace function public.protect_profile_fields()
returns trigger language plpgsql as $$
begin
  if current_user in ('authenticated', 'anon') then
    new.pro_until := old.pro_until;
    new.pro_plan := old.pro_plan;
    new.pro_cancel_at := old.pro_cancel_at;
    new.stripe_customer_id := old.stripe_customer_id;
    new.telegram_chat_id := old.telegram_chat_id;
    new.telegram_link_code := old.telegram_link_code;
    new.is_admin := old.is_admin;
  end if;
  return new;
end $$;

-- Nível do plano: 0 grátis, 1 PRO, 2 MASTER, 3 ELITE (admins = 3).
create or replace function public.plan_rank(p_uid uuid)
returns int language sql stable security definer set search_path = public as $$
  select case
    when p.is_admin then 3
    when p.pro_until is null or p.pro_until <= now() then 0
    when p.pro_plan = 'pro' then 1
    when p.pro_plan = 'master' then 2
    else 3
  end
  from profiles p where p.id = p_uid;
$$;
revoke execute on function public.plan_rank(uuid) from public, anon, authenticated;

-- Clonar bots da Comunidade: só MASTER ou ELITE.
create or replace function public.clone_bot(p_id uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_src alert_rules;
  v_id uuid;
begin
  if auth.uid() is null then raise exception 'Sessão inválida.'; end if;
  if coalesce(plan_rank(auth.uid()), 0) < 2 then raise exception 'Clonar bots é do plano MASTER ou ELITE.'; end if;
  select r.* into v_src from alert_rules r join profiles p on p.id = r.user_id
   where r.id = p_id and r.shared and r.cloned_from is null and p.is_public;
  if not found then raise exception 'Este bot já não está disponível.'; end if;
  if v_src.user_id = auth.uid() then raise exception 'Este bot já é teu.'; end if;
  select id into v_id from alert_rules where user_id = auth.uid() and cloned_from = p_id limit 1;
  if v_id is not null then return v_id; end if;
  if (select count(*) from alert_rules where user_id = auth.uid()) >= 30 then raise exception 'Já tens 30 bots: apaga algum primeiro.'; end if;
  insert into alert_rules (user_id, name, active, leagues, conditions, telegram, market, config, push, shared, cloned_from)
  values (auth.uid(), v_src.name, true, v_src.leagues, v_src.conditions, false, v_src.market, v_src.config, true, false, p_id)
  returning id into v_id;
  return v_id;
end $$;
revoke execute on function public.clone_bot(uuid) from public, anon;
grant execute on function public.clone_bot(uuid) to authenticated;
