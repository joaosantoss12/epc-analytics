// Mantém o PRO do perfil (pro_until, pro_plan, pro_cancel_at) em sincronia com as subscrições mensais do Stripe.
// A conta Stripe é partilhada com outros sites: eventos que não são do Stakely respondem 200 e não mexem em nada.
import { admin, json } from '../_shared/apifootball.ts';
import { fulfill, isPremiumSession, type PaidSession } from '../_shared/premium.ts';
import { fulfillPlanOnce, isPlanOnce, type OnceSession } from '../_shared/planOnce.ts';
import { isStakely, syncCustomer, verifySignature, type Sub } from '../_shared/stripe.ts';

Deno.serve(async (req) => {
  const raw = await req.text();
  const ok = await verifySignature(raw, req.headers.get('stripe-signature'), Deno.env.get('STRIPE_WEBHOOK_SECRET') ?? '');
  if (!ok) return json({ error: 'assinatura inválida' }, 400);

  const event = JSON.parse(raw) as { type: string; data: { object: Record<string, unknown> } };
  const obj = event.data.object as Record<string, unknown> & { customer?: string | null; metadata?: Record<string, string> };
  const customer = typeof obj.customer === 'string' ? obj.customer : null;

  try {
    switch (event.type) {
      case 'checkout.session.completed':
      case 'checkout.session.async_payment_succeeded':
        // Aposta Premium (pagamento único): regista e manda o email. Multibanco só fica pago no 2.º evento.
        if (isPremiumSession(obj as unknown as PaidSession)) {
          await fulfill(obj as unknown as PaidSession);
          break;
        }
        // Plano pago de uma vez (MB WAY, Multibanco…): não há subscrição para sincronizar.
        if (isPlanOnce(obj as unknown as OnceSession)) {
          await fulfillPlanOnce(obj as unknown as OnceSession);
          break;
        }
        if (event.type !== 'checkout.session.completed') break;
        if (obj.metadata?.app === 'stakely' && customer) await syncCustomer(admin, customer, obj.metadata.user_id);
        break;
      case 'customer.subscription.created':
      case 'customer.subscription.updated':
      case 'customer.subscription.deleted':
        if (customer && isStakely(obj as unknown as Sub)) await syncCustomer(admin, customer, (obj as unknown as Sub).metadata?.user_id);
        break;
      case 'invoice.paid':
      case 'invoice.payment_failed':
        // Faturas de outros sites: syncCustomer não encontra subscrições do Stakely e não faz nada.
        if (customer && (obj.subscription || (obj as { parent?: { subscription_details?: unknown } }).parent?.subscription_details)) await syncCustomer(admin, customer);
        break;
    }
  } catch (e) {
    // 500 → o Stripe volta a tentar mais tarde.
    console.error(event.type, (e as Error).message);
    return json({ error: 'falhou' }, 500);
  }
  return json({ received: true });
});
