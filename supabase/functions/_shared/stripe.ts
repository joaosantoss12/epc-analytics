// Stripe via REST (sem SDK): pedidos form-encoded e verificação manual da assinatura do webhook.
const SECRET = Deno.env.get('STRIPE_SECRET_KEY') ?? '';

/** Planos mensais (renovação automática). O preço real é o do Stripe; `eur` só serve para os textos. */
export const PLANS = {
  pro: { price: Deno.env.get('STRIPE_PRICE_PRO') ?? '', label: 'PRO', eur: '7,99' },
  master: { price: Deno.env.get('STRIPE_PRICE_MASTER') ?? '', label: 'MASTER', eur: '10,99' },
  elite: { price: Deno.env.get('STRIPE_PRICE_ELITE') ?? '', label: 'ELITE', eur: '20,99' },
} as const;
export type Plan = keyof typeof PLANS;
export const PLAN_IDS = Object.keys(PLANS) as Plan[];

/** Períodos de cobrança. O mensal tem o preço dos segredos; todos podem ter um preço novo do painel de admin (lookup key). */
export const PERIODS = {
  month: { interval: 'month', count: 1, label: 'mensal', every: 'todos os meses', unit: 'mês' },
  quarter: { interval: 'month', count: 3, label: 'trimestral', every: 'a cada 3 meses', unit: 'trimestre' },
  year: { interval: 'year', count: 1, label: 'anual', every: 'todos os anos', unit: 'ano' },
} as const;
export type Period = keyof typeof PERIODS;
export const PERIOD_IDS = Object.keys(PERIODS) as Period[];
/** Chave da cache dos preços (billing lê, o painel de admin limpa). */
export const PRICES_KEY = 'billing|prices';
export const lookupKey = (plan: Plan, period: Period) => `epc_${plan}_${period}`;

export interface Price {
  id: string;
  active?: boolean;
  product?: string;
  unit_amount?: number | null;
  lookup_key?: string | null;
  metadata?: { app?: string; plan?: string; period?: string; was?: string };
}
/** Plano de um preço: o dos segredos (mensal antigo) ou o marcado nos metadados (preços criados no painel). */
export function planOfPrice(price?: Price | string | null): Plan | null {
  if (!price) return null;
  const id = typeof price === 'string' ? price : price.id;
  const env = PLAN_IDS.find((k) => PLANS[k].price === id);
  if (env) return env;
  const meta = typeof price === 'string' ? undefined : price.metadata;
  return meta?.app === 'stakely' && PLAN_IDS.includes(meta.plan as Plan) ? (meta.plan as Plan) : null;
}

export interface PlanPrice {
  plan: Plan;
  period: Period;
  /** Euros por período (ex.: 29.97 no trimestral). */
  eur: number;
  /** Preço riscado (opcional), também por período. */
  was: number | null;
  price: string;
}

/** Preços em vigor (os do painel por lookup key; o mensal cai para o dos segredos se não houver nenhum). */
export async function planPrices(): Promise<PlanPrice[]> {
  const keys = PLAN_IDS.flatMap((p) => PERIOD_IDS.map((d) => lookupKey(p, d)));
  const q = keys.map((k) => `lookup_keys[]=${encodeURIComponent(k)}`).join('&');
  const { data } = await stripe<{ data: Price[] }>('GET', `prices?active=true&limit=100&${q}`);
  const out: PlanPrice[] = [];
  for (const plan of PLAN_IDS) {
    for (const period of PERIOD_IDS) {
      let pr = data.find((x) => x.lookup_key === lookupKey(plan, period));
      if (!pr && period === 'month' && PLANS[plan].price) pr = await stripe<Price>('GET', `prices/${PLANS[plan].price}`).catch(() => undefined);
      if (!pr?.unit_amount) continue;
      const was = Number(pr.metadata?.was);
      out.push({ plan, period, eur: pr.unit_amount / 100, was: was > 0 ? was : null, price: pr.id });
    }
  }
  return out;
}

/** ID do preço a cobrar (null = esse plano/período não está à venda). */
export async function priceFor(plan: Plan, period: Period) {
  return (await planPrices()).find((p) => p.plan === plan && p.period === period) ?? null;
}

/**
 * Muda o preço de um plano/período: cria um preço novo no mesmo produto e passa-lhe a lookup key (os preços do
 * Stripe não se editam). As subscrições que já existem continuam no preço antigo. `eur` null = deixa de estar à venda.
 */
export async function setPlanPrice(plan: Plan, period: Period, eur: number | null, was: number | null) {
  const key = lookupKey(plan, period);
  const { data: old } = await stripe<{ data: Price[] }>('GET', `prices?active=true&lookup_keys[]=${key}`);
  if (eur == null) {
    if (period === 'month') throw new Error('O mensal não se pode desligar.');
    for (const o of old) await stripe('POST', `prices/${o.id}`, { active: false });
    return null;
  }
  if (!PLANS[plan].price) throw new Error('Falta o preço mensal deste plano nos segredos.');
  const base = await stripe<Price>('GET', `prices/${PLANS[plan].price}`);
  const per = PERIODS[period];
  const created = await stripe<Price>('POST', 'prices', {
    currency: 'eur',
    unit_amount: Math.round(eur * 100),
    product: base.product,
    recurring: { interval: per.interval, interval_count: per.count },
    lookup_key: key,
    transfer_lookup_key: true,
    nickname: `EPC ${PLANS[plan].label} ${per.label}`,
    metadata: { app: 'stakely', plan, period, was: was && was > 0 ? String(was) : '' },
  });
  // O antigo sai de venda (quem já o tem continua a pagá-lo); os dos segredos ficam como estão.
  for (const o of old) if (o.id !== created.id && !PLAN_IDS.some((k) => PLANS[k].price === o.id)) await stripe('POST', `prices/${o.id}`, { active: false });
  return created.id;
}

function encode(obj: Record<string, unknown>, prefix = ''): string[] {
  return Object.entries(obj).flatMap(([k, v]) => {
    const key = prefix ? `${prefix}[${k}]` : k;
    if (v == null) return [];
    if (typeof v === 'object') return encode(v as Record<string, unknown>, key);
    return [`${encodeURIComponent(key)}=${encodeURIComponent(String(v))}`];
  });
}

export async function stripe<T = Record<string, unknown>>(method: 'GET' | 'POST' | 'DELETE', path: string, body?: Record<string, unknown>): Promise<T> {
  const r = await fetch(`https://api.stripe.com/v1/${path}`, {
    method,
    headers: { Authorization: `Bearer ${SECRET}`, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body ? encode(body).join('&') : undefined,
  });
  const j = await r.json();
  if (!r.ok) throw new Error(j?.error?.message ?? 'Erro Stripe');
  return j as T;
}

export const stripeReady = () => Boolean(SECRET);

/** Verifica o cabeçalho Stripe-Signature (t=…,v1=…) com HMAC-SHA256. */
export async function verifySignature(payload: string, header: string | null, secret: string, toleranceSec = 300) {
  if (!header) return false;
  const parts = Object.fromEntries(header.split(',').map((p) => p.split('=') as [string, string]));
  const t = Number(parts.t);
  if (!t || Math.abs(Date.now() / 1000 - t) > toleranceSec) return false;
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${t}.${payload}`));
  const hex = [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, '0')).join('');
  const expected = header
    .split(',')
    .filter((p) => p.startsWith('v1='))
    .map((p) => p.slice(3));
  return expected.some((e) => e.length === hex.length && timingSafe(e, hex));
}

function timingSafe(a: string, b: string) {
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

// ───────────── Subscrições → perfil ─────────────
// A conta Stripe é partilhada com outros sites (FOOTMILLION, buy-aposta…): só contam as subscrições marcadas
// `app: stakely` ou com um preço destes planos. Os checkouts daqui nunca levam `planId`/`seller` (são as marcas dos outros).
export interface Sub {
  id: string;
  customer: string;
  status: string;
  cancel_at_period_end?: boolean;
  cancel_at?: number | null;
  metadata?: { app?: string; user_id?: string; plan?: string };
  current_period_start?: number;
  current_period_end?: number;
  items?: { data: { price?: Price; current_period_start?: number; current_period_end?: number }[] };
}
const LIVE = ['active', 'trialing', 'past_due'];
/** Pagamento falhado (`past_due`): o Stripe volta a tentar; o acesso aguenta 3 dias do novo período, não o mês todo. */
const GRACE_S = 3 * 86400;
const periodEnd = (s: Sub) => s.current_period_end ?? s.items?.data?.[0]?.current_period_end ?? 0;
const periodStart = (s: Sub) => s.current_period_start ?? s.items?.data?.[0]?.current_period_start ?? 0;
export const isStakely = (s: Sub) => s.metadata?.app === 'stakely' || Boolean(planOfPrice(s.items?.data?.[0]?.price));
const iso = (t: number) => new Date(t * 1000).toISOString();

/** O que a subscrição dá ao perfil (null = nenhuma subscrição viva). */
export function grantOf(s: Sub | undefined) {
  if (!s) return null;
  const end = periodEnd(s);
  const until = s.status === 'past_due' ? Math.min(end, periodStart(s) + GRACE_S) : end;
  const plan = planOfPrice(s.items?.data?.[0]?.price) ?? (s.metadata?.plan as Plan | undefined) ?? 'pro';
  const cancelAt = s.cancel_at ?? (s.cancel_at_period_end ? end : null);
  return { pro_until: iso(until), pro_plan: plan, pro_cancel_at: cancelAt ? iso(cancelAt) : null, renews_at: cancelAt ? null : iso(end), past_due: s.status === 'past_due' };
}

/**
 * Lê todas as subscrições do cliente e acerta o perfil: a viva mais longa manda; sem nenhuma viva, o PRO que veio
 * do Stripe acaba já (um PRO dado à mão, sem plano, fica como está). Idempotente: serve o webhook e o regresso do checkout.
 */
export async function syncCustomer(
  // deno-lint-ignore no-explicit-any
  db: any,
  customer: string,
  userHint?: string,
) {
  const subs = await stripe<{ data: Sub[] }>('GET', `subscriptions?customer=${encodeURIComponent(customer)}&status=all&limit=30`);
  const mine = subs.data.filter(isStakely);
  if (!mine.length && !userHint) return null; // cliente de outro site
  const live = mine.filter((s) => LIVE.includes(s.status)).sort((a, b) => periodEnd(b) - periodEnd(a))[0];
  const uid = userHint ?? live?.metadata?.user_id ?? mine.find((s) => s.metadata?.user_id)?.metadata?.user_id;
  const q = db.from('profiles').select('id, pro_until, pro_plan, stripe_customer_id');
  const { data: prof } = await (uid ? q.eq('id', uid) : q.eq('stripe_customer_id', customer)).maybeSingle();
  if (!prof) return null;
  const g = grantOf(live);
  const patch: Record<string, unknown> = { stripe_customer_id: prof.stripe_customer_id ?? customer };
  if (g) Object.assign(patch, { pro_until: g.pro_until, pro_plan: g.pro_plan, pro_cancel_at: g.pro_cancel_at });
  // Sem subscrição viva, o acesso só acaba se veio do Stripe: um dado no painel de admin para além do último período pago fica.
  else if (prof.pro_plan && (!prof.pro_until || prof.pro_until <= iso(Math.max(0, ...mine.map(periodEnd)) + 86400))) {
    const now = new Date().toISOString();
    Object.assign(patch, { pro_until: prof.pro_until && prof.pro_until < now ? prof.pro_until : now, pro_plan: null, pro_cancel_at: null });
  }
  await db.from('profiles').update(patch).eq('id', prof.id);
  return g;
}
