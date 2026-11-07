-- Dados de demonstração para o vídeo: 132 apostas (simples, múltiplas, bet builders, jogador) + depósito inicial.
-- Corre no SQL Editor do Supabase. Vai para a primeira banca da única conta registada.
-- Lucro previsto: +259.95 € em 2755 € apostados (ROI 9.4%).
-- Para apagar tudo depois: ver o bloco no fim do ficheiro.

do $$
declare
  v_user uuid;
  v_bank uuid;
begin
  select id into v_user from auth.users order by created_at limit 1;
  select id into v_bank from public.bankrolls where user_id = v_user order by created_at limit 1;
  if v_bank is null then raise exception 'Sem banca para a conta %', v_user; end if;

  -- IDs fixos (md5 de "stakely-demo-N") para se poder apagar só a demo.
  insert into public.bankroll_movements (id, user_id, bankroll_id, kind, amount, happened_on, note)
  values (md5('stakely-demo-mov-1')::uuid, v_user, v_bank, 'deposit', 1000, '2026-08-10', 'Depósito inicial')
  on conflict (id) do nothing;

  insert into public.bets (id, user_id, bankroll_id, event_date, competition, home, away, market, selection, player, odd, stake, bookmaker, strategy, bet_type, moment, status, cashout_amount)
  select md5('stakely-demo-' || n)::uuid, v_user, v_bank, v.event_date::date, v.competition, v.home, v.away, v.market, v.selection, v.player, v.odd, v.stake, v.bookmaker, v.strategy, v.bet_type, v.moment, v.status, v.cashout_amount
  from (values
    (1, '2026-08-14', 'Liga Portugal', 'Casa Pia', 'Arouca', 'Cantos', 'Mais de 9.5 cantos', null, 1.73, 10, 'Betano', 'Valor pré-jogo', 'single', 'pre', 'green', null),
    (2, '2026-08-14', 'Liga Portugal', 'SC Braga', 'Estoril', 'Over 2.5', 'Mais de 2.5 golos', null, 1.61, 40, 'Betano', 'Valor pré-jogo', 'single', 'pre', 'red', null),
    (3, '2026-08-15', 'Serie A (Itália)', 'Bologna', 'Napoli', 'Cantos', 'Mais de 9.5 cantos', null, 1.8, 30, 'Betano', 'Valor pré-jogo', 'single', 'pre', 'green', null),
    (4, '2026-08-15', 'Premier League', null, null, 'Ambas marcam', 'Tottenham + Brighton marcam', null, 2.5, 20, 'Betclic', 'Múltiplas fim de semana', 'multiple', 'pre', 'red', null),
    (5, '2026-08-15', 'Premier League', 'Arsenal', 'Manchester United', 'Ambas marcam', 'Sim', null, 1.77, 50, 'Betclic', 'Favoritos em casa', 'single', 'pre', 'red', null),
    (6, '2026-08-16', 'Premier League', null, null, 'Ambas marcam', 'Brighton + Arsenal marcam', null, 1.94, 20, 'Solverde', 'Múltiplas fim de semana', 'multiple', 'pre', 'green', null),
    (7, '2026-08-16', 'Bundesliga', 'RB Leipzig', 'Wolfsburg', 'Over 0.5 HT', 'Golo na 1.ª parte', null, 1.39, 10, 'Bet365', 'Favoritos em casa', 'single', 'pre', 'green', null),
    (8, '2026-08-16', 'Bundesliga', 'RB Leipzig', 'Wolfsburg', 'Resultado (1X2)', 'Vitória RB Leipzig', null, 1.99, 50, 'Betclic', 'Favoritos em casa', 'single', 'pre', 'green', null),
    (9, '2026-08-17', 'La Liga', 'Valencia', 'Villarreal', 'Over 2.5', 'Valencia vence + Over 2.5 + Ambas marcam', null, 4.25, 15, 'Betano', 'Valor pré-jogo', 'betbuilder', 'pre', 'red', null),
    (10, '2026-08-18', 'Bundesliga', 'Eintracht Frankfurt', 'Bayern München', 'Over 2.5', 'Mais de 2.5 golos', null, 1.61, 10, 'Betano', 'Over ao vivo', 'single', 'live', 'green', null),
    (11, '2026-08-18', 'Premier League', 'Manchester City', 'Liverpool', 'Over 1.5', 'Mais de 1.5 golos', null, 1.44, 15, 'Betano', 'Over ao vivo', 'single', 'live', 'green', null),
    (12, '2026-08-19', 'Liga Portugal', 'Gil Vicente', 'Famalicão', 'Handicap asiático', 'Gil Vicente -1', null, 1.8, 10, 'Betano', 'Favoritos em casa', 'single', 'pre', 'green', null),
    (13, '2026-08-21', 'Premier League', null, null, 'Ambas marcam', 'Manchester United + Brighton marcam', null, 2.79, 15, 'Betano', 'Múltiplas fim de semana', 'multiple', 'pre', 'green', null),
    (14, '2026-08-21', 'Serie A (Itália)', 'Lazio', 'Inter', 'Under 2.5', 'Menos de 2.5 golos', null, 1.77, 25, 'Betano', 'Valor pré-jogo', 'single', 'live', 'red', null),
    (15, '2026-08-22', 'Serie A (Itália)', 'Lazio', 'Atalanta', 'Over 1.5', 'Mais de 1.5 golos', null, 1.42, 20, 'Betano', 'Over ao vivo', 'single', 'live', 'green', null),
    (16, '2026-08-22', 'Liga Portugal', 'SC Braga', 'Famalicão', 'Over 2.5', 'Mais de 2.5 golos', null, 1.94, 50, 'Placard', 'Over ao vivo', 'single', 'live', 'green', null),
    (17, '2026-08-22', 'Premier League', 'Newcastle', 'Aston Villa', 'Under 2.5', 'Menos de 2.5 golos', null, 1.76, 50, 'Bet365', 'Valor pré-jogo', 'single', 'live', 'green', null),
    (18, '2026-08-23', 'Champions League', 'Inter', 'Paris Saint Germain', 'Remates do jogador', 'Mais de 1.5 remates à baliza', 'Vangelis Pavlidis', 2.12, 10, 'Solverde', 'Valor pré-jogo', 'player', 'pre', 'red', null),
    (19, '2026-08-23', 'Premier League', null, null, 'Resultado (1X2)', 'Tottenham + Tottenham vencem', null, 2.28, 15, 'Betclic', 'Múltiplas fim de semana', 'multiple', 'pre', 'red', null),
    (20, '2026-08-23', 'Liga Portugal', 'Rio Ave', 'Porto', 'Dupla hipótese', 'Porto ou empate', null, 1.44, 40, 'Betclic', 'Valor pré-jogo', 'single', 'live', 'green', null),
    (21, '2026-08-25', 'Liga Portugal', 'Rio Ave', 'SC Braga', 'Empate anula', 'Rio Ave (DNB)', null, 1.47, 30, 'Bet365', 'Valor pré-jogo', 'single', 'live', 'red', null),
    (22, '2026-08-25', 'Liga Portugal', 'Benfica', 'Vitória SC', 'Resultado (1X2)', 'Vitória Benfica', null, 1.54, 20, 'Betano', 'Valor pré-jogo', 'single', 'pre', 'red', null),
    (23, '2026-08-28', 'Premier League', 'Chelsea', 'Liverpool', 'Over 2.5', 'Mais de 2.5 golos', null, 2.0, 10, 'Solverde', 'Favoritos em casa', 'single', 'pre', 'green', null),
    (24, '2026-08-28', 'Liga Portugal', 'Famalicão', 'Benfica', 'Resultado (1X2)', 'Vitória Famalicão', null, 2.38, 10, 'Bet365', 'Valor pré-jogo', 'single', 'live', 'green', null),
    (25, '2026-08-28', 'Champions League', 'Porto', 'Arsenal', 'Over 2.5', 'Mais de 2.5 golos', null, 1.99, 10, 'Betclic', 'Over ao vivo', 'single', 'live', 'red', null),
    (26, '2026-08-28', 'Liga Portugal', 'Rio Ave', 'SC Braga', 'Under 2.5', 'Menos de 2.5 golos', null, 1.85, 25, 'Betclic', 'Valor pré-jogo', 'single', 'live', 'red', null),
    (27, '2026-08-29', null, null, null, 'Resultado (1X2)', 'Real Madrid + Eintracht Frankfurt vencem', null, 2.01, 20, 'Solverde', 'Múltiplas fim de semana', 'multiple', 'pre', 'green', null),
    (28, '2026-08-29', 'Liga Portugal', 'Rio Ave', 'Porto', 'Over 2.5', 'Mais de 2.5 golos', null, 1.6, 30, 'Betclic', 'Over ao vivo', 'single', 'live', 'green', null),
    (29, '2026-08-29', 'Liga Portugal', null, null, 'Resultado (1X2)', 'Rio Ave + Sporting CP + Famalicão vencem', null, 3.1, 20, 'Solverde', 'Múltiplas fim de semana', 'multiple', 'pre', 'red', null),
    (30, '2026-08-30', 'Bundesliga', 'RB Leipzig', 'Borussia Dortmund', 'Under 2.5', 'Menos de 2.5 golos', null, 1.68, 10, 'Betclic', 'Valor pré-jogo', 'single', 'pre', 'green', null),
    (31, '2026-08-30', 'La Liga', 'Girona', 'Sevilla', 'Over 0.5 HT', 'Golo na 1.ª parte', null, 1.47, 30, 'Betclic', 'Favoritos em casa', 'single', 'pre', 'green', null),
    (32, '2026-08-31', 'Liga Portugal', 'Famalicão', 'Estoril', 'Over 1.5', 'Mais de 1.5 golos', null, 1.28, 10, 'Betclic', 'Valor pré-jogo', 'single', 'pre', 'green', null),
    (33, '2026-09-03', null, null, null, 'Resultado (1X2)', 'Benfica + Napoli + Real Sociedad vencem', null, 2.76, 20, 'Solverde', 'Múltiplas fim de semana', 'multiple', 'pre', 'red', null),
    (34, '2026-09-04', 'Premier League', 'Tottenham', 'Brighton', 'Dupla hipótese', 'Brighton ou empate', null, 1.75, 20, 'Placard', 'Valor pré-jogo', 'single', 'live', 'red', null),
    (35, '2026-09-04', 'La Liga', 'Atletico Madrid', 'Valencia', 'Under 2.5', 'Menos de 2.5 golos', null, 1.92, 50, 'Placard', 'Valor pré-jogo', 'single', 'pre', 'green', null),
    (36, '2026-09-04', 'Liga Portugal', null, null, 'Resultado (1X2)', 'Vitória SC + Arouca + Sporting CP + Moreirense vencem', null, 6.32, 10, 'Betclic', 'Múltiplas fim de semana', 'multiple', 'pre', 'red', null),
    (37, '2026-09-04', 'Premier League', 'Newcastle', 'Manchester United', 'Over 1.5', 'Mais de 1.5 golos', null, 1.44, 30, 'Betano', 'Favoritos em casa', 'single', 'pre', 'green', null),
    (38, '2026-09-05', 'La Liga', 'Athletic Club', 'Girona', 'Golo do jogador', 'Marca a qualquer momento', 'Harry Kane', 1.6, 30, 'Betano', 'Valor pré-jogo', 'player', 'pre', 'cashout', 47.19),
    (39, '2026-09-05', 'Liga Portugal', 'Sporting CP', 'Rio Ave', 'Golo do jogador', 'Marca a qualquer momento', 'Erling Haaland', 1.48, 20, 'Bet365', 'Valor pré-jogo', 'player', 'pre', 'green', null),
    (40, '2026-09-05', 'La Liga', 'Sevilla', 'Real Betis', 'Over 2.5', 'Mais de 2.5 golos', null, 1.7, 15, 'Betclic', 'Favoritos em casa', 'single', 'pre', 'red', null),
    (41, '2026-09-06', 'La Liga', 'Atletico Madrid', 'Barcelona', 'Over 0.5 HT', 'Golo na 1.ª parte', null, 1.39, 10, 'Betano', 'Favoritos em casa', 'single', 'pre', 'green', null),
    (42, '2026-09-07', 'Premier League', 'Aston Villa', 'Newcastle', 'Empate anula', 'Aston Villa (DNB)', null, 1.52, 25, 'Solverde', 'Favoritos em casa', 'single', 'pre', 'void', null),
    (43, '2026-09-08', 'Liga Portugal', 'Casa Pia', 'Estoril', 'Over 0.5 HT', 'Golo na 1.ª parte', null, 1.44, 50, 'Placard', 'Favoritos em casa', 'single', 'pre', 'green', null),
    (44, '2026-09-10', 'Premier League', 'West Ham', 'Manchester City', 'Cantos', 'Mais de 9.5 cantos', null, 1.89, 30, 'Betano', 'Valor pré-jogo', 'single', 'pre', 'green', null),
    (45, '2026-09-11', 'Bundesliga', 'Bayer Leverkusen', 'SC Freiburg', 'Over 2.5', 'Mais de 2.5 golos', null, 1.77, 30, 'Bet365', 'Valor pré-jogo', 'single', 'pre', 'green', null),
    (46, '2026-09-11', 'Bundesliga', 'Wolfsburg', 'Borussia Dortmund', 'Over 2.5', 'Wolfsburg vence + Over 2.5 + Ambas marcam', null, 4.27, 15, 'Betano', 'Valor pré-jogo', 'betbuilder', 'pre', 'green', null),
    (47, '2026-09-12', 'Liga Portugal', 'Rio Ave', 'Sporting CP', 'Over 2.5', 'Rio Ave vence + Over 2.5 + Ambas marcam', null, 4.79, 15, 'Placard', 'Valor pré-jogo', 'betbuilder', 'pre', 'red', null),
    (48, '2026-09-13', 'Ligue 1', 'Lyon', 'Paris Saint Germain', 'Golo do jogador', 'Marca a qualquer momento', 'Erling Haaland', 1.45, 20, 'Betclic', 'Valor pré-jogo', 'player', 'pre', 'green', null),
    (49, '2026-09-13', 'Liga Portugal', 'Moreirense', 'Rio Ave', 'Under 2.5', 'Menos de 2.5 golos', null, 1.87, 10, 'Placard', 'Valor pré-jogo', 'single', 'pre', 'red', null),
    (50, '2026-09-13', 'Serie A (Itália)', 'Atalanta', 'Napoli', 'Resultado (1X2)', 'Vitória Atalanta', null, 1.75, 25, 'Placard', 'Favoritos em casa', 'single', 'pre', 'green', null),
    (51, '2026-09-16', 'La Liga', 'Real Sociedad', 'Sevilla', 'Over 0.5 HT', 'Golo na 1.ª parte', null, 1.46, 15, 'Betano', 'Over ao vivo', 'single', 'live', 'green', null),
    (52, '2026-09-16', 'Liga Portugal', null, null, 'Resultado (1X2)', 'Porto + Casa Pia + Benfica vencem', null, 4.26, 20, 'Betclic', 'Múltiplas fim de semana', 'multiple', 'pre', 'green', null),
    (53, '2026-09-17', 'Liga Portugal', 'Arouca', 'Sporting CP', 'Over 2.5', 'Mais de 2.5 golos', null, 1.72, 20, 'Placard', 'Over ao vivo', 'single', 'live', 'green', null),
    (54, '2026-09-17', 'La Liga', 'Real Betis', 'Athletic Club', 'Cantos', 'Mais de 9.5 cantos', null, 1.85, 40, 'Betano', 'Favoritos em casa', 'single', 'pre', 'red', null),
    (55, '2026-09-18', null, null, null, 'Resultado (1X2)', 'Lyon + Monaco + Sporting CP vencem', null, 3.91, 10, 'Bet365', 'Múltiplas fim de semana', 'multiple', 'pre', 'red', null),
    (56, '2026-09-19', 'La Liga', 'Girona', 'Atletico Madrid', 'Resultado (1X2)', 'Vitória Girona', null, 1.86, 10, 'Betclic', 'Valor pré-jogo', 'single', 'pre', 'void', null),
    (57, '2026-09-19', 'Serie A (Itália)', 'Napoli', 'Fiorentina', 'Handicap asiático', 'Napoli -1', null, 2.19, 20, 'Betano', 'Favoritos em casa', 'single', 'pre', 'green', null),
    (58, '2026-09-19', 'Premier League', 'West Ham', 'Brighton', 'Over 0.5 HT', 'Golo na 1.ª parte', null, 1.41, 15, 'Solverde', 'Favoritos em casa', 'single', 'pre', 'red', null),
    (59, '2026-09-20', 'Serie A (Itália)', 'Torino', 'AC Milan', 'Under 2.5', 'Menos de 2.5 golos', null, 1.7, 10, 'Betano', 'Valor pré-jogo', 'single', 'live', 'red', null),
    (60, '2026-09-20', 'La Liga', 'Girona', 'Sevilla', 'Over 0.5 HT', 'Golo na 1.ª parte', null, 1.31, 10, 'Solverde', 'Favoritos em casa', 'single', 'pre', 'cashout', 12.64),
    (61, '2026-09-20', 'Liga Portugal', 'Rio Ave', 'Vitória SC', 'Over 2.5', 'Mais de 2.5 golos', null, 1.76, 40, 'Bet365', 'Over ao vivo', 'single', 'live', 'cashout', 39.37),
    (62, '2026-09-21', 'Liga Portugal', 'Gil Vicente', 'Porto', 'Over 2.5', 'Gil Vicente vence + Over 2.5 + Ambas marcam', null, 5.17, 15, 'Bet365', 'Valor pré-jogo', 'betbuilder', 'pre', 'red', null),
    (63, '2026-09-22', 'Champions League', 'Paris Saint Germain', 'Barcelona', 'Empate anula', 'Paris Saint Germain (DNB)', null, 1.64, 25, 'Placard', 'Valor pré-jogo', 'single', 'pre', 'green', null),
    (64, '2026-09-22', 'La Liga', 'Real Sociedad', 'Atletico Madrid', 'Ambas marcam', 'Sim', null, 1.64, 50, 'Bet365', 'Favoritos em casa', 'single', 'pre', 'green', null),
    (65, '2026-09-23', 'Premier League', 'Tottenham', 'Newcastle', 'Over 2.5', 'Tottenham vence + Over 2.5 + Ambas marcam', null, 4.92, 15, 'Solverde', 'Valor pré-jogo', 'betbuilder', 'pre', 'red', null),
    (66, '2026-09-23', 'Liga Portugal', null, null, 'Resultado (1X2)', 'Casa Pia + Famalicão + Porto vencem', null, 4.2, 20, 'Solverde', 'Múltiplas fim de semana', 'multiple', 'pre', 'red', null),
    (67, '2026-09-24', 'Premier League', 'Newcastle', 'Aston Villa', 'Under 2.5', 'Menos de 2.5 golos', null, 1.94, 25, 'Betclic', 'Favoritos em casa', 'single', 'pre', 'void', null),
    (68, '2026-09-25', 'Champions League', 'Bayern München', 'Barcelona', 'Empate anula', 'Bayern München (DNB)', null, 1.39, 15, 'Solverde', 'Valor pré-jogo', 'single', 'live', 'green', null),
    (69, '2026-09-25', 'Liga Portugal', null, null, 'Resultado (1X2)', 'SC Braga + Rio Ave vencem', null, 2.2, 20, 'Betclic', 'Múltiplas fim de semana', 'multiple', 'pre', 'red', null),
    (70, '2026-09-25', 'Premier League', 'Chelsea', 'Aston Villa', 'Remates do jogador', 'Mais de 0.5 remates à baliza', 'Bukayo Saka', 1.5, 20, 'Bet365', 'Valor pré-jogo', 'player', 'pre', 'red', null),
    (71, '2026-09-26', 'Premier League', 'Arsenal', 'Brighton', 'Handicap asiático', 'Arsenal -1', null, 1.78, 20, 'Solverde', 'Favoritos em casa', 'single', 'pre', 'red', null),
    (72, '2026-09-26', 'Premier League', 'Manchester United', 'Arsenal', 'Ambas marcam', 'Sim', null, 1.82, 10, 'Betclic', 'Valor pré-jogo', 'single', 'pre', 'red', null),
    (73, '2026-09-26', 'La Liga', 'Girona', 'Real Sociedad', 'Over 0.5 HT', 'Golo na 1.ª parte', null, 1.42, 50, 'Solverde', 'Favoritos em casa', 'single', 'pre', 'green', null),
    (74, '2026-09-27', 'Liga Portugal', null, null, 'Resultado (1X2)', 'Gil Vicente + Famalicão + Moreirense vencem', null, 3.01, 15, 'Betano', 'Múltiplas fim de semana', 'multiple', 'pre', 'red', null),
    (75, '2026-09-27', 'La Liga', 'Sevilla', 'Villarreal', 'Handicap asiático', 'Sevilla -1', null, 1.97, 25, 'Betclic', 'Valor pré-jogo', 'single', 'pre', 'green', null),
    (76, '2026-09-27', 'Bundesliga', 'SC Freiburg', 'Bayer Leverkusen', 'Remates do jogador', 'Mais de 0.5 remates à baliza', 'Bukayo Saka', 1.63, 15, 'Bet365', 'Valor pré-jogo', 'player', 'pre', 'red', null),
    (77, '2026-09-27', 'Liga Portugal', 'Casa Pia', 'Gil Vicente', 'Handicap asiático', 'Casa Pia -1', null, 1.81, 40, 'Betclic', 'Valor pré-jogo', 'single', 'live', 'green', null),
    (78, '2026-09-28', 'Premier League', 'Liverpool', 'Arsenal', 'Over 2.5', 'Mais de 2.5 golos', null, 1.87, 10, 'Solverde', 'Valor pré-jogo', 'single', 'pre', 'green', null),
    (79, '2026-09-30', 'Champions League', 'Sporting CP', 'Bayern München', 'Cantos', 'Mais de 9.5 cantos', null, 1.94, 10, 'Betano', 'Valor pré-jogo', 'single', 'pre', 'red', null),
    (80, '2026-09-30', null, null, null, 'Ambas marcam', 'Manchester City + Chelsea + Brighton marcam', null, 3.5, 20, 'Betclic', 'Múltiplas fim de semana', 'multiple', 'pre', 'green', null),
    (81, '2026-10-01', 'Liga Portugal', 'Arouca', 'Moreirense', 'Dupla hipótese', 'Moreirense ou empate', null, 1.43, 10, 'Betano', 'Favoritos em casa', 'single', 'pre', 'red', null),
    (82, '2026-10-02', 'Serie A (Itália)', 'Lazio', 'Juventus', 'Golo do jogador', 'Marca a qualquer momento', 'Kylian Mbappé', 1.6, 20, 'Betclic', 'Valor pré-jogo', 'player', 'pre', 'red', null),
    (83, '2026-10-03', 'Liga Portugal', 'Gil Vicente', 'Vitória SC', 'Under 2.5', 'Menos de 2.5 golos', null, 1.8, 50, 'Betclic', 'Favoritos em casa', 'single', 'pre', 'red', null),
    (84, '2026-10-04', 'Serie A (Itália)', 'Torino', 'Fiorentina', 'Over 2.5', 'Torino vence + Over 2.5 + Ambas marcam', null, 4.43, 15, 'Betano', 'Valor pré-jogo', 'betbuilder', 'pre', 'red', null),
    (85, '2026-10-04', null, null, null, 'Resultado (1X2)', 'Manchester City + Napoli + Bayern München vencem', null, 3.71, 20, 'Solverde', 'Múltiplas fim de semana', 'multiple', 'pre', 'red', null),
    (86, '2026-10-05', 'Bundesliga', 'Eintracht Frankfurt', 'SC Freiburg', 'Empate anula', 'Eintracht Frankfurt (DNB)', null, 1.68, 10, 'Bet365', 'Valor pré-jogo', 'single', 'live', 'red', null),
    (87, '2026-10-06', 'Liga Portugal', 'Famalicão', 'Arouca', 'Remates do jogador', 'Mais de 1.5 remates à baliza', 'Vangelis Pavlidis', 1.98, 50, 'Bet365', 'Valor pré-jogo', 'player', 'pre', 'green', null),
    (88, '2026-10-07', null, null, null, 'Resultado (1X2)', 'Rio Ave + Gil Vicente + Athletic Club vencem', null, 4.04, 10, 'Solverde', 'Múltiplas fim de semana', 'multiple', 'pre', 'red', null),
    (89, '2026-10-09', 'La Liga', 'Real Sociedad', 'Real Betis', 'Over 2.5', 'Mais de 2.5 golos', null, 1.88, 15, 'Solverde', 'Favoritos em casa', 'single', 'pre', 'green', null),
    (90, '2026-10-09', 'Liga Portugal', 'Rio Ave', 'Porto', 'Over 2.5', 'Rio Ave vence + Over 2.5 + Ambas marcam', null, 3.6, 15, 'Betclic', 'Valor pré-jogo', 'betbuilder', 'pre', 'red', null),
    (91, '2026-10-09', null, null, null, 'Ambas marcam', 'Aston Villa + Rio Ave + Bayern München marcam', null, 3.63, 20, 'Betclic', 'Múltiplas fim de semana', 'multiple', 'pre', 'red', null),
    (92, '2026-10-10', 'Premier League', 'Tottenham', 'Liverpool', 'Over 1.5', 'Mais de 1.5 golos', null, 1.41, 25, 'Placard', 'Favoritos em casa', 'single', 'pre', 'green', null),
    (93, '2026-10-10', 'La Liga', 'Real Madrid', 'Atletico Madrid', 'Handicap asiático', 'Real Madrid -1', null, 1.96, 10, 'Betclic', 'Valor pré-jogo', 'single', 'pre', 'red', null),
    (94, '2026-10-11', 'Premier League', 'Manchester United', 'Arsenal', 'Over 2.5', 'Mais de 2.5 golos', null, 1.92, 30, 'Betano', 'Valor pré-jogo', 'single', 'pre', 'void', null),
    (95, '2026-10-11', 'Premier League', null, null, 'Ambas marcam', 'Brighton + Brighton + West Ham + Chelsea marcam', null, 6.08, 10, 'Betclic', 'Múltiplas fim de semana', 'multiple', 'pre', 'red', null),
    (96, '2026-10-11', 'Premier League', 'Newcastle', 'Tottenham', 'Resultado (1X2)', 'Vitória Newcastle', null, 1.81, 25, 'Bet365', 'Favoritos em casa', 'single', 'pre', 'green', null),
    (97, '2026-10-13', 'Premier League', 'Manchester City', 'Brighton', 'Over 1.5', 'Mais de 1.5 golos', null, 1.43, 10, 'Betclic', 'Favoritos em casa', 'single', 'pre', 'red', null),
    (98, '2026-10-13', 'Premier League', null, null, 'Ambas marcam', 'Aston Villa + Newcastle + Manchester United marcam', null, 3.15, 20, 'Betano', 'Múltiplas fim de semana', 'multiple', 'pre', 'green', null),
    (99, '2026-10-14', 'Premier League', null, null, 'Ambas marcam', 'Liverpool + Manchester City + Liverpool marcam', null, 3.85, 20, 'Betclic', 'Múltiplas fim de semana', 'multiple', 'pre', 'red', null),
    (100, '2026-10-14', null, null, null, 'Ambas marcam', 'Gil Vicente + RB Leipzig marcam', null, 2.61, 20, 'Solverde', 'Múltiplas fim de semana', 'multiple', 'pre', 'red', null),
    (101, '2026-10-16', 'Liga Portugal', 'Rio Ave', 'Arouca', 'Over 2.5', 'Rio Ave vence + Over 2.5 + Ambas marcam', null, 5.41, 15, 'Betclic', 'Valor pré-jogo', 'betbuilder', 'pre', 'green', null),
    (102, '2026-10-16', 'Serie A (Itália)', 'Bologna', 'Torino', 'Remates do jogador', 'Mais de 0.5 remates à baliza', 'Bukayo Saka', 1.4, 10, 'Placard', 'Valor pré-jogo', 'player', 'pre', 'green', null),
    (103, '2026-10-17', 'Liga Portugal', null, null, 'Resultado (1X2)', 'Rio Ave + Benfica + Arouca vencem', null, 3.43, 10, 'Solverde', 'Múltiplas fim de semana', 'multiple', 'pre', 'red', null),
    (104, '2026-10-17', 'Champions League', 'Barcelona', 'Paris Saint Germain', 'Over 1.5', 'Mais de 1.5 golos', null, 1.41, 40, 'Placard', 'Favoritos em casa', 'single', 'pre', 'green', null),
    (105, '2026-10-17', 'Bundesliga', 'Borussia Dortmund', 'VfB Stuttgart', 'Dupla hipótese', 'VfB Stuttgart ou empate', null, 1.53, 15, 'Bet365', 'Valor pré-jogo', 'single', 'pre', 'green', null),
    (106, '2026-10-18', 'Liga Portugal', 'Porto', 'Estoril', 'Over 0.5 HT', 'Golo na 1.ª parte', null, 1.44, 20, 'Betclic', 'Favoritos em casa', 'single', 'pre', 'green', null),
    (107, '2026-10-18', 'Bundesliga', 'Bayern München', 'Wolfsburg', 'Golo do jogador', 'Marca a qualquer momento', 'Erling Haaland', 1.63, 10, 'Placard', 'Valor pré-jogo', 'player', 'pre', 'green', null),
    (108, '2026-10-19', 'Bundesliga', 'Bayer Leverkusen', 'Wolfsburg', 'Ambas marcam', 'Sim', null, 1.74, 20, 'Betclic', 'Favoritos em casa', 'single', 'pre', 'green', null),
    (109, '2026-10-19', 'Liga Portugal', 'Vitória SC', 'SC Braga', 'Cantos', 'Mais de 9.5 cantos', null, 1.94, 20, 'Solverde', 'Cantos ao vivo', 'single', 'live', 'red', null),
    (110, '2026-10-20', 'Bundesliga', 'VfB Stuttgart', 'Borussia Dortmund', 'Golo do jogador', 'Marca a qualquer momento', 'Viktor Gyökeres', 1.97, 10, 'Betano', 'Valor pré-jogo', 'player', 'pre', 'green', null),
    (111, '2026-10-21', 'La Liga', 'Barcelona', 'Athletic Club', 'Remates do jogador', 'Mais de 0.5 remates à baliza', 'Bukayo Saka', 1.6, 20, 'Placard', 'Valor pré-jogo', 'player', 'pre', 'green', null),
    (112, '2026-10-21', 'Serie A (Itália)', 'Napoli', 'Lazio', 'Cantos', 'Mais de 9.5 cantos', null, 1.78, 10, 'Betano', 'Valor pré-jogo', 'single', 'pre', 'red', null),
    (113, '2026-10-22', 'Champions League', 'Barcelona', 'Porto', 'Under 2.5', 'Menos de 2.5 golos', null, 1.75, 30, 'Betano', 'Valor pré-jogo', 'single', 'pre', 'green', null),
    (114, '2026-10-22', 'Bundesliga', 'VfB Stuttgart', 'Borussia Dortmund', 'Over 2.5', 'Mais de 2.5 golos', null, 1.97, 50, 'Betclic', 'Over ao vivo', 'single', 'live', 'green', null),
    (115, '2026-10-23', 'Premier League', 'Newcastle', 'Chelsea', 'Ambas marcam', 'Sim', null, 1.74, 50, 'Betano', 'Valor pré-jogo', 'single', 'pre', 'red', null),
    (116, '2026-10-23', null, null, null, 'Resultado (1X2)', 'Rio Ave + SC Freiburg + Eintracht Frankfurt vencem', null, 4.33, 15, 'Betano', 'Múltiplas fim de semana', 'multiple', 'pre', 'red', null),
    (117, '2026-10-23', 'Premier League', 'Newcastle', 'Liverpool', 'Empate anula', 'Newcastle (DNB)', null, 1.38, 30, 'Solverde', 'Favoritos em casa', 'single', 'pre', 'red', null),
    (118, '2026-10-23', 'Bundesliga', 'Borussia Dortmund', 'Bayern München', 'Empate anula', 'Borussia Dortmund (DNB)', null, 1.76, 50, 'Bet365', 'Valor pré-jogo', 'single', 'pre', 'red', null),
    (119, '2026-10-24', 'Premier League', 'Manchester City', 'Brighton', 'Cantos', 'Mais de 9.5 cantos', null, 1.98, 10, 'Bet365', 'Valor pré-jogo', 'single', 'pre', 'green', null),
    (120, '2026-10-25', null, null, null, 'Ambas marcam', 'VfB Stuttgart + Manchester City + Gil Vicente + Borussia Dortmund marcam', null, 5.47, 20, 'Bet365', 'Múltiplas fim de semana', 'multiple', 'pre', 'green', null),
    (121, '2026-10-25', 'Liga Portugal', 'Vitória SC', 'Casa Pia', 'Resultado (1X2)', 'Vitória Vitória SC', null, 2.2, 20, 'Betclic', 'Favoritos em casa', 'single', 'pre', 'red', null),
    (122, '2026-10-25', null, null, null, 'Resultado (1X2)', 'Monaco + Arsenal + Liverpool vencem', null, 3.45, 20, 'Betano', 'Múltiplas fim de semana', 'multiple', 'pre', 'red', null),
    (123, '2026-10-25', 'Liga Portugal', 'Sporting CP', 'Estoril', 'Golo do jogador', 'Marca a qualquer momento', 'Erling Haaland', 1.57, 20, 'Betano', 'Valor pré-jogo', 'player', 'pre', 'green', null),
    (124, '2026-10-26', 'Liga Portugal', 'Moreirense', 'Benfica', 'Over 2.5', 'Moreirense vence + Over 2.5 + Ambas marcam', null, 3.23, 15, 'Placard', 'Valor pré-jogo', 'betbuilder', 'pre', 'cashout', 12.8),
    (125, '2026-10-27', 'Premier League', null, null, 'Resultado (1X2)', 'Arsenal + Manchester United vencem', null, 1.96, 20, 'Bet365', 'Múltiplas fim de semana', 'multiple', 'pre', 'red', null),
    (126, '2026-10-27', 'Serie A (Itália)', 'Atalanta', 'Lazio', 'Golo do jogador', 'Marca a qualquer momento', 'Erling Haaland', 1.6, 15, 'Bet365', 'Valor pré-jogo', 'player', 'pre', 'void', null),
    (127, '2026-10-30', 'Bundesliga', 'VfB Stuttgart', 'Bayer Leverkusen', 'Over 2.5', 'Mais de 2.5 golos', null, 1.95, 30, 'Betclic', 'Valor pré-jogo', 'single', 'pre', 'pending', null),
    (128, '2026-10-30', 'Champions League', 'Arsenal', 'Porto', 'Empate anula', 'Arsenal (DNB)', null, 1.65, 50, 'Solverde', 'Favoritos em casa', 'single', 'pre', 'pending', null),
    (129, '2026-10-30', 'La Liga', 'Real Sociedad', 'Valencia', 'Over 2.5', 'Real Sociedad vence + Over 2.5 + Ambas marcam', null, 3.91, 15, 'Solverde', 'Valor pré-jogo', 'betbuilder', 'pre', 'pending', null),
    (130, '2026-10-30', 'Premier League', 'Newcastle', 'Chelsea', 'Over 0.5 HT', 'Golo na 1.ª parte', null, 1.49, 40, 'Betano', 'Favoritos em casa', 'single', 'pre', 'pending', null),
    (131, '2026-10-31', 'Liga Portugal', 'Porto', 'Famalicão', 'Resultado (1X2)', 'Vitória Porto', null, 1.96, 30, 'Betano', 'Valor pré-jogo', 'single', 'live', 'pending', null),
    (132, '2026-10-31', 'Premier League', 'Tottenham', 'Arsenal', 'Over 2.5', 'Tottenham vence + Over 2.5 + Ambas marcam', null, 3.68, 10, 'Betano', 'Valor pré-jogo', 'betbuilder', 'pre', 'pending', null)
  ) as v(n, event_date, competition, home, away, market, selection, player, odd, stake, bookmaker, strategy, bet_type, moment, status, cashout_amount)
  on conflict (id) do nothing;

  insert into public.user_lists (user_id, kind, name)
  select v_user, 'strategy', s from unnest(array['Valor pré-jogo', 'Over ao vivo', 'Favoritos em casa', 'Cantos ao vivo', 'Múltiplas fim de semana']) s
  on conflict do nothing;
  insert into public.user_lists (user_id, kind, name)
  select v_user, 'bookmaker', b from unnest(array['Bet365', 'Betano', 'Betclic', 'Placard', 'Solverde']) b
  on conflict do nothing;
end $$;

-- Apagar a demo (descomenta e corre):
-- delete from public.bets where id in (select md5('stakely-demo-' || g)::uuid from generate_series(1, 500) g);
-- delete from public.bankroll_movements where id = md5('stakely-demo-mov-1')::uuid;
