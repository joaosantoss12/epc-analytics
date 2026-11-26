// Painel de admin (só para perfis com is_admin).
// { action: 'users', q?, all? }                    → utilizadores (pesquisa por email ou nickname; sem q, admins, planos ativos e quem tem análises extra;
//                                                    all: todas as contas, com a data de registo, para contar e filtrar no painel)
// { action: 'set-user', id, is_admin?, plan?, until?, ai_bonus?, ai_add? } → dá/tira admin, planos e análises IA extra
//   (saldo que não renova: ai_add soma já ao saldo, ai_bonus fixa-o; gastam-se depois das do plano do dia)
// { action: 'extend', plan: 'pro'|'master'|'elite'|'all', hours } → soma tempo a todos os planos ativos desse plano
//   (subscrições do Stripe: a próxima cobrança passa para depois, com trial_end; o resto: pro_until + horas)
// { action: 'email', ids, subject, body, attachments? } → email para essas contas, sempre em BCC (texto simples com
//                                                    quebras de linha; anexos em base64, até 8 MB no total)
// { action: 'prices' }                             → preços em vigor (sem cache)
// { action: 'set-price', plan, period, eur, was? }    → novo preço no Stripe (eur null = tira de venda)
// { action: 'premium' }                           → apostas premium (últimas 60, com nº de compras) e o preço
// { action: 'premium-save', tip }                 → cria/edita a aposta de um dia (1 por dia)
// { action: 'premium-delete', id }                → apaga (só se ninguém a comprou)
// { action: 'premium-price', eur }                → preço da aposta premium
import { admin, cors, json } from '../_shared/apifootball.ts';
import { authUser } from '../_shared/auth.ts';
import { emailVia, sendBulk, type Attachment } from '../_shared/email.ts';
import { DEFAULT_PRICE, PRICE_KEY, premiumPrice } from '../_shared/premium.ts';
import { isStakely, PERIODS, PLANS, planPrices, PRICES_KEY, setPlanPrice, stripe, stripeReady, type Period, type Plan, type Sub } from '../_shared/stripe.ts';

const FIELDS = 'id, nickname, is_admin, pro_plan, pro_until, pro_cancel_at, stripe_customer_id, ai_bonus';

/** Emails e data de registo de todas as contas (a base é pequena; até 5000). */
async function accounts() {
  const out = new Map<string, { email: string; created: string | null }>();
  for (let page = 1; page <= 5; page++) {
    const { data } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
    for (const u of data?.users ?? []) out.set(u.id, { email: u.email ?? '', created: u.created_at ?? null });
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

  /**
   * Quem pagou de facto (o cliente Stripe cria-se logo ao abrir o checkout, por isso não chega): clientes com cobranças
   * bem-sucedidas no Stripe (subscrições e Apostas Premium), menos o reembolsado. Cache de 10 min.
   */
  async function buyers(): Promise<Map<string, number>> {
    const KEY = 'admin|buyers';
    const { data: hit } = await admin.from('api_cache').select('data, fetched_at').eq('key', KEY).maybeSingle();
    if (hit && Date.now() - new Date(hit.fetched_at).getTime() < 10 * 60e3) return new Map(Object.entries(hit.data as Record<string, number>));
    const byCustomer = new Map<string, number>();
    if (stripeReady()) {
      let after = '';
      const until = Date.now() + 12e3;
      for (let page = 0; page < 10 && Date.now() < until; page++) {
        const r = await stripe<{ data: { id: string; customer: string | null; status: string; paid: boolean; amount: number; amount_refunded: number }[]; has_more: boolean }>(
          'GET',
          `charges?limit=100${after ? `&starting_after=${after}` : ''}`,
        );
        for (const c of r.data ?? []) {
          const net = c.amount - (c.amount_refunded ?? 0);
          if (c.customer && c.paid && c.status === 'succeeded' && net > 0) byCustomer.set(c.customer, (byCustomer.get(c.customer) ?? 0) + net);
        }
        if (!r.has_more || !r.data?.length) break;
        after = r.data.at(-1)!.id;
      }
    }
    const out = new Map<string, number>();
    if (byCustomer.size) {
      const { data: profs } = await admin.from('profiles').select('id, stripe_customer_id').in('stripe_customer_id', [...byCustomer.keys()]);
      for (const p of profs ?? []) out.set(p.id, byCustomer.get(p.stripe_customer_id) ?? 0);
    }
    // Apostas Premium pagas (também ficam no Stripe, mas contam mesmo que o cliente tenha mudado).
    const { data: prem } = await admin.from('premium_purchases').select('user_id, amount_cents').limit(10000);
    for (const p of prem ?? []) if (!out.has(p.user_id)) out.set(p.user_id, p.amount_cents ?? 0);
    await admin.from('api_cache').upsert({ key: KEY, data: Object.fromEntries(out), fetched_at: new Date().toISOString() });
    return out;
  }

  try {
    if (body.action === 'users') {
      const q = String(body.q ?? '').trim().toLowerCase();
      const accs = await accounts();
      const mails = new Map([...accs].map(([id, a]) => [id, a.email]));
      let rows;
      if (body.all === true && !q) {
        ({ data: rows } = await admin.from('profiles').select(FIELDS).limit(5000));
      } else if (!q) {
        const now = new Date().toISOString();
        ({ data: rows } = await admin.from('profiles').select(FIELDS).or(`is_admin.eq.true,pro_until.gt.${now},ai_bonus.gt.0`).order('pro_until', { ascending: false, nullsFirst: false }).limit(200));
      } else {
        const ids = [...mails].filter(([, e]) => e.toLowerCase().includes(q)).map(([id]) => id).slice(0, 50);
        const { data: byNick } = await admin.from('profiles').select(FIELDS).ilike('nickname', `%${q.replace(/[%_]/g, '')}%`).limit(50);
        const { data: byMail } = ids.length ? await admin.from('profiles').select(FIELDS).in('id', ids) : { data: [] };
        const seen = new Set<string>();
        rows = [...(byMail ?? []), ...(byNick ?? [])].filter((r) => !seen.has(r.id) && seen.add(r.id));
      }
      return json({
        users: (rows ?? []).map((r) => ({
          ...r,
          email: mails.get(r.id) || null,
          created_at: accs.get(r.id)?.created ?? null,
          stripe: Boolean(r.stripe_customer_id),
          stripe_customer_id: undefined,
        })),
      });
    }

    // Quem comprou (à parte, para não atrasar a lista): { id: cêntimos pagos }.
    if (body.action === 'buyers') {
      const t = new Promise<Map<string, number>>((_, rej) => setTimeout(() => rej(new Error('Stripe demorou demasiado.')), 20e3));
      const paid = await Promise.race([buyers(), t]);
      return json({ spent: Object.fromEntries(paid) });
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
      if ('ai_add' in body) {
        const n = Number(body.ai_add);
        if (!Number.isInteger(n) || n < 1 || n > 1000) return json({ error: 'Análises a adicionar: um número de 1 a 1000.' }, 400);
        const { data: cur } = await admin.from('profiles').select('ai_bonus').eq('id', id).maybeSingle();
        patch.ai_bonus = Math.min(1000, (Number(cur?.ai_bonus) || 0) + n);
      }
      if (!Object.keys(patch).length) return json({ error: 'Nada para mudar.' }, 400);
      const { data, error } = await admin.from('profiles').update(patch).eq('id', id).select(FIELDS).single();
      if (error) throw error;
      return json({ user: { ...data, stripe: Boolean(data.stripe_customer_id), stripe_customer_id: undefined } });
    }

    if (body.action === 'email') {
      const ids = Array.isArray(body.ids) ? (body.ids as unknown[]).filter((x): x is string => typeof x === 'string') : [];
      const subject = String(body.subject ?? '').trim().slice(0, 200);
      const text = String(body.body ?? '').trim().slice(0, 20000);
      const atts = (Array.isArray(body.attachments) ? body.attachments : []) as Attachment[];
      if (!ids.length) return json({ error: 'Sem destinatários.' }, 400);
      if (!subject || !text) return json({ error: 'Escreve o assunto e a mensagem.' }, 400);
      if (atts.some((a) => typeof a?.filename !== 'string' || typeof a?.content !== 'string')) return json({ error: 'Anexo inválido.' }, 400);
      if (atts.reduce((s, a) => s + a.content.length * 0.75, 0) > 8 * 1024 * 1024) return json({ error: 'Os anexos passam de 8 MB.' }, 400);
      const via = emailVia();
      if (!via) return json({ error: 'O envio de email não está configurado (SMTP ou Resend).' }, 400);
      const accs = await accounts();
      const want = new Set(ids);
      const to = [...new Set([...accs].filter(([id, a]) => want.has(id) && /@/.test(a.email)).map(([, a]) => a.email.toLowerCase()))];
      if (!to.length) return json({ error: 'Nenhuma destas contas tem email.' }, 400);
      const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      const html = `<div style="font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;font-size:15px;line-height:1.6;color:#111">${esc(text)
        .replace(/https?:\/\/[^\s<]+/g, (u) => `<a href="${u}">${u}</a>`)
        .replace(/\n/g, '<br>')}</div>`;
      const r = await sendBulk({ bcc: to, subject, html, text, attachments: atts.map((a) => ({ filename: a.filename.slice(0, 120), content: a.content })) });
      return json({ ...r, total: to.length, via });
    }

    if (body.action === 'extend') {
      const plan = String(body.plan ?? '');
      const hours = Number(body.hours);
      if (plan !== 'all' && !(plan in PLANS)) return json({ error: 'Plano inválido.' }, 400);
      if (!Number.isInteger(hours) || hours < 1 || hours > 8760) return json({ error: 'Tempo: de 1 hora a 365 dias.' }, 400);
      const secs = hours * 3600;
      let qy = admin.from('profiles').select('id, pro_plan, pro_until, stripe_customer_id').gt('pro_until', new Date().toISOString());
      // Sem plano mas com tempo = ELITE (como no resto da app).
      if (plan === 'elite') qy = qy.or('pro_plan.eq.elite,pro_plan.is.null');
      else if (plan !== 'all') qy = qy.eq('pro_plan', plan);
      const { data: rows, error } = await qy.limit(5000);
      if (error) throw error;
      let viaStripe = 0;
      const failed: string[] = [];
      const one = async (r: { id: string; pro_until: string; stripe_customer_id: string | null }) => {
        let until = Date.parse(r.pro_until) / 1000 + secs;
        // Quem paga no Stripe: sem isto, a próxima renovação repunha a data. trial_end adia a cobrança (sem acertos).
        if (r.stripe_customer_id && stripeReady()) {
          const subs = await stripe<{ data: Sub[] }>('GET', `subscriptions?customer=${encodeURIComponent(r.stripe_customer_id)}&status=all&limit=30`);
          const live = subs.data.filter((s) => isStakely(s) && (s.status === 'active' || s.status === 'trialing'));
          for (const s of live) {
            const end = s.current_period_end ?? s.items?.data?.[0]?.current_period_end ?? 0;
            if (!end) continue;
            await stripe('POST', `subscriptions/${s.id}`, { trial_end: String(end + secs), proration_behavior: 'none' });
            until = Math.max(until, end + secs);
            viaStripe++;
          }
        }
        const { error: e } = await admin.from('profiles').update({ pro_until: new Date(until * 1000).toISOString() }).eq('id', r.id);
        if (e) throw e;
      };
      const list = rows ?? [];
      for (let i = 0; i < list.length; i += 8)
        await Promise.all(list.slice(i, i + 8).map((r) => one(r).catch((e) => failed.push(`${r.id.slice(0, 8)}: ${(e as Error).message}`))));
      return json({ n: list.length - failed.length, stripe: viaStripe, failed });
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
    if (body.action === 'premium-price') {
      const eur = Number(body.eur);
      if (!(eur >= 1 && eur <= 500)) return json({ error: 'Preço entre 1€ e 500€.' }, 400);
      const { error } = await admin.from('app_settings').upsert({ key: PRICE_KEY, value: Math.round(eur * 100) / 100, updated_at: new Date().toISOString() });
      if (error) throw error;
    }
    if (body.action === 'premium-save') {
      const t = body.tip ?? {};
      const txt = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);
      const day = String(t.day ?? '');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return json({ error: 'Data inválida.' }, 400);
      const match = txt(t.match, 120), pick = txt(t.pick, 160);
      if (!match || match.length < 3) return json({ error: 'Escreve o jogo (ex.: Benfica - Porto).' }, 400);
      if (!pick || pick.length < 2) return json({ error: 'Escreve a aposta.' }, 400);
      const odd = t.odd == null || t.odd === '' ? null : Number(t.odd);
      if (odd != null && !(odd >= 1.01 && odd <= 1000)) return json({ error: 'Odd inválida.' }, 400);
      const kickoff = t.kickoff ? new Date(t.kickoff) : null;
      if (kickoff && isNaN(+kickoff)) return json({ error: 'Hora do jogo inválida.' }, 400);
      const result = ['pending', 'won', 'lost', 'void'].includes(t.result) ? t.result : 'pending';
      const row = { day, match, pick, odd, league: txt(t.league, 80), analysis: txt(t.analysis, 4000), kickoff: kickoff?.toISOString() ?? null, result, updated_at: new Date().toISOString() };
      const q = t.id ? admin.from('premium_tips').update(row).eq('id', String(t.id)) : admin.from('premium_tips').insert(row);
      const { error } = await q;
      if (error) return json({ error: /duplicate|unique/i.test(error.message) ? 'Já há uma aposta premium nesse dia.' : error.message }, 400);
    }
    if (body.action === 'premium-delete') {
      const id = String(body.id ?? '');
      const { count } = await admin.from('premium_purchases').select('id', { count: 'exact', head: true }).eq('tip_id', id);
      if (count) return json({ error: 'Já foi comprada: não se pode apagar (edita-a).' }, 400);
      const { error } = await admin.from('premium_tips').delete().eq('id', id);
      if (error) throw error;
    }
    if (['premium', 'premium-price', 'premium-save', 'premium-delete'].includes(body.action)) {
      const [{ data: tips }, { data: buys }, price] = await Promise.all([
        admin.from('premium_tips').select('*').order('day', { ascending: false }).limit(60),
        admin.from('premium_purchases').select('tip_id, amount_cents, emailed_at').limit(5000),
        premiumPrice(),
      ]);
      const stats = new Map<string, { n: number; cents: number; unsent: number }>();
      for (const b of buys ?? []) {
        const s = stats.get(b.tip_id) ?? { n: 0, cents: 0, unsent: 0 };
        s.n++;
        s.cents += b.amount_cents;
        if (!b.emailed_at) s.unsent++;
        stats.set(b.tip_id, s);
      }
      return json({ price: price ?? DEFAULT_PRICE, tips: (tips ?? []).map((t) => ({ ...t, sales: stats.get(t.id) ?? { n: 0, cents: 0, unsent: 0 } })) });
    }
    return json({ error: 'Ação inválida.' }, 400);
  } catch (e) {
    return json({ error: (e as Error).message }, 400);
  }
});
