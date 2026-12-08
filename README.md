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

## Documentação

| Documento | Conteúdo |
|---|---|
| [docs/PASSAGEM.md](docs/PASSAGEM.md) | **Começar aqui.** Checklist de passagem: contas, segredos, domínios e pendentes |
| [docs/ARQUITETURA.md](docs/ARQUITETURA.md) | Visão geral, estrutura de pastas e fluxo de dados |
| [docs/FUNCIONALIDADES.md](docs/FUNCIONALIDADES.md) | Páginas e funcionalidades, para quem usa e quem gere |
| [docs/CONFIGURACAO.md](docs/CONFIGURACAO.md) | Variáveis de ambiente (frontend, Vercel) e segredos do Supabase |
| [docs/BACKEND.md](docs/BACKEND.md) | Supabase: Edge Functions, migrações, tabelas e crons |
| [docs/PAGAMENTOS.md](docs/PAGAMENTOS.md) | Stripe: planos, webhook e como reabrir as vendas |
| [docs/DEPLOY.md](docs/DEPLOY.md) | Deploy web (Vercel), funções Supabase, iOS e Android |
| [docs/ADMIN.md](docs/ADMIN.md) | Painel de administração e tarefas operacionais |

## Regras importantes

1. **Nunca** colocar chaves secretas no `.env` do frontend. Só as variáveis `VITE_*` vão para o browser, e são públicas por natureza. As restantes chaves ficam como segredos do Supabase (ver [docs/CONFIGURACAO.md](docs/CONFIGURACAO.md)).
2. A quota da API-Football é limitada. Todos os pedidos passam pela função `football`, que tem cache e um teto diário. Não chamar a API diretamente do cliente.
3. **As compras de planos estão fechadas** desde 2026-12-04. Para as reabrir, ver [docs/PAGAMENTOS.md](docs/PAGAMENTOS.md#vendas-fechadas--como-reabrir).
