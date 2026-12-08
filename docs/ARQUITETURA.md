# Arquitetura

## Visão geral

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

## Estrutura de pastas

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

## Fluxos principais

**Autenticação.** Supabase Auth: email/magic link, Google e Apple (iOS). O perfil fica em `profiles` (plano, `pro_until`, `is_admin`, preferências).

**Dados de futebol.** O cliente chama `/api/football?path=…`. A CDN da Vercel guarda a resposta durante alguns segundos ou minutos, consoante o tipo de dados. Depois o pedido segue para a função `football`, que valida o endpoint (whitelist), consulta a cache `api_cache` e só depois chama a Sportmonks ou a API-Football, respeitando o teto diário.

**Previsões.** O motor (`src/lib/engine.ts`) corre no cliente. Calcula probabilidades por mercado, a odd justa e o valor face às odds reais. A IA (`ai-tips`) apenas escolhe e comenta mercados da lista do motor. O preço é sempre o do motor.

**Histórico de tips (ledger).** A função `ledger` regista as tips do motor e da IA, liquida-as depois dos jogos e calcula a taxa de acerto e os pesos por mercado. Corre através de crons.

**Chat.** As mensagens são escritas em `chat_messages` (RLS: só escreve quem tem plano ou é admin). A leitura é feita por `api/chat.ts`, que devolve um "pulso" em cache de 1 s e as últimas 40 mensagens. Assim, milhares de pessoas podem ler sem abrir ligações Realtime.

**Pagamentos.** A função `billing` cria sessões de checkout no Stripe. A função `stripe-webhook` atualiza `profiles.pro_plan/pro_until`. Ver [PAGAMENTOS.md](PAGAMENTOS.md).
