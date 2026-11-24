-- Jogos de uma múltipla (uma entrada por perna: competição, equipas, logos, mercado, momento, odd).
alter table public.bets add column if not exists legs jsonb;
