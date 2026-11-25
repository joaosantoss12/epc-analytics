// Painel de admin (só para perfis com is_admin).
// { action: 'users', q? }                          → utilizadores (pesquisa por email ou nickname; sem q, admins, planos ativos e quem tem análises extra)
// { action: 'set-user', id, is_admin?, plan?, until?, ai_bonus? } → dá/tira admin, planos e análises IA extra por dia
// { action: 'prices' }                             → preços em vigor (sem cache)
// { action: 'set-price', plan, period, eur, was? }    → novo preço no Stripe (eur null = tira de venda)
import { admin, cors, json } from '../_shared/apifootball.ts';
import { authUser } from '../_shared/auth.ts';
import { PERIODS, PLANS, planPrices, PRICES_KEY, setPlanPrice, stripeReady, type Period, type Plan } from '../_shared/stripe.ts';

const FIELDS = 'id, nickname, is_admin, pro_plan, pro_until, pro_cancel_at, stripe_customer_id, ai_bonus';

/** Emails de todas as contas (a base é pequena; até 5000). */
async function emails() {
  const out = new Map<string, string>();
  for (let page = 1; page <= 5; page++) {
    const { data } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
    for (const u of data?.users ?? []) out.set(u.id, u.email ?? '');
    if ((data?.users?.length ?? 0) < 1000) break;
  }
  return out;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const me = authUser(req);
  if (!me) return json({ error: 'Sessão inválida.' }, 401);
  const { data: mine } = await admin.from('profiles').select('is_admin').eq('id', me.id).single();
  if (!mine?.is_admin) return json({ error: 'Só para administradores.' }, 403);

  const body = await req.json().catch(() => ({}));
  try {
    if (body.action === 'users') {
      const q = String(body.q ?? '').trim().toLowerCase();
      const mails = await emails();
      let rows;
      if (!q) {
        const now = new Date().toISOString();
        ({ data: rows } = await admin.from('profiles').select(FIELDS).or(`is_admin.eq.true,pro_until.gt.${now},ai_bonus.gt.0`).order('pro_until', { ascending: false, nullsFirst: false }).limit(200));
      } else {
        const ids = [...mails].filter(([, e]) => e.toLowerCase().includes(q)).map(([id]) => id).slice(0, 50);
        const { data: byNick } = await admin.from('profiles').select(FIELDS).ilike('nickname', `%${q.replace(/[%_]/g, '')}%`).limit(50);
        const { data: byMail } = ids.length ? await admin.from('profiles').select(FIELDS).in('id', ids) : { data: [] };
        const seen = new Set<string>();
        rows = [...(byMail ?? []), ...(byNick ?? [])].filter((r) => !seen.has(r.id) && seen.add(r.id));
      }
      return json({ users: (rows ?? []).map((r) => ({ ...r, email: mails.get(r.id) ?? null, stripe: Boolean(r.stripe_customer_id), stripe_customer_id: undefined })) });
    }

    if (body.action === 'set-user') {
      const id = String(body.id ?? '');
      if (!id) return json({ error: 'Utilizador em falta.' }, 400);
      const patch: Record<string, unknown> = {};
      if (typeof body.is_admin === 'boolean') {
        if (id === me.id && !body.is_admin) return json({ error: 'Não podes tirar o admin a ti próprio.' }, 400);
        patch.is_admin = body.is_admin;
      }
      if ('plan' in body) {
        if (body.plan == null) Object.assign(patch, { pro_plan: null, pro_until: new Date().toISOString(), pro_cancel_at: null });
        else {
          if (!(body.plan in PLANS)) return json({ error: 'Plano inválido.' }, 400);
          const until = body.until ? new Date(body.until) : null;
          if (!until || isNaN(+until) || until <= new Date()) return json({ error: 'Data de fim inválida.' }, 400);
          Object.assign(patch, { pro_plan: body.plan, pro_until: until.toISOString(), pro_cancel_at: null });
        }
      }
      if ('ai_bonus' in body) {
        const n = Number(body.ai_bonus);
        if (!Number.isInteger(n) || n < 0 || n > 1000) return json({ error: 'Análises extra: um número de 0 a 1000.' }, 400);
        patch.ai_bonus = n;
      }
      if (!Object.keys(patch).length) return json({ error: 'Nada para mudar.' }, 400);
      const { data, error } = await admin.from('profiles').update(patch).eq('id', id).select(FIELDS).single();
      if (error) throw error;
      return json({ user: { ...data, stripe: Boolean(data.stripe_customer_id), stripe_customer_id: undefined } });
    }

    if (body.action === 'prices' || body.action === 'set-price') {
      if (!stripeReady()) return json({ error: 'Stripe não configurado.' }, 503);
      if (body.action === 'set-price') {
        const plan = body.plan as Plan, period = body.period as Period;
        if (!(plan in PLANS) || !(period in PERIODS)) return json({ error: 'Plano ou período inválido.' }, 400);
        const eur = body.eur == null ? null : Number(body.eur);
        if (eur != null && !(eur >= 0.5 && eur <= 1000)) return json({ error: 'Preço entre 0,50€ e 1000€.' }, 400);
        const was = body.was == null || body.was === '' ? null : Number(body.was);
        await setPlanPrice(plan, period, eur, was && was > 0 ? was : null);
      }
      const prices = await planPrices();
      await admin.from('api_cache').upsert({ key: PRICES_KEY, data: prices, fetched_at: new Date().toISOString() });
      return json({ prices });
    }
    return json({ error: 'Ação inválida.' }, 400);
  } catch (e) {
    return json({ error: (e as Error).message }, 400);
  }
});
