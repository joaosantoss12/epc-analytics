// Construtor de Múltiplas: escolhe pernas (um mercado por jogo) com probabilidade do modelo, odd real da casa
// e todos os critérios estatísticos, sempre (os que não têm dados para o mercado não contam). Tudo calculado no browser a partir de dados já em cache.
import { isFinished, type Fixture } from './football';
import { betScore, calibratedMatrix, EDGE_WEIGHT, expectedGoals, h2hAdjust, lineKey, predict, type Calibration, type LeagueModel } from './poisson';
import { assess, devig, tierOf, type StatSkill } from './engine';
import { refereeKey, type MatchStat } from './referees';
import { firstHalfShares, goalTable, matchTiming, type GoalTable } from './goalTimes';
import { findScorer, type TopScorer } from './scorers';

export type Criterion = 'goals' | 'form' | 'h2h' | 'home';

export const CRITERIA: { key: Criterion; label: string; hint: string }[] = [
  { key: 'goals', label: 'Médias da época', hint: 'As médias (golos, cantos, cartões, remates ou golos do marcador) das duas equipas apontam para o mercado.' },
  { key: 'form', label: 'Forma recente', hint: 'Nos últimos 5 jogos de cada equipa o mercado bateu (ou a forma favorece o lado escolhido).' },
  { key: 'h2h', label: 'Confronto direto', hint: 'Pelo menos 2 confrontos nesta competição e o mercado bateu na maioria. Cantos, cartões e remates: só esta época.' },
  { key: 'home', label: 'Fator casa', hint: 'A equipa da casa em casa e a de fora fora (mín. 3 jogos cada) favorecem o mercado.' },
];
/** Regra única do gerador, mostrada junto aos critérios. */
export const CRITERIA_RULE = 'Cada perna tem de cumprir todos os critérios com dados para o mercado; um critério sem dados (ex.: sem confrontos diretos) não a exclui.';

// ───────── Mercados ─────────

/** O que se conta: golos (jogo, 1ª e 2ª parte), cantos e cartões (jogo e por parte) e remates à baliza. */
export type Metric = 'goals' | 'h1' | 'h2' | 'corners' | 'corners1h' | 'corners2h' | 'cards' | 'cards1h' | 'cards2h' | 'sot';
type Scope = 'total' | 'home' | 'away';
interface LineSpec {
  metric: Metric;
  scope: Scope;
  over: boolean;
  line: number;
}

/** Prefixo da chave → o que conta e de quem (ex.: `hcorners_over_4_5` = cantos da equipa da casa). */
const PREFIX: Record<string, [Metric, Scope]> = {
  '': ['goals', 'total'],
  h1: ['h1', 'total'],
  h2: ['h2', 'total'],
  home: ['goals', 'home'],
  away: ['goals', 'away'],
  h1home: ['h1', 'home'],
  h1away: ['h1', 'away'],
  h2home: ['h2', 'home'],
  h2away: ['h2', 'away'],
  corners: ['corners', 'total'],
  corners1h: ['corners1h', 'total'],
  corners2h: ['corners2h', 'total'],
  hcorners: ['corners', 'home'],
  acorners: ['corners', 'away'],
  cards: ['cards', 'total'],
  cards1h: ['cards1h', 'total'],
  cards2h: ['cards2h', 'total'],
  hcards: ['cards', 'home'],
  acards: ['cards', 'away'],
  sot: ['sot', 'total'],
  hsot: ['sot', 'home'],
  asot: ['sot', 'away'],
};

function parseLine(k: string): LineSpec | null {
  const m = /^(?:([a-z0-9]+)_)?(over|under)_(\d+)_5$/.exec(k);
  const p = m && PREFIX[m[1] ?? ''];
  return p ? { metric: p[0], scope: p[1], over: m[2] === 'over', line: Number(m[3]) + 0.5 } : null;
}

/** Grupos de mercados de linha (Mais de / Menos de). `overOnly`: a casa só publica o "Mais de". */
export interface LineGroup {
  prefix: string;
  title: string;
  lines: number[];
  overOnly?: boolean;
}
/** Grupos de mercados fixos; `chips` = texto curto de cada botão (por omissão, o nome do mercado). */
export interface KeyGroup {
  title: string;
  keys: string[];
  chips?: string[];
}
const AH_LINES = [-2.5, -1.5, -0.5, 0.5, 1.5];
const AH_HALF = [-1.5, -0.5, 0.5];
const ahKey = (period: '' | 'h1' | 'h2', side: 'home' | 'away', h: number) => `${period}ah_${side}_${h < 0 ? 'm' : 'p'}${lineKey(Math.abs(h))}`;
const ahGroup = (title: string, period: '' | 'h1' | 'h2', side: 'home' | 'away', lines: number[]): KeyGroup => ({
  title,
  keys: lines.map((h) => ahKey(period, side, h)),
  chips: lines.map((h) => (h > 0 ? `+${h}` : `${h}`)),
});

export const MARKET_TABS: { title: string; groups: LineGroup[]; keys?: KeyGroup[]; note?: string }[] = [
  {
    title: 'Golos',
    groups: [
      { prefix: '', title: 'Jogo', lines: [0.5, 1.5, 2.5, 3.5, 4.5] },
      { prefix: 'h1', title: '1ª parte', lines: [0.5, 1.5, 2.5] },
      { prefix: 'h2', title: '2ª parte', lines: [0.5, 1.5, 2.5] },
      { prefix: 'home', title: 'Equipa da casa', lines: [0.5, 1.5, 2.5] },
      { prefix: 'away', title: 'Equipa de fora', lines: [0.5, 1.5, 2.5] },
    ],
    keys: [
      { title: 'Ambas marcam', keys: ['btts_yes', 'btts_no'], chips: ['Sim', 'Não'] },
      { title: 'Ambas marcam na 1ª parte', keys: ['h1_btts_yes', 'h1_btts_no'], chips: ['Sim', 'Não'] },
      { title: 'Ambas marcam na 2ª parte', keys: ['h2_btts_yes', 'h2_btts_no'], chips: ['Sim', 'Não'] },
    ],
  },
  {
    title: 'Cantos',
    groups: [
      { prefix: 'corners', title: 'Jogo', lines: [7.5, 8.5, 9.5, 10.5, 11.5] },
      { prefix: 'corners1h', title: '1ª parte', lines: [2.5, 3.5, 4.5, 5.5] },
      { prefix: 'hcorners', title: 'Equipa da casa', lines: [2.5, 3.5, 4.5, 5.5, 6.5], overOnly: true },
      { prefix: 'acorners', title: 'Equipa de fora', lines: [1.5, 2.5, 3.5, 4.5, 5.5], overOnly: true },
    ],
    note: 'Cantos da 1ª parte: probabilidade estimada (~45% dos cantos do jogo). Não há histórico por parte, por isso os critérios não se aplicam e conta só o modelo.',
  },
  {
    title: 'Cartões',
    groups: [
      { prefix: 'cards', title: 'Jogo', lines: [2.5, 3.5, 4.5, 5.5, 6.5] },
      { prefix: 'hcards', title: 'Equipa da casa', lines: [0.5, 1.5, 2.5, 3.5] },
      { prefix: 'acards', title: 'Equipa de fora', lines: [0.5, 1.5, 2.5, 3.5] },
    ],
  },
  {
    title: 'Remates',
    groups: [
      { prefix: 'sot', title: 'Remates à baliza (jogo)', lines: [5.5, 6.5, 7.5, 8.5, 9.5, 10.5] },
      { prefix: 'hsot', title: 'Equipa da casa', lines: [2.5, 3.5, 4.5, 5.5] },
      { prefix: 'asot', title: 'Equipa de fora', lines: [1.5, 2.5, 3.5, 4.5] },
    ],
    note: 'Remates à baliza por equipa: nem todas as casas publicam este mercado; quando não há odd o jogo fica de fora.',
  },
  {
    title: 'Resultado',
    groups: [],
    keys: [
      { title: 'Resultado final', keys: ['home', 'draw', 'away', '1X', 'X2', '12'], chips: ['1', 'X', '2', '1X', 'X2', '12'] },
      { title: 'Resultado na 1ª parte', keys: ['h1_home', 'h1_draw', 'h1_away'], chips: ['1', 'X', '2'] },
      { title: 'Resultado na 2ª parte', keys: ['h2_home', 'h2_draw', 'h2_away'], chips: ['1', 'X', '2'] },
      { title: 'Resultado sem empate', keys: ['dnb_home', 'dnb_away'], chips: ['Casa', 'Fora'] },
      { title: 'Vence as duas partes', keys: ['wb_home', 'wb_away'], chips: ['Casa', 'Fora'] },
    ],
    note: 'Resultado sem empate: se o jogo empatar a aposta é devolvida (a probabilidade mostrada ignora o empate).',
  },
  {
    title: 'Handicap',
    groups: [],
    keys: [
      ahGroup('Jogo · Casa', '', 'home', AH_LINES),
      ahGroup('Jogo · Fora', '', 'away', AH_LINES),
      ahGroup('1ª parte · Casa', 'h1', 'home', AH_HALF),
      ahGroup('1ª parte · Fora', 'h1', 'away', AH_HALF),
      ahGroup('2ª parte · Casa', 'h2', 'home', AH_HALF),
      ahGroup('2ª parte · Fora', 'h2', 'away', AH_HALF),
    ],
    note: 'Handicap asiático só com linhas .5 (sem devolução). Ex.: Casa −1.5 = a equipa da casa ganha por 2 ou mais.',
  },
  {
    title: 'Marcadores',
    groups: [],
    keys: [{ title: 'Marcador (a qualquer momento)', keys: ['scorer'], chips: ['Qualquer jogador'] }],
    note: 'Só entram os melhores marcadores da competição (top 20 da API), com odd na casa. O critério aplicado é «Médias da época» (golos por jogo do jogador); forma, confronto e fator casa não existem por jogador.',
  },
];
export const lineMarket = (prefix: string, over: boolean, line: number) => `${prefix ? `${prefix}_` : ''}${over ? 'over' : 'under'}_${lineKey(line)}`;

const FIXED: Record<string, [string, string]> = {
  btts_yes: ['Ambas marcam — Sim', 'BTTS Sim'],
  btts_no: ['Ambas marcam — Não', 'BTTS Não'],
  home: ['Vitória casa', '1'],
  draw: ['Empate', 'X'],
  away: ['Vitória fora', '2'],
  '1X': ['Dupla hipótese 1X', '1X'],
  X2: ['Dupla hipótese X2', 'X2'],
  '12': ['Dupla hipótese 12', '12'],
  h1_home: ['Vitória casa na 1ª parte', '1 (1P)'],
  h1_draw: ['Empate na 1ª parte', 'X (1P)'],
  h1_away: ['Vitória fora na 1ª parte', '2 (1P)'],
  h2_home: ['Vitória casa na 2ª parte', '1 (2P)'],
  h2_draw: ['Empate na 2ª parte', 'X (2P)'],
  h2_away: ['Vitória fora na 2ª parte', '2 (2P)'],
  h1_btts_yes: ['Ambas marcam na 1ª parte — Sim', 'BTTS 1P Sim'],
  h1_btts_no: ['Ambas marcam na 1ª parte — Não', 'BTTS 1P Não'],
  h2_btts_yes: ['Ambas marcam na 2ª parte — Sim', 'BTTS 2P Sim'],
  h2_btts_no: ['Ambas marcam na 2ª parte — Não', 'BTTS 2P Não'],
  dnb_home: ['Casa (empate anula)', 'DNB 1'],
  dnb_away: ['Fora (empate anula)', 'DNB 2'],
  wb_home: ['Casa vence as duas partes', 'Casa 2 partes'],
  wb_away: ['Fora vence as duas partes', 'Fora 2 partes'],
  scorer: ['Marcador (qualquer jogador)', 'Marcador'],
  goal_76: ['Golo depois do minuto 75', 'Golo 76+'],
};
const NOUN: Record<Metric, [string, string]> = {
  goals: ['golos', 'Golos'],
  h1: ['golos na 1ª parte', 'Golos 1P'],
  h2: ['golos na 2ª parte', 'Golos 2P'],
  corners: ['cantos', 'Cantos'],
  corners1h: ['cantos na 1ª parte', 'Cantos 1P'],
  corners2h: ['cantos na 2ª parte', 'Cantos 2P'],
  cards: ['cartões', 'Cartões'],
  cards1h: ['cartões na 1ª parte', 'Cartões 1P'],
  cards2h: ['cartões na 2ª parte', 'Cartões 2P'],
  sot: ['remates à baliza', 'Remates'],
};
const WHO: Record<Scope, string> = { total: '', home: 'Casa: ', away: 'Fora: ' };

const PERIOD_TXT = { goals: '', h1: ' (1ª parte)', h2: ' (2ª parte)' };
const PERIOD_SHORT = { goals: '', h1: ' 1P', h2: ' 2P' };
const signed = (h: number) => (h > 0 ? `+${h}` : `${h}`);

/** Handicap de cantos (`chcap_`) ou de cartões (`khcap_`): `chcap_home_m1_5` = cantos da casa −1.5. */
export function parseCountHcap(k: string) {
  const m = /^(c|k)hcap_(home|away)_([mp])(\d+)_5$/.exec(k);
  return m ? { metric: (m[1] === 'c' ? 'corners' : 'cards') as 'corners' | 'cards', side: m[2] as 'home' | 'away', h: (m[3] === 'm' ? -1 : 1) * (Number(m[4]) + 0.5) } : null;
}
export const countHcapKey = (metric: 'corners' | 'cards', side: 'home' | 'away', h: number) => `${metric === 'corners' ? 'c' : 'k'}hcap_${side}_${h < 0 ? 'm' : 'p'}${lineKey(Math.abs(h))}`;

export function marketLabel(k: string) {
  if (FIXED[k]) return FIXED[k][0];
  const ch = parseCountHcap(k);
  if (ch) return `Handicap de ${ch.metric === 'corners' ? 'cantos' : 'cartões'} ${ch.side === 'home' ? 'casa' : 'fora'} ${signed(ch.h)}`;
  const sc = parseScorer(k);
  if (sc) return `Marca: ${sc.name}`;
  const h = parseHit(k);
  if (h?.kind === 'ah') return `Handicap asiático ${h.side === 'home' ? 'casa' : 'fora'} ${signed(h.hcap!)}${PERIOD_TXT[h.period]}`;
  const s = parseLine(k);
  if (!s) return k;
  const text = `${s.over ? 'mais' : 'menos'} de ${s.line} ${NOUN[s.metric][0]}`;
  return s.scope === 'total' ? text[0].toUpperCase() + text.slice(1) : WHO[s.scope] + text;
}
export function marketShort(k: string) {
  if (FIXED[k]) return FIXED[k][1];
  const ch = parseCountHcap(k);
  if (ch) return `${ch.metric === 'corners' ? 'Cantos' : 'Cartões'} ${ch.side === 'home' ? 'casa' : 'fora'} ${signed(ch.h)}`;
  const sc = parseScorer(k);
  if (sc) return `Marca: ${sc.name.split(' ').slice(-1)[0]}`;
  const h = parseHit(k);
  if (h?.kind === 'ah') return `AH${PERIOD_SHORT[h.period]} ${h.side === 'home' ? 'casa' : 'fora'} ${signed(h.hcap!)}`;
  const s = parseLine(k);
  if (!s) return k;
  const side = s.scope === 'home' ? ' casa' : s.scope === 'away' ? ' fora' : '';
  const line = `${s.over ? 'O' : 'U'}${s.line}`;
  return s.metric === 'goals' && s.scope === 'total' ? `${s.over ? 'Over' : 'Under'} ${s.line}` : `${NOUN[s.metric][1]}${side} ${line}`;
}
/** Mercados que precisam das estatísticas por jogo (cantos/cartões/remates; nos de cada parte, os minutos dos golos). */
export const needsMatchStats = (k: string) => {
  const m = parseLine(k)?.metric;
  return /^h[12]/.test(k) || (!!m && m !== 'goals');
};
/** Marcadores: precisam da lista de melhores marcadores da liga. */
export const needsScorers = (k: string) => k === 'scorer';

// ───────── Mercados "acerta / não acerta" num jogo (resultado por parte, sem empate, handicap, duas partes) ─────────

type Period = 'goals' | 'h1' | 'h2';
interface HitSpec {
  kind: 'result' | 'btts' | 'dnb' | 'ah' | 'wb';
  period: Period;
  side?: 'home' | 'draw' | 'away';
  yes?: boolean;
  /** Handicap da equipa escolhida (ex.: −1.5). */
  hcap?: number;
}
const per = (x?: string): Period => (x === 'h1' ? 'h1' : x === 'h2' ? 'h2' : 'goals');

function parseHit(k: string): HitSpec | null {
  let m = /^(h1|h2)_(home|draw|away)$/.exec(k);
  if (m) return { kind: 'result', period: per(m[1]), side: m[2] as HitSpec['side'] };
  m = /^(h1|h2)_btts_(yes|no)$/.exec(k);
  if (m) return { kind: 'btts', period: per(m[1]), yes: m[2] === 'yes' };
  m = /^dnb_(home|away)$/.exec(k);
  if (m) return { kind: 'dnb', period: 'goals', side: m[1] as 'home' | 'away' };
  m = /^(h1|h2)?ah_(home|away)_([mp])(\d+)_5$/.exec(k);
  if (m) return { kind: 'ah', period: per(m[1]), side: m[2] as 'home' | 'away', hcap: (m[3] === 'm' ? -1 : 1) * (Number(m[4]) + 0.5) };
  m = /^wb_(home|away)$/.exec(k);
  if (m) return { kind: 'wb', period: 'goals', side: m[1] as 'home' | 'away' };
  return null;
}

/** Golos [casa, fora] do jogo, 1ª e 2ª parte, vistos do lado do jogo a apostar. */
type View = Partial<Record<Period, Pair>>;

/** Acertou? null = sem dados ou aposta devolvida (empate no "sem empate"). */
function hitOf(h: HitSpec, v: View): boolean | null {
  if (h.kind === 'wb') {
    if (!v.h1 || !v.h2) return null;
    const win = (p: Pair) => (h.side === 'home' ? p[0] > p[1] : p[1] > p[0]);
    return win(v.h1) && win(v.h2);
  }
  const p = v[h.period];
  if (!p) return null;
  const [a, b] = p;
  if (h.kind === 'result') return h.side === 'home' ? a > b : h.side === 'away' ? a < b : a === b;
  if (h.kind === 'btts') return (a > 0 && b > 0) === h.yes;
  if (h.kind === 'dnb') return a === b ? null : h.side === 'home' ? a > b : b > a;
  return (h.side === 'home' ? a - b : b - a) + h.hcap! > 0;
}

/**
 * P(evento) com golos Poisson(λcasa), Poisson(λfora), a correção de Dixon-Coles `rho` e a calibração da liga (estas
 * duas só no jogo inteiro): handicaps e "sem empate" saem da mesma matriz que o 1X2 e os totais.
 */
function matrix(l: Pair, ev: (i: number, j: number) => boolean, rho = 0, cal?: Calibration | null) {
  const m = calibratedMatrix(l[0], l[1], rho, cal);
  let sum = 0;
  for (let i = 0; i < m.length; i++) for (let j = 0; j < m.length; j++) if (ev(i, j)) sum += m[i][j];
  return sum;
}

function hitProb(h: HitSpec, p: Record<string, number>, exp: Partial<Record<Metric, Pair>>, rho = 0, cal?: Calibration | null): number | null {
  if (h.kind === 'dnb') {
    const w = p.home + p.away;
    return w > 0 ? (h.side === 'home' ? p.home : p.away) / w : null;
  }
  if (h.kind === 'wb') {
    if (!exp.h1 || !exp.h2) return null;
    const win = (i: number, j: number) => (h.side === 'home' ? i > j : j > i);
    return matrix(exp.h1, win) * matrix(exp.h2, win);
  }
  const l = exp[h.period];
  const full = h.period === 'goals';
  return l ? matrix(l, (i, j) => hitOf(h, { [h.period]: [i, j] } as View) === true, full ? rho : 0, full ? cal : null) : null;
}

// ───────── Marcadores ─────────

const parseScorer = (k: string) => {
  const m = /^scorer_(home|away)_(.+)$/.exec(k);
  return m ? { side: m[1] as 'home' | 'away', name: m[2] } : null;
};

/** Golos por jogo do marcador (mín. 3 jogos), ajustado aos golos esperados da equipa neste jogo. */
function scorerRate(ctx: BuilderContext, fx: Fixture, k: string, xg?: Pair) {
  const sc = parseScorer(k);
  if (!sc) return null;
  const team = sc.side === 'home' ? fx.teams.home.id : fx.teams.away.id;
  const pl = findScorer(ctx.scorers, sc.name, team);
  if (!pl || pl.games < 3) return null;
  const perGame = pl.goals / pl.games;
  if (!xg) return { perGame, rate: perGame };
  const recs = (ctx.recs.get(team) ?? []).filter((r) => r.m.goals);
  const teamAvg = avg(recs.map((r) => r.m.goals![0]));
  const scale = teamAvg > 0 ? (sc.side === 'home' ? xg[0] : xg[1]) / teamAvg : 1;
  return { perGame, rate: perGame * Math.min(Math.max(scale, 0.5), 1.8) };
}

export interface Leg {
  f: Fixture;
  key: string;
  /** Probabilidade final (modelo misturado com o mercado sem margem, quando a casa cota o mercado completo). */
  q: number;
  /** Só o modelo. */
  model?: number;
  /** Confiança 0–100: fiabilidade da estimativa (amostra, acordo com o mercado e calibração provada no teste às cegas). */
  conf?: number;
  odd: number;
  sample: number;
}

// ───────── Valores por jogo ─────────

/** Nos jogos com estatística, ~45% dos cantos e ~36% dos cartões saem na 1ª parte: só serve para a probabilidade (não há histórico por parte). */
const CORNERS_1H_SHARE = 0.45;
const CARDS_1H_SHARE = 0.36;

/**
 * Dispersão (r da binomial negativa) de cada contagem: variância = μ + μ²/r. Cantos e sobretudo cartões variam
 * mais do que um Poisson diz (o jogo pode partir-se, um vermelho muda tudo), por isso as linhas longe da média
 * são mais prováveis do que o Poisson dava. Estes são os valores por omissão; com 40+ jogos a liga dá o seu.
 */
const DISP_DEFAULT: Partial<Record<Metric, number>> = { corners: 30, cards: 9, sot: 25 };
const DISP_RANGE: Partial<Record<Metric, [number, number]>> = { corners: [8, 80], cards: [4, 40], sot: [8, 80] };
export type Disp = Partial<Record<Metric, number>>;

type Pair = [number, number];

/** [casa, fora] de uma métrica num jogo terminado (null = sem dados). */
function fixtureMetric(f: Fixture, metric: Metric, stats: Map<number, MatchStat>): Pair | null {
  const gh = f.goals.home ?? 0;
  const ga = f.goals.away ?? 0;
  const ht = f.score.halftime;
  const s = stats.get(f.fixture.id);
  switch (metric) {
    case 'goals':
      return [gh, ga];
    case 'h1':
      return ht.home == null || ht.away == null ? null : [ht.home, ht.away];
    case 'h2':
      return ht.home == null || ht.away == null ? null : [gh - ht.home, ga - ht.away];
    case 'corners':
      return s?.k ?? null;
    case 'cards':
      return s?.c ? [s.c[0] + s.c[1], s.c[2] + s.c[3]] : null;
    case 'sot':
      return s?.s ?? null;
    default:
      return null; // cantos por parte: a API não dá
  }
}

/** Jogo do ponto de vista de uma equipa: [dela, do adversário] para cada métrica. */
interface Rec {
  ts: number;
  home: boolean;
  m: Partial<Record<Metric, Pair>>;
}

export interface BuilderContext {
  model: LeagueModel;
  recs: Map<number, Rec[]>;
  /** Jogos terminados das 3 épocas, para o confronto direto. */
  all: Fixture[];
  stats: Map<number, MatchStat>;
  /** Parte dos golos marcados na 1ª parte nesta liga. */
  h1Share: number;
  /** Golos por bloco de 15' da liga e de cada equipa (dos minutos guardados), para ajustar as partes a cada jogo. */
  goalTimes: GoalTable;
  rates: Partial<Record<Metric, RateModel>>;
  /** Cartões por jogo de cada árbitro (só com 5+ jogos) e quantos jogos apitou. */
  refs: Map<string, number>;
  refGames: Map<string, number>;
  /** Dispersão de cantos, cartões e remates estimada nos resíduos da liga (o que as médias das equipas não explicam). */
  disp: Disp;
  /** Golos por jogo [casa, fora] da liga, para comparar com os golos esperados de cada lado. */
  goalAvg: Pair;
  /** Melhores marcadores da liga (só quando há mercados de marcador). */
  scorers: TopScorer[];
  /** Teste às cegas das médias de cantos, cartões e remates (vs. a média da liga), para o peso do modelo no motor. */
  statSkill: Partial<Record<'corners' | 'cards' | 'sot', StatSkill>>;
}

// ───────── Modelo de médias para cantos e cartões (forças casa/fora com encolhimento) ─────────

interface RateModel {
  avgH: number;
  avgA: number;
  teams: Map<number, { hn: number; hf: number; ha: number; an: number; af: number; aa: number }>;
}
const strength = (sum: number, n: number, avg: number, k = 4) => (sum + k * avg) / ((n + k) * avg);

function rateModel(done: Fixture[], metric: Metric, stats: Map<number, MatchStat>): RateModel | undefined {
  const teams: RateModel['teams'] = new Map();
  let h = 0;
  let a = 0;
  let n = 0;
  for (const f of done) {
    const v = fixtureMetric(f, metric, stats);
    if (!v) continue;
    h += v[0];
    a += v[1];
    n++;
    const th = teams.get(f.teams.home.id) ?? { hn: 0, hf: 0, ha: 0, an: 0, af: 0, aa: 0 };
    th.hn++;
    th.hf += v[0];
    th.ha += v[1];
    teams.set(f.teams.home.id, th);
    const ta = teams.get(f.teams.away.id) ?? { hn: 0, hf: 0, ha: 0, an: 0, af: 0, aa: 0 };
    ta.an++;
    ta.af += v[1];
    ta.aa += v[0];
    teams.set(f.teams.away.id, ta);
  }
  if (n < 10 || !h || !a) return undefined;
  return { avgH: h / n, avgA: a / n, teams };
}

/**
 * r da binomial negativa a partir dos resíduos: o que sobra entre o total de cada jogo e o que as médias das
 * equipas previam. Variância a mais que a média → r = E[μ²] / (Var − E[μ]). Sem amostra fica o valor por omissão.
 */
function dispersion(r: RateModel | undefined, done: Fixture[], metric: Metric, stats: Map<number, MatchStat>): number | undefined {
  const def = DISP_DEFAULT[metric];
  const [lo, hi] = DISP_RANGE[metric] ?? [5, 60];
  if (!r || def == null) return def;
  let n = 0;
  let mu = 0;
  let mu2 = 0;
  let res = 0;
  for (const f of done) {
    const v = fixtureMetric(f, metric, stats);
    const e = v && rates(r, f.teams.home.id, f.teams.away.id);
    if (!v || !e) continue;
    const m = e[0] + e[1];
    n++;
    mu += m;
    mu2 += m * m;
    res += (v[0] + v[1] - m) ** 2;
  }
  if (n < 40) return def;
  // As médias foram ajustadas com estes mesmos jogos: os resíduos saem um pouco pequenos (+15%).
  const excess = (res * 1.15) / n - mu / n;
  const est = excess > 0 ? mu2 / n / excess : hi;
  // Encolhe para o valor por omissão (metade do peso com 120 jogos).
  const w = n / (n + 120);
  return Math.min(hi, Math.max(lo, w * est + (1 - w) * def));
}

/** P(N = k) da binomial negativa (Poisson sem `r`). */
const countPmf = (k: number, mu: number, r?: number) => Math.max(1e-9, (r ? nbCdf(k, mu, r) : poisCdf(k, mu)) - (k > 0 ? (r ? nbCdf(k - 1, mu, r) : poisCdf(k - 1, mu)) : 0));

const WEEK_S = 7 * 86400;

/**
 * Teste às cegas das médias de uma contagem (cantos, cartões, remates): semana a semana, as forças casa/fora só com os
 * jogos anteriores preveem o total de cada jogo, e compara-se a log-loss com a de prever sempre a média da liga.
 * skill > 0 = as médias das equipas acrescentam informação; ≤ 0 = não valem mais do que a média.
 */
function statBacktest(done: Fixture[], metric: Metric, stats: Map<number, MatchStat>, r?: number): StatSkill | undefined {
  const games = done.filter((f) => fixtureMetric(f, metric, stats)).sort((a, b) => a.fixture.timestamp - b.fixture.timestamp);
  if (games.length < 70) return undefined;
  let n = 0;
  let llm = 0;
  let llb = 0;
  for (let i = 30; i < games.length; ) {
    const end = games[i].fixture.timestamp + WEEK_S;
    let j = i;
    while (j < games.length && games[j].fixture.timestamp < end) j++;
    const rm = rateModel(games.slice(0, i), metric, stats);
    if (rm)
      for (const f of games.slice(i, j)) {
        const e = rates(rm, f.teams.home.id, f.teams.away.id);
        if (!e) continue;
        const v = fixtureMetric(f, metric, stats)!;
        llm -= Math.log(countPmf(v[0] + v[1], e[0] + e[1], r));
        llb -= Math.log(countPmf(v[0] + v[1], rm.avgH + rm.avgA, r));
        n++;
      }
    i = j;
  }
  return n >= 40 && llb > 0 ? { n, skill: 1 - llm / llb } : undefined;
}

function rates(r: RateModel | undefined, home: number, away: number): Pair | null {
  const th = r?.teams.get(home);
  const ta = r?.teams.get(away);
  if (!r || !th || !ta || th.hn + th.an < 4 || ta.hn + ta.an < 4) return null;
  return [
    strength(th.hf, th.hn, r.avgH) * strength(ta.aa, ta.an, r.avgH) * r.avgH,
    strength(ta.af, ta.an, r.avgA) * strength(th.ha, th.hn, r.avgA) * r.avgA,
  ];
}

export function buildContext(model: LeagueModel, current: Fixture[], previous: Fixture[] = [], older: Fixture[] = [], matchStats: MatchStat[] = [], scorers: TopScorer[] = []): BuilderContext {
  const stats = new Map(matchStats.map((s) => [s.id, s]));
  const done = current.filter(isFinished);
  const recs = new Map<number, Rec[]>();
  const metrics: Metric[] = ['goals', 'h1', 'h2', 'corners', 'cards', 'sot'];
  for (const f of done) {
    const vals = metrics.map((m) => [m, fixtureMetric(f, m, stats)] as const);
    for (const [id, home] of [
      [f.teams.home.id, true],
      [f.teams.away.id, false],
    ] as const) {
      const m: Rec['m'] = {};
      for (const [k, v] of vals) if (v) m[k] = home ? v : [v[1], v[0]];
      const list = recs.get(id) ?? [];
      list.push({ ts: f.fixture.timestamp, home, m });
      recs.set(id, list);
    }
  }
  for (const l of recs.values()) l.sort((a, b) => b.ts - a.ts);

  const all = [...current, ...previous, ...older].filter(isFinished);
  let ht = 0;
  let ft = 0;
  for (const f of all)
    if (f.score.halftime.home != null && f.score.halftime.away != null) {
      ht += f.score.halftime.home + f.score.halftime.away;
      ft += (f.goals.home ?? 0) + (f.goals.away ?? 0);
    }

  let gh = 0;
  let ga = 0;
  for (const f of done) {
    gh += f.goals.home ?? 0;
    ga += f.goals.away ?? 0;
  }
  const rm = { corners: rateModel(done, 'corners', stats), cards: rateModel(done, 'cards', stats), sot: rateModel(done, 'sot', stats) };

  const refs = new Map<string, { n: number; c: number }>();
  for (const s of matchStats) {
    const k = s.r && s.c ? refereeKey(s.r) : '';
    if (!k || !s.c) continue;
    const r = refs.get(k) ?? { n: 0, c: 0 };
    r.n++;
    r.c += s.c[0] + s.c[1] + s.c[2] + s.c[3];
    refs.set(k, r);
  }

  const disp: Disp = { corners: dispersion(rm.corners, done, 'corners', stats), cards: dispersion(rm.cards, done, 'cards', stats), sot: dispersion(rm.sot, done, 'sot', stats) };
  const statSkill: BuilderContext['statSkill'] = {};
  for (const k of ['corners', 'cards', 'sot'] as const) {
    const b = statBacktest(done, k, stats, disp[k]);
    if (b) statSkill[k] = b;
  }

  return {
    model,
    recs,
    all,
    stats,
    h1Share: ft > 50 ? ht / ft : 0.44,
    goalTimes: goalTable(matchStats),
    rates: rm,
    refs: new Map([...refs].filter(([, r]) => r.n >= 5).map(([k, r]) => [k, r.c / r.n])),
    refGames: new Map([...refs].map(([k, r]) => [k, r.n])),
    disp,
    goalAvg: done.length >= 20 ? [gh / done.length, ga / done.length] : [1.45, 1.15],
    scorers,
    statSkill,
  };
}

// ───────── Probabilidades ─────────

/** P(N ≤ n) com N ~ Poisson(λ). */
function poisCdf(n: number, l: number) {
  let term = Math.exp(-l);
  let sum = term;
  for (let i = 1; i <= n; i++) {
    term *= l / i;
    sum += term;
  }
  return Math.min(1, sum);
}

/** P(N ≤ n) com N ~ binomial negativa de média μ e dispersão r (r grande = Poisson). */
function nbCdf(n: number, mu: number, r: number) {
  if (!(r > 0) || r > 500) return poisCdf(n, mu);
  const p = r / (r + mu);
  let term = Math.pow(p, r);
  let sum = term;
  for (let i = 1; i <= n; i++) {
    term *= ((i - 1 + r) / i) * (1 - p);
    sum += term;
  }
  return Math.min(1, sum);
}

/** Porque é que as médias de cantos e cartões são estas (para mostrar no modal). */
export interface Insight {
  corners?: {
    /** Só as médias de cantos das equipas. */
    base: Pair;
    /** O que o volume de ataque (remates à baliza e golos esperados) de cada lado sugere. */
    pressure?: Pair;
    final: Pair;
  };
  cards?: {
    base: number;
    ref?: { avg: number; games: number };
    h2h?: { avg: number; games: number };
    /** Jogo equilibrado (golos esperados parecidos) → mais faltas táticas; desequilibrado → menos. */
    close: number;
    final: Pair;
  };
  /** Golos por parte: parte de cada lado na 1ª parte e depois do minuto 75, face à liga, e os golos com minuto que pesam. */
  timing?: { h1: Pair; late: Pair; league: { h1: number; late: number }; n: Pair };
  disp: Disp;
}

/** Cantos que a média da liga daria a uma equipa com este volume de ataque (relativo à média). */
function pressureCorners(ctx: BuilderContext, fx: Fixture, xg: Pair): Pair | undefined {
  const cr = ctx.rates.corners;
  if (!cr) return undefined;
  const sr = ctx.rates.sot;
  const sot = sr ? rates(sr, fx.teams.home.id, fx.teams.away.id) : null;
  // Elasticidades < 1: os cantos acompanham o domínio, mas menos do que os remates (quem está a ganhar recua,
  // quem está a perder carrega). Com remates à baliza pesa sobretudo isso; o xG entra sempre um pouco.
  const side = (i: 0 | 1) => {
    const g = xg[i] / (ctx.goalAvg[i] || 1);
    const s = sot && sr ? sot[i] / (i ? sr.avgA : sr.avgH) : null;
    const idx = s != null ? Math.pow(s, 0.55) * Math.pow(g, 0.2) : Math.pow(g, 0.5);
    return (i ? cr.avgA : cr.avgH) * Math.min(1.8, Math.max(0.55, idx));
  };
  return [side(0), side(1)];
}

/** Médias esperadas [casa, fora] de cada métrica para um jogo por jogar (null = sem dados suficientes). */
function expected(ctx: BuilderContext, fx: Fixture, xg: Pair, why?: Insight): Partial<Record<Metric, Pair>> {
  // Golos por parte: a parte da liga na 1ª parte, mexida pela distribuição no tempo de quem ataca e de quem defende.
  const t = matchTiming(ctx.goalTimes, fx.teams.home.id, fx.teams.away.id);
  const h1 = firstHalfShares(t, ctx.h1Share);
  const out: Partial<Record<Metric, Pair>> = {
    goals: xg,
    h1: [xg[0] * h1[0], xg[1] * h1[1]],
    h2: [xg[0] * (1 - h1[0]), xg[1] * (1 - h1[1])],
  };
  if (why && t) why.timing = { h1, late: [t.home[5], t.away[5]], league: { h1: ctx.h1Share, late: t.league[5] }, n: t.n };
  const base = rates(ctx.rates.corners, fx.teams.home.id, fx.teams.away.id);
  if (base) {
    // Cantos = 65% das médias de cantos das equipas + 35% do que o volume de ataque previsto para ESTE jogo
    // sugere (média geométrica). Uma equipa que vai rematar muito contra um adversário fechado ganha cantos
    // mesmo que a média dela seja baixa; a média sozinha não vê o adversário de hoje como o ataque vê.
    const pr = pressureCorners(ctx, fx, xg);
    const c: Pair = pr ? [Math.pow(base[0], 0.65) * Math.pow(pr[0], 0.35), Math.pow(base[1], 0.65) * Math.pow(pr[1], 0.35)] : base;
    out.corners = c;
    out.corners1h = [c[0] * CORNERS_1H_SHARE, c[1] * CORNERS_1H_SHARE];
    out.corners2h = [c[0] * (1 - CORNERS_1H_SHARE), c[1] * (1 - CORNERS_1H_SHARE)];
    if (why) why.corners = { base, pressure: pr, final: c };
  }
  const k = rates(ctx.rates.cards, fx.teams.home.id, fx.teams.away.id);
  if (k) {
    const total = k[0] + k[1];
    let t = total;
    // Árbitro já nomeado (5+ jogos): puxa o total de cartões 40% para a média dele.
    const rk = fx.fixture.referee ? refereeKey(fx.fixture.referee) : '';
    const ref = rk ? ctx.refs.get(rk) : undefined;
    if (ref != null) t = 0.6 * t + 0.4 * ref;
    // Confronto direto desta época com estatísticas: rivalidades repetem-se (até 50% com muitos jogos).
    const h2h = [...ctx.stats.values()].filter(
      (s) => s.c && ((s.h === fx.teams.home.id && s.a === fx.teams.away.id) || (s.h === fx.teams.away.id && s.a === fx.teams.home.id)),
    );
    const h2hAvg = h2h.length ? avg(h2h.map((s) => s.c![0] + s.c![1] + s.c![2] + s.c![3])) : null;
    if (h2hAvg != null) {
      const w = 0.5 * (h2h.length / (h2h.length + 3));
      t = (1 - w) * t + w * h2hAvg;
    }
    // Equilíbrio: 1 = golos esperados iguais. Jogos tensos e parelhos dão mais faltas; goleadas, menos.
    const close = 1 - Math.abs(xg[0] - xg[1]) / (xg[0] + xg[1] || 1);
    t *= Math.min(1.06, Math.max(0.93, 1 + 0.15 * (close - 0.72)));
    // Quem tem menos bola (menos golos esperados) faz mais faltas: até ±8% para o lado mais fraco.
    const tilt = (xg[0] - xg[1]) / (xg[0] + xg[1] || 1);
    const h = (k[0] / total) * (1 - 0.08 * tilt);
    const a = (k[1] / total) * (1 + 0.08 * tilt);
    out.cards = [(t * h) / (h + a), (t * a) / (h + a)];
    out.cards1h = [out.cards[0] * CARDS_1H_SHARE, out.cards[1] * CARDS_1H_SHARE];
    out.cards2h = [out.cards[0] * (1 - CARDS_1H_SHARE), out.cards[1] * (1 - CARDS_1H_SHARE)];
    if (why)
      why.cards = {
        base: total,
        ref: ref != null ? { avg: ref, games: ctx.refGames.get(rk) ?? 0 } : undefined,
        h2h: h2hAvg != null ? { avg: h2hAvg, games: h2h.length } : undefined,
        close,
        final: out.cards,
      };
  }
  const sot = rates(ctx.rates.sot, fx.teams.home.id, fx.teams.away.id);
  if (sot) out.sot = sot;
  return out;
}

/** Para a tabela de mercados de um jogo: médias esperadas (golos, cantos, cartões…) com os golos já ajustados. */
export const fixtureExpected = (ctx: BuilderContext, fx: Fixture, xg: [number, number]) => expected(ctx, fx, xg);
/** O mesmo, com a explicação de cada ajuste (árbitro, confronto, pressão ofensiva). */
export function fixtureInsight(ctx: BuilderContext, fx: Fixture, xg: [number, number]): Insight {
  const why: Insight = { disp: ctx.disp };
  expected(ctx, fx, xg, why);
  return why;
}
/** P(mercado de linha) a partir das médias esperadas (null = sem dados ou não é mercado de linha). */
export function lineProbability(k: string, exp: Partial<Record<Metric, [number, number]>>, disp?: Disp) {
  const spec = parseLine(k);
  return spec ? lineProb(spec, exp, disp) : null;
}

/** Dispersão a usar numa métrica (as das partes herdam a do jogo). */
const dispOf = (m: Metric, disp: Disp = DISP_DEFAULT) => {
  const root: Metric | null = m.startsWith('corners') ? 'corners' : m.startsWith('cards') ? 'cards' : m === 'sot' ? 'sot' : null;
  return root ? disp[root] ?? DISP_DEFAULT[root] : undefined;
};

/** P(N = k) para k = 0…max de uma métrica (`scope` = jogo, casa ou fora); o último valor junta a cauda. */
export function countDist(metric: Metric, scope: Scope, exp: Partial<Record<Metric, Pair>>, disp?: Disp, max = 30): number[] | null {
  const l = exp[metric];
  if (!l) return null;
  const mu = scope === 'total' ? l[0] + l[1] : scope === 'home' ? l[0] : l[1];
  const r = dispOf(metric, disp);
  const cdf = (n: number) => (r ? nbCdf(n, mu, r) : poisCdf(n, mu));
  const out: number[] = [];
  let prev = 0;
  for (let k = 0; k < max; k++) {
    const c = cdf(k);
    out.push(c - prev);
    prev = c;
  }
  out.push(1 - prev);
  return out;
}

/** P(contagem da equipa `side` + h > contagem da outra): handicap de cantos ou cartões (linhas .5, sem devolução). */
export function countHcapProb(metric: 'corners' | 'cards', side: 'home' | 'away', h: number, exp: Partial<Record<Metric, Pair>>, disp?: Disp): number | null {
  const a = countDist(metric, side, exp, disp);
  const b = countDist(metric, side === 'home' ? 'away' : 'home', exp, disp);
  if (!a || !b) return null;
  let p = 0;
  for (let i = 0; i < a.length; i++) for (let j = 0; j < b.length; j++) if (i - j + h > 0) p += a[i] * b[j];
  return p;
}

function lineProb(s: LineSpec, exp: Partial<Record<Metric, Pair>>, disp?: Disp): number | null {
  const l = exp[s.metric];
  if (!l) return null;
  const lambda = s.scope === 'total' ? l[0] + l[1] : s.scope === 'home' ? l[0] : l[1];
  // Golos: Poisson (o Dixon-Coles trata do resto). Cantos, cartões e remates: binomial negativa.
  const r = dispOf(s.metric, disp);
  const under = r ? nbCdf(Math.floor(s.line), lambda, r) : poisCdf(Math.floor(s.line), lambda);
  return s.over ? 1 - under : under;
}

// ───────── Critérios ─────────

const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const pts = (r: Rec) => {
  const g = r.m.goals!;
  return g[0] > g[1] ? 3 : g[0] === g[1] ? 1 : 0;
};
const rate = <T,>(xs: T[], hit: (x: T) => boolean) => (xs.length ? xs.filter(hit).length / xs.length : 0);
/** Os dois lados: basta um falhar para falhar; sem dados num deles, o critério fica sem veredicto. */
const both = (a: boolean | null, b: boolean | null) => (a === false || b === false ? false : a == null || b == null ? null : true);

/** Compara a força dos dois lados (pontos/jogo, diferença de golos…) com o mercado de resultado. */
function sideFavours(k: string, home: number, away: number, margin: number): boolean {
  const d = home - away;
  if (k === 'home') return d >= margin;
  if (k === 'away') return -d >= margin;
  if (k === '1X') return d >= 0;
  if (k === 'X2') return d <= 0;
  if (k === 'draw') return Math.abs(d) <= margin / 2;
  return Math.abs(d) >= margin; // 12
}

/** Mercado de resultado com `us` = golos da equipa da casa do jogo a apostar. */
function resultHit(k: string, us: number, them: number): boolean {
  if (k === 'home') return us > them;
  if (k === 'away') return us < them;
  if (k === 'draw') return us === them;
  if (k === '1X') return us >= them;
  if (k === 'X2') return us <= them;
  return us !== them; // 12
}

/** Valor que o mercado conta a partir de um par [casa, fora] do jogo a apostar. */
const scoped = (s: LineSpec, v: Pair) => (s.scope === 'total' ? v[0] + v[1] : s.scope === 'home' ? v[0] : v[1]);
const lineHit = (s: LineSpec, v: number) => (s.over ? v > s.line : v < s.line);

/**
 * Num jogo antigo de uma equipa, o par visto como no jogo a apostar: a equipa da casa entra com o que fez,
 * a de fora também; para "golos da casa" no histórico da equipa de fora conta o que ela sofreu.
 */
const asFixture = (r: Rec, metric: Metric, role: 'home' | 'away'): Pair | null => {
  const v = r.m[metric];
  return v ? (role === 'home' ? v : [v[1], v[0]]) : null;
};

const MARGIN: Record<Metric, number> = { goals: 0.25, h1: 0.15, h2: 0.2, corners: 0.75, corners1h: 0.5, corners2h: 0.5, cards: 0.5, cards1h: 0.3, cards2h: 0.4, sot: 0.75 };

/** Veredicto de um critério: `null` = sem dados suficientes para este mercado (não conta nem a favor nem contra). */
export function passes(c: Criterion, leg: Leg, ctx: BuilderContext): boolean | null {
  const { key: k, f } = leg;
  const H = ctx.recs.get(f.teams.home.id) ?? [];
  const A = ctx.recs.get(f.teams.away.id) ?? [];
  const s = parseLine(k);
  const btts = k === 'btts_yes' || k === 'btts_no';

  // Marcador: só as médias do próprio jogador (≥ 0,35 golos por jogo); não há forma/confronto por jogador.
  if (parseScorer(k)) return c === 'goals' ? (scorerRate(ctx, f, k)?.perGame ?? 0) >= 0.35 : null;

  const hs = parseHit(k);
  if (hs) {
    const view = (r: Rec, role: 'home' | 'away'): View => ({ goals: asFixture(r, 'goals', role) ?? undefined, h1: asFixture(r, 'h1', role) ?? undefined, h2: asFixture(r, 'h2', role) ?? undefined });
    // Só jogos com resultado (sem devolução), os mais recentes primeiro.
    const hits = (vs: View[], take?: number) => vs.map((v) => hitOf(hs, v)).filter((x): x is boolean => x != null).slice(0, take);
    const ok = (xs: boolean[], min: number, n = 3) => (xs.length < n ? null : rate(xs, (x) => x) >= min);
    if (c === 'goals') return both(ok(hits(H.map((r) => view(r, 'home'))), 0.55), ok(hits(A.map((r) => view(r, 'away'))), 0.55));
    if (c === 'form') return both(ok(hits(H.map((r) => view(r, 'home')), 5), 0.6), ok(hits(A.map((r) => view(r, 'away')), 5), 0.6));
    if (c === 'home') return both(ok(hits(H.filter((r) => r.home).map((r) => view(r, 'home'))), 0.6), ok(hits(A.filter((r) => !r.home).map((r) => view(r, 'away'))), 0.6));
    const meet = meetings(ctx, f).map((x) => {
      const same = x.teams.home.id === f.teams.home.id;
      const v: View = {};
      for (const m of ['goals', 'h1', 'h2'] as const) {
        const p = fixtureMetric(x, m, ctx.stats);
        if (p) v[m] = same ? p : [p[1], p[0]];
      }
      return v;
    });
    return ok(hits(meet), 0.6, 2);
  }

  // Mercados de linha: sem histórico desta métrica (ex.: cantos 1ª parte) o critério fica sem veredicto.
  if (s) {
    const metric = s.metric;
    const pairs = (rs: Rec[], role: 'home' | 'away') => rs.map((r) => asFixture(r, metric, role)).filter((v): v is Pair => !!v);
    const hits = (ps: Pair[]) => rate(ps, (v) => lineHit(s, scoped(s, v)));
    if (c === 'goals') {
      const h = pairs(H, 'home');
      const a = pairs(A, 'away');
      if (h.length < 3 || a.length < 3) return null;
      // Média "à moda antiga": o que a casa faz com o que a de fora concede, e vice-versa.
      const est: Pair = [(avg(h.map((v) => v[0])) + avg(a.map((v) => v[0]))) / 2, (avg(a.map((v) => v[1])) + avg(h.map((v) => v[1]))) / 2];
      const v = scoped(s, est);
      return s.over ? v >= s.line + MARGIN[metric] : v <= s.line - MARGIN[metric];
    }
    if (c === 'form') {
      const h = pairs(H, 'home').slice(0, 5);
      const a = pairs(A, 'away').slice(0, 5);
      return h.length < 3 || a.length < 3 ? null : hits(h) >= 0.6 && hits(a) >= 0.6;
    }
    if (c === 'home') {
      const h = pairs(H.filter((r) => r.home), 'home');
      const a = pairs(A.filter((r) => !r.home), 'away');
      return h.length < 3 || a.length < 3 ? null : hits(h) >= 0.6 && hits(a) >= 0.6;
    }
    const meet = meetings(ctx, f)
      .map((x) => {
        const v = fixtureMetric(x, metric, ctx.stats);
        return v && (x.teams.home.id === f.teams.home.id ? v : ([v[1], v[0]] as Pair));
      })
      .filter((v): v is Pair => !!v);
    return meet.length < 2 ? null : hits(meet) >= 0.6;
  }

  const goals = (rs: Rec[]) => rs.filter((r) => r.m.goals);
  const gH = goals(H);
  const gA = goals(A);
  const bttsHit = (v: Pair) => (k === 'btts_yes' ? v[0] > 0 && v[1] > 0 : v[0] === 0 || v[1] === 0);

  if (c === 'goals') {
    if (gH.length < 3 || gA.length < 3) return null;
    const homeG = (avg(gH.map((r) => r.m.goals![0])) + avg(gA.map((r) => r.m.goals![1]))) / 2;
    const awayG = (avg(gA.map((r) => r.m.goals![0])) + avg(gH.map((r) => r.m.goals![1]))) / 2;
    if (k === 'btts_yes') return homeG >= 1 && awayG >= 1;
    if (k === 'btts_no') return Math.min(homeG, awayG) < 0.95;
    const gd = (rs: Rec[]) => avg(rs.map((r) => r.m.goals![0] - r.m.goals![1]));
    return sideFavours(k, gd(gH), gd(gA), 0.5);
  }
  if (c === 'form' || c === 'home') {
    const h = (c === 'home' ? gH.filter((r) => r.home) : gH).slice(0, c === 'form' ? 5 : undefined);
    const a = (c === 'home' ? gA.filter((r) => !r.home) : gA).slice(0, c === 'form' ? 5 : undefined);
    if (h.length < 3 || a.length < 3) return null;
    if (btts) return rate(h, (r) => bttsHit(r.m.goals!)) >= 0.6 && rate(a, (r) => bttsHit(r.m.goals!)) >= 0.6;
    return sideFavours(k, avg(h.map(pts)), avg(a.map(pts)), 0.6);
  }
  // Confronto direto: jogos entre as duas nas épocas carregadas (só esta competição, sem pedidos extra).
  const meet = meetings(ctx, f);
  if (meet.length < 2) return null;
  const hit = meet.filter((x) => {
    const gh = x.goals.home ?? 0;
    const ga = x.goals.away ?? 0;
    const [us, them] = x.teams.home.id === f.teams.home.id ? [gh, ga] : [ga, gh];
    return btts ? bttsHit([gh, ga]) : resultHit(k, us, them);
  }).length;
  return hit / meet.length >= (btts || k.length === 2 ? 0.6 : 0.5);
}

const meetings = (ctx: BuilderContext, f: Fixture) => {
  const h = f.teams.home.id;
  const a = f.teams.away.id;
  return ctx.all.filter((x) => (x.teams.home.id === h && x.teams.away.id === a) || (x.teams.home.id === a && x.teams.away.id === h));
};

// ───────── Candidatos e múltiplas ─────────

export interface Filters {
  legs: number;
  from: string;
  to: string;
  minOdd: number;
  maxOdd: number;
  leagues: number[];
  markets: string[];
  stake: number;
  /** Quantas múltiplas gerar (no máximo; menos se não houver jogos ou pernas que façam sentido). */
  count: number;
}
export const MAX_PICKS = 10;

/** Todas as pernas possíveis de uma liga que cumprem odds, mercados e todos os critérios (ver CRITERIA_RULE). */
export function candidates(ctx: BuilderContext, fixtures: Fixture[], odds: Map<number, Record<string, number>>, f: Filters): Leg[] {
  const out: Leg[] = [];
  for (const fx of fixtures) {
    const book = odds.get(fx.fixture.id);
    if (!book) continue;
    const xg = expectedGoals(ctx.model, fx.teams.home.id, fx.teams.away.id);
    if (!xg || xg.sample < 4) continue;
    const adj = h2hAdjust(xg, meetings(ctx, fx), fx.teams.home.id, !!ctx.model.backtest?.h2h);
    const rho = ctx.model.rho;
    const p = predict(adj.home, adj.away, xg.sample, rho, ctx.model.cal).p;
    const exp = expected(ctx, fx, [adj.home, adj.away]);
    const fair = devig(book);
    const eng = { bt: ctx.model.backtest, n: xg.n, stat: ctx.statSkill, league: fx.league.id };
    // "Marcador" escolhe todos os jogadores com odd neste jogo.
    const keys = f.markets.flatMap((k) => (k === 'scorer' ? Object.keys(book).filter((x) => x.startsWith('scorer_')) : [k]));
    for (const key of keys) {
      const odd = book[key];
      if (odd == null || odd < f.minOdd || odd > f.maxOdd) continue;
      const s = parseLine(key);
      const hs = !s && parseHit(key);
      const sc = !s && !hs ? scorerRate(ctx, fx, key, [adj.home, adj.away]) : null;
      // Golos do jogo e de cada equipa: da matriz Dixon-Coles (os restantes por linha/acerto/marcador).
      const model = p[key] ?? (s ? lineProb(s, exp, ctx.disp) : hs ? hitProb(hs, p, exp, rho, ctx.model.cal) : sc ? 1 - Math.exp(-sc.rate) : null);
      if (model == null) continue;
      const a = assess(key, model, odd, fair, eng);
      const leg: Leg = { f: fx, key, q: a.p, model, conf: a.conf, odd, sample: xg.sample };
      if (!a.blocked && CRITERIA.every((c) => passes(c.key, leg, ctx) !== false)) out.push(leg);
    }
  }
  return out;
}

export type Strategy = 'top' | 'value' | 'safe';

export const STRATEGIES: { key: Strategy; label: string; sub: string; icon: 'flame' | 'gem' | 'shield' }[] = [
  { key: 'top', label: 'Sugerida', sub: 'probabilidade × valor', icon: 'flame' },
  { key: 'value', label: 'Value', sub: 'mais peso no valor', icon: 'gem' },
  { key: 'safe', label: 'Conservadora', sub: 'confiança com amostra × valor', icon: 'shield' },
];

/** Pontuação de uma perna em cada estratégia. */
// Todas seguem probabilidade × valor (betScore); mudam o peso do valor e a confiança usada.
const score: Record<Strategy, (l: Leg) => number> = {
  top: (l) => betScore(l.q, l.odd),
  // Valor pesa o dobro, mas só com probabilidade razoável: abaixo de 50% é demasiado arriscado numa múltipla.
  value: (l) => (l.q >= 0.5 ? betScore(l.q, l.odd, EDGE_WEIGHT * 2) : -1),
  // Confiança = limite inferior da probabilidade (amostras curtas pesam menos), e só pernas de confiança média ou alta.
  safe: (l) => (l.conf == null || l.conf >= 58 ? betScore(Math.max(0, l.q - Math.sqrt((l.q * (1 - l.q)) / Math.max(l.sample, 1))), l.odd) : -1),
};

export interface Pick {
  strategy: Strategy;
  /** 1 = a melhor desta estratégia; 2, 3… = alternativas. */
  rank: number;
  legs: Leg[];
  odd: number;
  /** Probabilidade média das pernas. */
  avgQ: number;
  /** Confiança média das pernas (0–100), quando o motor a deu. */
  avgConf?: number;
}

/** Alternativas: só pernas em que o modelo não fica mais de 5% abaixo da odd (o que a margem da casa já explica). */
const MIN_EDGE_ALT = -0.05;

/**
 * Até `count` múltiplas de `n` pernas, no máximo uma por jogo. Primeiro a melhor de cada estratégia (repetidas não
 * aparecem duas vezes); depois alternativas, à vez por estratégia, que partilham no máximo metade dos jogos com
 * cada múltipla anterior. Quando já não há jogos ou pernas que façam sentido, devolve menos do que `count`.
 */
export function suggest(legs: Leg[], n: number, count: number = STRATEGIES.length): Pick[] {
  const ranked = new Map(STRATEGIES.map((s) => [s.key, legs.filter((l) => score[s.key](l) > 0).sort((a, b) => score[s.key](b) - score[s.key](a))]));
  const out: Pick[] = [];
  const games: Set<number>[] = [];
  const seen = new Set<string>();
  const maxShared = Math.floor(n / 2);

  const build = (s: Strategy, alt: boolean): Leg[] | null => {
    // Melhor perna de cada jogo, pela ordem da estratégia (outra perna do mesmo jogo nunca é melhor escolha).
    const best: Leg[] = [];
    const fx = new Set<number>();
    for (const l of ranked.get(s)!) {
      if (fx.has(l.f.fixture.id) || (alt && l.q * l.odd - 1 < MIN_EDGE_ALT)) continue;
      fx.add(l.f.fixture.id);
      best.push(l);
    }
    if (!alt) return best.length >= n ? best.slice(0, n) : null;
    // Alternativa: a primeira combinação, pela ordem da estratégia, que não partilha mais de metade dos jogos com
    // nenhuma anterior. Pesquisa com retrocesso e limite de passos (sem solução dentro dele, a estratégia acaba).
    const chosen: Leg[] = [];
    const shared = games.map(() => 0);
    let budget = 20000;
    const bump = (id: number, d: number) => games.forEach((g, j) => g.has(id) && (shared[j] += d));
    const dfs = (from: number): boolean => {
      if (chosen.length === n) return true;
      for (let i = from; i <= best.length - (n - chosen.length); i++) {
        if (--budget < 0) return false;
        const id = best[i].f.fixture.id;
        if (games.some((g, j) => g.has(id) && shared[j] >= maxShared)) continue;
        bump(id, 1);
        chosen.push(best[i]);
        if (dfs(i + 1)) return true;
        chosen.pop();
        bump(id, -1);
      }
      return false;
    };
    return dfs(0) ? chosen : null;
  };
  const add = (s: Strategy, chosen: Leg[]) => {
    const id = chosen.map((l) => `${l.f.fixture.id}:${l.key}`).sort().join('|');
    if (seen.has(id)) return false;
    seen.add(id);
    chosen.sort((a, b) => a.f.fixture.timestamp - b.f.fixture.timestamp);
    games.push(new Set(chosen.map((l) => l.f.fixture.id)));
    out.push({
      strategy: s,
      rank: out.filter((p) => p.strategy === s).length + 1,
      legs: chosen,
      odd: chosen.reduce((a, l) => a * l.odd, 1),
      avgQ: chosen.reduce((a, l) => a + l.q, 0) / n,
      avgConf: chosen.every((l) => l.conf != null) ? Math.round(chosen.reduce((a, l) => a + l.conf!, 0) / n) : undefined,
    });
    return true;
  };

  for (const s of STRATEGIES) {
    if (out.length >= count) return out;
    const chosen = build(s.key, false);
    if (chosen) add(s.key, chosen);
  }
  // Alternativas à vez; uma estratégia sem mais combinações válidas sai da roda.
  let active = STRATEGIES.map((s) => s.key);
  while (out.length < count && active.length) {
    for (const s of [...active]) {
      if (out.length >= count) break;
      const chosen = build(s, true);
      if (!chosen || !add(s, chosen)) active = active.filter((x) => x !== s);
    }
  }
  return out;
}

/** Confiança de uma perna (0–100 do motor; sem ela, pela probabilidade). */
export const confidence = (q: number, conf?: number) => {
  const t = conf != null ? tierOf(conf) : q >= 0.75 ? 'alta' : q >= 0.6 ? 'média' : 'baixa';
  return { label: `Confiança ${t}${conf != null ? ` · ${conf}` : ''}`, tone: t === 'alta' ? 'text-win' : t === 'média' ? 'text-amber' : 'text-loss' };
};
