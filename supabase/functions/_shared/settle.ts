// Liquidação de um mercado com o jogo já acabado (porta, no servidor, do `settle` de src/lib/tipLog.ts, só para jogos
// terminados). O que precisa de dados que o jogo não traz (cantos ao intervalo, jogadores) fica 'void': sai das contas.

type Side = 'home' | 'away';
export type Settle =
  | { t: 'count'; what: string; over: boolean; line: number }
  | { t: 'result'; pick: 'home' | 'draw' | 'away' | '1X' | 'X2' | '12'; half?: boolean }
  | { t: 'btts'; yes: boolean }
  | { t: 'diff'; what: 'corners' | 'cards'; side: Side; h: number }
  | { t: 'next'; side: Side | 'none'; from: number }
  | { t: 'window'; side: Side | 'any'; from: number; to: number }
  | { t: 'player'; [k: string]: unknown };

export type Outcome = 'won' | 'lost' | 'void';

interface Ev {
  type: string;
  detail: string;
  time: { elapsed: number; extra?: number | null };
  team: { id: number };
}
export interface Fx {
  fixture: { id: number; status: { short: string } };
  teams: { home: { id: number }; away: { id: number } };
  goals: { home: number | null; away: number | null };
  score: { halftime: { home: number | null; away: number | null }; fulltime: { home: number | null; away: number | null } };
  events?: Ev[];
  statistics?: { team: { id: number }; statistics: { type: string; value: number | string | null }[] }[];
}

export const FINISHED = ['FT', 'AET', 'PEN'];
export const VOIDED = ['PST', 'CANC', 'ABD', 'AWD', 'WO'];

const scored = (e: Ev) => e.type === 'Goal' && e.detail !== 'Missed Penalty';
const at = (e: Ev) => e.time.elapsed + (e.time.extra ?? 0) / 100;
const statOf = (f: Fx, side: Side, type: string) => {
  const t = (f.statistics ?? []).find((x) => x.team.id === f.teams[side].id);
  if (!t) return null;
  const v = Number(t.statistics.find((s) => s.type === type)?.value ?? 0);
  return isNaN(v) ? 0 : v;
};
const statSum = (f: Fx, type: string) => {
  const a = statOf(f, 'home', type);
  const b = statOf(f, 'away', type);
  return a == null || b == null ? null : a + b;
};
const cardsOf = (f: Fx, side: Side | null, half: 0 | 1 | 2) => {
  const ev = (f.events ?? []).filter((e) => e.type === 'Card' && (side == null || e.team.id === f.teams[side].id) && (half === 0 || (half === 1 ? e.time.elapsed <= 45 : e.time.elapsed > 45)));
  if (ev.length || half) return f.events ? ev.length : null;
  if (side == null) {
    const y = statSum(f, 'Yellow Cards');
    return y == null ? null : y + (statSum(f, 'Red Cards') ?? 0);
  }
  const y = statOf(f, side, 'Yellow Cards');
  return y == null ? null : y + (statOf(f, side, 'Red Cards') ?? 0);
};

/** Resultado de um mercado num jogo terminado (90', sem prolongamento). */
export function settleDone(s: Settle | null, f: Fx): Outcome {
  if (!s || !FINISHED.includes(f.fixture.status.short)) return 'void';
  const g = f.score.fulltime.home != null ? f.score.fulltime : f.goals;
  const gh = g.home ?? 0;
  const ga = g.away ?? 0;
  const ht = f.score.halftime;
  const ev = f.events ?? [];
  const win = (b: boolean): Outcome => (b ? 'won' : 'lost');

  switch (s.t) {
    case 'result': {
      const [h, a] = s.half ? [ht.home, ht.away] : [gh, ga];
      if (h == null || a == null) return 'void';
      const r = h > a ? 'home' : h < a ? 'away' : 'draw';
      return win(s.pick === r || (s.pick === '1X' && r !== 'away') || (s.pick === 'X2' && r !== 'home') || (s.pick === '12' && r !== 'draw'));
    }
    case 'btts':
      return win(gh > 0 && ga > 0 ? s.yes : !s.yes);
    case 'count': {
      const hh = ht.home;
      const ha = ht.away;
      let n: number | null;
      switch (s.what) {
        case 'goals': n = gh + ga; break;
        case 'goals_home': n = gh; break;
        case 'goals_away': n = ga; break;
        case 'goals1h': n = hh == null || ha == null ? null : hh + ha; break;
        case 'goals1h_home': n = hh; break;
        case 'goals1h_away': n = ha; break;
        case 'goals2h': n = hh == null || ha == null ? null : gh + ga - hh - ha; break;
        case 'goals2h_home': n = hh == null ? null : gh - hh; break;
        case 'goals2h_away': n = ha == null ? null : ga - ha; break;
        case 'corners': n = statSum(f, 'Corner Kicks'); break;
        case 'corners_home': n = statOf(f, 'home', 'Corner Kicks'); break;
        case 'corners_away': n = statOf(f, 'away', 'Corner Kicks'); break;
        case 'cards': n = cardsOf(f, null, 0); break;
        case 'cards1h': n = f.events?.length ? cardsOf(f, null, 1) : null; break;
        case 'cards2h': n = f.events?.length ? cardsOf(f, null, 2) : null; break;
        case 'cards_home': n = cardsOf(f, 'home', 0); break;
        case 'cards_away': n = cardsOf(f, 'away', 0); break;
        default: n = null; // cantos por parte: precisam dos cantos ao intervalo
      }
      if (n == null) return 'void';
      return win(n > s.line === s.over);
    }
    case 'diff': {
      const other: Side = s.side === 'home' ? 'away' : 'home';
      const [a, b] = s.what === 'corners' ? [statOf(f, s.side, 'Corner Kicks'), statOf(f, other, 'Corner Kicks')] : [cardsOf(f, s.side, 0), cardsOf(f, other, 0)];
      if (a == null || b == null) return 'void';
      return win(a - b + s.h > 0);
    }
    case 'next': {
      if (!f.events) return 'void';
      const next = ev.filter((e) => scored(e) && e.time.elapsed > s.from).sort((a, b) => at(a) - at(b))[0];
      if (!next) return win(s.side === 'none');
      return win(s.side !== 'none' && next.team.id === f.teams[s.side].id);
    }
    case 'window': {
      if (!f.events) return 'void';
      return win(ev.some((e) => scored(e) && e.time.elapsed > s.from && (s.to >= 90 || e.time.elapsed <= s.to) && (s.side === 'any' || e.team.id === f.teams[s.side].id)));
    }
    default:
      return 'void';
  }
}
