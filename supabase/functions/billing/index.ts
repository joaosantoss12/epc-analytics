// Subscrições no Stripe (mensal, trimestral, anual).
// { action: 'prices' }                 → preços em vigor (público, para a página de planos)
// { action: 'checkout', plan, period } → URL do Stripe Checkout (quem já tem subscrição vai para o portal, a mudar de plano)
// { action: 'portal' }         → URL do portal (cancelar, mudar de plano, cartão, faturas)
// { action: 'buy', plan, period }     → pagamento único (MB WAY, Multibanco, cartão…): o plano fica ativo o período pago, sem renovação
// { action: 'sync', session? }  → acerta o perfil com o Stripe já (ao voltar do checkout, sem esperar pelo webhook)
// { action: 'cancel' }         → deixa de renovar (o acesso fica até ao fim do período pago)
// { action: 'resume' }         → volta a renovar (antes de o período acabar)
import { admin, cors, json } from '../_shared/apifootball.ts';
import { authUser } from '../_shared/auth.ts';
import { age, read, write } from '../_shared/cache.ts';
import { fulfillPlanOnce, MONTHS, type OnceSession } from '../_shared/planOnce.ts';
import { grantOf, isStakely, PERIODS, planPrices, PLANS, PRICES_KEY, priceFor, stripe, stripeReady, syncCustomer, type Period, type Plan, type Sub } from '../_shared/stripe.ts';

/** Preços com cache curta (a página de planos abre muitas vezes; o painel de admin limpa-a ao mudar um preço). */
async function cachedPrices() {
  const hit = await read(PRICES_KEY);
  if (hit && age(hit) < 600) return hit.data;
  const list = await planPrices();
  await write(PRICES_KEY, list);
  return list;
}

const PORTAL_CONFIG = Deno.env.get('STRIPE_PORTAL_CONFIG') || undefined;
/** Vendas fechadas por omissão: só reabrem com o secret SALES_OPEN=1 (quem já tem plano continua a gerir/cancelar). */
const SALES_OPEN = Deno.env.get('SALES_OPEN') === '1';
/** Endereços oficiais do site: o retorno do Stripe vai para aquele de onde a pessoa veio. */
const SITES = ['https://epc-analytics-app.vercel.app', 'https://epcanalytics.vercel.app', 'https://app-epc.vercel.app', 'https://stakely-alpha.vercel.app'];

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (!stripeReady()) return json({ error: 'Pagamentos ainda não configurados.' }, 503);
  const body = await req.json().catch(() => ({}));
  if (body.action === 'prices') {
    try {
      return json({ prices: await cachedPrices() });
    } catch (e) {
      return json({ error: (e as Error).message }, 400);
    }
  }

  const user = authUser(req);
  if (!user) return json({ error: 'Sessão inválida.' }, 401);

  const { action, plan, returnUrl } = body;
  const period: Period = body.period in PERIODS ? body.period : 'month';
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
      // Regresso de um pagamento único: ativa já (o webhook faz o mesmo; só um dos dois conta).
      if (typeof body.session === 'string' && /^cs_[A-Za-z0-9_]+$/.test(body.session)) {
        const cs = await stripe<OnceSession>('GET', `checkout/sessions/${body.session}`).catch(() => null);
        if (cs && cs.metadata?.user_id === user.id) await fulfillPlanOnce(cs);
      }
      if (!customer) return json({ plan: null });
      const g = await syncCustomer(admin, customer, user.id);
      return json({ plan: g?.pro_plan ?? null, until: g?.pro_until ?? null });
    }

    // Cancelar / retomar a renovação automática, sem passar pelo portal. Nunca corta o acesso já pago.
    if (action === 'cancel' || action === 'resume') {
      if (!customer) return json({ error: 'Não tens nenhuma subscrição ativa.' }, 400);
      const subs = await stripe<{ data: Sub[] }>('GET', `subscriptions?customer=${encodeURIComponent(customer)}&status=all&limit=30`);
      const live = subs.data.filter((s) => isStakely(s) && ['active', 'trialing', 'past_due'].includes(s.status));
      if (!live.length) return json({ error: 'Não tens nenhuma subscrição ativa.' }, 400);
      for (const s of live) {
        if (action === 'cancel' && !s.cancel_at_period_end && !s.cancel_at) await stripe('POST', `subscriptions/${s.id}`, { cancel_at_period_end: 'true' });
        if (action === 'resume' && (s.cancel_at_period_end || s.cancel_at)) await stripe('POST', `subscriptions/${s.id}`, s.cancel_at_period_end ? { cancel_at_period_end: 'false' } : { cancel_at: '' });
      }
      const g = await syncCustomer(admin, customer, user.id);
      return json({ ok: true, plan: g?.pro_plan ?? null, until: g?.pro_until ?? null });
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
    if (!SALES_OPEN) return json({ error: 'As compras de planos estão fechadas de momento.' }, 403);

    const p = PLANS[plan as Plan];
    const pr = p ? await priceFor(plan as Plan, period) : null;
    if (!p || !pr) return json({ error: 'Plano inválido.' }, 400);
    const per = PERIODS[period];
    const eur = pr.eur.toFixed(2).replace('.', ',');

    const subs = await stripe<{ data: Sub[] }>('GET', `subscriptions?customer=${encodeURIComponent(customer)}&status=all&limit=30`);
    const live = subs.data.filter((s) => isStakely(s) && ['active', 'trialing', 'past_due'].includes(s.status));

    // Pagamento único: sem débito automático, por isso aceita MB WAY e Multibanco (métodos ativos no Stripe).
    if (action === 'buy') {
      if (live.length) return json({ error: 'Já tens uma subscrição com renovação automática. Gere-a em Definições → Subscrição.' }, 400);
      const n = MONTHS[period];
      const what = `EPC ${p.label} · ${n === 1 ? '1 mês' : n === 12 ? '1 ano' : `${n} meses`} (pagamento único)`;
      const meta = { app: 'stakely', kind: 'plan-once', user_id: user.id, plan, period };
      const s = await stripe<{ url: string }>('POST', 'checkout/sessions', {
        mode: 'payment',
        customer,
        client_reference_id: user.id,
        line_items: { 0: { price_data: { currency: 'eur', unit_amount: Math.round(pr.eur * 100), product_data: { name: what } }, quantity: 1 } },
        metadata: meta,
        payment_intent_data: { metadata: meta, description: what },
        allow_promotion_codes: true,
        customer_update: { name: 'auto' },
        locale: 'pt',
        custom_text: {
          submit: {
            message: `Pagamento único de ${eur}€: o plano ${p.label} fica ativo durante ${n === 1 ? '1 mês' : n === 12 ? '1 ano' : `${n} meses`} e não há cobranças automáticas. Com Multibanco, o plano ativa quando o pagamento for confirmado.`,
          },
        },
        success_url: `${origin}/pro?ok=1&unico=1&sid={CHECKOUT_SESSION_ID}`,
        cancel_url: `${origin}/pro?cancelado=1`,
      });
      return json({ url: s.url });
    }

    // Já tem uma subscrição viva: nunca uma segunda (seriam duas cobranças por mês). Abre o portal a mudar de plano.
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
      line_items: { 0: { price: pr.price, quantity: 1 } },
      // Só `app`/`user_id`/`plan`: os webhooks dos outros sites da conta reagem a `planId`, `seller`, `telegram_user_id`.
      metadata: { app: 'stakely', user_id: user.id, plan, period },
      subscription_data: { metadata: { app: 'stakely', user_id: user.id, plan, period }, description: `EPC ${p.label} · ${per.label}, renova automaticamente` },
      allow_promotion_codes: true,
      billing_address_collection: 'auto',
      customer_update: { name: 'auto', address: 'auto' },
      locale: 'pt',
      custom_text: {
        submit: {
          message: `Subscrição ${per.label}: ao subscrever autorizas a cobrança automática de ${eur}€ ${per.every} neste método de pagamento, até cancelares. Cancela quando quiseres em Definições → Gerir subscrição; o acesso mantém-se até ao fim do ${per.unit} já pago.`,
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
