import { supabase } from './supabase';
import type { BillingPeriod, PlanPrice } from './billing';
import type { PaidPlan } from './types';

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

export const adminUsers = (q: string) => call<{ users: AdminUser[] }>({ action: 'users', q }).then((r) => r.users);
export const adminSetUser = (id: string, patch: { is_admin?: boolean; plan?: PaidPlan | null; until?: string; ai_bonus?: number }) =>
  call<{ user: AdminUser }>({ action: 'set-user', id, ...patch }).then((r) => r.user);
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
