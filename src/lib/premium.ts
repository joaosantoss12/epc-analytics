// Apostas Premium EPC: 1 aposta por dia, desbloqueada com um pagamento único no Stripe (função `premium`).
import { supabase } from './supabase';

export type PremiumResult = 'pending' | 'won' | 'lost' | 'void';

export interface PremiumTip {
  id: string;
  day: string;
  match: string;
  league: string | null;
  kickoff: string | null;
  pick: string;
  odd: number | null;
  analysis: string | null;
  result: PremiumResult;
}

export interface PremiumState {
  price: number;
  /** O envio de emails está configurado (senão a aposta só fica na app). */
  email?: boolean;
  /** A aposta de hoje: até ser comprada só se vê a liga, a hora e a odd. */
  today: { day: string; league: string | null; kickoff: string | null; odd: number | null; onSale: boolean; bought: boolean } | null;
  /** Apostas compradas por este utilizador (a mais recente primeiro). */
  purchases: (PremiumTip & { bought_at: string; emailed: boolean })[];
  /** Só no `confirm`: o pagamento já está feito. */
  paid?: boolean;
}

async function call<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke('premium', { body });
  if (data && !data.error) return data as T;
  if (data?.error) throw new Error(data.error);
  const ctx = (error as { context?: Response } | null)?.context;
  const j = ctx ? await ctx.json().catch(() => null) : null;
  throw new Error(j?.error ?? 'Não foi possível contactar o servidor.');
}

export const premiumState = () => call<PremiumState>({ action: 'state' });
export const premiumConfirm = (session_id: string) => call<PremiumState>({ action: 'confirm', session_id });
/** Vai para o Stripe Checkout. */
export async function premiumCheckout() {
  const { url } = await call<{ url: string }>({ action: 'checkout', returnUrl: window.location.origin });
  window.location.href = url;
}

export const RESULT_LABEL: Record<PremiumResult, string> = { pending: 'Por jogar', won: 'Ganha', lost: 'Perdida', void: 'Anulada' };
export const eur = (n: number) => `${n.toFixed(2).replace('.', ',').replace(',00', '')}€`;
export const fmtTipDay = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('pt-PT', { weekday: 'long', day: 'numeric', month: 'long' });
export const fmtKick = (t: string) => new Date(t).toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Lisbon' });
