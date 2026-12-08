# Deploy

## Web (Vercel)

O projeto Vercel chama-se `stakely`. Domínios: `epc-analytics-app.vercel.app` (principal) e `stakely-alpha.vercel.app`.

**Opção A — ligar o repositório GitHub ao projeto Vercel (recomendado).** Cada push para `main` faz deploy automático.
- Framework: Vite
- Build: `npm run build`
- Output: `dist`
- Variáveis: ver [CONFIGURACAO.md](CONFIGURACAO.md#2-vercel-settings--environment-variables).

**Opção B — deploy manual com a CLI.**

```bash
npm install
npx vercel link          # primeira vez: escolher a equipa/projeto
npx vercel --prod
```

Depois do deploy, confirmar que a alteração está mesmo publicada: abrir o site com `?x=<número aleatório>` e testar. Já aconteceu um deploy não incluir a última alteração.

> Nota: o build da Vercel mostra um aviso de TypeScript em `api/telegram.ts` (tipos de `process`). É inofensivo e o deploy fica concluído.

## Edge Functions (Supabase)

```bash
npx supabase login
npx supabase functions deploy <nome> [<nome> …] --project-ref <ref> --use-api
```

Exemplo: `npx supabase functions deploy billing stripe-webhook --project-ref <ref> --use-api`.

Publicar **sempre com verificação de JWT** (não usar `--no-verify-jwt`). Os webhooks já estão preparados para isso (ver [BACKEND.md](BACKEND.md#edge-functions)).

## iOS (Capacitor + GitHub Actions)

- Configuração: `capacitor.config.ts` (appId `app.stakely`, nome "EPC").
- O workflow `.github/workflows/ios.yml` corre em cada push e também à mão (workflow_dispatch). À mão, a opção "testflight" envia a build para o TestFlight.
- O build não precisa de Mac local: compila na GitHub Actions com os segredos listados em [CONFIGURACAO.md](CONFIGURACAO.md#4-github-actions-build-ios).
- Para testar localmente num Mac: `npm run build && npx cap sync ios && npx cap open ios`.
- Ícones e splash: as fontes estão em `assets/`. Para os gerar: `npx capacitor-assets generate --ios`.
- A pasta `ios/App/App/public` é gerada pelo `cap sync` e não está no git.

A publicação na App Store (ficha, revisão, contas de teste) faz-se na App Store Connect da conta Apple Developer do titular.

## Android (TWA)

A app Android é uma **Trusted Web Activity**: abre o site em ecrã completo. Está num **projeto separado** (pasta `STAKELY-ANDROID`, gerado com Bubblewrap), que não faz parte deste repositório.

- O APK atual está publicado em `public/stakely.apk` (descarregável a partir do site).
- `public/.well-known/assetlinks.json` liga o domínio à assinatura da app. Se a keystore mudar, o SHA-256 neste ficheiro tem de ser atualizado.
- A **keystore** e as respetivas passwords são necessárias para publicar atualizações. Devem ser entregues por canal seguro (ver [PASSAGEM.md](PASSAGEM.md)).
