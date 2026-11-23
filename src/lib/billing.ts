import { supabase } from './supabase';

import type { PaidPlan } from './types';

/** Acerta o PRO com o Stripe já (ao voltar do checkout, sem esperar pelo webhook). */
export async function syncBilling() {
  await supabase.functions.invoke('billing', { body: { action: 'sync' } }).catch(() => null);
}

/** Abre o Stripe Checkout (plano) ou o portal de faturação; devolve a mensagem de erro, se houver. */
export async function openBilling(body: { action: 'checkout'; plan: PaidPlan } | { action: 'portal' }): Promise<string | null> {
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
