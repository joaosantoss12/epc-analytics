-- Admins já não têm o ELITE automático: o plano de um admin é o que estiver na conta (como qualquer pessoa).
-- As páginas internas continuam a depender só de is_admin().
create or replace function public.plan_rank(p_uid uuid)
returns int language sql stable security definer set search_path = public as $$
  select case
    when p.pro_until is null or p.pro_until <= now() then 0
    when p.pro_plan = 'pro' then 1
    when p.pro_plan = 'master' then 2
    else 3
  end
  from profiles p where p.id = p_uid;
$$;
revoke execute on function public.plan_rank(uuid) from public, anon, authenticated;
