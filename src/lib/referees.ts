// Cartões por árbitro (calculado e guardado no servidor; ver supabase/functions/_shared/referees.ts).
import { football, seasonFor } from './football';

export interface RefereeRow {
  key: string;
  name: string;
  games: number;
  yellow: number;
  red: number;
  teams: Record<string, { games: number; yellow: number; red: number }>;
}

/** Mesmo árbitro escrito de formas diferentes ("A. Taylor", "Anthony Taylor, England") → "a taylor". */
export function refereeKey(raw: string): string {
  const name = raw.split(',')[0].normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z\s.-]/g, '').trim();
  const parts = name.split(/[\s.]+/).filter(Boolean);
  if (parts.length < 2) return parts[0] ?? '';
  return `${parts[0][0]} ${parts[parts.length - 1]}`;
}

/** Árbitros de uma liga na época atual. */
export const leagueReferees = (league: number) => football<RefereeRow>('referees', { league, season: seasonFor(league) });

export const findReferee = (rows: RefereeRow[], raw: string | null | undefined) => {
  const k = raw ? refereeKey(raw) : '';
  return k ? rows.find((r) => r.key === k) : undefined;
};

/** Cartões por jogo (vermelho conta como 1 cartão). */
export const cardsPerGame = (r: { games: number; yellow: number; red: number }) => (r.games ? (r.yellow + r.red) / r.games : 0);

/**
 * Cartões e cantos de um jogo terminado: c = [amarelos casa, vermelhos casa, amarelos fora, vermelhos fora], k = [cantos casa, cantos fora], s = [remates à baliza casa, fora],
 * g = golos com [minuto, lado que marcou (0 casa, 1 fora)] (descontos no 45/90; null ou ausente = sem minutos, ex.: ainda por pedir).
 */
export interface MatchStat {
  id: number;
  r: string;
  h: number;
  a: number;
  c: [number, number, number, number] | null;
  k: [number, number] | null;
  s: [number, number] | null;
  g?: [number, 0 | 1][] | null;
  /** Cartões: [minuto, lado (0 casa, 1 fora), tipo (0 amarelo, 1 segundo amarelo, 2 vermelho)]; null/ausente = sem dados. */
  y?: [number, 0 | 1, 0 | 1 | 2][] | null;
  /** Cantos da 1ª parte [casa, fora]; null/ausente = ainda sem dados (vão sendo recolhidos aos poucos). */
  kh?: [number, number] | null;
}

/** Cartões, cantos e minutos dos golos de cada jogo da época atual (mesmo resumo do servidor que os árbitros, sem pedidos extra). */
export const leagueMatchStats = (league: number) => football<MatchStat>('matchstats', { league, season: seasonFor(league) });
