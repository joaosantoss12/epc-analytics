import { supabase } from './supabase';

import type { PaidPlan } from './types';

/** Acerta o PRO com o Stripe já (ao voltar do checkout, sem esperar pelo webhook). */
/** Compras de planos abertas? (O servidor também as recusa enquanto o secret SALES_OPEN não for 1.) */
export const SALES_OPEN = false;

export async function syncBilling(session?: string | null) {
  await supabase.functions.invoke('billing', { body: { action: 'sync', session: session || undefined } }).catch(() => null);
}

export type BillingPeriod = 'month' | 'quarter' | 'year';
/** Meses de cada período (para o preço por mês). */
export const PERIOD_MONTHS: Record<BillingPeriod, number> = { month: 1, quarter: 3, year: 12 };
export interface PlanPrice {
  plan: PaidPlan;
  period: BillingPeriod;
  /** Euros cobrados por período. */
  eur: number;
  /** Preço riscado (por período), se houver. */
  was: number | null;
  price: string;
}

/** Preços em vigor no Stripe (mensal, trimestral, anual). null = não foi possível ler. */
export async function fetchPrices(): Promise<PlanPrice[] | null> {
  const { data } = await supabase.functions.invoke('billing', { body: { action: 'prices' } }).catch(() => ({ data: null }));
  return Array.isArray(data?.prices) ? (data.prices as PlanPrice[]) : null;
}

/** Abre o Stripe Checkout (plano) ou o portal de faturação; devolve a mensagem de erro, se houver. */
export async function openBilling(body: { action: 'checkout' | 'buy'; plan: PaidPlan; period: BillingPeriod } | { action: 'portal' }): Promise<string | null> {
  const { data, error } = await supabase.functions.invoke('billing', { body: { ...body, returnUrl: window.location.origin } });
  if (data?.url) {
    window.location.href = data.url;
    return null;
  }
  if (data?.error) return data.error;
  // FunctionsHttpError: a mensagem real vem no corpo da resposta.
  const ctx = (error as { context?: Response } | null)?.context;
  const body2 = ctx ? await ctx.json().catch(() => null) : null;
  return body2?.error ?? 'Não foi possível abrir os pagamentos.';
}

/** Deixa de renovar (cancel) ou volta a renovar (resume). Devolve a mensagem de erro, ou null se correu bem. */
export async function setRenewal(action: 'cancel' | 'resume'): Promise<string | null> {
  const { data, error } = await supabase.functions.invoke('billing', { body: { action } });
  if (data?.ok) return null;
  if (data?.error) return data.error;
  const ctx = (error as { context?: Response } | null)?.context;
  const body2 = ctx ? await ctx.json().catch(() => null) : null;
  return body2?.error ?? 'Não foi possível alterar a subscrição.';
}
