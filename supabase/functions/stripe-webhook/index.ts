// Mantém profiles.pro_until em sincronia com a subscrição Stripe.
import { admin, json } from '../_shared/apifootball.ts';
import { stripe, verifySignature } from '../_shared/stripe.ts';

interface Sub {
  id: string;
  customer: string;
  status: string;
  metadata?: { user_id?: string };
  current_period_end?: number;
  items?: { data: { current_period_end?: number }[] };
}

const periodEnd = (s: Sub) => s.current_period_end ?? s.items?.data?.[0]?.current_period_end ?? 0;

async function apply(sub: Sub) {
  const active = ['active', 'trialing', 'past_due'].includes(sub.status);
  const until = active ? new Date(periodEnd(sub) * 1000).toISOString() : new Date().toISOString();
  const q = admin.from('profiles').update({ pro_until: until });
  await (sub.metadata?.user_id ? q.eq('id', sub.metadata.user_id) : q.eq('stripe_customer_id', sub.customer));
}

Deno.serve(async (req) => {
  const raw = await req.text();
  const ok = await verifySignature(raw, req.headers.get('stripe-signature'), Deno.env.get('STRIPE_WEBHOOK_SECRET') ?? '');
  if (!ok) return json({ error: 'assinatura inválida' }, 400);

  const event = JSON.parse(raw) as { type: string; data: { object: Record<string, unknown> } };
  const obj = event.data.object;

  switch (event.type) {
    case 'checkout.session.completed':
      if (obj.subscription) await apply(await stripe<Sub>('GET', `subscriptions/${obj.subscription}`));
      break;
    case 'customer.subscription.created':
    case 'customer.subscription.updated':
    case 'customer.subscription.deleted':
      await apply(obj as unknown as Sub);
      break;
    case 'invoice.paid': {
      const sub = (obj.subscription ?? (obj as { parent?: { subscription_details?: { subscription?: string } } }).parent?.subscription_details?.subscription) as string | undefined;
      if (sub) await apply(await stripe<Sub>('GET', `subscriptions/${sub}`));
      break;
    }
  }
  return json({ received: true });
});
