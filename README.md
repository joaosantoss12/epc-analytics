# EPC Analytics (projeto "Stakely")

Aplicação web (PWA) e app móvel de **gestão de banca de apostas desportivas, estatística de futebol, previsões e tips com IA, alertas ao vivo, comunidade com chat e jogo de cartas ("Craques")**.

- Produção: https://epc-analytics-app.vercel.app (também servida em `stakely-alpha.vercel.app`)
- Nome interno do código/repositório: `stakely` · Marca visível: **EPC Analytics**

## Stack em 30 segundos

| Camada | Tecnologia |
|---|---|
| Frontend | React 19 + TypeScript + Vite + Tailwind CSS + React Router 7 + Recharts |
| Alojamento web | Vercel (site estático + 3 funções edge em `api/`) |
| Backend | Supabase (Postgres, Auth, Edge Functions em Deno, pg_cron) |
| Pagamentos | Stripe (subscrições + pagamentos únicos MB WAY/Multibanco) |
| Dados de futebol | Sportmonks (principal) + API-Football (odds e complementos) + ESPN (reserva de odds) |
| IA | Cadeia de fornecedores gratuitos (Groq, Cerebras, Mistral, OpenRouter, Gemini; Anthropic opcional) |
| Mobile | iOS via Capacitor (build no GitHub Actions) · Android via TWA (projeto separado) |
| Email | Brevo (alternativas suportadas: Resend, SMTP) |

## Arranque rápido (desenvolvimento local)

Requisitos: Node.js 20+ e npm.

```bash
npm install
cp .env.example .env      # preencher VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY
npm run dev               # http://localhost:5173
```

Build de produção: `npm run build` (gera `dist/`).

O frontend local fala com o projeto Supabase indicado no `.env`. Não é preciso correr o Supabase localmente.


## Regras importantes

1. **Nunca** colocar chaves secretas no `.env` do frontend. Só as variáveis `VITE_*` vão para o browser, e são públicas por natureza. As restantes chaves ficam como segredos do Supabase (ver [Configuração](#4-configuração-variáveis-e-segredos)).
2. A quota da API-Football é limitada. Todos os pedidos passam pela função `football`, que tem cache e um teto diário. Não chamar a API diretamente do cliente.
3. **As compras de planos estão fechadas** desde 2026-12-04. Para as reabrir, ver [Pagamentos](#vendas-fechadas--como-reabrir).

## Índice
1. [Passagem do projeto](#1-passagem-do-projeto)
2. [Arquitetura](#2-arquitetura)
3. [Funcionalidades](#3-funcionalidades)
4. [Configuração: variáveis e segredos](#4-configuração-variáveis-e-segredos)
5. [Backend (Supabase)](#5-backend-supabase)
6. [Pagamentos (Stripe)](#6-pagamentos-stripe)
7. [Deploy](#7-deploy)
8. [Painel de administração](#8-painel-de-administração)


---

## 1. Passagem do projeto

### 1. Contas e serviços a transferir (ou recriar)

| Serviço | O que existe hoje | Ação para o cliente |
|---|---|---|
| **GitHub** | Repositório `epc-analytics` (antigo `stakely`) | Transferir o repositório, ou fazer fork/cópia para a organização do cliente |
| **Vercel** | Projeto `stakely` (domínios `epc-analytics-app.vercel.app`, `stakely-alpha.vercel.app`) | Transferir o projeto para a equipa do cliente, ou criar um novo e ligar o repositório. Configurar as variáveis de ambiente |
| **Supabase** | Projeto `lvhwobfsqizszebrksub` | Transferir o projeto para a organização do cliente (Project Settings → Transfer). Assim a base de dados, os utilizadores e os segredos mantêm-se |
| **Stripe** | Conta em modo live com produtos e preços | Transferir a conta ou recriar tudo (ver [Pagamentos (Stripe)](#passagem-de-conta-stripe)) |
| **Sportmonks** | Plano Growth (trial até 2026-12-08) | Contratar o plano na conta do cliente e atualizar `SPORTMONKS_TOKEN` |
| **API-Football** | Plano PRO | Contratar na conta do cliente e atualizar `APIFOOTBALL_KEY` e `APIFOOTBALL_DAILY_LIMIT` |
| **IA** (Groq, Cerebras, Mistral…) | Contas gratuitas | Criar contas próprias e atualizar as `*_API_KEY` |
| **Brevo** | Conta de envio de email (chave temporária) | Criar conta, verificar o remetente/domínio e atualizar `BREVO_API_KEY` e `EMAIL_FROM` |
| **Telegram** | Bot de alertas | Transferir o bot (BotFather → Transfer ownership) ou criar outro e atualizar o token e o webhook |
| **Apple Developer** | App iOS `app.stakely` | Transferir a app na App Store Connect e atualizar os segredos do GitHub Actions |
| **Android** | APK TWA assinado | Receber a keystore e o projeto `STAKELY-ANDROID` |
| **Domínio** | Só subdomínios `vercel.app` | Opcional: ligar um domínio próprio na Vercel e atualizar `APP_URL`, os redirects do Auth e o webhook do Stripe |

### 2. Segredos a entregar por canal seguro (NÃO estão no repositório)

- Valores dos segredos do Supabase listados em [Configuração: variáveis e segredos](#3-segredos-das-edge-functions-do-supabase). Se o projeto Supabase for transferido, os segredos vão com ele. Mesmo assim, recomenda-se **rodar todas as chaves** depois da passagem.
- Ficheiro `.env` local (contém apenas valores públicos `VITE_*`).
- Keystore Android (`android.keystore`) e as respetivas passwords.
- Chave `.p8` da App Store Connect / Sign in with Apple.
- Use um gestor de passwords ou um cofre partilhado. **Não** enviar segredos por email ou chat.

### 3. Pendentes conhecidos

- **Vendas fechadas:** ver [Pagamentos (Stripe)](#vendas-fechadas--como-reabrir).
- **Subscrições ativas** continuam a renovar até serem canceladas no Stripe.
- **Migração 0012** (`apple_tokens`) não aplicada: a revogação do "Sign in with Apple" ao apagar a conta não está ativa.
- **MB WAY / Multibanco:** têm de estar ativos no Stripe Dashboard para o pagamento único funcionar.
- **Chave Brevo** temporária: substituir.
- **Pagamentos em cripto:** não implementados.
- **Sportmonks:** o trial do plano Growth termina em 2026-12-08. Sem plano ativo, os dados ao vivo e as estatísticas deixam de funcionar.
- **Realtime:** o teste de carga mostrou cortes a partir de ~350 ligações. Por isso o chat usa polling pela CDN (`api/chat.ts`) e o Realtime só é usado em casos pontuais.

### 4. Primeiros passos recomendados para a equipa que recebe

1. Ler [Arquitetura](#2-arquitetura).
2. `npm install && npm run dev` com o `.env`.
3. Confirmar o acesso a Supabase, Vercel e Stripe e fazer um deploy de teste.
4. Rodar as chaves e os segredos.
5. Rever os planos das APIs pagas (Sportmonks e API-Football) e os tetos diários.


---

## 2. Arquitetura

### Visão geral

```
 Browser / PWA / App iOS (Capacitor) / App Android (TWA)
        │
        ├── ficheiros estáticos ─────────────► Vercel (dist/)
        ├── /api/football, /api/chat ────────► Vercel Edge (cache CDN) ──► Supabase
        ├── supabase-js (Auth, tabelas, RPC) ► Supabase Postgres (RLS)
        └── functions/v1/* ──────────────────► Supabase Edge Functions (Deno)
                                                  ├── Sportmonks / API-Football / ESPN
                                                  ├── Groq / Cerebras / Mistral / … (IA)
                                                  ├── Stripe
                                                  ├── Brevo (email) · Telegram · Web Push
                                                  └── pg_cron chama funções periodicamente
 Stripe ── webhook ──► functions/v1/stripe-webhook
 Telegram ─ webhook ─► /api/telegram (Vercel) ──► functions/v1/telegram-webhook
```

Princípios do desenho:

- **As chaves de serviços externos nunca chegam ao cliente.** Os dados de futebol, a IA e os pagamentos passam sempre por uma Edge Function.
- **Cache em duas camadas.** A CDN da Vercel (`api/football.ts`, `api/chat.ts`) responde à maioria dos pedidos repetidos. A tabela `api_cache` do Supabase guarda as respostas das APIs externas. O objetivo é aguentar picos de tráfego sem esgotar as quotas.
- **Tudo o que vale dinheiro, planos ou pontos é decidido no servidor** (service role): checkout, plano ativo, fichas e cartas do jogo, liquidação de tips. O frontend apenas apresenta.
- **Segurança na base de dados.** Row Level Security (RLS) em todas as tabelas de utilizador. Um trigger impede que o próprio utilizador altere os campos de plano e de admin.

### Estrutura de pastas

```
api/                    Funções edge da Vercel
  football.ts           Proxy com cache CDN para a função `football` do Supabase
  chat.ts               Chat da comunidade via CDN (polling barato, substitui o Realtime)
  telegram.ts           Recebe o webhook do Telegram e reencaminha-o para o Supabase
src/
  App.tsx, main.tsx     Rotas e arranque
  pages/                Uma página por rota (Dashboard, Bets, Games, Admin, Pro, …)
  components/           Componentes de UI (cartões, modais, gráficos, ficha de jogo, chat…)
  context/              Contextos React (sessão, banca, preferências)
  lib/                  Lógica sem UI:
    engine.ts, poisson.ts   Motor de previsão (modelo de golos, mercados, odd justa, valor)
    football.ts, sportmonks.ts, odds.ts, live.ts   Acesso a dados de futebol
    ai.ts, aiPre.ts         Pedidos de análise à IA
    billing.ts, premium.ts  Planos e compras (inclui SALES_OPEN)
    chat.ts, support.ts     Chat e apoio ao cliente
    ledger.ts, tipLog.ts    Registo e histórico de tips
    theme.ts, updates.ts    Temas sazonais e modal "Novidades"
    native.ts, nativeAuth.ts  Integração Capacitor (iOS)
  career/, game/        Modos "Carreira" e "Craques" (jogo de cartas)
public/                 Ícones, manifest PWA, service worker (sw.js), imagens do guia, vídeos,
                        stakely.apk (APK Android) e .well-known/assetlinks.json (TWA)
assets/                 Fontes dos ícones/splash para gerar os assets nativos (@capacitor/assets)
ios/                    Projeto Xcode do Capacitor
supabase/
  functions/            Edge Functions (uma pasta por função) + _shared/ (código comum)
  migrations/           Esquema SQL numerado (0001 → 0040)
  seed_demo.sql         Dados de demonstração (opcional, só para testes/vídeos)
.github/workflows/ios.yml  Build iOS e envio para TestFlight
capacitor.config.ts     appId `app.stakely`, nome "EPC"
vercel.json             Rewrites da SPA e cabeçalhos do APK e do assetlinks
```

### Fluxos principais

**Autenticação.** Supabase Auth: email/magic link, Google e Apple (iOS). O perfil fica em `profiles` (plano, `pro_until`, `is_admin`, preferências).

**Dados de futebol.** O cliente chama `/api/football?path=…`. A CDN da Vercel guarda a resposta durante alguns segundos ou minutos, consoante o tipo de dados. Depois o pedido segue para a função `football`, que valida o endpoint (whitelist), consulta a cache `api_cache` e só depois chama a Sportmonks ou a API-Football, respeitando o teto diário.

**Previsões.** O motor (`src/lib/engine.ts`) corre no cliente. Calcula probabilidades por mercado, a odd justa e o valor face às odds reais. A IA (`ai-tips`) apenas escolhe e comenta mercados da lista do motor. O preço é sempre o do motor.

**Histórico de tips (ledger).** A função `ledger` regista as tips do motor e da IA, liquida-as depois dos jogos e calcula a taxa de acerto e os pesos por mercado. Corre através de crons.

**Chat.** As mensagens são escritas em `chat_messages` (RLS: só escreve quem tem plano ou é admin). A leitura é feita por `api/chat.ts`, que devolve um "pulso" em cache de 1 s e as últimas 40 mensagens. Assim, milhares de pessoas podem ler sem abrir ligações Realtime.

**Pagamentos.** A função `billing` cria sessões de checkout no Stripe. A função `stripe-webhook` atualiza `profiles.pro_plan/pro_until`. Ver [Pagamentos (Stripe)](#6-pagamentos-stripe).


---

## 3. Funcionalidades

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
| `/admin/:tab` | Admin | Ver [Painel de administração](#8-painel-de-administração) |

### Motor e IA

- **Motor** (`src/lib/engine.ts`, `poisson.ts`): modelo de golos que dá a probabilidade de cada mercado, a odd justa, o valor (edge) e a fiabilidade. É calibrado pelo histórico (`ledger_weights`).
- **IA** (`ai-tips`): dá uma segunda leitura do jogo e escolhe 0–4 mercados da lista do motor. A cadeia de fornecedores gratuitos tem tetos diários.
- Os históricos do motor e da IA são **separados** e públicos na app. Quando um mercado acumula maus resultados, recebe avisos automáticos ("pé atrás", "evitar").

### Planos

Os planos PRO, MASTER e ELITE desbloqueiam funcionalidades por níveis. Os admins não recebem plano automaticamente. O nível exigido por cada funcionalidade está definido no código, junto de cada página ou componente (`ProGate`).


---

## 4. Configuração: variáveis e segredos

> Este documento lista **apenas os nomes** das variáveis. Os valores reais são entregues em separado, por canal seguro. Nunca devem ir para o repositório.

### 1. Frontend (`.env`, local e no projeto Vercel)

As variáveis `VITE_*` são incluídas no JavaScript público. Só podem conter valores públicos.

| Variável | Obrigatória | Descrição |
|---|---|---|
| `VITE_SUPABASE_URL` | sim | URL do projeto Supabase (`https://<ref>.supabase.co`) |
| `VITE_SUPABASE_ANON_KEY` | sim | Chave anónima (pública) do Supabase |
| `VITE_TELEGRAM_BOT` | não | Username do bot de alertas, sem `@` |
| `VITE_VAPID_PUBLIC_KEY` | não | Chave pública VAPID das notificações push (par da `VAPID_PRIVATE_KEY`) |
| `VITE_APIFOOTBALL_SEASON` | não | Força uma época na API-Football. Útil apenas para testes |

### 2. Vercel (Settings → Environment Variables)

| Variável | Descrição |
|---|---|
| `VITE_*` acima | Iguais às do `.env`, usadas no build |
| `SUPABASE_ANON_KEY` | Chave anónima, usada por `api/telegram.ts` |

> Os ficheiros `api/chat.ts`, `api/football.ts` e `api/telegram.ts` têm o URL do projeto Supabase (`lvhwobfsqizszebrksub`) escrito diretamente no código. Se o projeto Supabase mudar, é preciso atualizar esses três ficheiros.

### 3. Segredos das Edge Functions do Supabase

Definem-se em Dashboard → Edge Functions → Secrets, ou com `npx supabase secrets set NOME=valor --project-ref <ref>`.
`SUPABASE_URL` e `SUPABASE_SERVICE_ROLE_KEY` são injetadas automaticamente pelo Supabase.

#### Dados de futebol
| Segredo | Descrição |
|---|---|
| `SPORTMONKS_TOKEN` | Token da Sportmonks (fonte principal de jogos, estatísticas e ao vivo) |
| `APIFOOTBALL_KEY` | Chave da API-Football (odds e complementos). **Só no servidor** |
| `APIFOOTBALL_DAILY_LIMIT` | Teto diário de pedidos à API-Football. Deve corresponder ao plano contratado |
| `APIFOOTBALL_RESERVE` | Margem de pedidos reservada dentro do teto |

#### Pagamentos (Stripe)
| Segredo | Descrição |
|---|---|
| `STRIPE_SECRET_KEY` | Chave secreta (live) |
| `STRIPE_WEBHOOK_SECRET` | Segredo de assinatura do endpoint de webhook |
| `STRIPE_PRICE_PRO` / `STRIPE_PRICE_MASTER` / `STRIPE_PRICE_ELITE` | IDs dos preços das subscrições |
| `STRIPE_PORTAL_CONFIG` | (opcional) ID da configuração do Customer Portal |
| `APP_URL` | Domínio da app, para os redirecionamentos do checkout |
| `SALES_OPEN` | `1` = compras abertas. Qualquer outro valor ou ausência = fechadas (estado atual) |

#### Inteligência artificial
| Segredo | Descrição |
|---|---|
| `GROQ_API_KEY` (e `_2` … `_9`) | Contas Groq. Pode haver várias, usadas em rotação |
| `CEREBRAS_API_KEY` (e `_2` … `_9`) | Contas Cerebras |
| `MISTRAL_API_KEY`, `OPENROUTER_API_KEY`, `GEMINI_API_KEY` | Fornecedores de reserva (opcionais) |
| `ANTHROPIC_API_KEY`, `CLAUDE_MODEL` | Opcional: Claude como fornecedor |
| `GROQ_MODELS`, `CEREBRAS_MODELS`, `MISTRAL_MODELS`, `GEMINI_MODELS`, `GEMINI_URL` | Opcional: substituir os modelos por omissão |
| `AI_ORDER` | Ordem dos fornecedores na cadeia |
| `AI_DUAL` | Ativa a "2.ª opinião" (dois fornecedores em paralelo) |
| `AI_DAILY_LIMIT`, `AI_USER_DAILY`, `AI_PAID_DAILY`, `AI_TPM` | Tetos de utilização (total, por utilizador, por plano pago, tokens/min) |

#### Email
| Segredo | Descrição |
|---|---|
| `BREVO_API_KEY` | Envio de emails (fornecedor atual) |
| `EMAIL_FROM`, `EMAIL_NAME` | Remetente verificado e nome a apresentar |
| `RESEND_API_KEY` ou `SMTP_HOST` / `SMTP_USER` / `SMTP_PASS` | Alternativas ao Brevo |

#### Telegram, push e crons
| Segredo | Descrição |
|---|---|
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET` | Bot de alertas |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | Notificações Web Push (`npx web-push generate-vapid-keys`) |
| `CRON_SECRET` | Segredo enviado pelos crons no cabeçalho `x-cron-secret` |
| `ALERTS_ENABLED` | `true` liga a avaliação dos bots de alertas |

### 4. GitHub Actions (build iOS)

Repository → Settings → Secrets and variables → Actions:
`APPLE_TEAM_ID`, `ASC_ISSUER_ID`, `ASC_KEY_ID`, `ASC_KEY_P8` (chave da App Store Connect API), `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`.


---

## 5. Backend (Supabase)

Projeto de produção: `lvhwobfsqizszebrksub`.

### Edge Functions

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

### Base de dados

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

### Crons (pg_cron + pg_net)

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

### Configuração de Auth (Dashboard → Authentication)

- Providers: Email (magic link), Google, Apple.
- Site URL e Redirect URLs: domínio(s) de produção (`https://epc-analytics-app.vercel.app`, …) e o esquema da app iOS.

### Administradores

Um utilizador passa a admin com SQL (o trigger impede que o próprio utilizador o faça pela app):

```sql
update public.profiles set is_admin = true where id = (select id from auth.users where email = '<email>');
```


---

## 6. Pagamentos (Stripe)

### Modelo

- **Subscrições mensais** com três planos: **PRO**, **MASTER** e **ELITE** (IDs de preço em `STRIPE_PRICE_PRO/MASTER/ELITE`). Também há preços por período (mensal, trimestral, anual), geridos no separador **Admin → Preços**.
- **Pagamento único** (MB WAY / Multibanco), que dá um plano até uma data sem renovação automática. Requer que estes métodos estejam ativos no Stripe Dashboard → Settings → Payment methods.
- **Apostas Premium**: compras avulsas de tips (função `premium`).
- Os pagamentos fazem-se **apenas na web**. A app iOS não vende planos (não usa compras In-App).

### Webhook

Stripe Dashboard → Developers → Webhooks → endpoint:

```
https://<ref>.supabase.co/functions/v1/stripe-webhook
```

Eventos: `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`, `invoice.paid`, `invoice.payment_failed`.

O segredo de assinatura do endpoint vai para `STRIPE_WEBHOOK_SECRET`.

### Vendas fechadas — como reabrir

Desde **2026-12-04** não é possível comprar planos novos. O bloqueio está em dois sítios:

1. **Servidor:** a função `billing` recusa `buy` e o checkout, exceto quando o segredo `SALES_OPEN=1` está definido.
2. **Frontend:** `src/lib/billing.ts` tem `export const SALES_OPEN = false;`. A página PRO mostra "Planos indisponíveis de momento".

Para reabrir, alterar os dois:

```bash
npx supabase secrets set SALES_OPEN=1 --project-ref <ref>
# em src/lib/billing.ts: export const SALES_OPEN = true;
# depois: commit + deploy na Vercel
```

Com as vendas fechadas, continua a funcionar:
- sincronizar o plano;
- cancelar e retomar uma subscrição;
- o Customer Portal.

Limitações do fecho atual:
- **As subscrições que já existem continuam a renovar.** Para as parar, cancelá-las no Stripe.
- Consoante a configuração do Customer Portal no Stripe, um cliente pode conseguir mudar de plano pelo portal. Para o impedir, desativar "switch plan" nas definições do portal.

### Passagem de conta Stripe

Se o cliente usar uma conta Stripe própria, tem de:
1. criar os produtos e preços;
2. atualizar `STRIPE_SECRET_KEY`, `STRIPE_PRICE_*` e o webhook (com o novo `STRIPE_WEBHOOK_SECRET`).

As subscrições ativas **não migram automaticamente** entre contas Stripe. É preciso usar o processo de migração de dados do Stripe ou deixá-las terminar.


---

## 7. Deploy

### Web (Vercel)

O projeto Vercel chama-se `stakely`. Domínios: `epc-analytics-app.vercel.app` (principal) e `stakely-alpha.vercel.app`.

**Opção A — ligar o repositório GitHub ao projeto Vercel (recomendado).** Cada push para `main` faz deploy automático.
- Framework: Vite
- Build: `npm run build`
- Output: `dist`
- Variáveis: ver [Configuração: variáveis e segredos](#2-vercel-settings--environment-variables).

**Opção B — deploy manual com a CLI.**

```bash
npm install
npx vercel link          # primeira vez: escolher a equipa/projeto
npx vercel --prod
```

Depois do deploy, confirmar que a alteração está mesmo publicada: abrir o site com `?x=<número aleatório>` e testar. Já aconteceu um deploy não incluir a última alteração.

> Nota: o build da Vercel mostra um aviso de TypeScript em `api/telegram.ts` (tipos de `process`). É inofensivo e o deploy fica concluído.

### Edge Functions (Supabase)

```bash
npx supabase login
npx supabase functions deploy <nome> [<nome> …] --project-ref <ref> --use-api
```

Exemplo: `npx supabase functions deploy billing stripe-webhook --project-ref <ref> --use-api`.

Publicar **sempre com verificação de JWT** (não usar `--no-verify-jwt`). Os webhooks já estão preparados para isso (ver [Backend (Supabase)](#edge-functions)).

### iOS (Capacitor + GitHub Actions)

- Configuração: `capacitor.config.ts` (appId `app.stakely`, nome "EPC").
- O workflow `.github/workflows/ios.yml` corre em cada push e também à mão (workflow_dispatch). À mão, a opção "testflight" envia a build para o TestFlight.
- O build não precisa de Mac local: compila na GitHub Actions com os segredos listados em [Configuração: variáveis e segredos](#4-github-actions-build-ios).
- Para testar localmente num Mac: `npm run build && npx cap sync ios && npx cap open ios`.
- Ícones e splash: as fontes estão em `assets/`. Para os gerar: `npx capacitor-assets generate --ios`.
- A pasta `ios/App/App/public` é gerada pelo `cap sync` e não está no git.

A publicação na App Store (ficha, revisão, contas de teste) faz-se na App Store Connect da conta Apple Developer do titular.

### Android (TWA)

A app Android é uma **Trusted Web Activity**: abre o site em ecrã completo. Está num **projeto separado** (pasta `STAKELY-ANDROID`, gerado com Bubblewrap), que não faz parte deste repositório.

- O APK atual está publicado em `public/stakely.apk` (descarregável a partir do site).
- `public/.well-known/assetlinks.json` liga o domínio à assinatura da app. Se a keystore mudar, o SHA-256 neste ficheiro tem de ser atualizado.
- A **keystore** e as respetivas passwords são necessárias para publicar atualizações. Devem ser entregues por canal seguro (ver [Passagem do projeto](#1-passagem-do-projeto)).


---

## 8. Painel de administração

Só é visível para contas com `profiles.is_admin = true`. Ver [Backend (Supabase)](#administradores) para saber como dar acesso.

| Separador | O que permite |
|---|---|
| **Utilizadores** | Ver as contas em três vistas: cartões, tabela ou compacta. Filtrar por plano, admins, data de registo, "Compraram" e "Plano de oferta". Dar ou retirar planos à mão. Adicionar tempo a um plano (no Stripe, prolonga o `trial_end`). Enviar email (BCC, com anexos) às contas filtradas |
| **Apoio** | Responder aos pedidos de apoio (tickets) dos utilizadores |
| **Preços** | Ver e alterar os preços dos planos por período |
| **Premium** | Criar, editar e apagar "Apostas Premium" e definir o preço |
| **Tips do modelo** | Histórico e desempenho das tips do motor e da IA. Adicionar tips do chat ao histórico e alterar o estado à mão |
| **Tráfego** | Visitas, páginas e pessoas (filtra bots) |

### Tarefas operacionais frequentes

- **Dar um plano grátis a alguém:** Admin → Utilizadores → escolher a conta → definir o plano e a data de fim.
- **Prolongar uma subscrição paga:** Admin → Utilizadores → "adicionar tempo".
- **Publicar uma novidade na app:** acrescentar uma entrada no topo de `src/lib/updates.ts`, com um `id` maior do que o anterior. Aparece uma vez a cada utilizador no modal "Novidades".
- **Mudar o tema sazonal:** os temas (Neve, Natal, Halloween) estão em `src/lib/theme.ts`. Cada utilizador escolhe o seu no menu do canto superior direito.
- **Consumo da API de futebol:** ver as tabelas `api_usage` e `api_cache` no Supabase. O teto diário é definido em `APIFOOTBALL_DAILY_LIMIT`.
- **Reabrir as vendas:** ver [Pagamentos (Stripe)](#vendas-fechadas--como-reabrir).
