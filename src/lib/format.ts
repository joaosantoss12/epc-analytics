import type { Bet, Profile } from './types';

export function matchLabel(b: Bet) {
  if (b.home || b.away) return `${b.home ?? '?'} vs ${b.away ?? '?'}`;
  return b.selection || b.player || 'Aposta';
}

const eur = new Intl.NumberFormat('pt-PT', { style: 'currency', currency: 'EUR' });
const num = new Intl.NumberFormat('pt-PT', { maximumFractionDigits: 2 });

export function money(value: number, profile?: Pick<Profile, 'display_mode' | 'unit_value'> | null) {
  if (profile?.display_mode === 'units') return `${num.format(value / profile.unit_value)} u`;
  return eur.format(value);
}

export function signed(value: number, profile?: Pick<Profile, 'display_mode' | 'unit_value'> | null) {
  const s = money(value, profile);
  return value > 0 ? `+${s}` : s;
}

export const pct = (value: number) => `${value > 0 ? '+' : ''}${num.format(value)}%`;
export const plainPct = (value: number) => `${num.format(value)}%`;
export const odd = (value: number) => value.toFixed(2);

export function toneOf(value: number) {
  if (value > 0) return 'text-win';
  if (value < 0) return 'text-loss';
  return 'text-sub';
}

export const fmtDate = (iso: string) =>
  new Date(`${iso}T00:00:00`).toLocaleDateString('pt-PT', { day: '2-digit', month: 'short' });

export const todayIso = () => new Date().toLocaleDateString('sv-SE');
