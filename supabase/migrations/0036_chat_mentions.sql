-- Menções no chat: sugestões de nicknames ao escrever "@". Só nicknames (já são públicos no chat), no máximo 6.
create or replace function public.chat_nicknames(p_q text)
returns table (nickname text)
language sql stable security definer set search_path = public as $$
  select p.nickname
  from profiles p
  where auth.uid() is not null
    and p.nickname is not null
    and char_length(coalesce(p_q, '')) between 1 and 30
    and p.nickname ilike replace(replace(replace(p_q, '\', '\\'), '%', '\%'), '_', '\_') || '%'
  order by char_length(p.nickname), p.nickname
  limit 6;
$$;
revoke all on function public.chat_nicknames(text) from public, anon;
grant execute on function public.chat_nicknames(text) to authenticated;
