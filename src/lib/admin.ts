import { supabase } from './supabase';
import type { BillingPeriod, PlanPrice } from './billing';
import type { PaidPlan } from './types';
import type { PremiumTip } from './premium';

export interface AdminUser {
  id: string;
  email: string | null;
  nickname: string | null;
  is_admin: boolean;
  pro_plan: PaidPlan | null;
  pro_until: string | null;
  pro_cancel_at: string | null;
  /** Análises com IA extra por dia (somam ao limite do plano). */
  ai_bonus: number;
  /** Tem cliente no Stripe (pode ter subscrição). */
  stripe: boolean;
  /** Data de registo da conta. */
  created_at: string | null;
  /** Total pago no Stripe (cêntimos, sem reembolsos). 0 = nunca comprou (plano de oferta, se tiver). */
  spent_cents?: number;
}

/** Chama a função `admin` (só administradores); devolve os dados ou lança a mensagem de erro. */
async function call<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke('admin', { body });
  if (data && !data.error) return data as T;
  if (data?.error) throw new Error(data.error);
  const ctx = (error as { context?: Response } | null)?.context;
  const j = ctx ? await ctx.json().catch(() => null) : null;
  throw new Error(j?.error ?? 'Pedido falhou.');
}

/** `all`: todas as contas (com data de registo), para contar e filtrar no painel. */
export const adminUsers = (q: string, all = false) => call<{ users: AdminUser[] }>({ action: 'users', q, all }).then((r) => r.users);
export const adminSetUser = (id: string, patch: { is_admin?: boolean; plan?: PaidPlan | null; until?: string; ai_bonus?: number; ai_add?: number }) =>
  call<{ user: AdminUser }>({ action: 'set-user', id, ...patch }).then((r) => r.user);
/** Soma `hours` a todos os planos ativos de `plan` (ou de todos); quem paga no Stripe fica com a cobrança adiada. */
export const adminBuyers = () => call<{ spent: Record<string, number> }>({ action: 'buyers' }).then((r) => r.spent);
export const adminExtend = (plan: PaidPlan | 'all', hours: number) => call<{ n: number; stripe: number; failed: string[] }>({ action: 'extend', plan, hours });
export type MailAttachment = { filename: string; content: string };
/** Email para estas contas (sempre em BCC). `via`: smtp, resend, ou resend-test (só chega ao dono da conta Resend). */
export const adminEmail = (ids: string[], subject: string, body: string, attachments: MailAttachment[]) =>
  call<{ sent: number; total: number; failed: string[]; via: string }>({ action: 'email', ids, subject, body, attachments });
export const adminPrices = () => call<{ prices: PlanPrice[] }>({ action: 'prices' }).then((r) => r.prices);
export const adminSetPrice = (plan: PaidPlan, period: BillingPeriod, eur: number | null, was: number | null) =>
  call<{ prices: PlanPrice[] }>({ action: 'set-price', plan, period, eur, was }).then((r) => r.prices);

/** Dias grátis de ELITE para cada conta criada a partir de agora (0 = desligado). */
export async function adminTrialDays(): Promise<number> {
  const { data, error } = await supabase.from('app_settings').select('value').eq('key', 'trial_days').maybeSingle();
  if (error) throw new Error(error.message);
  return Number(data?.value ?? 0) || 0;
}
export async function adminSetTrialDays(days: number) {
  const { error } = await supabase.from('app_settings').upsert({ key: 'trial_days', value: days, updated_at: new Date().toISOString() });
  if (error) throw new Error(error.message);
}

// ───────────── Apostas Premium ─────────────
export interface AdminPremiumTip extends PremiumTip {
  sales: { n: number; cents: number; unsent: number };
}
export interface AdminPremium {
  price: number;
  tips: AdminPremiumTip[];
}
export type PremiumDraft = Omit<PremiumTip, 'id' | 'odd'> & { id?: string; odd: number | string | null };
export const adminPremium = () => call<AdminPremium>({ action: 'premium' });
export const adminPremiumSave = (tip: PremiumDraft) => call<AdminPremium>({ action: 'premium-save', tip });
export const adminPremiumDelete = (id: string) => call<AdminPremium>({ action: 'premium-delete', id });
export const adminPremiumPrice = (eur: number) => call<AdminPremium>({ action: 'premium-price', eur });
