import type { Bankroll, Bet, Movement } from './types';

export interface Summary {
  initial: number;
  deposits: number;
  withdrawals: number;
  current: number;
  profit: number;
  staked: number;
  roi: number;
  settled: number;
  wins: number;
  losses: number;
  pending: number;
  hitRate: number;
  avgOdd: number;
  avgStake: number;
  greenDays: number;
  redDays: number;
}

const isWin = (b: Bet) => b.status === 'green' || b.status === 'half_green' || (b.status === 'cashout' && b.profit > 0);
const isLoss = (b: Bet) => b.status === 'red' || b.status === 'half_red' || (b.status === 'cashout' && b.profit < 0);

export function summarize(bets: Bet[], bankrolls: Bankroll[], movements: Movement[]): Summary {
  const settledBets = bets.filter((b) => b.status !== 'pending' && b.status !== 'void');
  const profit = sum(bets.map((b) => b.profit));
  const staked = sum(settledBets.map((b) => b.stake));
  const wins = settledBets.filter(isWin).length;
  const losses = settledBets.filter(isLoss).length;
  const initial = sum(bankrolls.map((b) => b.initial_amount));
  const deposits = sum(movements.filter((m) => m.kind === 'deposit').map((m) => m.amount));
  const withdrawals = sum(movements.filter((m) => m.kind === 'withdraw').map((m) => m.amount));

  const byDay = new Map<string, number>();
  for (const b of settledBets) byDay.set(b.event_date, (byDay.get(b.event_date) ?? 0) + b.profit);
  const days = [...byDay.values()];

  return {
    initial,
    deposits,
    withdrawals,
    current: initial + deposits - withdrawals + profit,
    profit,
    staked,
    roi: staked ? (profit / staked) * 100 : 0,
    settled: settledBets.length,
    wins,
    losses,
    pending: bets.filter((b) => b.status === 'pending').length,
    hitRate: wins + losses ? (wins / (wins + losses)) * 100 : 0,
    avgOdd: settledBets.length ? sum(settledBets.map((b) => b.odd)) / settledBets.length : 0,
    avgStake: settledBets.length ? staked / settledBets.length : 0,
    greenDays: days.filter((d) => d > 0).length,
    redDays: days.filter((d) => d < 0).length,
  };
}

/** Evolução da banca dia a dia (lucro acumulado + capital de partida e movimentos). */
export function evolution(bets: Bet[], start: number, movements: Movement[]) {
  const deltas = new Map<string, number>();
  for (const b of bets) if (b.status !== 'pending') deltas.set(b.event_date, (deltas.get(b.event_date) ?? 0) + b.profit);
  for (const m of movements)
    deltas.set(m.happened_on, (deltas.get(m.happened_on) ?? 0) + (m.kind === 'deposit' ? m.amount : -m.amount));
  let acc = start;
  return [...deltas.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, delta]) => {
      acc += delta;
      return { date, value: Math.round(acc * 100) / 100 };
    });
}

export interface RankRow {
  key: string;
  profit: number;
  staked: number;
  roi: number;
  count: number;
}

/** Agrupa apostas fechadas por um campo e ordena por lucro. */
export function rankBy(bets: Bet[], pick: (b: Bet) => (string | null)[]): RankRow[] {
  const map = new Map<string, RankRow>();
  for (const b of bets) {
    if (b.status === 'pending' || b.status === 'void') continue;
    for (const raw of pick(b)) {
      const key = raw?.trim();
      if (!key) continue;
      const row = map.get(key) ?? { key, profit: 0, staked: 0, roi: 0, count: 0 };
      row.profit += b.profit;
      row.staked += b.stake;
      row.count += 1;
      map.set(key, row);
    }
  }
  return [...map.values()]
    .map((r) => ({ ...r, roi: r.staked ? (r.profit / r.staked) * 100 : 0 }))
    .sort((a, b) => b.profit - a.profit);
}

export function profitByDay(bets: Bet[]) {
  const map = new Map<string, number>();
  for (const b of bets) if (b.status !== 'pending') map.set(b.event_date, (map.get(b.event_date) ?? 0) + b.profit);
  return map;
}

function sum(values: number[]) {
  return values.reduce((a, b) => a + Number(b), 0);
}
