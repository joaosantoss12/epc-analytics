import type { Bet, BetStatus, BetType } from './types';

export interface BetFilters {
  from: string;
  to: string;
  statuses: BetStatus[];
  types: BetType[];
  moment: '' | 'pre' | 'live';
  sport: string;
  bookmakers: string[];
  markets: string[];
  strategies: string[];
  competitions: string[];
  team: string;
  minOdd: string;
  maxOdd: string;
  minStake: string;
  maxStake: string;
  weekdays: number[];
  search: string;
}

export const EMPTY_FILTERS: BetFilters = {
  from: '',
  to: '',
  statuses: [],
  types: [],
  moment: '',
  sport: '',
  bookmakers: [],
  markets: [],
  strategies: [],
  competitions: [],
  team: '',
  minOdd: '',
  maxOdd: '',
  minStake: '',
  maxStake: '',
  weekdays: [],
  search: '',
};

export function countActive(f: BetFilters) {
  return Object.entries(f).filter(([k, v]) => k !== 'search' && (Array.isArray(v) ? v.length : v !== '')).length;
}

const has = (list: string[], v: string | null) => !list.length || (v != null && list.includes(v));
const num = (s: string) => (s === '' ? null : Number(s.replace(',', '.')));

export function applyFilters(bets: Bet[], f: BetFilters) {
  const minOdd = num(f.minOdd), maxOdd = num(f.maxOdd), minStake = num(f.minStake), maxStake = num(f.maxStake);
  const q = f.search.trim().toLowerCase();
  const team = f.team.trim().toLowerCase();
  return bets.filter((b) => {
    if (f.from && b.event_date < f.from) return false;
    if (f.to && b.event_date > f.to) return false;
    if (f.statuses.length && !f.statuses.includes(b.status)) return false;
    if (f.types.length && !f.types.includes(b.bet_type)) return false;
    if (f.moment && b.moment !== f.moment) return false;
    if (f.sport && b.sport !== f.sport) return false;
    if (!has(f.bookmakers, b.bookmaker) || !has(f.markets, b.market) || !has(f.strategies, b.strategy) || !has(f.competitions, b.competition))
      return false;
    if (team && !`${b.home ?? ''} ${b.away ?? ''}`.toLowerCase().includes(team)) return false;
    if (minOdd != null && b.odd < minOdd) return false;
    if (maxOdd != null && b.odd > maxOdd) return false;
    if (minStake != null && b.stake < minStake) return false;
    if (maxStake != null && b.stake > maxStake) return false;
    if (f.weekdays.length && !f.weekdays.includes(new Date(`${b.event_date}T00:00:00`).getDay())) return false;
    if (q) {
      const hay = [b.home, b.away, b.competition, b.market, b.selection, b.player, b.note, b.bookmaker].join(' ').toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}
