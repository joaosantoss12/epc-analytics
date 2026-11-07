import { supabase } from './supabase';

export type Plan = 'monthly' | 'quarterly' | 'yearly';

/** Abre o Stripe Checkout (plano) ou o portal de faturação; devolve a mensagem de erro, se houver. */
export async function openBilling(body: { action: 'checkout'; plan: Plan } | { action: 'portal' }): Promise<string | null> {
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
