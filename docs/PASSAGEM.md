# Passagem do projeto: checklist

## 1. Contas e serviços a transferir (ou recriar)

| Serviço | O que existe hoje | Ação para o cliente |
|---|---|---|
| **GitHub** | Repositório `epc-analytics` (antigo `stakely`) | Transferir o repositório, ou fazer fork/cópia para a organização do cliente |
| **Vercel** | Projeto `stakely` (domínios `epc-analytics-app.vercel.app`, `stakely-alpha.vercel.app`) | Transferir o projeto para a equipa do cliente, ou criar um novo e ligar o repositório. Configurar as variáveis de ambiente |
| **Supabase** | Projeto `lvhwobfsqizszebrksub` | Transferir o projeto para a organização do cliente (Project Settings → Transfer). Assim a base de dados, os utilizadores e os segredos mantêm-se |
| **Stripe** | Conta em modo live com produtos e preços | Transferir a conta ou recriar tudo (ver [PAGAMENTOS.md](PAGAMENTOS.md#passagem-de-conta-stripe)) |
| **Sportmonks** | Plano Growth (trial até 2026-12-08) | Contratar o plano na conta do cliente e atualizar `SPORTMONKS_TOKEN` |
| **API-Football** | Plano PRO | Contratar na conta do cliente e atualizar `APIFOOTBALL_KEY` e `APIFOOTBALL_DAILY_LIMIT` |
| **IA** (Groq, Cerebras, Mistral…) | Contas gratuitas | Criar contas próprias e atualizar as `*_API_KEY` |
| **Brevo** | Conta de envio de email (chave temporária) | Criar conta, verificar o remetente/domínio e atualizar `BREVO_API_KEY` e `EMAIL_FROM` |
| **Telegram** | Bot de alertas | Transferir o bot (BotFather → Transfer ownership) ou criar outro e atualizar o token e o webhook |
| **Apple Developer** | App iOS `app.stakely` | Transferir a app na App Store Connect e atualizar os segredos do GitHub Actions |
| **Android** | APK TWA assinado | Receber a keystore e o projeto `STAKELY-ANDROID` |
| **Domínio** | Só subdomínios `vercel.app` | Opcional: ligar um domínio próprio na Vercel e atualizar `APP_URL`, os redirects do Auth e o webhook do Stripe |

## 2. Segredos a entregar por canal seguro (NÃO estão no repositório)

- Valores dos segredos do Supabase listados em [CONFIGURACAO.md](CONFIGURACAO.md#3-segredos-das-edge-functions-do-supabase). Se o projeto Supabase for transferido, os segredos vão com ele. Mesmo assim, recomenda-se **rodar todas as chaves** depois da passagem.
- Ficheiro `.env` local (contém apenas valores públicos `VITE_*`).
- Keystore Android (`android.keystore`) e as respetivas passwords.
- Chave `.p8` da App Store Connect / Sign in with Apple.
- Use um gestor de passwords ou um cofre partilhado. **Não** enviar segredos por email ou chat.

## 3. Pendentes conhecidos

- **Vendas fechadas:** ver [PAGAMENTOS.md](PAGAMENTOS.md#vendas-fechadas--como-reabrir).
- **Subscrições ativas** continuam a renovar até serem canceladas no Stripe.
- **Migração 0012** (`apple_tokens`) não aplicada: a revogação do "Sign in with Apple" ao apagar a conta não está ativa.
- **MB WAY / Multibanco:** têm de estar ativos no Stripe Dashboard para o pagamento único funcionar.
- **Chave Brevo** temporária: substituir.
- **Pagamentos em cripto:** não implementados.
- **Sportmonks:** o trial do plano Growth termina em 2026-12-08. Sem plano ativo, os dados ao vivo e as estatísticas deixam de funcionar.
- **Realtime:** o teste de carga mostrou cortes a partir de ~350 ligações. Por isso o chat usa polling pela CDN (`api/chat.ts`) e o Realtime só é usado em casos pontuais.

## 4. Primeiros passos recomendados para a equipa que recebe

1. Ler [ARQUITETURA.md](ARQUITETURA.md).
2. `npm install && npm run dev` com o `.env`.
3. Confirmar o acesso a Supabase, Vercel e Stripe e fazer um deploy de teste.
4. Rodar as chaves e os segredos.
5. Rever os planos das APIs pagas (Sportmonks e API-Football) e os tetos diários.
