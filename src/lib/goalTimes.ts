// Distribuição dos golos no tempo (blocos de 15'), a partir do minuto de cada golo guardado no servidor (loja de
// estatísticas por jogo, sem pedidos extra à API). Serve para mostrar (marcados/sofridos de cada equipa, todos os jogos
// ou só em casa/fora) e para o modelo: os blocos da liga ajustados a quem ataca e a quem defende em cada lado do jogo.
import { BLOCKS } from './engine';
import type { MatchStat } from './referees';

type Pair = [number, number];

/** Blocos de 15' (os descontos contam no último de cada parte; o prolongamento fica de fora). */
export const BUCKETS = ["0–15'", "16–30'", "31–45'", "46–60'", "61–75'", "76–90'"] as const;
const N = BUCKETS.length;
const zeros = () => Array<number>(N).fill(0);
const sum = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0);
const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

/** Bloco de um minuto (1–15 → 0, …, 76–90 → 5); -1 no prolongamento. */
export const bucketOf = (m: number) => (m > 90 ? -1 : Math.min(N - 1, Math.floor((Math.max(1, m) - 1) / 15)));

export type Venue = 'all' | 'home' | 'away';
export interface GoalDist {
  /** Jogos com os minutos dos golos (os outros não contam). */
  games: number;
  scored: number[];
  conceded: number[];
}

/** Golos marcados e sofridos de uma equipa por bloco (`home`/`away` = só os jogos dela em casa/fora). */
export function goalDist(stats: MatchStat[], team: number, venue: Venue = 'all'): GoalDist {
  const out: GoalDist = { games: 0, scored: zeros(), conceded: zeros() };
  for (const s of stats) {
    if (!s.g) continue;
    const side = s.h === team ? 0 : s.a === team ? 1 : -1;
    if (side < 0 || (venue === 'home' && side !== 0) || (venue === 'away' && side !== 1)) continue;
    out.games++;
    for (const [m, by] of s.g) {
      const b = bucketOf(m);
      if (b >= 0) (by === side ? out.scored : out.conceded)[b]++;
    }
  }
  return out;
}

/** Contagens de toda a liga e de cada equipa (todos os jogos), feitas uma vez por liga para o modelo. */
export interface GoalTable {
  league: number[];
  /** Jogos da liga com minutos. */
  games: number;
  teams: Map<number, GoalDist>;
}

export function goalTable(stats: MatchStat[]): GoalTable {
  const t: GoalTable = { league: zeros(), games: 0, teams: new Map() };
  const of = (id: number) => {
    let d = t.teams.get(id);
    if (!d) t.teams.set(id, (d = { games: 0, scored: zeros(), conceded: zeros() }));
    return d;
  };
  for (const s of stats) {
    if (!s.g) continue;
    t.games++;
    const sides = [of(s.h), of(s.a)];
    sides[0].games++;
    sides[1].games++;
    for (const [m, by] of s.g) {
      const b = bucketOf(m);
      if (b < 0) continue;
      t.league[b]++;
      sides[by].scored[b]++;
      sides[1 - by].conceded[b]++;
    }
  }
  return t;
}

/** Parte de uma lista de contagens em cada bloco (null sem golos). */
export const shares = (xs: readonly number[]) => {
  const n = sum(xs);
  return n ? xs.map((x) => x / n) : null;
};

/** Blocos de cada lado num jogo (somam 1), os da liga e quantos golos com minuto pesam em cada lado. */
export interface Timing {
  home: number[];
  away: number[];
  league: number[];
  n: Pair;
}

/** Golos da liga com minuto para pesar metade face aos blocos europeus. */
const LEAGUE_K = 300;
/** Golos para pesar metade numa equipa: o padrão por minuto de cada equipa repete-se pouco de época para época, por isso encolhe muito. */
const TEAM_K = 100;
/** Abaixo disto (ex.: loja ainda a encher) fica tudo com os blocos de sempre. */
const MIN_LEAGUE_GOALS = 150;

/**
 * Blocos de 15' de cada lado de um jogo: os da liga (os seus golos com minuto, encolhidos para os blocos europeus)
 * vezes o desvio de quem ataca e de quem defende face à liga. Casa marca = golos marcados pela casa + sofridos pela
 * equipa de fora (todos os jogos de cada uma), encolhidos com 100 golos e presos entre 0,7× e 1,4× por bloco.
 */
export function matchTiming(t: GoalTable | null | undefined, home: number, away: number): Timing | null {
  if (!t) return null;
  const total = sum(t.league);
  if (total < MIN_LEAGUE_GOALS) return null;
  const base = t.league.map((c, i) => (c + LEAGUE_K * BLOCKS[i]) / (total + LEAGUE_K));
  const raw = t.league.map((c) => (c + 1) / (total + N));
  const side = (att?: GoalDist, def?: GoalDist) => {
    const c = raw.map((_, i) => (att?.scored[i] ?? 0) + (def?.conceded[i] ?? 0));
    const n = sum(c);
    const b = base.map((x, i) => x * clamp((c[i] + TEAM_K * raw[i]) / ((n + TEAM_K) * raw[i]), 0.7, 1.4));
    const s = sum(b);
    return { blocks: b.map((x) => x / s), n };
  };
  const h = side(t.teams.get(home), t.teams.get(away));
  const a = side(t.teams.get(away), t.teams.get(home));
  return { home: h.blocks, away: a.blocks, league: base, n: [h.n, a.n] };
}

const firstHalf = (b: readonly number[]) => b[0] + b[1] + b[2];

/**
 * Parte dos golos de cada lado na 1ª parte: a da liga (`h1Share`, dos resultados ao intervalo de 3 épocas, muito mais
 * amostra) mexida pelo desvio dos blocos deste jogo face aos da liga. Sem `t`, os dois lados ficam com a da liga.
 */
export function firstHalfShares(t: Timing | null, h1Share: number): Pair {
  if (!t) return [h1Share, h1Share];
  const lg = firstHalf(t.league);
  const one = (b: number[]) => clamp((h1Share * firstHalf(b)) / lg, 0.3, 0.6);
  return [one(t.home), one(t.away)];
}
