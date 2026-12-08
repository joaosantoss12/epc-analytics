# Pagamentos (Stripe)

## Modelo

- **Subscrições mensais** com três planos: **PRO**, **MASTER** e **ELITE** (IDs de preço em `STRIPE_PRICE_PRO/MASTER/ELITE`). Também há preços por período (mensal, trimestral, anual), geridos no separador **Admin → Preços**.
- **Pagamento único** (MB WAY / Multibanco), que dá um plano até uma data sem renovação automática. Requer que estes métodos estejam ativos no Stripe Dashboard → Settings → Payment methods.
- **Apostas Premium**: compras avulsas de tips (função `premium`).
- Os pagamentos fazem-se **apenas na web**. A app iOS não vende planos (não usa compras In-App).

## Webhook

Stripe Dashboard → Developers → Webhooks → endpoint:

```
https://<ref>.supabase.co/functions/v1/stripe-webhook
```

Eventos: `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`, `invoice.paid`, `invoice.payment_failed`.

O segredo de assinatura do endpoint vai para `STRIPE_WEBHOOK_SECRET`.

## Vendas fechadas — como reabrir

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

## Passagem de conta Stripe

Se o cliente usar uma conta Stripe própria, tem de:
1. criar os produtos e preços;
2. atualizar `STRIPE_SECRET_KEY`, `STRIPE_PRICE_*` e o webhook (com o novo `STRIPE_WEBHOOK_SECRET`).

As subscrições ativas **não migram automaticamente** entre contas Stripe. É preciso usar o processo de migração de dados do Stripe ou deixá-las terminar.
