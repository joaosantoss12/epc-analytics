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
  predicted: { s: Side; name: string; num: number | null; grid: string | null }[];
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
      startXI: xi.map((p) => ({ player: { name: p.name, number: p.num ?? 0, pos: p.grid?.startsWith('1:') ? 'G' : '', grid: p.grid } })),
    };
  };
  const h = build('h');
  const a = build('a');
  return h && a ? [h, a] : null;
}
