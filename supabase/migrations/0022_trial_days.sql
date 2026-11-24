-- Dias grátis para contas novas: definido no admin; cada conta criada a seguir fica com o ELITE durante esses dias.

create table if not exists public.app_settings (
  key text primary key check (length(key) between 1 and 60),
  value jsonb not null,
  updated_at timestamptz not null default now()
);
alter table public.app_settings enable row level security;
drop policy if exists "admins manage settings" on public.app_settings;
create policy "admins manage settings" on public.app_settings for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

insert into public.app_settings (key, value) values ('trial_days', '0') on conflict do nothing;

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_days int;
begin
  -- Um valor estragado nunca pode impedir a criação da conta.
  begin
    select least(greatest((value #>> '{}')::int, 0), 365) into v_days from app_settings where key = 'trial_days';
  exception when others then
    v_days := 0;
  end;
  if coalesce(v_days, 0) > 0 then
    insert into public.profiles (id, pro_plan, pro_until) values (new.id, 'elite', now() + make_interval(days => v_days))
    on conflict do nothing;
  else
    insert into public.profiles (id) values (new.id) on conflict do nothing;
  end if;
  insert into public.bankrolls (user_id, name, initial_amount) values (new.id, 'Principal', 0);
  return new;
end $$;
