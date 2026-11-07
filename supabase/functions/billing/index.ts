// { action: 'checkout', plan } → URL do Stripe Checkout · { action: 'portal' } → URL do portal de faturação.
import { admin, cors, json } from '../_shared/apifootball.ts';
import { PLANS, stripe, stripeReady, type Plan } from '../_shared/stripe.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (!stripeReady()) return json({ error: 'Pagamentos ainda não configurados.' }, 503);

  const token = req.headers.get('Authorization')?.replace('Bearer ', '');
  const { data: auth } = await admin.auth.getUser(token ?? '');
  const user = auth?.user;
  if (!user) return json({ error: 'Sessão inválida.' }, 401);

  const { action, plan, returnUrl } = await req.json().catch(() => ({}));
  // APP_URL manda; o URL do browser só serve em dev (localhost), para não haver redirecionamentos abertos.
  const local = typeof returnUrl === 'string' && /^http:\/\/localhost(:\d+)?$/.test(returnUrl) ? returnUrl : '';
  const origin = (Deno.env.get('APP_URL') || local).replace(/\/$/, '');
  if (!origin) return json({ error: 'APP_URL não configurado.' }, 503);

  const { data: prof } = await admin.from('profiles').select('stripe_customer_id').eq('id', user.id).single();
  let customer = prof?.stripe_customer_id as string | null;
  if (!customer) {
    const c = await stripe<{ id: string }>('POST', 'customers', { email: user.email, metadata: { user_id: user.id } });
    customer = c.id;
    await admin.from('profiles').update({ stripe_customer_id: customer }).eq('id', user.id);
  }

  try {
    if (action === 'portal') {
      const s = await stripe<{ url: string }>('POST', 'billing_portal/sessions', { customer, return_url: `${origin}/definicoes` });
      return json({ url: s.url });
    }
    const p = PLANS[plan as Plan];
    if (!p?.price) return json({ error: 'Plano inválido.' }, 400);
    const s = await stripe<{ url: string }>('POST', 'checkout/sessions', {
      mode: 'subscription',
      customer,
      client_reference_id: user.id,
      line_items: { 0: { price: p.price, quantity: 1 } },
      subscription_data: { metadata: { user_id: user.id } },
      allow_promotion_codes: true,
      locale: 'pt',
      success_url: `${origin}/pro?ok=1`,
      cancel_url: `${origin}/pro`,
    });
    return json({ url: s.url });
  } catch (e) {
    return json({ error: (e as Error).message }, 400);
  }
});
