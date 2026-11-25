-- Análises com IA extra por dia, dadas à mão no painel de admin (somam ao limite do plano).
alter table public.profiles add column if not exists ai_bonus int not null default 0 check (ai_bonus between 0 and 1000);

-- O utilizador edita o próprio perfil, mas não pode dar-se PRO, admin, análises extra nem mexer em ligações externas.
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
    new.ai_bonus := old.ai_bonus;
  end if;
  return new;
end $$;
