# EPC Analytics — Documentação técnica

Aplicação web (PWA) e app móvel de **gestão de banca de apostas desportivas, estatística de futebol, previsões e tips com IA, alertas ao vivo, comunidade com chat e um jogo de cartas ("Craques")**.

Este documento explica como pôr o projeto a funcionar **do zero, com contas próprias**: Supabase, Vercel, Stripe, fornecedores de dados, IA, email, Telegram, Apple e Google. O código é entregue sem chaves, sem dados e sem ligação a nenhuma conta.

> Nome interno no código: `stakely` (aparece em nomes de ficheiros, chaves de `localStorage` e metadados). Marca visível: **EPC Analytics**.

## Índice

1. [Stack e arquitetura](#1-stack-e-arquitetura)
2. [Estrutura de pastas](#2-estrutura-de-pastas)
3. [Contas e serviços necessários](#3-contas-e-serviços-necessários)
4. [Valores a personalizar no código](#4-valores-a-personalizar-no-código)
5. [Instalação passo a passo](#5-instalação-passo-a-passo)
6. [Variáveis de ambiente e segredos](#6-variáveis-de-ambiente-e-segredos)
7. [Backend: Edge Functions, base de dados e crons](#7-backend-edge-functions-base-de-dados-e-crons)
8. [Pagamentos (Stripe)](#8-pagamentos-stripe)
9. [Apps móveis (iOS e Android)](#9-apps-móveis-ios-e-android)
10. [Funcionalidades](#10-funcionalidades)
11. [Painel de administração](#11-painel-de-administração)
12. [Operação e manutenção](#12-operação-e-manutenção)
13. [Limitações conhecidas](#13-limitações-conhecidas)

---

## 1. Stack e arquitetura

| Camada | Tecnologia |
|---|---|
| Frontend | React 19 + TypeScript + Vite + Tailwind CSS + React Router 7 + Recharts |
| Alojamento web | Vercel (site estático + 3 funções edge em `api/`) |
| Backend | Supabase (Postgres, Auth, Edge Functions em Deno, pg_cron, pg_net) |
| Pagamentos | Stripe (subscrições mensais + pagamentos únicos MB WAY/Multibanco) |
| Dados de futebol | Sportmonks (principal) + API-Football (odds e complementos) + ESPN (odds de reserva, sem chave) |
| IA | Cadeia de fornecedores: Groq, Cerebras, Mistral, OpenRouter, Gemini; Anthropic opcional |
| Mobile | iOS via Capacitor (build no GitHub Actions) · Android via TWA (Trusted Web Activity) |
| Email | Brevo (alternativas suportadas: Resend ou SMTP) |
| Notificações | Web Push (VAPID) e bot de Telegram |

```
 Browser / PWA / App iOS (Capacitor) / App Android (TWA)
        │
        ├── ficheiros estáticos ─────────────► Vercel (dist/)
        ├── /api/football, /api/chat ────────► Vercel Edge (cache CDN) ──► Supabase
        ├── supabase-js (Auth, tabelas, RPC) ► Supabase Postgres (RLS)
        └── functions/v1/* ──────────────────► Supabase Edge Functions (Deno)
                                                  ├── Sportmonks / API-Football / ESPN
                                                  ├── Fornecedores de IA
                                                  ├── Stripe
                                                  ├── Brevo (email) · Telegram · Web Push
                                                  └── pg_cron chama funções periodicamente
 Stripe ── webhook ──► functions/v1/stripe-webhook
 Telegram ─ webhook ─► /api/telegram (Vercel) ──► functions/v1/telegram-webhook
```

Princípios do desenho:

- **As chaves dos serviços externos nunca chegam ao browser.** Os dados de futebol, a IA e os pagamentos passam sempre por uma Edge Function.
- **Cache em duas camadas.**
  - A CDN da Vercel (`api/football.ts`, `api/chat.ts`) responde à maioria dos pedidos repetidos.
  - A tabela `api_cache` guarda as respostas das APIs externas.
  - Assim, os picos de tráfego não esgotam as quotas das APIs pagas.
- **Tudo o que envolve dinheiro, planos ou pontos é decidido no servidor** (service role): checkout, plano ativo, fichas e cartas do jogo, liquidação de tips. O frontend só mostra os resultados.
- **Row Level Security (RLS)** em todas as tabelas de utilizador. Um trigger impede que o próprio utilizador altere os campos de plano e de admin.
- **O motor de previsão corre no cliente** (`src/lib/engine.ts`). A IA apenas escolhe e comenta mercados da lista do motor; o preço (probabilidade, odd justa, valor) é sempre o do motor.

## 2. Estrutura de pastas

```
api/                    Funções edge da Vercel
  football.ts           Proxy com cache CDN para a função `football`
  chat.ts               Chat da comunidade servido pela CDN (polling barato em vez de Realtime)
  telegram.ts           Recebe o webhook do Telegram e reencaminha-o para o Supabase
src/
  App.tsx, main.tsx     Rotas e arranque
  pages/                Uma página por rota (Dashboard, Bets, Games, Admin, Pro, …)
  components/           Componentes de UI (cartões, modais, gráficos, ficha de jogo, chat…)
  context/              Contextos React (sessão, banca, preferências)
  lib/                  Lógica sem UI
    engine.ts, poisson.ts       Motor de previsão
    football.ts, sportmonks.ts, odds.ts, live.ts   Acesso a dados de futebol
    ai.ts, aiPre.ts             Pedidos de análise à IA
    billing.ts, premium.ts      Planos e compras (inclui a constante SALES_OPEN)
    chat.ts, support.ts         Chat e apoio ao cliente
    ledger.ts, tipLog.ts        Registo e histórico de tips
    theme.ts, updates.ts        Temas sazonais e modal "Novidades"
    native.ts, nativeAuth.ts    Integração com a app iOS (Capacitor)
  career/, game/        Modos "Carreira" e "Craques"
public/                 Ícones, manifest PWA, service worker (sw.js), imagens do guia, vídeos,
                        stakely.apk e .well-known/assetlinks.json (Android)
assets/                 Imagens-fonte para gerar ícones e splash nativos
ios/                    Projeto Xcode do Capacitor
supabase/
  functions/            Edge Functions (uma pasta por função) + _shared/ (código comum)
  migrations/           Esquema SQL numerado (0001 → 0040; não existe 0026)
  seed_demo.sql         Dados de demonstração (opcional)
.github/workflows/ios.yml  Build iOS e envio para o TestFlight
capacitor.config.ts     Configuração da app nativa
vercel.json             Rewrites da SPA e cabeçalhos do APK e do assetlinks
.env.example            Modelo das variáveis do frontend
```

## 3. Contas e serviços necessários

| Serviço | Obrigatório | Para quê | Notas |
|---|---|---|---|
| **Supabase** | sim | Base de dados, autenticação, Edge Functions, crons | O plano Pro é recomendado em produção (sem pausa por inatividade, mais recursos) |
| **Vercel** | sim | Alojamento do site e funções `api/` | |
| **Sportmonks** | sim | Jogos, estatísticas, ao vivo, plantéis | O código foi feito para o plano **Growth**. Alguns add-ons (TV, ausências, meteorologia, equipa da semana) dependem do plano contratado |
| **API-Football** | sim | Odds e dados complementares | Plano pago recomendado. O limite diário tem de bater certo com `APIFOOTBALL_DAILY_LIMIT` |
| **Stripe** | para vender planos | Subscrições e pagamentos únicos | |
| **Groq e/ou Cerebras** | para a IA | Análises com IA | Têm plano gratuito. Mistral, OpenRouter, Gemini e Anthropic são opcionais |
| **Brevo** (ou Resend/SMTP) | para emails | Emails do admin e das Apostas Premium | Requer um remetente ou domínio verificado |
| **Telegram (BotFather)** | opcional | Bot de alertas ao vivo | |
| **Google Cloud** | opcional | Login com Google (OAuth) | |
| **Apple Developer** | só para iOS | App iOS e "Iniciar sessão com a Apple" | |
| **GitHub** | só para iOS | Build iOS automático (GitHub Actions, macOS) | |
| **Google Play Console** | opcional | Publicar a app Android | O APK também pode ser distribuído pelo próprio site |

## 4. Valores a personalizar no código

O código ainda tem alguns valores do ambiente original escritos diretamente nos ficheiros. **Têm de ser substituídos antes do primeiro deploy.**

| Ficheiro | O que está lá | Substituir por |
|---|---|---|
| `api/chat.ts`, `api/football.ts`, `api/telegram.ts` | URL do projeto Supabase original (`https://lvhwobfsqizszebrksub.supabase.co/…`) | `https://<NOVO_REF>.supabase.co/…` |
| `supabase/migrations/0010_pool_cron.sql`, `0028_ledger.sql`, `0039_chat_tips_settle.sql` | URL do Supabase original e a chave anónima antiga no `Authorization: Bearer …` dos crons | Novo URL e nova chave anónima (pública). Fazer **antes** de correr as migrações |
| `src/lib/native.ts` | `SITE_URL` (domínio do site) | Domínio novo |
| `supabase/functions/_shared/premium.ts` | `SITE` (link nos emails das Apostas Premium) | Domínio novo |
| `supabase/functions/billing/index.ts`, `supabase/functions/premium/index.ts` | `SITES` (lista de domínios aceites no regresso do checkout) | Domínio(s) novo(s). O `APP_URL` tem prioridade, mas convém manter a lista correta |
| `src/pages/Privacy.tsx` | `CONTACT` (email de contacto na Política de Privacidade) | Email do novo responsável. **Rever também o texto legal** |
| `src/components/OtherLinks.tsx`, `src/pages/Premium.tsx` | Link do grupo de Telegram gratuito | Link do grupo próprio, ou remover |
| `supabase/functions/_shared/push.ts` | Email por omissão do `VAPID_SUBJECT` | Basta definir o segredo `VAPID_SUBJECT` |
| `capacitor.config.ts`, `ios/App/App.xcodeproj/project.pbxproj`, `ios/App/App/Info.plist`, `src/lib/native.ts` (`AUTH_CALLBACK`), `src/lib/nativeAuth.ts`, `src/lib/supabase.ts`, `supabase/functions/_shared/applesignin.ts`, `.github/workflows/ios.yml` | Bundle ID / esquema `app.stakely` | Bundle ID próprio (ex.: `com.empresa.epc`). Necessário porque o ID original pertence a outra conta Apple |
| `public/stakely.apk`, `public/.well-known/assetlinks.json` | APK Android e impressão digital (SHA-256) da assinatura original | Gerar uma app Android própria (ver [secção 9](#9-apps-móveis-ios-e-android)) ou apagar os dois ficheiros |
| `src/lib/billing.ts` | `SALES_OPEN = false` (compras desligadas) | `true` quando o Stripe estiver configurado (ver [secção 8](#8-pagamentos-stripe)) |

Para confirmar que não ficou nada para trás:

```bash
grep -rn "lvhwobfsqizszebrksub\|epc-analytics-app.vercel.app\|app\.stakely" --exclude-dir=node_modules .
```

## 5. Instalação passo a passo

Requisitos locais: **Node.js 20+** e npm. O Supabase CLI corre por `npx`, por isso não precisa de instalação.

### 5.1 Código

```bash
npm install
cp .env.example .env
```

### 5.2 Projeto Supabase

1. Criar um projeto novo em supabase.com e anotar:
   - o **Project ref** (o código no URL do projeto);
   - a **anon key**;
   - o **URL**.
2. Fazer as substituições da [secção 4](#4-valores-a-personalizar-no-código), sobretudo nas 3 migrações com crons.
3. Aplicar o esquema:

   ```bash
   npx supabase login
   npx supabase link --project-ref <REF>
   npx supabase db push
   ```

   Em alternativa, correr os ficheiros de `supabase/migrations/` **por ordem numérica** no SQL Editor.
   > Estas migrações foram aplicadas uma a uma ao longo do desenvolvimento. Nunca foram testadas de seguida num projeto vazio. Se alguma falhar, corrigir o erro e continuar a partir dessa.
4. Em Database → Extensions, confirmar que `pg_cron` e `pg_net` estão ativas. As migrações tentam ativá-las.

### 5.3 Autenticação (Authentication → Providers / URL Configuration)

- **Email:** ativar, com magic link.
- **Google** (opcional): criar credenciais OAuth no Google Cloud. O redirect URI é `https://<REF>.supabase.co/auth/v1/callback`.
- **Apple** (opcional, necessário para a app iOS): Services ID e chave Sign in with Apple.
- **Site URL:** o domínio de produção.
- **Redirect URLs:** o domínio de produção, `http://localhost:5173` e o esquema da app iOS (`<bundle-id>://auth-callback`).

### 5.4 Segredos das Edge Functions

Definir os segredos da [secção 6.3](#63-segredos-das-edge-functions-supabase), no Dashboard (Edge Functions → Secrets) ou pela linha de comandos:

```bash
npx supabase secrets set SPORTMONKS_TOKEN=... APIFOOTBALL_KEY=... --project-ref <REF>
```

### 5.5 Publicar as Edge Functions

```bash
npx supabase functions deploy football ai-tips billing premium ledger admin account alerts-cron telegram-webhook game --project-ref <REF> --use-api
npx supabase functions deploy stripe-webhook --no-verify-jwt --project-ref <REF> --use-api
```

O `stripe-webhook` é a **única** função publicada sem verificação de JWT. O Stripe não envia JWT; em vez disso, a função valida a assinatura do Stripe com `STRIPE_WEBHOOK_SECRET`.

As restantes funções mantêm a verificação de JWT:
- o Telegram entra por `api/telegram.ts`, que acrescenta a chave anónima;
- os crons enviam a chave anónima.

### 5.6 Primeiro administrador

1. Criar uma conta na app.
2. No SQL Editor, correr:

```sql
update public.profiles set is_admin = true
where id = (select id from auth.users where email = '<email-do-admin>');
```

### 5.7 Site (Vercel)

1. Criar um projeto na Vercel a partir do repositório.
   - Framework: **Vite**
   - Build: `npm run build`
   - Output: `dist`
2. Definir as variáveis de ambiente da [secção 6.2](#62-vercel-settings--environment-variables).
3. Fazer deploy. Opcionalmente, ligar um domínio próprio.
4. Atualizar o segredo `APP_URL` e as Redirect URLs do Auth com o domínio final.

Para deploy manual, sem Git: `npx vercel link` e depois `npx vercel --prod`.

> O build da Vercel pode mostrar um aviso de TypeScript em `api/telegram.ts` (tipos de `process`). Não afeta o funcionamento.

### 5.8 Stripe

Ver a [secção 8](#8-pagamentos-stripe).

### 5.9 Telegram (opcional)

1. Criar o bot no @BotFather.
2. Definir os segredos `TELEGRAM_BOT_TOKEN` e `TELEGRAM_WEBHOOK_SECRET` (um texto aleatório).
3. No `.env` e na Vercel, definir `VITE_TELEGRAM_BOT=<username-sem-@>`.
4. Registar o webhook, que aponta para a Vercel:

   ```
   https://api.telegram.org/bot<TOKEN>/setWebhook?url=https://<DOMINIO>/api/telegram&secret_token=<TELEGRAM_WEBHOOK_SECRET>
   ```

### 5.10 Crons

Ver a [secção 7.3](#73-crons-pg_cron). O cron dos alertas ao vivo é agendado à mão.

### 5.11 Correr localmente

```bash
npm run dev       # http://localhost:5173 (usa o Supabase indicado no .env)
npm run build     # build de produção em dist/
```

## 6. Variáveis de ambiente e segredos

### 6.1 Frontend (`.env` local e build)

As variáveis `VITE_*` ficam incluídas no JavaScript público. **Só podem conter valores públicos.**

| Variável | Obrigatória | Descrição |
|---|---|---|
| `VITE_SUPABASE_URL` | sim | `https://<REF>.supabase.co` |
| `VITE_SUPABASE_ANON_KEY` | sim | Chave anónima (pública) |
| `VITE_TELEGRAM_BOT` | não | Username do bot, sem `@` |
| `VITE_VAPID_PUBLIC_KEY` | não | Chave pública VAPID (par da `VAPID_PRIVATE_KEY`) |
| `VITE_APIFOOTBALL_SEASON` | não | Força uma época da API-Football (só para testes) |

### 6.2 Vercel (Settings → Environment Variables)

| Variável | Descrição |
|---|---|
| todas as `VITE_*` acima | Usadas no build |
| `SUPABASE_ANON_KEY` | Chave anónima, usada por `api/telegram.ts` |

### 6.3 Segredos das Edge Functions (Supabase)

`SUPABASE_URL` e `SUPABASE_SERVICE_ROLE_KEY` são injetadas automaticamente pelo Supabase.

**Dados de futebol**

| Segredo | Descrição |
|---|---|
| `SPORTMONKS_TOKEN` | Token da Sportmonks |
| `APIFOOTBALL_KEY` | Chave da API-Football (**só no servidor**) |
| `APIFOOTBALL_DAILY_LIMIT` | Teto diário de pedidos. Deve ser igual ou inferior ao do plano contratado |
| `APIFOOTBALL_RESERVE` | Margem de pedidos reservada dentro do teto |

**Stripe**

| Segredo | Descrição |
|---|---|
| `STRIPE_SECRET_KEY` | Chave secreta |
| `STRIPE_WEBHOOK_SECRET` | Segredo de assinatura do webhook (`whsec_…`) |
| `STRIPE_PRICE_PRO`, `STRIPE_PRICE_MASTER`, `STRIPE_PRICE_ELITE` | IDs dos preços mensais |
| `STRIPE_PORTAL_CONFIG` | (opcional) ID de uma configuração do Customer Portal |
| `APP_URL` | Domínio do site (para os redirecionamentos do checkout) |
| `SALES_OPEN` | `1` = compras abertas. Ausente ou outro valor = fechadas |

**IA**

| Segredo | Descrição |
|---|---|
| `GROQ_API_KEY` (e `_2` … `_9`) | Contas Groq, usadas em rotação |
| `CEREBRAS_API_KEY` (e `_2` … `_9`) | Contas Cerebras |
| `MISTRAL_API_KEY`, `OPENROUTER_API_KEY`, `GEMINI_API_KEY` | Fornecedores de reserva (opcionais) |
| `ANTHROPIC_API_KEY`, `CLAUDE_MODEL` | Opcional: Claude como fornecedor |
| `GROQ_MODELS`, `CEREBRAS_MODELS`, `MISTRAL_MODELS`, `GEMINI_MODELS`, `GEMINI_URL` | Opcional: substituir os modelos por omissão |
| `AI_ORDER` | Ordem dos fornecedores |
| `AI_DUAL` | Ativa a "2.ª opinião" (dois fornecedores em paralelo) |
| `AI_DAILY_LIMIT`, `AI_USER_DAILY`, `AI_PAID_DAILY`, `AI_TPM` | Tetos: total por dia, por utilizador, por utilizador pago, tokens/minuto |

**Email**

| Segredo | Descrição |
|---|---|
| `BREVO_API_KEY` | Envio de emails |
| `EMAIL_FROM`, `EMAIL_NAME` | Remetente verificado e nome a apresentar |
| `RESEND_API_KEY` ou `SMTP_HOST`, `SMTP_USER`, `SMTP_PASS` | Alternativas ao Brevo |

**Telegram, push e crons**

| Segredo | Descrição |
|---|---|
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET` | Bot de alertas |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | Web Push. Gerar com `npx web-push generate-vapid-keys`. O subject é `mailto:<email>` |
| `CRON_SECRET` | Segredo do cron dos alertas (cabeçalho `x-cron-secret`) |
| `ALERTS_ENABLED` | `true` liga a avaliação dos bots de alertas |

**Apple (opcional)**

| Segredo | Descrição |
|---|---|
| `APPLE_TEAM_ID`, `APPLE_SIGNIN_KEY_ID`, `APPLE_SIGNIN_KEY_P8` | Revogar o "Iniciar sessão com a Apple" quando a conta é apagada (exigido pela App Store) |

### 6.4 GitHub Actions (build iOS)

Em Repository → Settings → Secrets and variables → Actions, definir:
- `APPLE_TEAM_ID`;
- `ASC_ISSUER_ID`, `ASC_KEY_ID` e `ASC_KEY_P8` (chave da App Store Connect API);
- `VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY`.

## 7. Backend: Edge Functions, base de dados e crons

### 7.1 Edge Functions

| Função | Para quê | Ações principais (`{ action }` no corpo) |
|---|---|---|
| `football` | Proxy das APIs de futebol: whitelist de endpoints, cache `api_cache`, teto diário | `path` + parâmetros |
| `ai-tips` | Análise por IA (pré-jogo e ao vivo), com streaming SSE e cache por conteúdo | modos `pre` / `live` |
| `billing` | Preços, checkout de subscrição, pagamento único, portal, cancelar/retomar, sincronizar | `prices`, `buy`, `portal`, `cancel`, `resume`, `sync` |
| `stripe-webhook` | Eventos do Stripe → atualiza o plano do utilizador | (webhook) |
| `premium` | Venda de "Apostas Premium" à unidade | `checkout`, `confirm`, `state` |
| `ledger` | Regista e liquida as tips do motor, da IA e do chat; calcula o desempenho | `record`, `settle`, `closing`, `chat-settle` |
| `admin` | Operações do painel admin (só `is_admin`) | `users`, `buyers`, `set-user`, `extend`, `email`, `prices`, `set-price`, `premium-*` |
| `account` | Gestão da conta (apagar, ligação Apple) | `apple-link`, … |
| `alerts-cron` | Avalia os bots de alertas ao vivo e envia Telegram/push | (cron) |
| `telegram-webhook` | Comandos do bot de Telegram | (webhook) |
| `game` | Jogo de cartas "Craques" e "Carreira" | várias |

O código partilhado está em `supabase/functions/_shared/`: clientes de Sportmonks, API-Football e ESPN, cache, Stripe, email, push, liquidação de apostas, etc.

### 7.2 Base de dados

| Área | Tabelas |
|---|---|
| Utilizadores | `profiles` (plano, `pro_plan`, `pro_until`, `is_admin`, preferências), `app_settings` |
| Banca | `bankrolls`, `bets` (com `legs` para múltiplas), `bankroll_movements`, `saved_filters`, `user_lists`, `favorites` |
| Tips / modelo | `tip_logs`, `ledger`, `ledger_perf`, `ledger_weights` |
| Alertas | `alert_rules`, `alert_hits`, `push_subscriptions` |
| Comunidade | `chat_messages`, `chat_reactions`, `tactic_boards` |
| Apoio | `support_tickets`, `support_messages`, `support_agents` |
| Premium | `premium_tips`, `premium_purchases` |
| Jogo | `game_profiles`, `game_cards`, `game_packs`, `game_players`, `game_matches`, `game_seasons`, `game_careers` |
| Infraestrutura | `api_cache`, `api_usage`, `page_views`, `page_leaves` (tráfego), `apple_tokens` |

Alterações futuras ao esquema: criar um ficheiro novo em `supabase/migrations/` com o número seguinte e aplicá-lo com `npx supabase db push` ou no SQL Editor.

### 7.3 Crons (pg_cron)

Criados pelas migrações. O URL e a chave têm de ser substituídos antes, ver a [secção 4](#4-valores-a-personalizar-no-código).

| Nome | Frequência | O que faz |
|---|---|---|
| `ledger-settle` | a cada 30 min | Liquida as tips do motor e da IA |
| `ledger-weights` | diário, 05:17 | Recalcula os pesos por mercado |
| `ledger-perf` | de 6 em 6 h | Atualiza as estatísticas de desempenho |
| `chat-tips-settle` | de hora a hora (minuto 7) | Liquida as tips publicadas no chat |
| `craques-pool` | desativado pela migração 0024 | Construía a base de jogadores do jogo |

O cron dos **alertas ao vivo** é agendado à mão, e só se houver quota de API suficiente. Gasta até 1 pedido por minuto mais a liquidação.

```sql
select cron.schedule('stakely-alerts', '* * * * *', $$
  select net.http_post(
    url := 'https://<REF>.supabase.co/functions/v1/alerts-cron',
    headers := '{"Content-Type":"application/json","Authorization":"Bearer <ANON_KEY>","x-cron-secret":"<CRON_SECRET>"}'::jsonb
  );
$$);
```

Para ver o estado dos crons: `select jobname, schedule, active from cron.job;`

### 7.4 Proteção das quotas de API

- Todos os pedidos de dados de futebol passam pela função `football`, que tem whitelist, cache partilhada e teto diário. Quando o teto é atingido, a função devolve a última resposta em cache.
- A CDN da Vercel (`api/football.ts`) guarda cada resposta entre alguns segundos (dados ao vivo) e várias horas (dados estáticos).
- **Nunca** chamar as APIs de futebol diretamente a partir do cliente.

## 8. Pagamentos (Stripe)

### 8.1 Modelo

- **Subscrições mensais** com três planos: **PRO**, **MASTER** e **ELITE**.
- **Preços por período** (mensal, trimestral, anual), geridos em Admin → Preços. Esta área cria os preços diretamente no Stripe.
- **Pagamento único** com MB WAY ou Multibanco: dá o plano até uma data, sem renovação automática.
- **Apostas Premium:** compras avulsas de tips.
- Os pagamentos são feitos **apenas na web**. A app iOS não vende planos (não usa In-App Purchase).

### 8.2 Configuração

1. No Stripe, criar **3 produtos** (PRO, MASTER, ELITE), cada um com um preço mensal recorrente em EUR.
2. Copiar os IDs `price_…` para `STRIPE_PRICE_PRO`, `STRIPE_PRICE_MASTER` e `STRIPE_PRICE_ELITE`. Definir também `STRIPE_SECRET_KEY` e `APP_URL`.
3. Criar o webhook em Developers → Webhooks:
   - URL: `https://<REF>.supabase.co/functions/v1/stripe-webhook`
   - Eventos: `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`, `invoice.paid`, `invoice.payment_failed`
   - Copiar o signing secret para `STRIPE_WEBHOOK_SECRET`.
4. Em Settings → Payment methods, ativar **MB WAY** e **Multibanco** se quiser o pagamento único.
5. Em Settings → Billing → Customer portal, ativar o portal. Rever se os clientes podem mudar de plano.
6. Atualizar os textos dos preços (`eur`) em `supabase/functions/_shared/stripe.ts`, se forem diferentes. O valor cobrado é sempre o do Stripe; este campo só serve para os textos.

### 8.3 Abrir e fechar as vendas

O código é entregue com **as compras fechadas**. Para abrir:

```bash
npx supabase secrets set SALES_OPEN=1 --project-ref <REF>
# em src/lib/billing.ts: export const SALES_OPEN = true;   → novo deploy na Vercel
```

Para fechar, fazer o inverso. Com as vendas fechadas:
- a página PRO mostra "Planos indisponíveis de momento";
- o servidor recusa os checkouts;
- sincronizar, cancelar, retomar e o portal continuam a funcionar;
- as subscrições já existentes continuam a renovar.

Testar primeiro em **modo de teste** do Stripe: chaves `sk_test_…` e cartão `4242 4242 4242 4242`.

## 9. Apps móveis (iOS e Android)

### 9.1 iOS (Capacitor)

1. Trocar o bundle ID `app.stakely` em todos os ficheiros da [secção 4](#4-valores-a-personalizar-no-código).
2. Na Apple Developer:
   - criar o App ID com "Sign in with Apple";
   - criar a app na App Store Connect;
   - criar uma chave da App Store Connect API.
3. Definir os segredos do GitHub Actions ([secção 6.4](#64-github-actions-build-ios)).
4. O workflow `.github/workflows/ios.yml` corre em cada push e também à mão (Actions → Run workflow). A opção "testflight" envia a build para o TestFlight. Não é preciso Mac.
5. Para trabalhar num Mac local: `npm run build && npx cap sync ios && npx cap open ios`.
6. Ícones e splash: as fontes estão em `assets/`. Para os gerar: `npx capacitor-assets generate --ios`.

A app iOS usa o mesmo backend. O login com Google e os links de email regressam à app pelo esquema `<bundle-id>://auth-callback`, que tem de constar das Redirect URLs do Supabase.

### 9.2 Android (TWA)

A app Android é uma **Trusted Web Activity**: abre o site em ecrã completo, sem barra do browser. O projeto Android **não está incluído**. Gera-se em poucos minutos com o [Bubblewrap](https://github.com/GoogleChromeLabs/bubblewrap):

```bash
npx @bubblewrap/cli init --manifest https://<DOMINIO>/manifest.webmanifest
npx @bubblewrap/cli build
```

Depois:

1. **Guardar bem a keystore** criada pelo Bubblewrap. Sem ela não é possível publicar atualizações.
2. Atualizar `public/.well-known/assetlinks.json` com o `package_name` e o SHA-256 da nova assinatura (`keytool -list -v -keystore <keystore>`). Sem isto, a app mostra a barra do browser.
3. Substituir `public/stakely.apk` pelo APK novo, se quiser distribuí-lo pelo site, ou publicar na Google Play.

## 10. Funcionalidades

| Rota | Página | Descrição |
|---|---|---|
| `/` | Painel | Resumo da banca, Top 5 de tips (pré-jogo e "agora"), atalhos |
| `/banca` | Banca | Registo de apostas (simples, múltiplas, bet builder), filtros, depósitos e levantamentos. Inclui "colar boletim" para importar apostas |
| `/evolucao` | Evolução | Gráficos da evolução da banca |
| `/jogos` | Jogos | Jogos de todas as ligas e ficha de jogo com estatísticas, ao vivo, odds e "Forçar mercado" |
| `/multiplas` | Múltiplas | Sugestão e montagem de múltiplas |
| `/previsoes` | Previsões | Previsões do motor por jogo |
| `/value-bets` | Value Bets | Apostas em que a odd do mercado está acima da odd justa do motor |
| `/construtor` | Construtor | Bet builder assistido |
| `/live`, `/planeamento-live` | Ao vivo | Entrada ao vivo e planeamento de apostas live |
| `/bots` | Bots | Alertas automáticos ao vivo, por Telegram ou push |
| `/diagnostico` | Diagnóstico | Pontos fortes e fracos do histórico do utilizador |
| `/comunidade` | Comunidade | Ranking, desafio do mês, troféus e chat com tips (só escreve quem tem plano ou é admin) |
| `/premium` | Premium | Apostas Premium compradas à unidade |
| `/craques`, `/carreira` | Jogo | Jogo de cartas com jogadores reais e modo carreira |
| `/apoio` | Apoio | Pedidos de apoio ao cliente |
| `/pro` | PRO | Planos e subscrição |
| `/definicoes` | Definições | Odd mínima, mercados escondidos, casa de apostas, tema, conta |
| `/admin/:tab` | Admin | Ver a [secção 11](#11-painel-de-administração) |

**Motor e IA**

- **Motor** (`src/lib/engine.ts`, `poisson.ts`):
  - usa um modelo de golos para obter, por mercado, a probabilidade, a odd justa, o valor (edge) e a fiabilidade;
  - ajusta-se ao histórico através de `ledger_weights`.
- **IA** (`ai-tips`): dá uma segunda leitura do jogo e escolhe 0–4 mercados da lista do motor.
- Os históricos do motor e da IA são **separados** e aparecem na app. Os mercados com mau desempenho acumulado recebem avisos automáticos ("pé atrás", "evitar").

**Planos.** PRO, MASTER e ELITE desbloqueiam funcionalidades por níveis. O nível de cada funcionalidade está definido no código (componente `ProGate` e verificações nas páginas). Os admins não recebem plano automaticamente.

## 11. Painel de administração

Disponível em `/admin`, só para contas com `profiles.is_admin = true` (ver [5.6](#56-primeiro-administrador)).

| Separador | O que permite |
|---|---|
| **Utilizadores** | Três vistas (cartões, tabela, compacta). Filtros por plano, admins, data de registo, "Compraram" e "Plano de oferta". Dar ou retirar planos à mão. Adicionar tempo a uma subscrição. Enviar email (BCC, com anexos) às contas filtradas |
| **Apoio** | Responder aos pedidos de apoio |
| **Preços** | Ver e alterar os preços dos planos por período (cria os preços no Stripe) |
| **Premium** | Criar, editar e apagar Apostas Premium e definir o preço |
| **Tips do modelo** | Histórico e desempenho das tips do motor e da IA. Adicionar tips ao histórico e alterar o estado à mão |
| **Tráfego** | Visitas, páginas e pessoas (com filtro de bots) |

## 12. Operação e manutenção

- **Publicar uma novidade na app:** acrescentar uma entrada no topo de `src/lib/updates.ts`, com um `id` maior do que o anterior. Cada utilizador vê-a uma vez no modal "Novidades".
- **Temas sazonais** (Neve, Natal, Halloween): estão em `src/lib/theme.ts`. Cada utilizador escolhe o seu no menu do canto superior direito.
- **Consumo das APIs:** ver as tabelas `api_usage` e `api_cache`. O teto diário define-se em `APIFOOTBALL_DAILY_LIMIT`.
- **Dados de demonstração:** `supabase/seed_demo.sql` cria apostas de exemplo na primeira banca. Só deve ser usado para testes; o próprio ficheiro explica como apagar os dados.
- **Verificar um deploy:** abrir o site com `?x=<número aleatório>` para evitar a cache do browser e da CDN.
- **Logs:** Supabase → Edge Functions → Logs. Vercel → Deployments → Functions.

## 13. Limitações conhecidas

- **Realtime do Supabase:** num teste de carga, cortou ligações a partir de ~350. Por isso o chat é lido por polling através da CDN (`api/chat.ts`). Para mais escala, evitar acrescentar funcionalidades que dependam de Realtime.
- **Dependência da Sportmonks:** sem um plano ativo, os jogos, as estatísticas e o ao vivo deixam de funcionar. Os add-ons não contratados devolvem erro 403 e as secções que dependem deles ficam sem dados.
- **IA gratuita:** os fornecedores gratuitos têm limites por minuto e por dia. Quando todos se esgotam, a análise com IA fica indisponível até ao dia seguinte. Para garantir disponibilidade, usar uma chave paga (por exemplo, `ANTHROPIC_API_KEY`).
- **Pagamentos em criptomoeda:** não implementados.
- **Política de Privacidade** (`src/pages/Privacy.tsx`): o texto foi escrito para o titular original. O novo responsável deve revê-lo, de preferência com apoio jurídico (RGPD).
