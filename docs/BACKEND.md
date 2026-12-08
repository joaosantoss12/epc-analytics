# Backend (Supabase)

Projeto de produção: `lvhwobfsqizszebrksub`.

## Edge Functions

| Função | Para quê | Ações principais (`{ action }` no corpo) |
|---|---|---|
| `football` | Proxy das APIs de futebol com whitelist, cache (`api_cache`) e teto diário | `path` + parâmetros |
| `ai-tips` | Análise de jogos por IA (pré-jogo e ao vivo), com streaming SSE e cache por conteúdo | modo `pre` / `live` |
| `billing` | Stripe: preços, checkout de subscrição, pagamento único, portal, cancelar/retomar, sincronizar | `prices`, `buy`, `portal`, `cancel`, `resume`, `sync` |
| `stripe-webhook` | Eventos do Stripe → atualiza o plano do utilizador | (webhook) |
| `premium` | Venda de "Apostas Premium" avulsas | `checkout`, `confirm`, `state` |
| `ledger` | Regista e liquida as tips do motor/IA e as tips do chat. Calcula o desempenho | `record`, `settle`, `closing`, `chat-settle` |
| `admin` | Operações do painel admin (só `is_admin`) | `users`, `buyers`, `set-user`, `extend`, `email`, `prices`, `set-price`, `premium-*` |
| `account` | Gestão de conta (apagar conta, ligação Apple) | `apple-link`, … |
| `alerts-cron` | Avalia os bots de alertas ao vivo e envia Telegram/push | (cron) |
| `telegram-webhook` | Comandos do bot de Telegram | (webhook) |
| `game` | Lógica do jogo de cartas "Craques" e da "Carreira" | várias |

O código comum está em `supabase/functions/_shared/`: clientes Sportmonks/API-Football/ESPN, cache, Stripe, email, push, liquidação de apostas, etc.

**Autenticação das funções.** As funções são publicadas com verificação de JWT ativa. Os webhooks externos que não enviam JWT entram de outra forma:
- o Telegram passa por `api/telegram.ts`, que acrescenta a chave anónima;
- os crons enviam a chave anónima e o cabeçalho `x-cron-secret`;
- o `stripe-webhook` valida a assinatura do Stripe.

## Base de dados

As migrações estão em `supabase/migrations/` (0001 → 0040; a 0026 não existe). Já estão **todas aplicadas** em produção, **exceto a 0012** (`apple_tokens`, revogação do "Sign in with Apple"), que não foi aplicada.

Para aplicar uma migração nova:

```bash
npx supabase db query --remote=<ref> -f supabase/migrations/00XX_nome.sql
```

> Não usar `npx supabase db push --include-all` em produção: o histórico de migrações remoto não está 100% sincronizado com a pasta.

Tabelas principais:

| Área | Tabelas |
|---|---|
| Utilizadores | `profiles` (plano, `pro_until`, `pro_plan`, `is_admin`, preferências), `app_settings` |
| Banca | `bankrolls`, `bets` (com `legs` para múltiplas), `bankroll_movements`, `saved_filters`, `user_lists`, `favorites` |
| Tips / modelo | `tip_logs`, `ledger`, `ledger_perf`, `ledger_weights` |
| Alertas | `alert_rules`, `alert_hits`, `push_subscriptions` |
| Comunidade | `chat_messages`, `chat_reactions`, `tactic_boards` |
| Apoio | `support_tickets`, `support_messages`, `support_agents` |
| Premium | `premium_tips`, `premium_purchases` |
| Jogo | `game_profiles`, `game_cards`, `game_packs`, `game_players`, `game_matches`, `game_seasons`, `game_careers` |
| Infraestrutura | `api_cache`, `api_usage`, `page_views`, `page_leaves` (tráfego), `apple_tokens` |

## Crons (pg_cron + pg_net)

| Nome | Frequência | O que faz |
|---|---|---|
| `ledger-settle` | a cada 30 min | Liquida as tips do motor/IA |
| `ledger-weights` | diário, 05:17 | Recalcula os pesos por mercado |
| `ledger-perf` | de 6 em 6 h | Atualiza as estatísticas de desempenho |
| `chat-tips-settle` | de hora a hora (min. 7) | Liquida as tips publicadas no chat |
| `craques-pool` | (desativado desde a migração 0024) | Construía a base de jogadores do jogo |
| `stakely-alerts` | a cada minuto (se configurado) | Chama `alerts-cron`. Agendado à mão, ver abaixo |

Para ver o estado no SQL Editor: `select jobname, schedule, active from cron.job;`

Agendar o cron dos alertas (só se `ALERTS_ENABLED=true` e houver quota de API suficiente):

```sql
select cron.schedule('stakely-alerts', '* * * * *', $$
  select net.http_post(
    url := 'https://<ref>.supabase.co/functions/v1/alerts-cron',
    headers := '{"Content-Type":"application/json","x-cron-secret":"<CRON_SECRET>"}'::jsonb
  );
$$);
```

## Configuração de Auth (Dashboard → Authentication)

- Providers: Email (magic link), Google, Apple.
- Site URL e Redirect URLs: domínio(s) de produção (`https://epc-analytics-app.vercel.app`, …) e o esquema da app iOS.

## Administradores

Um utilizador passa a admin com SQL (o trigger impede que o próprio utilizador o faça pela app):

```sql
update public.profiles set is_admin = true where id = (select id from auth.users where email = '<email>');
```
