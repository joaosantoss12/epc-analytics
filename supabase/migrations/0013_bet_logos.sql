-- Logos das equipas da aposta (URL da API-Football ou /logos/teams local), guardados ao registar.
-- Sem isto só as equipas do catálogo local tinham logo na Banca.
alter table public.bets
  add column if not exists home_logo text check (home_logo is null or length(home_logo) <= 300),
  add column if not exists away_logo text check (away_logo is null or length(away_logo) <= 300);
