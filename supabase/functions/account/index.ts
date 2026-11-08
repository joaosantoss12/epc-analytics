// Conta de quem chama:
//  { action: 'apple-link', code } → guarda o refresh_token do "Iniciar sessão com a Apple" (para o revogar depois).
//  { action: 'delete' } → cancela as subscrições no Stripe, revoga o login da Apple e apaga o utilizador.
// Todos os dados (apostas, listas, bots, jogo, push…) saem em cascata com o utilizador (on delete cascade).
// A subscrição da App Store não se pode cancelar daqui: a app avisa o utilizador para a cancelar no iPhone.
import { admin, cors, json } from '../_shared/apifootball.ts';
import { appleKeyFromEnv, exchangeCode, revokeToken } from '../_shared/applesignin.ts';
import { stripe, stripeReady } from '../_shared/stripe.ts';

const LIVE = new Set(['active', 'trialing', 'past_due', 'unpaid', 'incomplete']);
const appleKey = appleKeyFromEnv((k) => Deno.env.get(k));

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });

  const token = req.headers.get('Authorization')?.replace('Bearer ', '');
  const { data: auth } = await admin.auth.getUser(token ?? '');
  const user = auth?.user;
  if (!user) return json({ error: 'Sessão inválida.' }, 401);

  const body = (await req.json().catch(() => ({}))) as { action?: string; code?: unknown };

  if (body.action === 'apple-link') {
    if (typeof body.code !== 'string' || !body.code) return json({ error: 'Pedido inválido.' }, 400);
    if (!appleKey) return json({ ok: false, reason: 'not-configured' });
    try {
      const refresh = await exchangeCode(appleKey, body.code);
      const { error } = await admin.from('apple_tokens').upsert({ user_id: user.id, refresh_token: refresh, created_at: new Date().toISOString() });
      if (error) throw error;
      return json({ ok: true });
    } catch (e) {
      console.error('apple-link', e);
      return json({ error: 'Não foi possível ligar a conta Apple.' }, 502);
    }
  }

  if (body.action !== 'delete') return json({ error: 'Pedido inválido.' }, 400);

  // Primeiro o Stripe: se falhar, não se apaga nada (não pode ficar uma subscrição a cobrar sem conta).
  const { data: prof } = await admin.from('profiles').select('stripe_customer_id').eq('id', user.id).maybeSingle();
  const customer = prof?.stripe_customer_id as string | null;
  if (customer && stripeReady()) {
    try {
      const subs = await stripe<{ data: { id: string; status: string }[] }>('GET', `subscriptions?customer=${encodeURIComponent(customer)}&status=all&limit=100`);
      for (const s of subs.data) if (LIVE.has(s.status)) await stripe('DELETE', `subscriptions/${s.id}`);
    } catch (e) {
      return json({ error: `Não foi possível cancelar a subscrição: ${(e as Error).message}` }, 502);
    }
  }

  // Revogar o login da Apple. Uma falha aqui não impede apagar a conta (fica no registo da função).
  const { data: tok } = await admin.from('apple_tokens').select('refresh_token').eq('user_id', user.id).maybeSingle();
  if (tok?.refresh_token && appleKey) {
    await revokeToken(appleKey, tok.refresh_token as string).catch((e) => console.error('apple revoke', user.id, e));
  }

  const { error } = await admin.auth.admin.deleteUser(user.id);
  if (error) return json({ error: error.message }, 500);
  return json({ ok: true });
});
