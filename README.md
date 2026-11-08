# Stakely

Gestão de banca de apostas + estatística + alertas ao vivo. React 19 + TS + Vite + Tailwind + Supabase.

## Arrancar
1. `npx supabase db push` (migrations `0001_core.sql` e `0002_features.sql`).
2. Auth → Providers: ativar Email (com magic link) e Google. Site URL / Redirect URLs = domínio da app.
3. `cp .env.example .env` e preencher as variáveis `VITE_*`.
4. `npm install && npm run dev`

## Edge Functions
`npx supabase functions deploy football billing account --project-ref <ref> --use-api`
`npx supabase functions deploy stripe-webhook telegram-webhook alerts-cron --no-verify-jwt --project-ref <ref> --use-api`

## Segredos (`npx supabase secrets set NOME=valor`)
| Segredo | Para quê |
|---|---|
| `APIFOOTBALL_KEY` | Chave da API-Football (**só no servidor**, nunca no `.env` do frontend) |
| `APIFOOTBALL_DAILY_LIMIT` / `APIFOOTBALL_RESERVE` | Teto diário de pedidos (omissão 100 / 10 de reserva) |
| `TELEGRAM_BOT_TOKEN` / `TELEGRAM_WEBHOOK_SECRET` | Bot dos alertas |
| `CRON_SECRET` / `ALERTS_ENABLED=true` | Liga o cron dos alertas |
| `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` / `VAPID_SUBJECT` | Notificações push dos bots (`npx web-push generate-vapid-keys`; a pública também vai para o `.env` do frontend como `VITE_VAPID_PUBLIC_KEY`) |
| `STRIPE_SECRET_KEY` / `STRIPE_WEBHOOK_SECRET` | Pagamentos |
| `STRIPE_PRICE_MONTHLY` / `_QUARTERLY` / `_YEARLY` | IDs dos preços (15€ / 36€ / 120€) |
| `APP_URL` | Domínio da app (redireções do Stripe) |
| `APPLE_TEAM_ID` / `APPLE_SIGNIN_KEY_ID` / `APPLE_SIGNIN_KEY_P8` | Revogar o "Iniciar sessão com a Apple" quando a conta é apagada (chave .p8 com Sign in with Apple; quebras de linha `\n` literais aceites) |

### Proteção da API-Football
Todos os pedidos passam pela função `football`: whitelist de endpoints, cache partilhada (`api_cache`) e teto diário (`api_reserve`). Quando o teto é atingido devolve a última cache. O plano free só cobre as épocas 2022–2024: para testar define `VITE_APIFOOTBALL_SEASON=2024`.

### Telegram
```
curl "https://api.telegram.org/bot<TOKEN>/setWebhook?url=https://<ref>.supabase.co/functions/v1/telegram-webhook&secret_token=<TELEGRAM_WEBHOOK_SECRET>"
```

### Cron dos alertas (SQL editor, com `pg_cron` + `pg_net` ativos)
Cada execução gasta no máximo 1 pedido ao vivo (partilhado, cache 60s; só com bots ativos de utilizadores PRO) + 1 de 5 em 5 min para liquidar disparos — ~1 750/dia no pior caso. Com o plano free (100/dia) não ligues isto.
```sql
select cron.unschedule('stakely-alerts'); -- se já existia com outro intervalo
select cron.schedule('stakely-alerts', '* * * * *', $$
  select net.http_post(
    url := 'https://<ref>.supabase.co/functions/v1/alerts-cron',
    headers := '{"Content-Type":"application/json","x-cron-secret":"<CRON_SECRET>"}'::jsonb
  );
$$);
```

### Stripe
Webhook → `https://<ref>.supabase.co/functions/v1/stripe-webhook` com os eventos `checkout.session.completed`, `customer.subscription.created/updated/deleted`, `invoice.paid`.

## Páginas
Painel · Banca · Jogos · Múltiplas · Previsões* · Value Bets* · Planeamento Live* · Alertas* · Diagnóstico* · Quadro tático · Comunidade (ranking, desafio do mês, troféus) · PRO  — *PRO
