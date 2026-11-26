// Planos pagos de uma só vez (sem renovação): servem para MB WAY, Multibanco e outros métodos sem débito recorrente.
// O checkout é `mode: payment` com metadata { app: 'stakely', kind: 'plan-once', user_id, plan, period }.
// Ativar é idempotente: o webhook e o regresso do checkout podem chegar ao mesmo tempo.
import { admin } from './apifootball.ts';
import { PLANS, PERIODS, type Period, type Plan } from './stripe.ts';

export const MONTHS: Record<Period, number> = { month: 1, quarter: 3, year: 12 };

export interface OnceSession {
  id: string;
  payment_status?: string;
  metadata?: Record<string, string> | null;
}

export const isPlanOnce = (s: OnceSession) => s.metadata?.app === 'stakely' && s.metadata?.kind === 'plan-once';

/** Dá o plano pago: soma o período ao que ainda falta (ou a partir de agora). true = ativado agora. */
export async function fulfillPlanOnce(s: OnceSession): Promise<boolean> {
  if (!isPlanOnce(s) || s.payment_status !== 'paid') return false;
  const { user_id, plan, period } = s.metadata!;
  if (!user_id || !(plan in PLANS) || !(period in PERIODS)) return false;

  // Quem marcar primeiro a sessão é quem ativa (chave primária: a segunda inserção falha).
  const { error: claim } = await admin.from('api_cache').insert({ key: `plan-once|${s.id}`, data: { user_id, plan, period }, fetched_at: new Date().toISOString() });
  if (claim) {
    if (/duplicate|23505/i.test(`${claim.code} ${claim.message}`)) return false;
    throw claim;
  }

  try {
    const { data: prof } = await admin.from('profiles').select('pro_until').eq('id', user_id).single();
    const now = Date.now();
    const cur = prof?.pro_until ? new Date(prof.pro_until).getTime() : 0;
    const until = new Date(Math.max(now, cur));
    until.setMonth(until.getMonth() + MONTHS[period as Period]);
    const iso = until.toISOString();
    const { error } = await admin.from('profiles').update({ pro_plan: plan as Plan, pro_until: iso, pro_cancel_at: iso }).eq('id', user_id);
    if (error) throw error;
    return true;
  } catch (e) {
    // Não ficou ativado: liberta a marca para o Stripe (ou o regresso) tentar outra vez.
    await admin.from('api_cache').delete().eq('key', `plan-once|${s.id}`);
    throw e;
  }
}
