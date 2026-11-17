-- Mercados predefinidos que o utilizador tirou das sugestões (Definições → Mercados).
-- Os mercados escritos por ele ficam em user_lists (kind 'market'); estes são só os da lista fixa da app.
alter table public.profiles
  add column if not exists hidden_markets text[] not null default '{}'
    check (cardinality(hidden_markets) <= 200);
