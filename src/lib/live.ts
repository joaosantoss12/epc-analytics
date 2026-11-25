// Motor dos mercados ao vivo: golos (jogo, 1ª parte, por equipa), resultado, ambas marcam, próximo golo,
// cantos e cartões (jogo e 1ª parte). Cada mercado parte do valor pré-jogo (histórico das equipas e do árbitro)
// e ajusta-se ao que o jogo está a mostrar: contagem até agora, pressão dos últimos 15' (cantos, remates, momentum),
// perigo no último terço (remates bloqueados/defendidos → cantos; dá as apostas "arrisca"),
// domínio territorial (toques na área), faltas, marcador e expulsões. Depois mistura-se com a odd ao vivo sem margem
// (quando a há) e só passa o que tem confiança e valor suficientes.
// Não faz pedidos: usa os dados que a ficha do jogo já carregou.
import type { EspnData } from '../components/Momentum';
import { assess, decayedMomentum, devig, tierOf, type Tier } from './engine';
import type { Fixture } from './football';
import type { FmMatch } from './fotmob';
import type { Backtest } from './poisson';

type Side = 'home' | 'away';
type Pair = Record<Side, number>;
type Play = EspnData['plays'][number];

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
const SIDES = ['home', 'away'] as const;
const lk = (line: number) => `${Math.floor(line)}_5`;

// ───────── Odds ao vivo ─────────

/** Odds ao vivo da API-Football (uma só fonte, sem escolha de casa). */
export interface LiveOdds {
  odds: { id: number; name: string; values: { value: string; odd: string; handicap?: string | null; suspended?: boolean }[] }[];
}

/**
 * Odds ao vivo → chaves iguais às do motor: "over_2_5", "h1_under_1_5", "home_over_0_5", "corners_over_9_5",
 * "corners1h_over_4_5", "cards_over_3_5", "cards1h_over_1_5", "home"/"draw"/"away", "1X", "btts_yes", "next_home"…
 */
export function liveOddsMap(o: LiveOdds | undefined) {
  const out: Record<string, number> = {};
  for (const bet of o?.odds ?? []) {
    const n = bet.name.toLowerCase();
    if (/2nd half|second half|asian|handicap|3 ?way|exact|range|odd\/even|race|interval|minute|last|first (team|goal|corner|card)|margin|both halves|clean sheet|to nil|correct|shot|offside|foul|throw|goal ?kick|penalt|player/.test(n)) continue;
    const half = /1st half|first half/.test(n);
    const corners = /corner/.test(n);
    const cards = /card|booking/.test(n);
    const tHome = /home team|home total|total - home|team 1/.test(n);
    const tAway = /away team|away total|total - away|team 2/.test(n);
    const prefix = corners ? (half ? 'corners1h' : 'corners') : cards ? (half ? 'cards1h' : 'cards') : tHome ? (half ? null : 'home') : tAway ? (half ? null : 'away') : half ? 'h1' : '';
    const result = /fulltime result|full time result|match winner|^1x2|half time result|1st half winner|^result/.test(n) && !corners && !cards;
    const dc = /double chance/.test(n) && !half && !corners && !cards;
    const btts = /both teams (to )?score/.test(n) && !corners && !cards;
    const next = /next goal|which team will score|to score the \d+\w* goal/.test(n) && !half;
    for (const v of bet.values) {
      const odd = Number(v.odd);
      if (v.suspended || !(odd > 1)) continue;
      const val = v.value.toLowerCase().trim();
      if (/^(over|under)/.test(val)) {
        const line = Number(v.handicap ?? val.match(/[\d.]+/)?.[0]);
        if (prefix == null || !(line > 0) || Math.abs((line % 1) - 0.5) > 0.01) continue;
        out[`${prefix ? `${prefix}_` : ''}${val.startsWith('over') ? 'over' : 'under'}_${lk(line)}`] = odd;
      } else if (result) {
        const k = val === '1' || val === 'home' ? 'home' : val === 'x' || val === 'draw' ? 'draw' : val === '2' || val === 'away' ? 'away' : null;
        if (k) out[`${half ? 'h1_' : ''}${k}`] = odd;
      } else if (dc) {
        const k = /^(home\/draw|1x|1\/x)$/.test(val) ? '1X' : /^(draw\/away|x2|x\/2)$/.test(val) ? 'X2' : /^(home\/away|12|1\/2)$/.test(val) ? '12' : null;
        if (k) out[k] = odd;
      } else if (btts) {
        if (val === 'yes' || val === 'no') out[`${half ? 'h1_' : ''}btts_${val}`] = odd;
      } else if (next) {
        if (val === '1' || val === 'home') out.next_home = odd;
        else if (val === '2' || val === 'away') out.next_away = odd;
        else if (/no ?goal|none/.test(val)) out.next_none = odd;
      }
    }
  }
  return out;
}

// ───────── Distribuições ─────────

const poisPmf = (lambda: number, max = 12) => {
  const out = [Math.exp(-lambda)];
  for (let i = 1; i <= max; i++) out.push((out[i - 1] * lambda) / i);
  return out;
};

/** P(X ≤ k) com X binomial negativa de média μ e dispersão r (cantos e cartões variam mais do que um Poisson). */
function nbCdf(k: number, mu: number, r: number) {
  if (k < 0) return 0;
  if (mu <= 0) return 1;
  const p = r / (r + mu);
  let pmf = Math.pow(p, r);
  let s = pmf;
  for (let i = 0; i < k; i++) {
    pmf *= ((i + r) / (i + 1)) * (1 - p);
    s += pmf;
  }
  return Math.min(1, s);
}

// ───────── Tempo ─────────
// Linha do tempo efetiva: 1ª parte ≈ 47' com descontos, 2ª ≈ 49'. `split` = parte do total que sai na 1ª parte.

const soFar = (split: number, m: number, firstHalf: boolean) => (firstHalf ? (split * Math.min(m, 47)) / 47 : split + ((1 - split) * clamp(m - 45, 0, 49)) / 49);
const leftFT = (split: number, m: number, firstHalf: boolean) => Math.max(0.02, 1 - soFar(split, m, firstHalf));
const leftHT = (split: number, m: number) => (split * Math.max(47 - m, 1)) / 47;
const minutesLeft = (m: number, firstHalf: boolean) => (firstHalf ? Math.max(47 - m, 1) + 49 : Math.max(94 - m, 1.5));

/** Cantos: ~46% na 1ª parte. Cartões: ~36% na 1ª parte (sobem muito na 2ª). */
const CORNER_SPLIT = 0.46;
const CARD_SPLIT = 0.36;
/** Parte dos cartões do jogo que ainda está por mostrar (para os amarelos por jogador ao vivo). */
export const cardsLeft = (m: number, firstHalf: boolean) => leftFT(CARD_SPLIT, m, firstHalf);
/** Faltas por jogo (média das ligas europeias), para o ritmo dos cartões. */
const FOULS_PER_GAME = 23;

// ───────── Leitura do jogo ─────────

const num = (v: unknown) => {
  const x = typeof v === 'number' ? v : parseFloat(String(v ?? ''));
  return Number.isFinite(x) ? x : NaN;
};
function apiStat(f: Fixture, type: string): [number, number] | null {
  const h = num(f.statistics?.[0]?.statistics.find((s) => s.type === type)?.value ?? 0);
  const a = num(f.statistics?.[1]?.statistics.find((s) => s.type === type)?.value ?? 0);
  return f.statistics?.length === 2 && !isNaN(h) && !isNaN(a) ? [h, a] : null;
}
function fmStat(fm: FmMatch | undefined, key: string): [number, number] | null {
  const s = fm?.stats.all.find((x) => x.key === key);
  const h = num(s?.h);
  const a = num(s?.a);
  return s && !isNaN(h) && !isNaN(a) ? [h, a] : null;
}
/** O maior de várias fontes (as contagens ao vivo chegam com atraso, nunca a mais). */
const best = (...xs: ([number, number] | null)[]) => {
  const ok = xs.filter((x): x is [number, number] => !!x);
  return ok.length ? ([Math.max(...ok.map((x) => x[0])), Math.max(...ok.map((x) => x[1]))] as [number, number]) : null;
};

function cornersNow(f: Fixture, fm: FmMatch | undefined, plays: Play[] | undefined) {
  const fromPlays = plays?.length
    ? ([plays.filter((p) => p.k === 'corner-awarded' && p.side === 'h').length, plays.filter((p) => p.k === 'corner-awarded' && p.side === 'a').length] as [number, number])
    : null;
  return best(apiStat(f, 'Corner Kicks'), fmStat(fm, 'corners'), fromPlays);
}

function cardsNow(f: Fixture, fm: FmMatch | undefined): [number, number] | null {
  const ev = f.events ?? [];
  const fromEv = ev.length ? ([ev.filter((e) => e.type === 'Card' && e.team.id === f.teams.home.id).length, ev.filter((e) => e.type === 'Card' && e.team.id === f.teams.away.id).length] as [number, number]) : null;
  const fromFm = fm?.events.length ? ([fm.events.filter((e) => e.type === 'card' && e.side === 'h').length, fm.events.filter((e) => e.type === 'card' && e.side === 'a').length] as [number, number]) : null;
  const y = apiStat(f, 'Yellow Cards');
  const r = apiStat(f, 'Red Cards');
  return best(fromEv, fromFm, y && r ? [y[0] + r[0], y[1] + r[1]] : y);
}

/** Lances de ataque (cantos + meio remate) de cada lado entre `from` e `to`. */
function attacks(plays: Play[] | undefined, fm: FmMatch | undefined, from: number, to: number) {
  const out = { home: 0, away: 0 };
  const inside = (m: number) => m > from && m <= to;
  if (plays?.length) {
    for (const p of plays) {
      if (!inside(p.m)) continue;
      const s = p.side === 'h' ? 'home' : 'away';
      if (p.k === 'corner-awarded') out[s] += 1;
      else if (p.k.startsWith('shot') || p.k.startsWith('goal')) out[s] += 0.5;
    }
  } else if (fm?.shots.length) {
    for (const s of fm.shots) if (inside(s.m)) out[s.side === 'h' ? 'home' : 'away'] += 0.5;
  } else return null;
  return out;
}

/**
 * Perigo no último terço de cada lado entre `from` e `to`, pesado pelo que costuma acabar em canto:
 * remate bloqueado (desvio → canto) 1.2, à baliza 1 (defesa para fora), ao poste 1.1, para fora 0.6, canto 1,
 * livre no meio-campo ofensivo 0.3 (bola parada perto da área), fora de jogo 0.25 (ataque à profundidade).
 * Sem lances usa os remates do mapa de remates (se houver): dentro da área ×1.25, mais o xG.
 */
function danger(plays: Play[] | undefined, fm: FmMatch | undefined, from: number, to: number) {
  const out = { home: 0, away: 0 };
  const inside = (m: number) => m > from && m <= to;
  const W: Record<string, number> = { 'shot-blocked': 1.2, 'shot-on-target': 1, 'shot-hit-woodwork': 1.1, 'shot-off-target': 0.6, 'corner-awarded': 1, offside: 0.25 };
  if (plays?.length) {
    for (const p of plays) {
      if (!inside(p.m)) continue;
      const s = p.side === 'h' ? 'home' : 'away';
      // A falta é de quem a comete: o livre perigoso é do outro lado.
      if (p.k === 'foul') {
        if (p.att) out[s === 'home' ? 'away' : 'home'] += 0.3;
      } else out[s] += W[p.k] ?? 0;
    }
  } else if (fm?.shots.length) {
    for (const s of fm.shots) {
      if (!inside(s.m)) continue;
      const w = (s.blocked ? 1.2 : s.on ? 1 : 0.6) * (s.pos[0] >= 88.5 ? 1.25 : 1) + Math.min(s.xg, 0.5) * 2;
      out[s.side === 'h' ? 'home' : 'away'] += w;
    }
  } else return null;
  return out;
}

/** Momentum oficial médio entre `from` e `to`: −1 (fora domina) a 1 (casa domina). */
function momentumAvg(fm: FmMatch | undefined, from: number, to: number) {
  const pts = (fm?.momentum ?? []).filter(([t]) => t > from && t <= to);
  return pts.length >= 4 ? pts.reduce((s, [, v]) => s + v, 0) / pts.length / 100 : null;
}

// ───────── Mercados ─────────

const pc = (x: number) => `${Math.round(Math.abs(x) * 100)}%`;
/**
 * Valor máximo que se aceita ao vivo. Os dados ao vivo chegam com atraso (estatísticas e golos 1–2 minutos depois das
 * odds): um valor grande quase sempre é o mercado já a saber algo que os dados ainda não mostram, não uma oportunidade.
 */
const LIVE_EDGE_MAX = 0.15;
const LIVE_RISK_EDGE_MAX = 0.2;
/** Porque uma aposta não passa o filtro das tips ao vivo (os mesmos limites de `liveMarkets`). */
function missWhy(model: number, p: number, edge: number | null, conf: number) {
  if (model <= 0.3) return `o modelo só dá ${pc(model)}`;
  if (edge != null) {
    if (edge < 0) return `a odd ao vivo está ${pc(edge)} abaixo da justa`;
    if (edge < 0.03) return `valor de ${pc(edge)}, abaixo dos 3%`;
    if (edge > LIVE_EDGE_MAX) return `valor de ${pc(edge)}: alto demais ao vivo (provável atraso dos dados ou da odd)`;
    if (conf < 55) return `confiança ${conf}, abaixo de 55`;
    return `${pc(p)}, abaixo dos 35%`;
  }
  if (p < 0.62) return `${pc(p)} sem odd ao vivo (pede 62%)`;
  if (p > 0.82) return 'odd justa baixa demais';
  return `confiança ${conf}, abaixo de 60`;
}

export interface LiveInput {
  f: Fixture;
  minute: number;
  firstHalf: boolean;
  /** Golos esperados de cada lado no tempo que falta e até ao intervalo (null fora da 1ª parte). */
  goals: Pair;
  goals1h: Pair | null;
  /** Golos esperados pré-jogo (jogo todo). */
  xg: Pair;
  /** Médias pré-jogo [casa, fora] de cantos e cartões (histórico das equipas e do árbitro). */
  corners?: [number, number];
  cards?: [number, number];
  /** Domínio atual por lado (1 = normal), o mesmo que mexe no ritmo de golo. */
  mom: Pair;
  plays?: Play[];
  fm?: FmMatch;
  odds: Record<string, number>;
  bt?: Backtest | null;
  n: number;
}

export interface LiveBet {
  key: string;
  label: string;
  sub: string;
  /** Probabilidade final (modelo ao vivo + mercado ao vivo sem margem). */
  q: number;
  model: number;
  market: number | null;
  odd: number | null;
  edge: number | null;
  kelly: number;
  conf: number;
  tier: Tier;
  /** Odd mínima para ter valor (justa + 3%). */
  minOdd: number;
  score: number;
  logo?: string;
  /** Aposta de risco: probabilidade baixa, mas a pressão no último terço diz que o mercado está a subestimar. */
  risk?: string;
  /** Mercado, sem a linha nem a direção ("corners", "teamgoals", "next"…): é o que se escolhe em "Forçar mercado". */
  group: string;
  /** Porque não passa o filtro das tips (só em `all`). */
  miss?: string;
}

interface Raw {
  key: string;
  family: string;
  label: string;
  sub: string;
  q: number;
  /** Mercado de contagem cedo no jogo: menos informação. */
  early?: boolean;
  logo?: string;
  /** Pode entrar como "arrisca" (ver `danger`), com a razão. */
  risk?: string;
}

/** Linhas Mais/Menos de uma contagem: a partir do que já há, com a distribuição do que falta. */
function countLines(out: Raw[], base: string, family: string, noun: string, sub: string, now: number, mu: number, r: number, cdf?: (k: number) => number, early?: boolean, risk?: string) {
  const under = cdf ?? ((k: number) => nbCdf(k, mu, r));
  for (let k = 0; k <= 8; k++) {
    const line = now + k + 0.5;
    const pUnder = under(k);
    out.push({ key: `${base}over_${lk(line)}`, family: `${family}:over`, label: `Mais de ${line} ${noun}`, sub, q: 1 - pUnder, early, risk });
    out.push({ key: `${base}under_${lk(line)}`, family: `${family}:under`, label: `Menos de ${line} ${noun}`, sub, q: pUnder, early });
  }
}

export function liveMarkets(x: LiveInput): { bets: LiveBet[]; all: LiveBet[]; analysed: number; notes: string[] } {
  const { f, minute: m, firstHalf } = x;
  const gh = f.goals.home ?? 0;
  const ga = f.goals.away ?? 0;
  const G = gh + ga;
  const name = { home: f.teams.home.name, away: f.teams.away.name };
  const raw: Raw[] = [];
  const notes: string[] = [];
  const diff = gh - ga;

  // ── Golos: resultado final = marcador + Poisson do que falta em cada lado.
  const ph = poisPmf(x.goals.home);
  const pa = poisPmf(x.goals.away);
  let pH = 0;
  let pD = 0;
  let pA = 0;
  let pBtts = 0;
  for (let i = 0; i < ph.length; i++)
    for (let j = 0; j < pa.length; j++) {
      const p = ph[i] * pa[j];
      const h = gh + i;
      const a = ga + j;
      if (h > a) pH += p;
      else if (h === a) pD += p;
      else pA += p;
      if (h > 0 && a > 0) pBtts += p;
    }
  const sc = `${gh}–${ga} aos ${m}'`;
  raw.push(
    { key: 'home', family: 'result', label: `Vitória ${name.home}`, sub: sc, q: pH, logo: f.teams.home.logo },
    { key: 'draw', family: 'result', label: 'Empate', sub: sc, q: pD },
    { key: 'away', family: 'result', label: `Vitória ${name.away}`, sub: sc, q: pA, logo: f.teams.away.logo },
    { key: '1X', family: 'result', label: `${name.home} ou empate`, sub: sc, q: pH + pD },
    { key: 'X2', family: 'result', label: `Empate ou ${name.away}`, sub: sc, q: pD + pA },
    { key: '12', family: 'result', label: 'Não há empate', sub: sc, q: pH + pA },
  );
  if (!(gh > 0 && ga > 0)) {
    raw.push({ key: 'btts_yes', family: 'btts', label: 'Ambas marcam — Sim', sub: sc, q: pBtts }, { key: 'btts_no', family: 'btts', label: 'Ambas marcam — Não', sub: sc, q: 1 - pBtts });
  }
  const tot = x.goals.home + x.goals.away;
  countLines(raw, '', 'goals', 'golos', `Jogo · agora ${G}`, G, tot, 0, (k) => poisCdf(k, tot));
  for (const s of SIDES) {
    const now = s === 'home' ? gh : ga;
    for (const k of [0, 1]) {
      const line = now + k + 0.5;
      const q = 1 - poisCdf(k, x.goals[s]);
      raw.push({ key: `${s}_over_${lk(line)}`, family: `${s}:over`, label: `${name[s]}: mais de ${line} golos`, sub: `agora ${now}`, q, logo: f.teams[s].logo });
    }
    raw.push({ key: `${s}_under_${lk(now + 0.5)}`, family: `${s}:under`, label: `${name[s]}: não marca mais`, sub: `agora ${now}`, q: Math.exp(-x.goals[s]), logo: f.teams[s].logo });
  }
  const someone = 1 - Math.exp(-tot);
  for (const s of SIDES) raw.push({ key: `next_${s}`, family: 'next', label: `Próximo golo: ${name[s]}`, sub: sc, q: tot > 0 ? (someone * x.goals[s]) / tot : 0, logo: f.teams[s].logo });
  raw.push({ key: 'next_none', family: 'next', label: 'Não há mais golos', sub: sc, q: 1 - someone });

  if (x.goals1h && m < 45) {
    const t1 = x.goals1h.home + x.goals1h.away;
    countLines(raw, 'h1_', 'h1', 'golos', `1ª parte · agora ${G}`, G, t1, 0, (k) => poisCdf(k, t1));
    // Resultado ao intervalo.
    const qh = poisPmf(x.goals1h.home, 8);
    const qa = poisPmf(x.goals1h.away, 8);
    const h1 = [0, 0, 0]; // casa, empate, fora
    for (let i = 0; i < qh.length; i++) for (let j = 0; j < qa.length; j++) h1[1 - Math.sign(gh + i - (ga + j))] += qh[i] * qa[j];
    raw.push(
      { key: 'h1_home', family: 'h1result', label: `${name.home} ganha a 1ª parte`, sub: sc, q: h1[0], logo: f.teams.home.logo },
      { key: 'h1_draw', family: 'h1result', label: 'Empate ao intervalo', sub: sc, q: h1[1] },
      { key: 'h1_away', family: 'h1result', label: `${name.away} ganha a 1ª parte`, sub: sc, q: h1[2], logo: f.teams.away.logo },
    );
  }

  // ── Pressão dos últimos 15': cantos e remates face ao esperado, junto com o momentum (domínio que se esbate).
  const share = x.xg.home / (x.xg.home + x.xg.away || 1);
  const recent = m >= 10 ? attacks(x.plays, x.fm, m - 15, m) : null;
  const press: Pair = { home: 1, away: 1 };
  if (recent && x.corners) {
    for (const s of SIDES) {
      const exp = ((x.corners[s === 'home' ? 0 : 1] + 0.5 * 9 * x.xg[s]) * 15) / 96;
      const k = 2;
      press[s] = clamp((recent[s] + k * exp) / ((1 + k) * exp || 1), 0.7, 1.5);
    }
    if (recent.home + recent.away >= 3) {
      const lead = recent.home >= recent.away ? 'home' : 'away';
      if (press[lead] >= 1.15) notes.push(`${name[lead]} a carregar nos últimos 15'`);
    }
  }
  const attack: Pair = { home: Math.sqrt(press.home * x.mom.home), away: Math.sqrt(press.away * x.mom.away) };

  // Perigo no último terço (últimos 15') face ao que a equipa costuma criar: remates bloqueados e defendidos
  // acabam muitas vezes em canto, por isso pesa mais nos cantos do que no ritmo de golo. Junta o momentum dos
  // últimos 10' (domínio territorial em tempo real). Encolhido para 1 enquanto há poucos lances.
  const dz = m >= 10 ? danger(x.plays, x.fm, m - 15, m) : null;
  const momNow = m >= 10 ? momentumAvg(x.fm, m - 10, m) : null;
  const cornerPress: Pair = { home: 1, away: 1 };
  if (dz && x.corners) {
    const win = Math.min(15, m) / 96;
    for (const [i, s] of SIDES.entries()) {
      // ~0.85 por remate (mistura típica bloqueado/à baliza/fora) + 1 por canto, ao ritmo pré-jogo da equipa.
      const exp = (x.corners[i] + 0.85 * (4 + 6 * x.xg[s])) * win;
      const k = 1.5;
      const ratio = (dz[s] + k * exp) / ((1 + k) * exp || 1);
      const mf = momNow == null ? 1 : clamp(1 + (s === 'home' ? momNow : -momNow) * 0.5, 0.75, 1.35);
      cornerPress[s] = clamp(Math.pow(ratio, 0.8) * Math.sqrt(mf), 0.7, 1.8);
    }
    const lead = cornerPress.home >= cornerPress.away ? 'home' : 'away';
    if (cornerPress[lead] >= 1.25 && dz[lead] >= 3) {
      const i = notes.indexOf(`${name[lead]} a carregar nos últimos 15'`);
      if (i >= 0) notes.splice(i, 1);
      notes.push(`${name[lead]} a pressionar no último terço`);
    }
  }
  const hot = (s: Side) => cornerPress[s] >= 1.3 && (dz?.[s] ?? 0) >= 3;
  const riskWhy = (s: Side) => `${name[s]} a pressionar no último terço (×${cornerPress[s].toFixed(2)} nos cantos)`;

  // Domínio territorial do jogo todo (toques na área adversária) face ao equilíbrio esperado.
  const box = fmStat(x.fm, 'touches_opp_box');
  const tilt: Pair = { home: 1, away: 1 };
  if (box && box[0] + box[1] >= 10 && m >= 15) {
    const d = clamp((box[0] / (box[0] + box[1]) - share) * 0.5, -0.12, 0.12);
    tilt.home = 1 + d;
    tilt.away = 1 - d;
    if (Math.abs(d) >= 0.06) notes.push(`toques na área ${box[0]}–${box[1]}`);
  }
  const reds = (id: number) => (f.events ?? []).filter((e) => e.team.id === id && e.type === 'Card' && /red|second yellow/i.test(e.detail)).length;
  const red: Pair = { home: reds(f.teams.home.id), away: reds(f.teams.away.id) };

  // ── Cantos.
  const cNow = cornersNow(f, x.fm, x.plays);
  if (x.corners && cNow) {
    const done = soFar(CORNER_SPLIT, m, firstHalf);
    const mins = minutesLeft(m, firstHalf);
    const mu: Pair = { home: 0, away: 0 };
    const mu1: Pair = { home: 0, away: 0 };
    for (const [i, s] of SIDES.entries()) {
      const rate = x.corners[i];
      const exp = rate * done;
      // Ritmo do jogo até agora (encolhido para o histórico enquanto há pouco jogo).
      const pace = done >= 0.08 ? clamp((cNow[i] + 3 * exp) / (4 * exp || 1), 0.6, 1.7) : 1;
      const o = s === 'home' ? 'away' : 'home';
      let state = 1;
      if (!firstHalf && diff !== 0) state = (diff > 0) === (s === 'home') ? 0.9 : 1.15;
      if (!firstHalf && Math.abs(diff) >= 3) state *= 0.9;
      const redF = 0.85 ** red[s] * 1.1 ** red[o];
      const base = rate * pace * tilt[s] * state * redF;
      // Cantos: a pressão no último terço manda mais do que o domínio geral (que conta posse e meio-campo).
      const cAtt = dz ? Math.pow(cornerPress[s], 0.7) * Math.pow(attack[s], 0.3) : attack[s];
      mu[s] = base * leftFT(CORNER_SPLIT, m, firstHalf) * decayedMomentum(cAtt, mins);
      if (firstHalf) mu1[s] = base * leftHT(CORNER_SPLIT, m) * decayedMomentum(cAtt, Math.max(47 - m, 1));
    }
    const now = cNow[0] + cNow[1];
    const early = done < 0.15;
    const hotSide = hot('home') ? 'home' : hot('away') ? 'away' : null;
    const rk = hotSide ? riskWhy(hotSide) : undefined;
    countLines(raw, 'corners_', 'corners', 'cantos', `Jogo · agora ${now} (${cNow[0]}–${cNow[1]}) · esperados mais ${(mu.home + mu.away).toFixed(1)}`, now, mu.home + mu.away, 25, undefined, early, rk);
    if (firstHalf && m < 43)
      countLines(raw, 'corners1h_', 'corners1h', 'cantos', `1ª parte · agora ${now} · esperados mais ${(mu1.home + mu1.away).toFixed(1)}`, now, mu1.home + mu1.away, 25, undefined, early, rk);
    // Cantos de cada equipa (até 4 acima do que já tem).
    for (const [i, s] of SIDES.entries()) {
      const p = s === 'home' ? 'hcorners' : 'acorners';
      for (let k = 0; k <= 3; k++) {
        const line = cNow[i] + k + 0.5;
        const pUnder = nbCdf(k, mu[s], 20);
        const sub = `agora ${cNow[i]} · esperados mais ${mu[s].toFixed(1)}`;
        raw.push(
          { key: `${p}_over_${lk(line)}`, family: `${p}:over`, label: `${name[s]}: mais de ${line} cantos`, sub, q: 1 - pUnder, early, logo: f.teams[s].logo, risk: hot(s) ? riskWhy(s) : undefined },
          { key: `${p}_under_${lk(line)}`, family: `${p}:under`, label: `${name[s]}: menos de ${line} cantos`, sub, q: pUnder, early, logo: f.teams[s].logo },
        );
      }
    }
  }

  // ── Cartões.
  const kNow = cardsNow(f, x.fm);
  if (x.cards && kNow) {
    const done = soFar(CARD_SPLIT, m, firstHalf);
    const mins = minutesLeft(m, firstHalf);
    // Faltas: um jogo com muitas faltas dá mais cartões.
    const fouls = best(apiStat(f, 'Fouls'), fmStat(x.fm, 'fouls'));
    const expF = FOULS_PER_GAME * soFar(0.48, m, firstHalf);
    const foulF = fouls && done >= 0.1 ? clamp((fouls[0] + fouls[1] + 4 * expF) / (5 * expF || 1), 0.8, 1.3) : 1;
    if (fouls && foulF >= 1.12) notes.push(`muitas faltas (${fouls[0] + fouls[1]})`);
    let state = 1;
    if (!firstHalf && Math.abs(diff) <= 1) state = 1.1;
    if (Math.abs(diff) >= 3) state = 0.85;
    const mu: Pair = { home: 0, away: 0 };
    const mu1: Pair = { home: 0, away: 0 };
    for (const [i, s] of SIDES.entries()) {
      const rate = x.cards[i];
      const exp = rate * done;
      const pace = done >= 0.1 ? clamp((kNow[i] + 4 * exp) / (5 * exp || 1), 0.65, 1.6) : 1;
      const o = s === 'home' ? 'away' : 'home';
      // Quem está a ser dominado faz mais faltas; quem perde, mais frustração.
      const under = clamp(Math.sqrt(attack[o]), 0.85, 1.2);
      const trail = !firstHalf && diff !== 0 && (diff > 0) !== (s === 'home') ? 1.08 : 1;
      const base = rate * pace * foulF * state * trail;
      mu[s] = base * leftFT(CARD_SPLIT, m, firstHalf) * decayedMomentum(under, mins);
      if (firstHalf) mu1[s] = base * leftHT(CARD_SPLIT, m) * decayedMomentum(under, Math.max(47 - m, 1));
    }
    const now = kNow[0] + kNow[1];
    const early = done < 0.15;
    countLines(raw, 'cards_', 'cards', 'cartões', `Jogo · agora ${now} (${kNow[0]}–${kNow[1]}) · esperados mais ${(mu.home + mu.away).toFixed(1)}`, now, mu.home + mu.away, 10, undefined, early);
    if (firstHalf && m < 43)
      countLines(raw, 'cards1h_', 'cards1h', 'cartões', `1ª parte · agora ${now} · esperados mais ${(mu1.home + mu1.away).toFixed(1)}`, now, mu1.home + mu1.away, 10, undefined, early);
  }

  // ── Avaliação: mistura com o mercado ao vivo sem margem, valor, confiança; só passa o que vale a pena.
  const fair = devig(x.odds);
  const nx = ['next_home', 'next_away', 'next_none'].filter((k) => x.odds[k] > 1);
  if (nx.length >= 2) {
    const s = nx.reduce((a, k) => a + 1 / x.odds[k], 0);
    for (const k of nx) fair[k] = 1 / x.odds[k] / s;
  }
  // Quanto sabemos do jogo ao vivo (estatísticas, remates com xG, lances).
  const dataQ = clamp(0.4 + (x.fm?.stats.all.length ? 0.3 : 0) + (x.plays?.length || x.fm?.momentum.length ? 0.2 : 0) + (f.statistics?.length ? 0.1 : 0), 0, 1);
  const ctx = { bt: x.bt, n: x.n, league: f.league.id, live: true };
  const bets: { bet: LiveBet; family: string }[] = [];
  const risky: { bet: LiveBet; family: string }[] = [];
  // Todos os mercados avaliados, sem os filtros das tips ao vivo (a aposta hardcore tem os seus).
  const all: LiveBet[] = [];
  for (const r of raw) {
    if (!(r.q > 0.15 && r.q < 0.96)) continue;
    const a = assess(r.key, r.q, x.odds[r.key], fair, ctx);
    const conf = Math.round(a.conf - (1 - dataQ) * 8 - (r.early ? 4 : 0));
    const minOdd = 1.03 / a.p;
    const withOdd = a.odd != null && a.odd >= 1.15;
    const ok = !a.blocked && r.q > 0.3 && (withOdd ? a.edge! >= 0.03 && a.edge! <= LIVE_EDGE_MAX && conf >= 55 && a.p >= 0.35 : a.p >= 0.62 && a.p <= 0.82 && conf >= 60);
    // "Arrisca": pressão forte no último terço → Mais cantos com probabilidade baixa (30–60%) mas preço longo.
    // Com odd ao vivo exige valor ≥ 5% (o mercado ainda não reagiu à pressão); sem odd, ≥ 40% e a odd mínima.
    const riskOk = !ok && !a.blocked && !!r.risk && !r.early && r.q >= 0.3 && a.p <= 0.6 && conf >= 45 && (withOdd ? a.edge! >= 0.05 && a.edge! <= LIVE_RISK_EDGE_MAX : a.p >= 0.4);
    // Com odd ao vivo o valor é confirmado: passa à frente das que só têm a odd mínima.
    const score = (conf / 100) * a.p * (withOdd ? 1 + 3 * a.edge! : 0.6);
    // Sem odd ao vivo não há valor confirmado: é uma leitura do jogo, só para apostar se a casa pagar a odd mínima.
    const sub = withOdd ? r.sub : `${r.sub} · leitura sem odd: só vale a partir de @${minOdd.toFixed(2)}`;
    const bet: LiveBet = { key: r.key, label: r.label, sub, q: a.p, model: r.q, market: a.market, odd: withOdd ? a.odd : null, edge: withOdd ? a.edge : null, kelly: a.kelly, conf, tier: tierOf(conf), minOdd, score, logo: r.logo, group: groupOf(r.family) };
    all.push(ok || riskOk ? bet : { ...bet, miss: missWhy(r.q, a.p, withOdd ? a.edge! : null, conf) });
    if (ok) bets.push({ bet, family: r.family });
    else if (riskOk) risky.push({ bet: { ...bet, risk: r.risk, kelly: bet.kelly / 2 }, family: r.family });
  }
  // Uma linha por mercado e direção (a mais forte), depois por pontuação.
  const byFamily = new Map<string, LiveBet>();
  for (const { bet, family } of bets) {
    const cur = byFamily.get(family);
    if (!cur || bet.score > cur.score) byFamily.set(family, bet);
  }
  const sorted = [...byFamily.values()].sort((a, b) => b.score - a.score);
  // A melhor aposta (a primeira) é, sempre que existir, uma com odd ao vivo e valor.
  const top = sorted.findIndex((b) => b.odd != null);
  if (top > 0) sorted.unshift(...sorted.splice(top, 1));
  // Até duas "arrisca" no fim da lista (uma por mercado; a de maior valor esperado), nunca como melhor aposta.
  const riskBy = new Map<string, LiveBet>();
  // Pode ser a mesma família de uma aposta normal: é a linha seguinte da escada (ex.: Mais 4.5 normal, Mais 5.5 arrisca).
  for (const { bet, family } of risky) {
    const ev = (b: LiveBet) => b.q * (b.odd ?? b.minOdd) * (b.conf / 100);
    const cur = riskBy.get(family);
    if (!cur || ev(bet) > ev(cur)) riskBy.set(family, bet);
  }
  const risks = [...riskBy.values()].sort((a, b) => b.score - a.score).slice(0, 2);
  const main = sorted.slice(0, 10 - risks.length);
  return { bets: [...main, ...risks], all, analysed: raw.length, notes };
}

/** Família do motor → mercado de "Forçar mercado" (os golos e os cantos de cada equipa ficam juntos). */
function groupOf(family: string) {
  const g = family.split(':')[0];
  return g === 'home' || g === 'away' ? 'teamgoals' : g === 'hcorners' || g === 'acorners' ? 'teamcorners' : g;
}

/**
 * Odds ao vivo de jogadores, pelo nome como a casa o escreve: próximo marcador e marca no resto do jogo.
 * Nem sempre vêm na resposta (dependem do jogo e da casa); vêm no mesmo pedido das outras odds ao vivo.
 */
export function livePlayerOdds(o: LiveOdds | undefined) {
  const out = { next: {} as Record<string, number>, anytime: {} as Record<string, number> };
  for (const bet of o?.odds ?? []) {
    const n = bet.name.toLowerCase();
    if (!/scorer/.test(n) || /first|last|1st|2nd|half|team|card|assist|shot|2 or more|hat/.test(n)) continue;
    const kind = /next/.test(n) ? 'next' : /anytime/.test(n) ? 'anytime' : null;
    if (!kind) continue;
    for (const v of bet.values) {
      const odd = Number(v.odd);
      if (v.suspended || !(odd > 1) || /^no\b|^none$/i.test(v.value.trim())) continue;
      out[kind][v.value.trim()] = odd;
    }
  }
  return out;
}

function poisCdf(k: number, lambda: number) {
  if (k < 0) return 0;
  let term = Math.exp(-lambda);
  let s = term;
  for (let i = 1; i <= k; i++) {
    term *= lambda / i;
    s += term;
  }
  return Math.min(1, s);
}

// ───────── Retrato para a IA ─────────

const r2 = (x: number) => Math.round(x * 100) / 100;
const pair = (p: [number, number] | Pair | null | undefined) => (!p ? undefined : Array.isArray(p) ? p.map(r2) : [r2(p.home), r2(p.away)]);

/**
 * Retrato compacto do jogo agora, para a análise com IA: as mesmas leituras que o motor usa (contagens, pressão e perigo
 * dos últimos 15', momentum, toques na área), por blocos de 15' para se ver a tendência, mais os eventos e o que o motor
 * espera para o tempo que falta. Valores sempre [casa, fora]. Sem pedidos novos: só os dados já carregados.
 * `pre` = o que se sabia antes do apito (`preContext`: classificação, forma, golos por bloco de 15'…), para a IA pesar
 * as equipas e não só os minutos jogados.
 */
export function liveSnapshot(x: LiveInput, notes: string[], pre?: object | null) {
  const { f, fm, plays, minute: m } = x;
  const stat = (fmKey: string, apiType: string) => pair(fmStat(fm, fmKey) ?? apiStat(f, apiType));
  const h2 = (key: string) => {
    const s = fm?.stats.h2.find((v) => v.key === key);
    const h = num(s?.h);
    const a = num(s?.a);
    return s && !isNaN(h) && !isNaN(a) ? [h, a] : undefined;
  };
  // Blocos de 15' até agora (o último pode estar a meio): ataques, perigo no último terço e momentum.
  const blocks = [];
  for (let from = 0; from < m; from += 15) {
    const to = Math.min(from + 15, m);
    const mo = momentumAvg(fm, from, to);
    blocks.push({ de: from, ate: to, ataques: pair(attacks(plays, fm, from, to)), perigo: pair(danger(plays, fm, from, to)), momentum: mo == null ? undefined : r2(mo) });
  }
  const side = (id: number) => (id === f.teams.home.id ? 'casa' : 'fora');
  const ev = (f.events ?? []).length
    ? (f.events ?? [])
        .filter((e) => e.type === 'Goal' || e.type === 'Card' || e.type === 'subst')
        .map((e) => ({
          m: e.time.elapsed + (e.time.extra ?? 0),
          tipo: e.type === 'Goal' ? (e.detail === 'Own Goal' ? 'autogolo' : e.detail === 'Missed Penalty' ? 'penálti falhado' : e.detail === 'Penalty' ? 'golo (penálti)' : 'golo') : e.type === 'Card' ? (/red/i.test(e.detail) ? 'vermelho' : 'amarelo') : 'substituição',
          lado: side(e.team.id),
          jogador: e.player.name ?? undefined,
        }))
    : (fm?.events ?? []).map((e) => ({
        m: e.m + (e.x || 0),
        tipo: e.type === 'goal' ? (e.own ? 'autogolo' : e.pen ? 'golo (penálti)' : 'golo') : e.type === 'card' ? (/red/i.test(e.card ?? '') ? 'vermelho' : 'amarelo') : 'substituição',
        lado: e.side === 'h' ? 'casa' : 'fora',
        jogador: e.who,
      }));
  return {
    legenda:
      "Pares = [casa, fora]. ataques = cantos + ½ por remate; perigo = remates (bloqueados pesam mais) e cantos no último terço; momentum de −1 (fora domina) a 1 (casa domina); dominio_agora: 1 = normal, acima = a criar mais do que o costume. 'motor' = o que o modelo estatístico espera (já junta o pré-jogo com o que o jogo mostrou). 'antes_do_jogo' = o que se sabia das equipas antes do apito (percentagens de 0 a 100).",
    jogo: `${f.teams.home.name} (casa) vs ${f.teams.away.name} (fora)`,
    liga: f.league.name,
    minuto: m,
    parte: x.firstHalf ? '1ª' : '2ª',
    marcador: [f.goals.home ?? 0, f.goals.away ?? 0],
    estatisticas: {
      posse: stat('BallPossesion', 'Ball Possession'),
      xg: stat('expected_goals', 'expected_goals'),
      remates: stat('total_shots', 'Total Shots'),
      remates_baliza: stat('ShotsOnTarget', 'Shots on Goal'),
      remates_bloqueados: stat('blocked_shots', 'Blocked Shots'),
      grandes_ocasioes: stat('big_chance', 'big_chance'),
      toques_area_adversaria: stat('touches_opp_box', 'touches_opp_box'),
      cantos: pair(cornersNow(f, fm, plays)),
      faltas: stat('fouls', 'Fouls'),
      cartoes: pair(cardsNow(f, fm)),
      vermelhos: stat('red_cards', 'Red Cards'),
      defesas_guarda_redes: stat('keeper_saves', 'Goalkeeper Saves'),
      foras_de_jogo: stat('Offsides', 'Offsides'),
    },
    segunda_parte: x.firstHalf
      ? undefined
      : { posse: h2('BallPossesion'), xg: h2('expected_goals'), remates: h2('total_shots'), remates_baliza: h2('ShotsOnTarget'), cantos: h2('corners') },
    por_blocos_15min: blocks,
    eventos: ev.slice(-30),
    motor: {
      golos_esperados_no_resto: pair(x.goals),
      golos_esperados_ate_intervalo: pair(x.goals1h),
      xg_pre_jogo: pair(x.xg),
      cantos_media_pre_jogo: pair(x.corners),
      cartoes_media_pre_jogo: pair(x.cards),
      dominio_agora: pair(x.mom),
      notas: notes.length ? notes : undefined,
    },
    antes_do_jogo: pre ?? undefined,
  };
}
