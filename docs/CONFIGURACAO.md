# Configuração: variáveis e segredos

> Este documento lista **apenas os nomes** das variáveis. Os valores reais são entregues em separado, por canal seguro. Nunca devem ir para o repositório.

## 1. Frontend (`.env`, local e no projeto Vercel)

As variáveis `VITE_*` são incluídas no JavaScript público. Só podem conter valores públicos.

| Variável | Obrigatória | Descrição |
|---|---|---|
| `VITE_SUPABASE_URL` | sim | URL do projeto Supabase (`https://<ref>.supabase.co`) |
| `VITE_SUPABASE_ANON_KEY` | sim | Chave anónima (pública) do Supabase |
| `VITE_TELEGRAM_BOT` | não | Username do bot de alertas, sem `@` |
| `VITE_VAPID_PUBLIC_KEY` | não | Chave pública VAPID das notificações push (par da `VAPID_PRIVATE_KEY`) |
| `VITE_APIFOOTBALL_SEASON` | não | Força uma época na API-Football. Útil apenas para testes |

## 2. Vercel (Settings → Environment Variables)

| Variável | Descrição |
|---|---|
| `VITE_*` acima | Iguais às do `.env`, usadas no build |
| `SUPABASE_ANON_KEY` | Chave anónima, usada por `api/telegram.ts` |

> Os ficheiros `api/chat.ts`, `api/football.ts` e `api/telegram.ts` têm o URL do projeto Supabase (`lvhwobfsqizszebrksub`) escrito diretamente no código. Se o projeto Supabase mudar, é preciso atualizar esses três ficheiros.

## 3. Segredos das Edge Functions do Supabase

Definem-se em Dashboard → Edge Functions → Secrets, ou com `npx supabase secrets set NOME=valor --project-ref <ref>`.
`SUPABASE_URL` e `SUPABASE_SERVICE_ROLE_KEY` são injetadas automaticamente pelo Supabase.

### Dados de futebol
| Segredo | Descrição |
|---|---|
| `SPORTMONKS_TOKEN` | Token da Sportmonks (fonte principal de jogos, estatísticas e ao vivo) |
| `APIFOOTBALL_KEY` | Chave da API-Football (odds e complementos). **Só no servidor** |
| `APIFOOTBALL_DAILY_LIMIT` | Teto diário de pedidos à API-Football. Deve corresponder ao plano contratado |
| `APIFOOTBALL_RESERVE` | Margem de pedidos reservada dentro do teto |

### Pagamentos (Stripe)
| Segredo | Descrição |
|---|---|
| `STRIPE_SECRET_KEY` | Chave secreta (live) |
| `STRIPE_WEBHOOK_SECRET` | Segredo de assinatura do endpoint de webhook |
| `STRIPE_PRICE_PRO` / `STRIPE_PRICE_MASTER` / `STRIPE_PRICE_ELITE` | IDs dos preços das subscrições |
| `STRIPE_PORTAL_CONFIG` | (opcional) ID da configuração do Customer Portal |
| `APP_URL` | Domínio da app, para os redirecionamentos do checkout |
| `SALES_OPEN` | `1` = compras abertas. Qualquer outro valor ou ausência = fechadas (estado atual) |

### Inteligência artificial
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

### Email
| Segredo | Descrição |
|---|---|
| `BREVO_API_KEY` | Envio de emails (fornecedor atual) |
| `EMAIL_FROM`, `EMAIL_NAME` | Remetente verificado e nome a apresentar |
| `RESEND_API_KEY` ou `SMTP_HOST` / `SMTP_USER` / `SMTP_PASS` | Alternativas ao Brevo |

### Telegram, push e crons
| Segredo | Descrição |
|---|---|
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET` | Bot de alertas |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | Notificações Web Push (`npx web-push generate-vapid-keys`) |
| `CRON_SECRET` | Segredo enviado pelos crons no cabeçalho `x-cron-secret` |
| `ALERTS_ENABLED` | `true` liga a avaliação dos bots de alertas |

## 4. GitHub Actions (build iOS)

Repository → Settings → Secrets and variables → Actions:
`APPLE_TEAM_ID`, `ASC_ISSUER_ID`, `ASC_KEY_ID`, `ASC_KEY_P8` (chave da App Store Connect API), `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`.
