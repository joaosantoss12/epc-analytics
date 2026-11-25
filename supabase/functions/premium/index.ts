// Apostas Premium EPC (pagamento único no Stripe, 1 aposta por dia).
// { action: 'state' }                 → preço, aposta de hoje (só liga/hora/odd até ser comprada) e as apostas compradas
// { action: 'checkout', returnUrl? }  → URL do Stripe Checkout para a aposta de hoje
// { action: 'confirm', session_id }   → ao voltar do checkout: entrega já (sem esperar pelo webhook)
import { admin, cors, json } from '../_shared/apifootball.ts';
import { authUser } from '../_shared/auth.ts';
import { emailReady } from '../_shared/email.ts';
import { fulfill, premiumPrice, today, type PaidSession, type Tip } from '../_shared/premium.ts';
import { stripe, stripeReady } from '../_shared/stripe.ts';

const SITES = ['https://epc-analytics-app.vercel.app', 'https://epcanalytics.vercel.app', 'https://app-epc.vercel.app', 'https://stakely-alpha.vercel.app'];
const started = (t: Pick<Tip, 'kickoff'>) => Boolean(t.kickoff && new Date(t.kickoff).getTime() <= Date.now());

async function state(userId: string | null) {
  const [price, { data: tip }] = await Promise.all([premiumPrice(), admin.from('premium_tips').select('*').eq('day', today()).maybeSingle()]);
  const { data: bought } = userId
    ? await admin.from('premium_purchases').select('created_at, emailed_at, tip:premium_tips(*)').eq('user_id', userId).order('created_at', { ascending: false }).limit(30)
    : { data: [] };
  const mine = ((bought ?? []) as unknown as { created_at: string; emailed_at: string | null; tip: Tip }[]).filter((b) => b.tip);
  const has = Boolean(tip && mine.some((b) => b.tip.id === tip.id));
  return {
    price,
    email: emailReady(),
    today: tip
      ? { day: tip.day, league: tip.league, kickoff: tip.kickoff, odd: tip.odd, onSale: !started(tip), bought: has }
      : null,
    purchases: mine.map((b) => ({ ...b.tip, bought_at: b.created_at, emailed: Boolean(b.emailed_at) })),
  };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const body = await req.json().catch(() => ({}));
  const user = authUser(req);
  try {
    if (body.action === 'state') return json(await state(user?.id ?? null));
    if (!user) return json({ error: 'Entra na tua conta para comprar.' }, 401);
    if (!stripeReady()) return json({ error: 'Pagamentos ainda não configurados.' }, 503);

    if (body.action === 'confirm') {
      const id = String(body.session_id ?? '');
      if (!/^cs_[A-Za-z0-9_]+$/.test(id)) return json({ error: 'Sessão inválida.' }, 400);
      const s = await stripe<PaidSession>('GET', `checkout/sessions/${id}`);
      if (s.metadata?.user_id !== user.id) return json({ error: 'Esta compra não é tua.' }, 403);
      const ok = await fulfill(s);
      return json({ ...(await state(user.id)), paid: ok });
    }

    if (body.action === 'checkout') {
      const { data: tip } = await admin.from('premium_tips').select('*').eq('day', today()).maybeSingle();
      if (!tip) return json({ error: 'Ainda não há aposta premium hoje.' }, 400);
      if (started(tip)) return json({ error: 'O jogo de hoje já começou: a venda fechou.' }, 400);
      const { data: dup } = await admin.from('premium_purchases').select('id').eq('user_id', user.id).eq('tip_id', tip.id).maybeSingle();
      if (dup) return json({ error: 'Já tens a aposta de hoje.' }, 400);

      const returnUrl = String(body.returnUrl ?? '');
      const local = /^http:\/\/localhost(:\d+)?$/.test(returnUrl) || SITES.includes(returnUrl) ? returnUrl : '';
      const origin = (local || Deno.env.get('APP_URL') || SITES[0]).replace(/\/$/, '');

      // Mesmo cliente Stripe das subscrições (um por utilizador).
      const { data: prof } = await admin.from('profiles').select('stripe_customer_id').eq('id', user.id).single();
      let customer = prof?.stripe_customer_id as string | null;
      if (customer) {
        const c = await stripe<{ deleted?: boolean }>('GET', `customers/${customer}`).catch(() => ({ deleted: true }));
        if (c.deleted) customer = null;
      }
      if (!customer) {
        const c = await stripe<{ id: string }>('POST', 'customers', { email: user.email, metadata: { app: 'stakely', user_id: user.id } });
        customer = c.id;
        await admin.from('profiles').update({ stripe_customer_id: customer }).eq('id', user.id);
      }

      const price = await premiumPrice();
      const day = new Date(`${tip.day}T12:00:00Z`).toLocaleDateString('pt-PT', { day: '2-digit', month: '2-digit' });
      const meta = { app: 'stakely', kind: 'premium', user_id: user.id, tip_id: tip.id, day: tip.day };
      const s = await stripe<{ url: string }>('POST', 'checkout/sessions', {
        mode: 'payment',
        customer,
        client_reference_id: user.id,
        line_items: { 0: { quantity: 1, price_data: { currency: 'eur', unit_amount: Math.round(price * 100), product_data: { name: `Aposta Premium EPC · ${day}` } } } },
        metadata: meta,
        payment_intent_data: { metadata: meta, description: `Aposta Premium EPC · ${day}` },
        customer_update: { name: 'auto' },
        locale: 'pt',
        custom_text: { submit: { message: 'Pagamento único. Assim que for pago, a aposta de hoje aparece na app e chega-te por email.' } },
        success_url: `${origin}/premium?session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: `${origin}/premium?cancelado=1`,
      });
      return json({ url: s.url });
    }
    return json({ error: 'Ação inválida.' }, 400);
  } catch (e) {
    return json({ error: (e as Error).message }, 400);
  }
});
