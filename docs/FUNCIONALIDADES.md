# Funcionalidades

| Rota | Página | Descrição |
|---|---|---|
| `/` | Painel | Resumo da banca, Top 5 de tips (pré-jogo e "agora"), atalhos |
| `/banca` | Banca | Registo de apostas (simples, múltiplas, bet builder), filtros, depósitos e levantamentos. Inclui "colar boletim" para importar apostas |
| `/evolucao` | Evolução | Gráficos da evolução da banca |
| `/jogos` | Jogos | Jogos de todas as ligas, ficha de jogo com estatísticas, ao vivo, odds e "Forçar mercado" |
| `/multiplas` | Múltiplas | Sugestão e montagem de múltiplas |
| `/previsoes` | Previsões | Previsões do motor por jogo (PRO) |
| `/value-bets` | Value Bets | Apostas em que a odd do mercado é superior à odd justa do motor (PRO) |
| `/construtor` | Construtor | Bet builder assistido |
| `/live`, `/planeamento-live` | Ao vivo | Entrada ao vivo e planeamento de apostas live |
| `/bots` | Bots | Alertas automáticos ao vivo, enviados por Telegram ou push (MASTER/ELITE) |
| `/diagnostico` | Diagnóstico | Análise dos pontos fortes e fracos do histórico do utilizador |
| `/comunidade` | Comunidade | Ranking, desafio do mês, troféus e chat com tips (só escreve quem tem plano) |
| `/premium` | Premium | Apostas Premium compradas à unidade |
| `/craques`, `/carreira` | Jogo | Jogo de cartas com jogadores reais e modo carreira |
| `/apoio` | Apoio | Pedidos de apoio ao cliente |
| `/pro` | PRO | Planos e subscrição (compras fechadas de momento) |
| `/definicoes` | Definições | Preferências: odd mínima, mercados escondidos, casa de apostas, tema, conta |
| `/admin/:tab` | Admin | Ver [ADMIN.md](ADMIN.md) |

## Motor e IA

- **Motor** (`src/lib/engine.ts`, `poisson.ts`): modelo de golos que dá a probabilidade de cada mercado, a odd justa, o valor (edge) e a fiabilidade. É calibrado pelo histórico (`ledger_weights`).
- **IA** (`ai-tips`): dá uma segunda leitura do jogo e escolhe 0–4 mercados da lista do motor. A cadeia de fornecedores gratuitos tem tetos diários.
- Os históricos do motor e da IA são **separados** e públicos na app. Quando um mercado acumula maus resultados, recebe avisos automáticos ("pé atrás", "evitar").

## Planos

Os planos PRO, MASTER e ELITE desbloqueiam funcionalidades por níveis. Os admins não recebem plano automaticamente. O nível exigido por cada funcionalidade está definido no código, junto de cada página ou componente (`ProGate`).
