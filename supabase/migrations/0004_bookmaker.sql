-- Casa de apostas de onde vêm as odds (ID da API-Football). 32 = Betano.
alter table public.profiles add column if not exists odds_bookmaker int not null default 32;
