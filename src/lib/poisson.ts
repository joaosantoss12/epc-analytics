// Modelo de golos (Dixon & Coles, 1997, sobre as forças de Maher, 1982): cada equipa tem uma força de ataque e
// outra de defesa, ajustadas em conjunto a todos os jogos (marcar ao último não vale o mesmo que ao primeiro),
// com fator casa da liga, jogos recentes a pesar mais e épocas anteriores a pesar menos.
// Os resultados baixos (0-0, 1-0, 0-1, 1-1) levam a correção ρ de Dixon-Coles, ajustada a cada liga.
// O modelo é testado "às cegas" semana a semana (só com os jogos anteriores). Esse teste escolhe, em cada liga, a
// meia-vida dos jogos e o peso das épocas anteriores, a dispersão das forças e uma calibração por mercado (quando diz
// 70%, deve acontecer ~70%), e dá a taxa de acerto comprovada por tipo de mercado e faixa de probabilidade.
// Os números mostrados (J, %, forma) são só desta época.
import { isFinished, type Fixture } from './football';

export interface TeamForm {
  id: number;
  name: string;
  logo: string;
  played: number;
  home: { played: number; for: number; against: number };
  away: { played: number; for: number; against: number };
  over25: number;
  btts: number;
  goal1H: number;
  cleanSheets: number;
  failedToScore: number;
  form: ('W' | 'D' | 'L')[];
}

/** Força ajustada: ataque e defesa (1 = média da liga; defesa > 1 = sofre mais) e jogos que a sustentam. */
export interface Rating {
  att: number;
  def: number;
  /** Jogos usados (época atual inteira, anteriores a meio/¼ do peso). */
  n: number;
}

/** Faixa de probabilidade no teste às cegas: quantas previsões caíram nela, quantas bateram e a soma do que se previu. */
export interface Band {
  min: number;
  n: number;
  hits: number;
  /** Soma das probabilidades previstas (÷ n = média prevista na faixa). */
  q: number;
}

/** Tipos de mercado com taxa de acerto comprovada no teste às cegas. */
export type ProofFamily = '1x2' | 'dc' | 'ou' | 'btts';

/** Teste "às cegas" do modelo (cada semana prevista só com os jogos anteriores). */
export interface Backtest {
  games: number;
  /** Acerto do 1X2 (o resultado mais provável). */
  acc1x2: number;
  /** Acerto do Mais/Menos 2.5. */
  accOU: number;
  /** Acerto do Ambas marcam. */
  accBtts: number;
  /** Erro de Brier no 1X2 (0 = perfeito; ~0,67 = ao calhas). */
  brier: number;
  /** Ganho de log-loss face às frequências da liga (0 = igual a adivinhar pela média; > 0 = melhor). */
  skill: number;
  /** Previsões dos mercados principais em cada faixa de probabilidade (60–70%, 70–80%, 80%+). */
  bands: Band[];
  /** Por tipo de mercado, em faixas de 10% (50%…90%+): é a taxa de acerto comprovada mostrada em cada tip. */
  proof: Record<ProofFamily, Band[]>;
  /** Distância média entre o que se previu e o que aconteceu, por faixa (0 = quando diz 70%, acontece 70%). */
  calError: number;
  /** O ajuste pelo confronto direto melhorou a log-loss no teste (só então é aplicado nas previsões). */
  h2h: boolean;
  /** Peso dos remates enquadrados nas forças (0 = só golos), escolhido pelo teste. */
  sotMix: number;
}

/** Calibração por mercado, aprendida no teste às cegas: corrige onde o modelo exagerava ou ficava curto. */
export interface Calibration {
  /** 1X2: p ∝ p^t, com o empate × e^d. */
  t: number;
  d: number;
  /** Mais/Menos de golos e Ambas marcam: logit(p') = a·logit(p) + b. */
  ou: [number, number];
  btts: [number, number];
}

export interface LeagueModel {
  avgHome: number;
  avgAway: number;
  /** Jogos da época anterior usados. */
  previous: number;
  /** Jogos de há duas épocas usados. */
  older: number;
  teams: Map<number, TeamForm>;
  matches: number;
  /** Forças ajustadas (inclui equipas que só aparecem em épocas anteriores). */
  ratings: Map<number, Rating>;
  /** Golos esperados de base fora (μ) e fator casa (γ): λcasa = μ·γ·att·def, λfora = μ·att·def. */
  mu: number;
  gamma: number;
  /** Correção de Dixon-Coles para resultados baixos (negativa = mais 0-0 e 1-1). */
  rho: number;
  /** Dispersão calibrada das forças (1 = tal e qual; < 1 = o teste mostrou que as forças exageravam). */
  spread: number;
  /** Calibração por mercado (null = teste curto demais para calibrar). */
  cal: Calibration | null;
  /** Meia-vida e peso das épocas anteriores escolhidos pelo teste às cegas desta liga. */
  weights: Weights;
  backtest: Backtest | null;
}

const blank = (id: number, name: string, logo: string): TeamForm => ({
  id,
  name,
  logo,
  played: 0,
  home: { played: 0, for: 0, against: 0 },
  away: { played: 0, for: 0, against: 0 },
  over25: 0,
  btts: 0,
  goal1H: 0,
  cleanSheets: 0,
  failedToScore: 0,
  form: [],
});

/** Peso de partida de cada época (atual, anterior, de há duas). A de há duas ajuda sobretudo equipas com pouca amostra. */
const SEASON_WEIGHT = [1, 0.5, 0.25];

/** Como os jogos antigos perdem peso. Não são constantes: o teste às cegas de cada liga escolhe-os (ver `tune`). */
export interface Weights {
  /** Meia-vida em dias: um jogo com esta idade vale metade de um de hoje (Dixon-Coles usam ~110). */
  half: number;
  /** Peso mínimo das épocas anteriores (× o de partida) quando a atual já vai adiantada. */
  floor: number;
}
export const DEFAULT_WEIGHTS: Weights = { half: 120, floor: 0.2 };
const recency = (ts: number, now: number, half = DEFAULT_WEIGHTS.half) => 0.5 ** (Math.max(0, now - ts) / 86400 / half);
/** Jogos "fictícios" na média (ou no nível de promovida) que cada equipa leva: evita extremos com pouca amostra. */
const PRIOR_GAMES = 3;
/** Equipa sem jogos nas épocas anteriores desta liga (promovida): começa abaixo da média. */
const PROMOTED = { att: 0.85, def: 1.15 };
export const DEFAULT_RHO = -0.06;

// ───────── Ajuste das forças ─────────

interface Game {
  ts: number;
  /** Índices das equipas (não ids): o ajuste corre em arrays, várias vezes por liga. */
  h: number;
  a: number;
  /** Golos reais (o teste mede sempre contra estes). */
  hg: number;
  ag: number;
  /**
   * O que o ajuste das forças usa como "golos": os reais, ou uma mistura com os remates enquadrados convertidos em
   * golos à taxa da liga (os remates têm menos ruído do que os golos). Ver `withSot`.
   */
  th: number;
  ta: number;
  /** Remates enquadrados [casa, fora] (só jogos da época atual com estatística). */
  sot?: [number, number];
  /** 0 = época atual, 1 = anterior, 2 = de há duas. */
  season: number;
}
interface Fit {
  att: Float64Array;
  def: Float64Array;
  n: Float64Array;
  seen: Uint8Array;
  mu: number;
  gamma: number;
}
interface Teams {
  size: number;
  /** Equipas da época atual. */
  inSeason: number;
  promoted: Uint8Array;
}

/**
 * Forças de ataque/defesa por máxima verosimilhança de Poisson (iterações de ponto fixo), com jogos pesados.
 * `now` é o momento da previsão: só entram jogos anteriores (`all` vem por ordem de data) e a recência conta a partir daí.
 * `warm` arranca das forças de uma semana antes (no teste às cegas), o que pede menos iterações.
 */
function fit(all: Game[], now: number, T: Teams, w: Weights, warm?: Fit | null): Fit | null {
  let end = 0;
  while (end < all.length && all[end].ts < now) end++;
  if (end < 10) return null;
  // As épocas anteriores só ajudam no arranque: perdem peso à medida que a atual avança, até ao mínimo `floor`,
  // senão puxam tudo para a época passada.
  let cur = 0;
  for (let i = 0; i < end; i++) if (all[i].season === 0) cur++;
  const perTeam = T.inSeason ? (cur * 2) / T.inSeason : 0;
  const fade = Math.min(1, Math.max(w.floor, 1 - perTeam / 12));
  const N = T.size;
  const wt = new Float64Array(end);
  const n = new Float64Array(N);
  const seen = new Uint8Array(N);
  let sw = 0;
  let sh = 0;
  let sa = 0;
  for (let i = 0; i < end; i++) {
    const g = all[i];
    const k = recency(g.ts, now, w.half) * SEASON_WEIGHT[g.season] * (g.season ? fade : 1);
    wt[i] = k;
    sw += k;
    sh += k * g.th;
    sa += k * g.ta;
    seen[g.h] = seen[g.a] = 1;
    n[g.h] += SEASON_WEIGHT[g.season];
    n[g.a] += SEASON_WEIGHT[g.season];
  }
  if (!sw || !sa || !sh) return null;
  const att = new Float64Array(N).fill(1);
  const def = new Float64Array(N).fill(1);
  if (warm) {
    att.set(warm.att);
    def.set(warm.def);
  }
  let mu = warm ? warm.mu : sa / sw;
  let gamma = warm ? warm.gamma : sh / sa;
  let teams = 0;
  for (let t = 0; t < N; t++) teams += seen[t];
  const gf = new Float64Array(N);
  const ex = new Float64Array(N);
  const update = (target: Float64Array, prior: (t: number) => number) => {
    const mean = (mu * (1 + gamma)) / 2;
    for (let t = 0; t < N; t++) if (seen[t]) target[t] = (gf[t] + PRIOR_GAMES * prior(t) * mean) / (ex[t] + PRIOR_GAMES * mean);
    gf.fill(0);
    ex.fill(0);
  };
  const iters = warm ? 12 : 30;
  for (let it = 0; it < iters; it++) {
    // Ataque: golos marcados ÷ golos esperados contra as defesas que defrontou.
    for (let i = 0; i < end; i++) {
      const g = all[i];
      const k = wt[i];
      gf[g.h] += k * g.th;
      ex[g.h] += k * mu * gamma * def[g.a];
      gf[g.a] += k * g.ta;
      ex[g.a] += k * mu * def[g.h];
    }
    update(att, (t) => (T.promoted[t] ? PROMOTED.att : 1));
    // Defesa: golos sofridos ÷ golos esperados contra os ataques que defrontou.
    for (let i = 0; i < end; i++) {
      const g = all[i];
      const k = wt[i];
      gf[g.h] += k * g.ta;
      ex[g.h] += k * mu * att[g.a];
      gf[g.a] += k * g.th;
      ex[g.a] += k * mu * gamma * att[g.h];
    }
    update(def, (t) => (T.promoted[t] ? PROMOTED.def : 1));
    // Médias 1 (o nível fica todo em μ) e fator casa.
    let ma = 0;
    let md = 0;
    for (let t = 0; t < N; t++)
      if (seen[t]) {
        ma += att[t];
        md += def[t];
      }
    ma /= teams;
    md /= teams;
    for (let t = 0; t < N; t++)
      if (seen[t]) {
        att[t] /= ma;
        def[t] /= md;
      }
    let eh = 0;
    let ea = 0;
    for (let i = 0; i < end; i++) {
      const g = all[i];
      eh += wt[i] * att[g.h] * def[g.a];
      ea += wt[i] * att[g.a] * def[g.h];
    }
    mu = sa / ea;
    gamma = sh / (mu * eh);
  }
  return { att, def, n, seen, mu, gamma };
}

/** λ de casa e de fora, com a dispersão calibrada `s` (encolhe ou estica as forças à volta da média). */
const lambdas = (mu: number, gamma: number, h: { att: number; def: number }, a: { att: number; def: number }, s: number): [number, number] => [
  mu * gamma * (h.att * a.def) ** s,
  mu * (a.att * h.def) ** s,
];

const side = (ft: Fit, t: number) => (ft.seen[t] ? { att: ft.att[t], def: ft.def[t] } : null);

// ───────── Matriz de resultados (Poisson + correção de Dixon-Coles) ─────────

const MAX = 10;

/** Fator τ de Dixon-Coles nos resultados baixos (limitado para nunca dar probabilidade negativa). Não muda o total. */
function tau(i: number, j: number, lh: number, la: number, rho: number) {
  if (i > 1 || j > 1) return 1;
  const r = Math.max(rho, -1 / Math.max(lh, la, 1));
  if (i === 0 && j === 0) return Math.max(0, 1 - lh * la * r);
  if (i === 0 && j === 1) return 1 + lh * r;
  if (i === 1 && j === 0) return 1 + la * r;
  return 1 - r;
}

function pmf(l: number) {
  const out = [Math.exp(-l)];
  for (let i = 1; i <= MAX; i++) out.push((out[i - 1] * l) / i);
  return out;
}

/** Probabilidade de cada resultado i-j (normalizada). */
export function scoreMatrix(lh: number, la: number, rho = DEFAULT_RHO): number[][] {
  const a = pmf(lh);
  const b = pmf(la);
  const m: number[][] = [];
  let total = 0;
  for (let i = 0; i <= MAX; i++) {
    m[i] = [];
    for (let j = 0; j <= MAX; j++) {
      m[i][j] = a[i] * b[j] * tau(i, j, lh, la, rho);
      total += m[i][j];
    }
  }
  for (let i = 0; i <= MAX; i++) for (let j = 0; j <= MAX; j++) m[i][j] /= total;
  return m;
}

/**
 * Matriz já com a calibração da liga. Em vez de corrigir cada mercado à parte (o que deixava "vitória casa" calibrada
 * e o handicap −0,5 casa, os golos por equipa ou o empate anula sem calibrar, e podiam contradizer-se), ajusta-se a
 * própria matriz por ajuste proporcional iterativo: os resultados são reescalados até baterem certo, ao mesmo tempo,
 * com o 1X2, os totais (≤1, 2, 3, 4+ golos) e o ambas marcam calibrados. Todos os mercados saem depois desta matriz,
 * por isso ficam coerentes entre si.
 */
export function calibratedMatrix(lh: number, la: number, rho = DEFAULT_RHO, cal?: Calibration | null): number[][] {
  const m = scoreMatrix(lh, la, rho);
  if (!cal || (cal.t === 1 && cal.d === 0 && cal.ou[0] === 1 && cal.ou[1] === 0 && cal.btts[0] === 1 && cal.btts[1] === 0)) return m;
  const raw = mainMarkets(m);
  const [home, draw, away] = cal1x2(raw.home, raw.draw, raw.away, cal);
  // Linhas de golos calibradas e sempre por ordem (mais de 1.5 ≥ mais de 2.5 ≥ mais de 3.5).
  const o15 = binCal(raw.o15, cal.ou);
  const o25 = Math.min(o15, binCal(raw.o25, cal.ou));
  const o35 = Math.min(o25, binCal(raw.o35, cal.ou));
  const btts = binCal(raw.btts, cal.btts);
  const parts: [(i: number, j: number) => number, number[]][] = [
    [(i, j) => (i > j ? 0 : i === j ? 1 : 2), [home, draw, away]],
    [(i, j) => Math.min(3, Math.max(0, i + j - 1)), [1 - o15, o15 - o25, o25 - o35, o35]],
    [(i, j) => (i > 0 && j > 0 ? 0 : 1), [btts, 1 - btts]],
  ];
  for (let it = 0; it < 12; it++)
    for (const [cls, target] of parts) {
      const mass = target.map(() => 0);
      for (let i = 0; i <= MAX; i++) for (let j = 0; j <= MAX; j++) mass[cls(i, j)] += m[i][j];
      const f = mass.map((x, c) => (x > 1e-12 ? Math.max(0, target[c]) / x : 1));
      for (let i = 0; i <= MAX; i++) for (let j = 0; j <= MAX; j++) m[i][j] *= f[cls(i, j)];
    }
  let total = 0;
  for (let i = 0; i <= MAX; i++) for (let j = 0; j <= MAX; j++) total += m[i][j];
  for (let i = 0; i <= MAX; i++) for (let j = 0; j <= MAX; j++) m[i][j] /= total;
  return m;
}

/** ρ por máxima verosimilhança (grelha −0,20…0,05), com os λ já ajustados; pouca amostra puxa para o valor típico. */
function fitRho(games: { hg: number; ag: number; lh: number; la: number; w: number }[]) {
  if (games.length < 60) return DEFAULT_RHO;
  // Só os resultados baixos dependem de ρ (τ não muda o total da matriz).
  const low = games.filter((g) => g.hg <= 1 && g.ag <= 1);
  let best = DEFAULT_RHO;
  let bestLL = -Infinity;
  for (let k = -20; k <= 5; k++) {
    const r = k / 100;
    let ll = 0;
    for (const g of low) ll += g.w * Math.log(Math.max(1e-9, tau(g.hg, g.ag, g.lh, g.la, r)));
    if (ll > bestLL) {
      bestLL = ll;
      best = r;
    }
  }
  const k = Math.min(1, games.length / 400);
  return k * best + (1 - k) * DEFAULT_RHO;
}

// ───────── Teste às cegas ─────────

interface Sample {
  hg: number;
  ag: number;
  mu: number;
  gamma: number;
  /** log(att·def) de cada lado. */
  xh: number;
  xa: number;
  /** Confrontos diretos anteriores a esse jogo (na liga), já resumidos como em `h2hAdjust`. */
  h2h: H2HSummary | null;
}

const WEEK = 7 * 86400;
const MAX_FOLDS = 26;

interface WalkResult {
  samples: Sample[];
  /** ρ estimado só com os jogos anteriores à 1.ª semana testada (o teste não espreita o futuro). */
  rho: number;
}

/** Previsões semana a semana: em cada semana o modelo só conhece os jogos anteriores. */
function walkForward(all: Game[], T: Teams, w: Weights): WalkResult {
  const season0 = all.filter((g) => g.season === 0);
  // Época atual ainda curta: testa também na anterior.
  const tests = season0.length >= 120 ? season0 : all.filter((g) => g.season <= 1);
  if (tests.length < 30) return { samples: [], rho: DEFAULT_RHO };
  const folds: number[] = [];
  for (let t = tests[0].ts + 2 * WEEK; t <= tests[tests.length - 1].ts; t += WEEK) folds.push(t);
  const out: Sample[] = [];
  let warm: Fit | null = null;
  let rho: number | null = null;
  for (const t of folds.slice(-MAX_FOLDS)) {
    const ft = fit(all, t, T, w, warm);
    if (!ft) continue;
    warm = ft;
    if (rho == null) rho = rhoFrom(all, ft, t, w);
    for (const g of tests) {
      if (g.ts < t || g.ts >= t + WEEK) continue;
      const h = side(ft, g.h);
      const a = side(ft, g.a);
      // Equipas quase sem jogos antes: sem previsão (como na app).
      if (!h || !a || ft.n[g.h] < 3 || ft.n[g.a] < 3) continue;
      out.push({ hg: g.hg, ag: g.ag, mu: ft.mu, gamma: ft.gamma, xh: Math.log(h.att * a.def), xa: Math.log(a.att * h.def), h2h: leagueH2H(all, g, t) });
    }
  }
  return { samples: out, rho: rho ?? DEFAULT_RHO };
}

/** ρ com os jogos anteriores a `t` e as forças desse momento. */
function rhoFrom(all: Game[], ft: Fit, t: number, w: Weights) {
  const games: { hg: number; ag: number; lh: number; la: number; w: number }[] = [];
  for (const g of all) {
    if (g.ts >= t) break;
    const h = side(ft, g.h);
    const a = side(ft, g.a);
    if (!h || !a) continue;
    const [lh, la] = lambdas(ft.mu, ft.gamma, h, a, 1);
    games.push({ hg: g.hg, ag: g.ag, lh, la, w: recency(g.ts, t, w.half) * SEASON_WEIGHT[g.season] });
  }
  return fitRho(games);
}

/** Até 10 confrontos diretos entre as duas equipas antes de `t` (em qualquer campo), do ponto de vista da casa. */
function leagueH2H(all: Game[], g: Game, t: number): H2HSummary | null {
  const meet: { ts: number; gh: number; ga: number }[] = [];
  for (let i = all.length - 1; i >= 0 && meet.length < 10; i--) {
    const x = all[i];
    if (x.ts >= t) continue;
    if (x.h === g.h && x.a === g.a) meet.push({ ts: x.ts, gh: x.hg, ga: x.ag });
    else if (x.h === g.a && x.a === g.h) meet.push({ ts: x.ts, gh: x.ag, ga: x.hg });
  }
  return summariseH2H(meet, t);
}

/** Probabilidades dos mercados principais de uma matriz. */
function mainMarkets(m: number[][]) {
  let home = 0;
  let draw = 0;
  let o15 = 0;
  let o25 = 0;
  let o35 = 0;
  let btts = 0;
  for (let i = 0; i <= MAX; i++)
    for (let j = 0; j <= MAX; j++) {
      const p = m[i][j];
      if (i > j) home += p;
      else if (i === j) draw += p;
      if (i + j > 1.5) o15 += p;
      if (i + j > 2.5) o25 += p;
      if (i + j > 3.5) o35 += p;
      if (i > 0 && j > 0) btts += p;
    }
  return { home, draw, away: Math.max(0, 1 - home - draw), o15, o25, o35, btts };
}
type Main = ReturnType<typeof mainMarkets>;
type Row = { x: Sample; p: Main };

const ll = (p: number) => -Math.log(Math.max(1e-6, p));
const resultOf = (x: Sample) => (x.hg > x.ag ? 'home' : x.hg === x.ag ? 'draw' : 'away');
const runAt = (samples: Sample[], s: number, rho: number, h2h = false): Row[] =>
  samples.map((x) => {
    let lh = x.mu * x.gamma * Math.exp(s * x.xh);
    let la = x.mu * Math.exp(s * x.xa);
    if (h2h && x.h2h) [lh, la] = applyH2H(lh, la, x.h2h);
    return { x, p: mainMarkets(scoreMatrix(lh, la, rho)) };
  });
/** Log-loss em 1X2 + Mais/Menos 2.5 + Ambas marcam: o critério para escolher dispersão e pesos. */
const lossOf = (rows: Row[]) =>
  rows.reduce((s, { x, p }) => s + ll(p[resultOf(x)]) + ll(x.hg + x.ag > 2.5 ? p.o25 : 1 - p.o25) + ll(x.hg > 0 && x.ag > 0 ? p.btts : 1 - p.btts), 0);

const SPREADS = [0.7, 0.75, 0.8, 0.85, 0.9, 0.95, 1, 1.05, 1.1, 1.15, 1.2];
/** Grelha mais larga só para comparar pesos (corre várias vezes por liga). */
const COARSE = [0.7, 0.8, 0.9, 1, 1.1, 1.2];

/** Dispersão com menor log-loss (encolhida para 1 com pouco teste) e essa log-loss. */
function chooseSpread(samples: Sample[], rho: number, grid = SPREADS) {
  let best = 1;
  let bestLoss = Infinity;
  for (const s of grid) {
    const loss = lossOf(runAt(samples, s, rho));
    if (loss < bestLoss) {
      bestLoss = loss;
      best = s;
    }
  }
  return { spread: Math.round((1 + (best - 1) * Math.min(1, samples.length / 250)) * 1000) / 1000, loss: bestLoss };
}

/**
 * Pesos dos jogos antigos escolhidos pelo teste às cegas desta liga: meia-vida (70/120/200 dias) e peso mínimo
 * das épocas anteriores (0,08/0,2/0,45), um de cada vez. Só troca o padrão se ganhar com margem (o resto é ruído).
 */
function tune(raw: Game[], T: Teams): { w: Weights; mix: number; all: Game[]; walk: WalkResult } {
  const run = (w: Weights, mix: number) => {
    const all = withSot(raw, mix);
    const walk = walkForward(all, T, w);
    const s = walk.samples;
    return { w, mix, all, walk, n: s.length, loss: s.length >= 150 ? chooseSpread(s, walk.rho, COARSE).loss : Infinity };
  };
  const base = run(DEFAULT_WEIGHTS, 0);
  if (!isFinite(base.loss)) return base;
  let best = base;
  const consider = (w: Weights, mix: number) => {
    const r = run(w, mix);
    if (r.n === base.n && r.loss < best.loss) best = r;
  };
  for (const half of [70, 200]) consider({ ...DEFAULT_WEIGHTS, half }, 0);
  for (const floor of [0.08, 0.45]) consider({ half: best.w.half, floor }, 0);
  // Remates enquadrados nas forças: só se a liga tiver estatística na maior parte dos jogos desta época.
  if (sotCoverage(raw) >= 0.6) for (const mix of [0.3, 0.5]) consider(best.w, mix);
  if (base.loss - best.loss < 1) best = base;
  return best;
}

/** Parte dos jogos da época atual com remates enquadrados. */
function sotCoverage(all: Game[]) {
  let n = 0;
  let s = 0;
  for (const g of all)
    if (g.season === 0) {
      n++;
      if (g.sot) s++;
    }
  return n ? s / n : 0;
}

/**
 * Jogos com o alvo do ajuste misturado com os remates enquadrados: (1 − mix)·golos + mix·remates·conversão da liga.
 * Jogos sem estatística ficam só com os golos.
 */
function withSot(all: Game[], mix: number): Game[] {
  if (!mix) return all;
  let goals = 0;
  let shots = 0;
  for (const g of all)
    if (g.sot) {
      goals += g.hg + g.ag;
      shots += g.sot[0] + g.sot[1];
    }
  if (shots < 200) return all;
  const conv = goals / shots;
  return all.map((g) => (g.sot ? { ...g, th: (1 - mix) * g.hg + mix * g.sot[0] * conv, ta: (1 - mix) * g.ag + mix * g.sot[1] * conv } : g));
}

// ───────── Calibração por mercado ─────────

const logit = (p: number) => {
  const q = Math.min(0.995, Math.max(0.005, p));
  return Math.log(q / (1 - q));
};
const sigmoid = (x: number) => 1 / (1 + Math.exp(-x));
const IDENTITY: Calibration = { t: 1, d: 0, ou: [1, 0], btts: [1, 0] };
const binCal = (q: number, [a, b]: [number, number]) => (a === 1 && b === 0 ? q : sigmoid(a * logit(q) + b));
function cal1x2(home: number, draw: number, away: number, c: Calibration): [number, number, number] {
  if (c.t === 1 && c.d === 0) return [home, draw, away];
  const h = Math.max(1e-9, home) ** c.t;
  const x = Math.max(1e-9, draw) ** c.t * Math.exp(c.d);
  const a = Math.max(1e-9, away) ** c.t;
  const s = h + x + a;
  return [h / s, x / s, a / s];
}
function calibrate(p: Main, c: Calibration): Main {
  const [home, draw, away] = cal1x2(p.home, p.draw, p.away, c);
  return { home, draw, away, o15: binCal(p.o15, c.ou), o25: binCal(p.o25, c.ou), o35: binCal(p.o35, c.ou), btts: binCal(p.btts, c.btts) };
}

const SCALES = Array.from({ length: 15 }, (_, i) => 0.7 + i * 0.05);
const SHIFTS = Array.from({ length: 13 }, (_, i) => -0.3 + i * 0.05);
/** Teste com menos jogos que isto: sem calibração (ficava a afinar ruído). */
const CAL_MIN = 100;

/** Melhor (escala, desvio) numa grelha, pela log-loss. */
function grid2(loss: (a: number, b: number) => number): [number, number] {
  let best: [number, number] = [1, 0];
  let bestLoss = loss(1, 0);
  for (const a of SCALES)
    for (const b of SHIFTS) {
      const l = loss(a, b);
      if (l < bestLoss) {
        bestLoss = l;
        best = [a, b];
      }
    }
  return best;
}

/** Calibração aprendida nas previsões do teste, encolhida para "sem correção" quando há pouco teste. */
function fitCal(rows: Row[]): Calibration {
  const n = rows.length;
  if (n < CAL_MIN) return IDENTITY;
  const lp = rows.map(({ x, p }) => ({ r: resultOf(x), lh: Math.log(Math.max(1e-9, p.home)), ld: Math.log(Math.max(1e-9, p.draw)), la: Math.log(Math.max(1e-9, p.away)) }));
  const [t, d] = grid2((t, d) => {
    let s = 0;
    for (const x of lp) {
      const h = Math.exp(t * x.lh);
      const dr = Math.exp(t * x.ld + d);
      const a = Math.exp(t * x.la);
      s += ll((x.r === 'home' ? h : x.r === 'draw' ? dr : a) / (h + dr + a));
    }
    return s;
  });
  const ouRows = rows.flatMap(({ x, p }) => [
    [logit(p.o15), x.hg + x.ag > 1.5],
    [logit(p.o25), x.hg + x.ag > 2.5],
    [logit(p.o35), x.hg + x.ag > 3.5],
  ] as [number, boolean][]);
  const bRows = rows.map(({ x, p }) => [logit(p.btts), x.hg > 0 && x.ag > 0] as [number, boolean]);
  const binLoss = (xs: [number, boolean][]) => (a: number, b: number) => xs.reduce((s, [z, ok]) => s + ll(ok ? sigmoid(a * z + b) : 1 - sigmoid(a * z + b)), 0);
  const ou = grid2(binLoss(ouRows));
  const bt = grid2(binLoss(bRows));
  const k = n / (n + 300);
  const shrink = (v: number, id: number) => Math.round((id + (v - id) * k) * 1000) / 1000;
  return { t: shrink(t, 1), d: shrink(d, 0), ou: [shrink(ou[0], 1), shrink(ou[1], 0)], btts: [shrink(bt[0], 1), shrink(bt[1], 0)] };
}

const PROOF_MINS = [0.5, 0.6, 0.7, 0.8, 0.9];
const bandsOf = (mins: number[]) => mins.map((min) => ({ min, n: 0, hits: 0, q: 0 }));
function put(bands: Band[], q: number, ok: boolean) {
  const b = bands.findLast((x) => q >= x.min);
  if (!b) return;
  b.n++;
  b.q += q;
  if (ok) b.hits++;
}

function evaluate(samples: Sample[], rho: number, mix: number): { spread: number; cal: Calibration | null; backtest: Backtest | null } {
  if (samples.length < 40) return { spread: 1, cal: null, backtest: null };
  const { spread } = chooseSpread(samples, rho);
  // Confronto direto: só entra se melhorar a log-loss com margem (com poucos jogos e antigos, quase sempre é ruído).
  const h2h = samples.filter((x) => x.h2h).length >= 60 && lossOf(runAt(samples, spread, rho)) - lossOf(runAt(samples, spread, rho, true)) >= 1;
  const raw = runAt(samples, spread, rho, h2h);
  const cal = fitCal(raw);
  // Os números do teste usam dispersão e calibração escolhidas sem ver esse jogo (aprendidas na outra metade, jogos
  // alternados): a taxa de acerto mostrada não é inflacionada por terem sido afinadas nos mesmos jogos.
  const half = (k: number) => samples.filter((_, i) => i % 2 === k);
  // cross[0] serve os jogos pares (aprendido nos ímpares) e cross[1] os ímpares.
  const cross = [1, 0].map((k) => {
    const s = chooseSpread(half(k), rho).spread;
    return { s, cal: fitCal(runAt(half(k), s, rho, h2h)) };
  });
  const rows = samples.map((x, i) => {
    const { s, cal: c } = cross[i % 2];
    return { x, p: calibrate(runAt([x], s, rho, h2h)[0].p, c) };
  });

  const n = rows.length;
  const freq = { home: 0, draw: 0, away: 0 };
  for (const { x } of rows) freq[resultOf(x)]++;
  let hit1 = 0;
  let hitOU = 0;
  let hitB = 0;
  let brier = 0;
  let llm = 0;
  let llb = 0;
  const bands = bandsOf([0.6, 0.7, 0.8]);
  const proof: Record<ProofFamily, Band[]> = { '1x2': bandsOf(PROOF_MINS), dc: bandsOf(PROOF_MINS), ou: bandsOf(PROOF_MINS), btts: bandsOf(PROOF_MINS) };
  for (const { x, p } of rows) {
    const res = resultOf(x);
    const top = (['home', 'draw', 'away'] as const).reduce((a, b) => (p[b] > p[a] ? b : a));
    if (top === res) hit1++;
    const goals = x.hg + x.ag;
    const btts = x.hg > 0 && x.ag > 0;
    if (p.o25 > 0.5 === goals > 2.5) hitOU++;
    if (p.btts > 0.5 === btts) hitB++;
    for (const k of ['home', 'draw', 'away'] as const) brier += (p[k] - (k === res ? 1 : 0)) ** 2;
    llm += ll(p[res]);
    llb += ll(freq[res] / n);
    // Mercados principais com o que aconteceu: entram nas faixas de probabilidade.
    for (const [q, ok] of [
      [p.home, res === 'home'],
      [p.away, res === 'away'],
      [p.home + p.draw, res !== 'away'],
      [p.draw + p.away, res !== 'home'],
      [p.o25, goals > 2.5],
      [1 - p.o25, goals <= 2.5],
      [p.btts, btts],
      [1 - p.btts, !btts],
    ] as [number, boolean][])
      put(bands, q, ok);
    put(proof['1x2'], p.home, res === 'home');
    put(proof['1x2'], p.draw, res === 'draw');
    put(proof['1x2'], p.away, res === 'away');
    put(proof.dc, p.home + p.draw, res !== 'away');
    put(proof.dc, p.draw + p.away, res !== 'home');
    put(proof.dc, p.home + p.away, res !== 'draw');
    for (const [q, line] of [
      [p.o15, 1.5],
      [p.o25, 2.5],
      [p.o35, 3.5],
    ]) {
      put(proof.ou, q, goals > line);
      put(proof.ou, 1 - q, goals < line);
    }
    put(proof.btts, p.btts, btts);
    put(proof.btts, 1 - p.btts, !btts);
  }
  const all = Object.values(proof).flat();
  const total = all.reduce((s, b) => s + b.n, 0);
  const calError = total ? all.reduce((s, b) => s + Math.abs(b.q - b.hits), 0) / total : 0;
  return {
    spread,
    cal: n >= CAL_MIN ? cal : null,
    backtest: { games: n, acc1x2: hit1 / n, accOU: hitOU / n, accBtts: hitB / n, brier: brier / n, skill: 1 - llm / llb, bands, proof, calError, h2h, sotMix: mix },
  };
}

/** Tipo de mercado com taxa de acerto comprovada (null nos que o teste não cobre: cantos, cartões, golos por equipa…). */
export function proofFamily(key: string): ProofFamily | null {
  if (key === 'home' || key === 'draw' || key === 'away') return '1x2';
  if (key === '1X' || key === 'X2' || key === '12') return 'dc';
  if (/^(over|under)_[123]_5$/.test(key)) return 'ou';
  if (key === 'btts_yes' || key === 'btts_no') return 'btts';
  return null;
}
export const FAMILY_LABEL: Record<ProofFamily, string> = { '1x2': 'resultado (1X2)', dc: 'dupla hipótese', ou: 'mais/menos golos', btts: 'ambas marcam' };
/** Previsões mínimas numa faixa para mostrar a taxa de acerto. */
export const PROOF_MIN_N = 30;

export interface Proof {
  family: ProofFamily;
  min: number;
  max: number;
  n: number;
  hits: number;
  /** Taxa de acerto real e probabilidade média prevista na faixa. */
  rate: number;
  mean: number;
}

/** Taxa de acerto comprovada no teste às cegas para este tipo de mercado e faixa de probabilidade. */
export function proven(bt: Backtest | null | undefined, key: string, q: number): Proof | null {
  const family = proofFamily(key);
  const bands = family ? bt?.proof?.[family] : null;
  if (!family || !bands) return null;
  const i = bands.findLastIndex((b) => q >= b.min);
  const b = bands[i];
  if (!b || b.n < PROOF_MIN_N) return null;
  return { family, min: b.min, max: bands[i + 1]?.min ?? 1, n: b.n, hits: b.hits, rate: b.hits / b.n, mean: b.q / b.n };
}

/**
 * Probabilidade para ordenar tips: corrigida pelo desvio que a faixa mostrou no teste (previa 74%, bateu 70% → −4 pp),
 * com mais peso quanto mais previsões a sustentam.
 */
export function provenQ(bt: Backtest | null | undefined, key: string, q: number) {
  const p = proven(bt, key, q);
  if (!p) return q;
  const w = p.n / (p.n + 60);
  return Math.min(0.99, Math.max(0.01, q + w * (p.rate - p.mean)));
}

// ───────── Modelo da liga ─────────

/** Remates enquadrados de um jogo (do resumo por jogo do servidor, `MatchStat.s`). */
export type ShotStat = { id: number; s: [number, number] | null };

const cache = new WeakMap<Fixture[], { previous: Fixture[]; older: Fixture[]; stats: number; model: LeagueModel }>();

/**
 * Modelo de uma liga (guardado por lista de jogos: com os mesmos dados não refaz as contas). `stats` (opcional) dá os
 * remates enquadrados por jogo: o teste às cegas decide se entram nas forças.
 */
export function buildModel(fixtures: Fixture[], previous: Fixture[] = [], older: Fixture[] = [], stats?: ShotStat[] | null): LeagueModel {
  const hit = cache.get(fixtures);
  const sn = stats?.length ?? 0;
  if (hit && hit.previous === previous && hit.older === older && hit.stats === sn) return hit.model;
  const model = compute(fixtures, previous, older, stats ?? []);
  cache.set(fixtures, { previous, older, stats: sn, model });
  return model;
}

function compute(fixtures: Fixture[], previous: Fixture[], older: Fixture[], stats: ShotStat[]): LeagueModel {
  const done = fixtures.filter(isFinished).sort((a, b) => a.fixture.timestamp - b.fixture.timestamp);
  const teams = new Map<number, TeamForm>();
  // Todas as equipas da época atual (também as que ainda não jogaram, ex.: promovidas).
  for (const f of fixtures) for (const t of [f.teams.home, f.teams.away]) if (!teams.has(t.id)) teams.set(t.id, blank(t.id, t.name, t.logo));
  for (const f of done) {
    const h = f.goals.home ?? 0;
    const a = f.goals.away ?? 0;
    const ht = (f.score.halftime.home ?? 0) + (f.score.halftime.away ?? 0);
    const sides: [Fixture['teams']['home'], number, number, 'home' | 'away'][] = [
      [f.teams.home, h, a, 'home'],
      [f.teams.away, a, h, 'away'],
    ];
    for (const [t, gf, ga, s] of sides) {
      const row = teams.get(t.id) ?? blank(t.id, t.name, t.logo);
      row.played++;
      row[s].played++;
      row[s].for += gf;
      row[s].against += ga;
      if (h + a > 2.5) row.over25++;
      if (h > 0 && a > 0) row.btts++;
      if (ht > 0) row.goal1H++;
      if (ga === 0) row.cleanSheets++;
      if (gf === 0) row.failedToScore++;
      row.form.push(gf > ga ? 'W' : gf < ga ? 'L' : 'D');
      teams.set(t.id, row);
    }
  }
  for (const t of teams.values()) t.form = t.form.slice(-5);

  const prev = previous.filter(isFinished);
  const old = older.filter(isFinished);
  const current = new Set(teams.keys());
  // Equipas por índice (o ajuste corre em arrays).
  const ids = [...new Set([...current, ...[...done, ...prev, ...old].flatMap((f) => [f.teams.home.id, f.teams.away.id])])];
  const index = new Map(ids.map((id, i) => [id, i]));
  const shots = new Map(stats.filter((s) => s.s && s.s[0] + s.s[1] > 0).map((s) => [s.id, s.s!]));
  const toGame = (f: Fixture, season: number): Game => {
    const hg = f.goals.home ?? 0;
    const ag = f.goals.away ?? 0;
    return { ts: f.fixture.timestamp, h: index.get(f.teams.home.id)!, a: index.get(f.teams.away.id)!, hg, ag, th: hg, ta: ag, sot: season === 0 ? shots.get(f.fixture.id) : undefined, season };
  };
  const raw = [...done.map((f) => toGame(f, 0)), ...prev.map((f) => toGame(f, 1)), ...old.map((f) => toGame(f, 2))].sort((a, b) => a.ts - b.ts);
  // Promovidas: na época atual mas sem nenhum jogo nas anteriores desta liga (só se houver épocas anteriores).
  const before = new Set([...prev, ...old].flatMap((f) => [f.teams.home.id, f.teams.away.id]));
  const promoted = new Uint8Array(ids.length);
  if (before.size) for (const t of current) if (!before.has(t)) promoted[index.get(t)!] = 1;
  const T: Teams = { size: ids.length, inSeason: current.size, promoted };

  const now = Date.now() / 1000 + 1;
  const rhoOf = (ft: Fit, w: Weights) =>
    fitRho(
      all.map((g) => {
        const [lh, la] = lambdas(ft.mu, ft.gamma, side(ft, g.h)!, side(ft, g.a)!, 1);
        return { hg: g.hg, ag: g.ag, lh, la, w: recency(g.ts, now, w.half) * SEASON_WEIGHT[g.season] };
      }),
    );
  let weights = DEFAULT_WEIGHTS;
  let all = raw;
  let ft = fit(all, now, T, weights);
  let rho = DEFAULT_RHO;
  let spread = 1;
  let cal: Calibration | null = null;
  let backtest: Backtest | null = null;
  if (ft) {
    const tuned = tune(raw, T);
    if (tuned.w !== DEFAULT_WEIGHTS || tuned.mix) {
      weights = tuned.w;
      all = tuned.all;
      ft = fit(all, now, T, weights) ?? ft;
    }
    rho = rhoOf(ft, weights);
    // O teste usa o ρ de antes da 1.ª semana testada; as previsões de hoje usam o ρ com todos os jogos.
    ({ spread, cal, backtest } = evaluate(tuned.walk.samples, tuned.walk.rho, tuned.mix));
  }
  const ratings = new Map<number, Rating>();
  if (ft) for (let i = 0; i < ids.length; i++) if (ft.seen[i]) ratings.set(ids[i], { att: ft.att[i], def: ft.def[i], n: ft.n[i] });
  // Equipa da época sem jogos em lado nenhum (ex.: promovida sem histórico): fica com o nível de promovida.
  if (ft) for (const t of current) if (!ratings.has(t)) ratings.set(t, { ...PROMOTED, n: 0 });
  for (const [id, t] of teams) if (!t.played && !ratings.get(id)?.n) teams.delete(id);

  // Médias mostradas: golos por jogo em casa e fora desta época (ou do ajuste, se ainda não houver jogos).
  const avgHome = done.length ? done.reduce((s, f) => s + (f.goals.home ?? 0), 0) / done.length : ft ? ft.mu * ft.gamma : 1.45;
  const avgAway = done.length ? done.reduce((s, f) => s + (f.goals.away ?? 0), 0) / done.length : ft ? ft.mu : 1.15;
  return {
    avgHome,
    avgAway,
    teams,
    matches: done.length,
    previous: prev.length,
    older: old.length,
    ratings,
    mu: ft?.mu ?? 1.15,
    gamma: ft?.gamma ?? 1.25,
    rho,
    spread,
    cal,
    weights,
    backtest,
  };
}

/** Golos esperados de um jogo. `sample` = jogos desta época da equipa com menos; `n` = jogos que sustentam as forças. */
export function expectedGoals(m: LeagueModel, homeId: number, awayId: number) {
  const h = m.ratings.get(homeId);
  const a = m.ratings.get(awayId);
  if (!h || !a) return null;
  const [home, away] = lambdas(m.mu, m.gamma, h, a, m.spread);
  return { home, away, sample: Math.min(m.teams.get(homeId)?.played ?? 0, m.teams.get(awayId)?.played ?? 0), n: Math.min(h.n, a.n) };
}

/** Previsão completa de um jogo com o modelo da liga (golos esperados + matriz com o ρ da liga). */
export function forecast(m: LeagueModel, homeId: number, awayId: number): Prediction | null {
  const xg = expectedGoals(m, homeId, awayId);
  return xg ? predict(xg.home, xg.away, xg.sample, m.rho, m.cal) : null;
}

/** Confrontos diretos resumidos: nº de jogos e golos médios (pesados por recência) de cada lado, do ponto de vista da casa. */
export interface H2HSummary {
  n: number;
  gh: number;
  ga: number;
}

/** Resumo de confrontos (3+ jogos; os recentes pesam mais). */
function summariseH2H(meet: { ts: number; gh: number; ga: number }[], now: number): H2HSummary | null {
  if (meet.length < 3) return null;
  let w = 0;
  let gh = 0;
  let ga = 0;
  for (const m of meet) {
    const k = recency(m.ts, now);
    gh += k * m.gh;
    ga += k * m.ga;
    w += k;
  }
  return w > 0 ? { n: meet.length, gh: gh / w, ga: ga / w } : null;
}

/** Peso do H2H cresce com o nº de jogos mas fica sempre minoritário (máx. 15%) e no máximo ±10% nos golos esperados. */
function applyH2H(lh: number, la: number, s: H2HSummary): [number, number] {
  const share = Math.min(0.15, s.n * 0.02);
  const clamp = (x: number, base: number) => Math.min(base * 1.1, Math.max(base * 0.9, x));
  return [clamp((1 - share) * lh + share * s.gh, lh), clamp((1 - share) * la + share * s.ga, la)];
}

/**
 * Ajuste leve pelos confrontos diretos. Só mexe nos golos esperados com `enabled` (o teste às cegas da liga mostrou que
 * melhora: `backtest.h2h`); sem isso devolve o resumo para mostrar, mas os xG ficam como estão.
 */
export function h2hAdjust(xg: { home: number; away: number }, games: Fixture[], homeId: number, enabled = false) {
  const now = Date.now() / 1000;
  const meet = games.filter(isFinished).map((f) => {
    const homeIsHome = f.teams.home.id === homeId;
    return { ts: f.fixture.timestamp, gh: (homeIsHome ? f.goals.home : f.goals.away) ?? 0, ga: (homeIsHome ? f.goals.away : f.goals.home) ?? 0 };
  });
  const s = summariseH2H(meet, now);
  if (!s) return { ...xg, h2h: null };
  const [home, away] = enabled ? applyH2H(xg.home, xg.away, s) : [xg.home, xg.away];
  return { home, away, h2h: { games: s.n, avgHome: s.gh, avgAway: s.ga, used: enabled } };
}

export interface Prediction {
  xg: { home: number; away: number };
  sample: number;
  rho: number;
  p: Record<string, number>;
  scores: { score: string; p: number }[];
}

/** 2.5 → "2_5" (chaves de mercado). */
export const lineKey = (line: number) => String(line).replace('.', '_');

/**
 * Probabilidades de todos os mercados de golos, com a correção de Dixon-Coles (`rho`) nos resultados baixos e,
 * com `cal`, a calibração da liga no 1X2, Mais/Menos de golos e Ambas marcam.
 */
export function predict(lh: number, la: number, sample = 0, rho = DEFAULT_RHO, cal?: Calibration | null): Prediction {
  // Todos os mercados saem da mesma matriz calibrada: 1X2, golos por equipa, handicaps e resultados exatos coerentes.
  const m = calibratedMatrix(lh, la, rho, cal);
  const sum = (pred: (i: number, j: number) => boolean) => {
    let s = 0;
    for (let i = 0; i <= MAX; i++) for (let j = 0; j <= MAX; j++) if (pred(i, j)) s += m[i][j];
    return s;
  };
  const p: Record<string, number> = {
    home: sum((i, j) => i > j),
    draw: sum((i, j) => i === j),
    away: sum((i, j) => i < j),
    btts_yes: sum((i, j) => i > 0 && j > 0),
  };
  p['1X'] = p.home + p.draw;
  p['X2'] = p.draw + p.away;
  p['12'] = p.home + p.away;
  p.btts_no = 1 - p.btts_yes;
  for (const line of [0.5, 1.5, 2.5, 3.5, 4.5]) {
    const k = lineKey(line);
    p[`over_${k}`] = sum((i, j) => i + j > line);
    p[`under_${k}`] = 1 - p[`over_${k}`];
  }
  for (const line of [0.5, 1.5, 2.5]) {
    const k = lineKey(line);
    p[`home_over_${k}`] = sum((i) => i > line);
    p[`home_under_${k}`] = 1 - p[`home_over_${k}`];
    p[`away_over_${k}`] = sum((_, j) => j > line);
    p[`away_under_${k}`] = 1 - p[`away_over_${k}`];
  }
  const scores: Prediction['scores'] = [];
  for (let i = 0; i <= 5; i++) for (let j = 0; j <= 5; j++) scores.push({ score: `${i}-${j}`, p: m[i][j] });
  scores.sort((a, b) => b.p - a.p);
  return { xg: { home: lh, away: la }, sample, rho, p, scores: scores.slice(0, 6) };
}

export const MARKET_LABEL: Record<string, string> = {
  home: 'Vitória casa',
  draw: 'Empate',
  away: 'Vitória fora',
  '1X': 'Dupla hipótese 1X',
  X2: 'Dupla hipótese X2',
  '12': 'Dupla hipótese 12',
  btts_yes: 'Ambas marcam — Sim',
  btts_no: 'Ambas marcam — Não',
  over_1_5: 'Mais de 1.5 golos',
  over_2_5: 'Mais de 2.5 golos',
  over_3_5: 'Mais de 3.5 golos',
  under_2_5: 'Menos de 2.5 golos',
  under_3_5: 'Menos de 3.5 golos',
};
export const prob = (p: Prediction, key: string) => p.p[key] ?? 0;
export const fairOdd = (q: number) => (q > 0 ? 1 / q : Infinity);

/**
 * Pontuação de qualquer aposta sugerida: probabilidade (confiança) × valor.
 * score = q × (1 + peso × margem'), margem = q × odd − 1. Sem odd da casa, a margem é 0 e conta só a probabilidade.
 * A margem positiva é encolhida (margem' = m ÷ (1 + m/0,12)): um valor enorme quase sempre é erro do modelo ou odd
 * desatualizada, não uma oportunidade, por isso 30% de margem não vale 3× mais do que 10%.
 * Ex. (peso 2): 75% a pagar 2% abaixo do justo dá 0,72; 60% a pagar 12% acima dá 0,67 e 75% justo dá 0,75.
 */
export const EDGE_WEIGHT = 2;
export const shrinkEdge = (e: number) => e / (1 + Math.max(0, e) / 0.12);
export function betScore(q: number, odd?: number | null, weight = EDGE_WEIGHT) {
  const edge = odd ? shrinkEdge(q * odd - 1) : 0;
  return q * (1 + weight * edge);
}

/** Sem odd, a escolha vai para a probabilidade mais alta: acima disto quase não paga (e é "favorito", não valor). */
const NO_ODD_MAX = 0.8;

/**
 * Melhor mercado de golos/resultado (fora de `skip`) por probabilidade × valor; só entre 50% e 90% (abaixo é lotaria,
 * acima não paga; sem odd da casa, só até 80%). Com `bt`, a probabilidade para ordenar é corrigida pela taxa de acerto
 * comprovada da faixa.
 */
export function bestPick(p: Prediction, skip: string[] = [], odds?: Record<string, number>, bt?: Backtest | null) {
  const rank = (x: { key: string; q: number }) => betScore(provenQ(bt, x.key, x.q), odds?.[x.key]);
  return Object.keys(MARKET_LABEL)
    .filter((k) => !skip.includes(k))
    .map((k) => ({ key: k, q: prob(p, k) }))
    .filter((x) => x.q >= 0.5 && x.q <= (odds?.[x.key] ? 0.9 : NO_ODD_MAX))
    .sort((a, b) => rank(b) - rank(a))[0];
}
