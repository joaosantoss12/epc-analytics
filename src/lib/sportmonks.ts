// Sportmonks (pelo nosso servidor, sem gastar a quota da API-Football): posição da bola a cada ~5 s, tendências
// minuto a minuto, relato, cantos com minuto e onzes prováveis. Só cobre as 30 ligas do plano.
import { football, kickoffAt, type Fixture, type Lineup } from './football';

type Side = 'h' | 'a';
export interface SmTeam {
  name: string;
  color?: string;
  formation?: string;
  logo?: string;
}
export interface SmMatch {
  id: number;
  state: string;
  phase: 'pre' | 'live' | 'post';
  home: SmTeam;
  away: SmTeam;
  periods: { n: number; started: number | null; ended: number | null; added: number | null; ticking: boolean; min: number | null; sec: number | null }[];
  /** [parte, segundos no relógio, x, y]; x e y de 0 a 1, a casa ataca sempre para x = 1. */
  ball: [number, number, number, number][];
  /** chave (da, att, sh, on, off, cor, pos, bc, fouls) → lado → [parte, minuto, valor acumulado]. */
  trends: Record<string, Record<Side, [number, number, number][]>>;
  timeline: { m: number; x: number; s: Side; t: 'corner' | 'on' | 'off' | 'offside'; who?: string }[];
  events: { m: number; x: number; s: Side; t: number; who?: string; who2?: string; info?: string; res?: string }[];
  comments: { m: number | null; x: number | null; text: string; goal: boolean; imp: boolean }[];
  stats: Record<number, { h?: number; a?: number }>;
  predicted: { s: Side; name: string; num: number | null; grid: string | null; photo?: string | null }[];
  attendance?: number;
}

/** Pedido do jogo na Sportmonks (mesmos parâmetros em todo o lado, para partilhar a cache). */
export const smMatch = (f: Fixture, fresh = false) =>
  football<SmMatch>('sm/match', { fixture: f.fixture.id, ts: kickoffAt(f), home: f.teams.home.name, away: f.teams.away.name, league: f.league.id }, { fresh });

// --- Relógio --------------------------------------------------------------------------------------

/** Minuto como se mostra ("45'+3", "67'") a partir da parte e dos segundos do relógio da Sportmonks. */
export function clockLabel(part: number, sec: number) {
  const m = Math.floor(sec / 60) + 1;
  const end = part === 1 ? 45 : part === 2 ? 90 : part === 3 ? 105 : 120;
  return m > end ? `${end}'+${m - end}` : `${m}'`;
}

// --- Tendências (valores acumulados minuto a minuto) --------------------------------------------------------------

/** Valor acumulado de uma tendência até à parte `p`, minuto `m` (para o replay). */
export function trendAt(d: SmMatch, key: string, s: Side, p: number, m: number) {
  let v: number | null = null;
  for (const [tp, tm, tv] of d.trends[key]?.[s] ?? []) {
    if (tp > p || (tp === p && tm > m)) break;
    v = tv;
  }
  return v;
}

// --- Onze provável no formato da API-Football (para reutilizar o campo) ---------------------------

const hex = (c?: string) => (c && /^#[0-9a-f]{6}$/i.test(c) ? c.slice(1) : null);
/** Número legível por cima da cor da camisola. */
function ink(c: string) {
  const n = parseInt(c, 16);
  const l = (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
  return l > 0.6 ? '0B0F1A' : 'FFFFFF';
}

export function predictedLineups(d: SmMatch, f: Fixture): [Lineup, Lineup] | null {
  const build = (s: Side): Lineup | null => {
    const xi = d.predicted.filter((p) => p.s === s);
    if (xi.length < 11) return null;
    const team = s === 'h' ? d.home : d.away;
    const rows = new Map<number, number>();
    for (const p of xi) {
      const r = Number(p.grid?.split(':')[0]);
      if (r) rows.set(r, (rows.get(r) ?? 0) + 1);
    }
    const formation =
      team.formation ??
      [...rows]
        .sort((a, b) => a[0] - b[0])
        .slice(1)
        .map(([, n]) => n)
        .join('-');
    const c = hex(team.color);
    const kit = c ? { primary: c, number: ink(c), border: c } : null;
    return {
      team: { ...(s === 'h' ? f.teams.home : f.teams.away), colors: kit ? { player: kit, goalkeeper: { primary: '1F2937', number: 'FFFFFF', border: '1F2937' } } : null },
      formation,
      startXI: xi.map((p) => ({ player: { name: p.name, number: p.num ?? 0, pos: p.grid?.startsWith('1:') ? 'G' : '', grid: p.grid, photo: p.photo ?? null } })),
    };
  };
  const h = build('h');
  const a = build('a');
  return h && a ? [h, a] : null;
}

// --- Os formatos antigos (lances e estatísticas por parte), agora a partir da Sportmonks -------------------------
// O gráfico de momentum, o lance a lance, os tips ao vivo e a liquidação dos cantos da 1.ª parte foram feitos sobre
// lances (ESPN) e estatísticas por parte (FotMob). Aqui montam-se os mesmos formatos com os dados da Sportmonks.

/** Lance no formato que o momentum e o lance a lance usam. */
export interface SmPlay {
  m: number;
  x: number;
  side: Side;
  k: string;
  att?: boolean;
  who?: string;
  who2?: string;
  pos?: [number, number];
  to?: [number, number];
}
export interface PlaysData {
  event: string;
  state: string;
  plays: SmPlay[];
}

const stateOf = (d: SmMatch) => (d.phase === 'live' ? 'in' : d.phase);

/** Minuto da tendência → minuto base e descontos (45+x na 1.ª parte, 90+x na 2.ª). */
function split(part: number, m: number): [number, number] {
  const end = part === 1 ? 45 : part === 2 ? 90 : part === 3 ? 105 : 120;
  return m > end ? [end, m - end] : [m, 0];
}

/** Lances: cantos, remates e foras de jogo da linha do tempo; golos e cartões dos eventos; faltas e remates bloqueados das tendências. */
export function smPlays(d: SmMatch): PlaysData {
  const plays: SmPlay[] = [];
  const TL: Record<string, string> = { corner: 'corner-awarded', on: 'shot-on-target', off: 'shot-off-target', offside: 'offside' };
  for (const t of d.timeline) plays.push({ m: t.m, x: t.x, side: t.s, k: TL[t.t], ...(t.who ? { who: t.who } : {}) });
  const EV: Record<number, string> = { 14: 'goal', 15: 'own-goal', 16: 'penalty---scored', 17: 'penalty---missed', 19: 'yellow-card', 20: 'red-card', 21: 'red-card' };
  for (const e of d.events) if (EV[e.t]) plays.push({ m: e.m, x: e.x, side: e.s, k: EV[e.t], ...(e.who ? { who: e.who } : {}), ...(e.who2 ? { who2: e.who2 } : {}) });
  // Tendências acumuladas: cada subida é um lance nesse minuto (as faltas ficam do lado de quem as comete).
  for (const [key, k] of [
    ['fouls', 'foul'],
    ['blk', 'shot-blocked'],
  ] as const)
    for (const s of ['h', 'a'] as Side[]) {
      let prev = 0;
      for (const [part, min, v] of d.trends[key]?.[s] ?? []) {
        const [m, x] = split(part, min);
        for (let i = 0; i < Math.min(5, v - prev); i++) plays.push({ m, x, side: s, k });
        prev = Math.max(prev, v);
      }
    }
  plays.sort((a, b) => a.m - b.m || a.x - b.x);
  return { event: String(d.id), state: stateOf(d), plays };
}

/** Tipo da Sportmonks / chave da tendência → chave das estatísticas (as mesmas que a app já conhecia). */
const STAT_KEY: [type: number, trend: string | null, key: string, title: string][] = [
  [45, 'pos', 'BallPossesion', 'Posse de bola'],
  [5304, null, 'expected_goals', 'Golos esperados (xG)'],
  [580, 'bc', 'big_chance', 'Grandes oportunidades'],
  [42, 'sh', 'total_shots', 'Remates'],
  [86, 'on', 'ShotsOnTarget', 'Remates à baliza'],
  [41, 'off', 'ShotsOffTarget', 'Remates para fora'],
  [58, 'blk', 'blocked_shots', 'Remates bloqueados'],
  [49, 'ib', 'shots_inside_box', 'Remates dentro da área'],
  [50, 'ob', 'shots_outside_box', 'Remates fora da área'],
  [34, 'cor', 'corners', 'Cantos'],
  [51, 'offs', 'Offsides', 'Foras de jogo'],
  [56, 'fouls', 'fouls', 'Faltas'],
  [84, 'yc', 'yellow_cards', 'Amarelos'],
  [83, 'rc', 'red_cards', 'Vermelhos'],
  [57, 'sav', 'keeper_saves', 'Defesas'],
  [80, 'pas', 'passes', 'Passes'],
  [81, 'acc', 'accurate_passes', 'Passes certos'],
];

export interface SmStat {
  key: string;
  title: string;
  h: number | string | null;
  a: number | string | null;
}

/** Estatísticas do jogo e de cada parte (1.ª = último valor acumulado na 1.ª parte; 2.ª = total − 1.ª). */
export function smStats(d: SmMatch): { all: SmStat[]; h1: SmStat[]; h2: SmStat[] } {
  const upTo = (trend: string, s: Side, part: number) => {
    let v: number | null = null;
    for (const [p, , val] of d.trends[trend]?.[s] ?? []) if (p <= part) v = val;
    return v;
  };
  const total = (type: number, trend: string | null, s: Side) => d.stats[type]?.[s] ?? (trend ? upTo(trend, s, 9) : null);
  const build = (pick: (type: number, trend: string | null, s: Side) => number | null) => {
    const out: SmStat[] = [];
    const v = new Map<string, [number | null, number | null]>();
    for (const [type, trend, key, title] of STAT_KEY) {
      const h = pick(type, trend, 'h');
      const a = pick(type, trend, 'a');
      if (h == null && a == null) continue;
      v.set(key, [h, a]);
      out.push({ key, title, h, a });
    }
    // Passes certos como "317 (89%)", como a app já lia.
    const pas = v.get('passes');
    const acc = out.find((s) => s.key === 'accurate_passes');
    if (acc && pas) {
      const fmt = (k: number | string | null, n: number | null) => (k == null ? null : n ? `${k} (${Math.round((Number(k) / n) * 100)}%)` : String(k));
      acc.h = fmt(acc.h, pas[0]);
      acc.a = fmt(acc.a, pas[1]);
    }
    return out;
  };
  const twoHalves = d.periods.length > 1;
  return {
    all: build(total),
    h1: build((_, trend, s) => (trend ? upTo(trend, s, 1) : null)),
    h2: twoHalves
      ? build((type, trend, s) => {
          const one = trend ? upTo(trend, s, 1) : null;
          const all = total(type, trend, s);
          if (one == null || all == null) return null;
          return trend === 'pos' ? Math.max(0, Math.min(100, 2 * all - one)) : Math.max(0, all - one);
        })
      : [],
  };
}

/** Golos, cartões e substituições no formato antigo. */
export function smEvents(d: SmMatch) {
  const out: { type: 'goal' | 'card' | 'sub'; m: number; x: number; side: Side; who?: string; who2?: string; card?: string; own?: boolean; pen?: boolean }[] = [];
  for (const e of d.events) {
    const base = { m: e.m, x: e.x, side: e.s, ...(e.who ? { who: e.who } : {}), ...(e.who2 ? { who2: e.who2 } : {}) };
    if (e.t === 14 || e.t === 15 || e.t === 16) out.push({ ...base, type: 'goal', ...(e.t === 15 ? { own: true } : {}), ...(e.t === 16 ? { pen: true } : {}) });
    else if (e.t === 19 || e.t === 20 || e.t === 21) out.push({ ...base, type: 'card', card: e.t === 19 ? 'Yellow' : e.t === 20 ? 'Red' : 'YellowRed' });
    else if (e.t === 18) out.push({ ...base, type: 'sub' });
  }
  return out;
}
