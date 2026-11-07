// { action: 'delete' } → apaga a conta de quem chama: cancela as subscrições no Stripe e apaga o utilizador.
// Todos os dados (apostas, listas, bots, jogo, push…) saem em cascata com o utilizador (on delete cascade).
import { admin, cors, json } from '../_shared/apifootball.ts';
import { stripe, stripeReady } from '../_shared/stripe.ts';

const LIVE = new Set(['active', 'trialing', 'past_due', 'unpaid', 'incomplete']);

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });

  const token = req.headers.get('Authorization')?.replace('Bearer ', '');
  const { data: auth } = await admin.auth.getUser(token ?? '');
  const user = auth?.user;
  if (!user) return json({ error: 'Sessão inválida.' }, 401);

  const { action } = await req.json().catch(() => ({}));
  if (action !== 'delete') return json({ error: 'Pedido inválido.' }, 400);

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

  const { error } = await admin.auth.admin.deleteUser(user.id);
  if (error) return json({ error: error.message }, 500);
  return json({ ok: true });
});
