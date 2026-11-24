// Subscrições mensais no Stripe.
// { action: 'checkout', plan } → URL do Stripe Checkout (quem já tem subscrição vai para o portal, a mudar de plano)
// { action: 'portal' }         → URL do portal (cancelar, mudar de plano, cartão, faturas)
// { action: 'sync' }           → acerta o perfil com o Stripe já (ao voltar do checkout, sem esperar pelo webhook)
import { admin, cors, json } from '../_shared/apifootball.ts';
import { grantOf, isStakely, PLANS, stripe, stripeReady, syncCustomer, type Plan, type Sub } from '../_shared/stripe.ts';

const PORTAL_CONFIG = Deno.env.get('STRIPE_PORTAL_CONFIG') || undefined;
/** Endereços oficiais do site: o retorno do Stripe vai para aquele de onde a pessoa veio. */
const SITES = ['https://epc-analytics-app.vercel.app', 'https://epcanalytics.vercel.app', 'https://app-epc.vercel.app', 'https://stakely-alpha.vercel.app'];

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (!stripeReady()) return json({ error: 'Pagamentos ainda não configurados.' }, 503);

  const token = req.headers.get('Authorization')?.replace('Bearer ', '');
  const { data: auth } = await admin.auth.getUser(token ?? '');
  const user = auth?.user;
  if (!user) return json({ error: 'Sessão inválida.' }, 401);

  const { action, plan, returnUrl } = await req.json().catch(() => ({}));
  // APP_URL manda; o URL do browser só serve se for localhost (dev) ou um dos endereços oficiais do site, para
  // voltar ao mesmo endereço (a sessão fica por endereço) sem haver redirecionamentos abertos.
  const local =
    typeof returnUrl === 'string' && (/^http:\/\/localhost(:\d+)?$/.test(returnUrl) || SITES.includes(returnUrl)) ? returnUrl : '';
  const origin = (local || Deno.env.get('APP_URL') || '').replace(/\/$/, '');
  if (!origin) return json({ error: 'APP_URL não configurado.' }, 503);

  try {
    const { data: prof } = await admin.from('profiles').select('stripe_customer_id').eq('id', user.id).single();
    let customer = prof?.stripe_customer_id as string | null;

    if (action === 'sync') {
      if (!customer) return json({ plan: null });
      const g = await syncCustomer(admin, customer, user.id);
      return json({ plan: g?.pro_plan ?? null, until: g?.pro_until ?? null });
    }

    // Cliente Stripe: um por utilizador (se o guardado já não existir, cria outro).
    if (customer) {
      const c = await stripe<{ deleted?: boolean }>('GET', `customers/${customer}`).catch(() => ({ deleted: true }));
      if (c.deleted) customer = null;
    }
    if (!customer) {
      const c = await stripe<{ id: string }>('POST', 'customers', { email: user.email, metadata: { app: 'stakely', user_id: user.id } });
      customer = c.id;
      await admin.from('profiles').update({ stripe_customer_id: customer }).eq('id', user.id);
    }

    const portal = (extra: Record<string, unknown> = {}) =>
      stripe<{ url: string }>('POST', 'billing_portal/sessions', { customer, configuration: PORTAL_CONFIG, return_url: `${origin}/pro`, locale: 'pt', ...extra });

    if (action === 'portal') return json({ url: (await portal()).url });

    const p = PLANS[plan as Plan];
    if (!p?.price) return json({ error: 'Plano inválido.' }, 400);

    // Já tem uma subscrição viva: nunca uma segunda (seriam duas cobranças por mês). Abre o portal a mudar de plano.
    const subs = await stripe<{ data: Sub[] }>('GET', `subscriptions?customer=${encodeURIComponent(customer)}&status=all&limit=30`);
    const live = subs.data.filter((s) => isStakely(s) && ['active', 'trialing', 'past_due'].includes(s.status));
    if (live.length) {
      await syncCustomer(admin, customer, user.id);
      const s = live[0];
      const same = grantOf(s)?.pro_plan === plan;
      if (!same && !s.cancel_at_period_end && !s.cancel_at) {
        const flow = await portal({ flow_data: { type: 'subscription_update', subscription_update: { subscription: s.id }, after_completion: { type: 'redirect', redirect: { return_url: `${origin}/pro?changed=1` } } } }).catch(() => null);
        if (flow) return json({ url: flow.url });
      }
      return json({ url: (await portal()).url });
    }

    const s = await stripe<{ url: string }>('POST', 'checkout/sessions', {
      mode: 'subscription',
      customer,
      client_reference_id: user.id,
      line_items: { 0: { price: p.price, quantity: 1 } },
      // Só `app`/`user_id`/`plan`: os webhooks dos outros sites da conta reagem a `planId`, `seller`, `telegram_user_id`.
      metadata: { app: 'stakely', user_id: user.id, plan },
      subscription_data: { metadata: { app: 'stakely', user_id: user.id, plan }, description: `EPC ${p.label} · mensal, renova automaticamente` },
      allow_promotion_codes: true,
      billing_address_collection: 'auto',
      customer_update: { name: 'auto', address: 'auto' },
      locale: 'pt',
      custom_text: {
        submit: {
          message: `Subscrição mensal: ao subscrever autorizas a cobrança automática de ${p.eur}€ todos os meses neste método de pagamento, até cancelares. Cancela quando quiseres em Definições → Gerir subscrição; o acesso mantém-se até ao fim do mês já pago.`,
        },
      },
      success_url: `${origin}/pro?ok=1`,
      cancel_url: `${origin}/pro?cancelado=1`,
    });
    return json({ url: s.url });
  } catch (e) {
    return json({ error: (e as Error).message }, 400);
  }
});
