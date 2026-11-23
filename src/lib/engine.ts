// Motor de avaliação: junta o modelo (Dixon-Coles) com o preço do mercado sem margem, e daí tira
// probabilidade final, valor (edge), stake (¼ de Kelly) e confiança.
// - Margem retirada pelo método "power" (as odds altas levam mais margem: corrige o viés favorito/azarão).
// - Mistura em logit: o mercado é o melhor preditor isolado, o modelo acrescenta informação onde o mercado é fraco
//   (mercados secundários, cantos, cartões). O peso do modelo sobe com o desempenho no teste às cegas e com a amostra.
// - Kelly (1956) fracionado a ¼ e limitado a 5% da banca.
import type { Backtest } from './poisson';

// ───────── Margem do mercado ─────────

/** Probabilidades sem margem de um grupo completo de odds (método power: Σ (1/odd)^k = 1). */
function power(odds: number[]): number[] | null {
  const inv = odds.map((o) => 1 / o);
  const over = inv.reduce((s, x) => s + x, 0);
  // Grupo incoerente (sem margem ou com margem absurda): não se usa.
  if (over < 1 || over > 1.25) return null;
  let lo = 1;
  let hi = 4;
  for (let i = 0; i < 40; i++) {
    const k = (lo + hi) / 2;
    if (inv.reduce((s, x) => s + x ** k, 0) > 1) lo = k;
    else hi = k;
  }
  const k = (lo + hi) / 2;
  return inv.map((x) => x ** k);
}

/** Probabilidade justa do mercado por chave (só para mercados com todas as saídas cotadas). */
export function devig(book: Record<string, number> | undefined): Record<string, number> {
  const out: Record<string, number> = {};
  if (!book) return out;
  const group = (keys: string[]) => {
    if (keys.some((k) => !(book[k] > 1))) return;
    const p = power(keys.map((k) => book[k]));
    if (p) keys.forEach((k, i) => (out[k] = p[i]));
  };
  group(['home', 'draw', 'away']);
  if (out.home != null) {
    out['1X'] = out.home + out.draw;
    out.X2 = out.draw + out.away;
    out['12'] = out.home + out.away;
  } else for (const k of ['1X', 'X2', '12']) if (book[k] > 1) out[k] = Math.min(0.97, 1 / book[k] / 1.03);
  group(['btts_yes', 'btts_no']);
  for (const h of ['h1_', 'h2_']) {
    group([`${h}home`, `${h}draw`, `${h}away`]);
    group([`${h}btts_yes`, `${h}btts_no`]);
  }
  group(['dnb_home', 'dnb_away']);
  for (const k of Object.keys(book)) {
    // Linhas Mais/Menos: o par over/under com o mesmo prefixo e linha.
    const ou = /^(.*)over_(\d+_5)$/.exec(k);
    if (ou) group([k, `${ou[1]}under_${ou[2]}`]);
    // Handicap asiático: casa e fora na mesma linha (escrita do ponto de vista da casa).
    const ah = /^(h[12])?ah_home_([mp]\d+_5)$/.exec(k);
    if (ah) group([k, `${ah[1] ?? ''}ah_away_${ah[2]}`]);
  }
  return out;
}

// ───────── Mistura modelo + mercado ─────────

const logit = (p: number) => Math.log(p / (1 - p));
const sigmoid = (x: number) => 1 / (1 + Math.exp(-x));
const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
const safe = (p: number) => clamp(p, 0.005, 0.995);

/** Peso base do modelo por tipo de mercado (o resto é do mercado). */
function baseWeight(key: string) {
  if (/^(corners|corners1h|corners2h|hcorners|acorners|cards|cards1h|cards2h|hcards|acards|sot|hsot|asot|chcap|khcap)_/.test(key)) return 0.6;
  if (/^(home_|away_|h1_|h2_|h1home_|h1away_|h2home_|h2away_|h1ah|h2ah|ah_|dnb_|wb_)/.test(key)) return 0.5;
  return 0.35;
}

/** Fiabilidade do modelo desta liga no teste às cegas (1 = normal; > 1 bateu bem as frequências). */
export function reliability(bt: Backtest | null | undefined) {
  if (!bt || bt.games < 80) return 1;
  return clamp(1 + (bt.skill - 0.03) * 5, 0.6, 1.2);
}

/** Peso do modelo na mistura (0,15–0,65). `n` = jogos que sustentam as forças (equipa com menos). */
export function modelWeight(key: string, bt: Backtest | null | undefined, n: number) {
  const sample = 0.6 + 0.4 * Math.min(1, n / 20);
  return clamp(baseWeight(key) * reliability(bt) * sample, 0.15, 0.65);
}

export type Tier = 'alta' | 'média' | 'baixa';

export interface Assessment {
  /** Probabilidade final (modelo + mercado). */
  p: number;
  /** Só o modelo. */
  model: number;
  /** Mercado sem margem (null se a casa não cota o grupo completo). */
  market: number | null;
  odd: number | null;
  /** p × odd − 1. */
  edge: number | null;
  /** Fração da banca (¼ de Kelly, máx. 5%; 0 sem valor). */
  kelly: number;
  /** 0–100. */
  conf: number;
  tier: Tier;
}

export interface EngineCtx {
  bt?: Backtest | null;
  /** Jogos que sustentam as forças (equipa com menos). */
  n: number;
}

export const tierOf = (conf: number): Tier => (conf >= 72 ? 'alta' : conf >= 58 ? 'média' : 'baixa');

/** Avalia um mercado: probabilidade final, valor, stake e confiança. */
export function assess(key: string, model: number, odd: number | null | undefined, fair: Record<string, number>, ctx: EngineCtx): Assessment {
  const market = fair[key] ?? null;
  let p = model;
  let agree = 0.5;
  if (market != null && model > 0 && model < 1) {
    const w = modelWeight(key, ctx.bt, ctx.n);
    const d = logit(safe(model)) - logit(safe(market));
    p = sigmoid(w * logit(safe(model)) + (1 - w) * logit(safe(market)));
    agree = 1 - Math.min(1, Math.abs(d) / 1.2);
  }
  const price = odd && odd > 1 ? odd : null;
  const edge = price ? p * price - 1 : null;
  const kelly = price && edge! > 0 ? Math.min(0.05, edge! / (price - 1) / 4) : 0;
  const btF = ctx.bt ? clamp(0.5 + ctx.bt.skill * 6, 0, 1) : 0.4;
  const r = 0.4 * Math.min(1, ctx.n / 15) + 0.3 * agree + 0.3 * btF;
  const conf = Math.round(100 * (0.65 * p + 0.35 * r));
  return { p, model, market, odd: price, edge, kelly, conf, tier: tierOf(conf) };
}

/** Probabilidade final de cada mercado do modelo (mistura com o mercado onde houver odds). */
export function blendAll(model: Record<string, number>, book: Record<string, number> | undefined, ctx: EngineCtx): Record<string, number> {
  const fair = devig(book);
  const out: Record<string, number> = {};
  for (const [k, q] of Object.entries(model)) out[k] = assess(k, q, book?.[k], fair, ctx).p;
  return out;
}

// ───────── Distribuição dos golos no tempo ─────────

/**
 * Parte dos golos de um jogo em cada bloco de 15' (ligas europeias: o fim de cada parte tem mais golos). Cada lado de
 * um jogo pode ter os seus blocos (`matchTiming` em goalTimes.ts); sem eles, valem estes.
 */
export const BLOCKS: readonly number[] = [0.13, 0.15, 0.18, 0.16, 0.17, 0.21];

/**
 * Descontos médios de cada parte nas ligas europeias (minutos). Os golos do bloco final de cada parte (que inclui os
 * descontos) espalham-se pelos 15' mais estes minutos: aos 85' ainda falta metade do último bloco, não um terço, e aos
 * 90'+1 ainda há jogo. Sem isto o motor via poucos golos no fim e caía em unders.
 */
export const STOPPAGE: readonly [number, number] = [2.5, 6.5];

/**
 * Fração dos golos marcados até ao minuto `t` (0–90). `stoppage`: minutos de descontos já jogados quando `t` é 45 ou 90
 * e o jogo está nos descontos dessa parte (45'+2 → t 45, stoppage 2); sem ele, 45 e 90 são o fim da parte.
 */
export function goalShare(t: number, blocks: readonly number[] = BLOCKS, stoppage?: number | null) {
  const m = clamp(t, 0, 90);
  let s = 0;
  for (let i = 0; i < blocks.length; i++) {
    const a = i * 15;
    const extra = i === 2 ? STOPPAGE[0] : i === blocks.length - 1 ? STOPPAGE[1] : 0;
    const inStoppage = stoppage != null && extra > 0 && m === a + 15;
    if (m >= a + 15 && !inStoppage) {
      s += blocks[i];
      continue;
    }
    const played = m - a + (inStoppage ? Math.max(0, stoppage) : 0);
    // Descontos mais longos do que a média: o fim fica sempre um pouco à frente (≥ 2').
    const len = 15 + Math.max(extra, played - 15 + 2);
    s += (blocks[i] * played) / len;
    break;
  }
  return s;
}

/** Fração dos golos ainda por marcar a partir do minuto `t` (mínimo 2,5%). */
export const remainingShare = (t: number, blocks?: readonly number[], stoppage?: number | null) => Math.max(1 - goalShare(t, blocks, stoppage), 0.025);

/** Fração dos golos entre os minutos `a` (com os descontos já jogados, se for o caso) e `b`. */
export const shareBetween = (a: number, b: number, blocks?: readonly number[], stoppage?: number | null) =>
  Math.max(0, goalShare(b, blocks) - goalShare(a, blocks, stoppage));

/**
 * Linha asiática (inteira, .5 ou de quarto, ex. 2.25 = metade em 2 e metade em 2.5): odd justa, a que dá lucro
 * esperado zero contando a devolução (linha inteira) e as meias vitórias/derrotas (quartos).
 * `cdf(k)` = P(total ≤ k). Devolve também a "probabilidade equivalente" (1 ÷ odd justa) para comparar.
 */
export function asianFair(cdf: (k: number) => number, line: number, over: boolean) {
  const parts = Math.round(line * 4) % 2 ? [line - 0.25, line + 0.25] : [line];
  let win = 0;
  let lose = 0;
  for (const c of parts) {
    const below = Number.isInteger(c) ? cdf(c - 1) : cdf(Math.floor(c));
    const above = 1 - cdf(Math.floor(c));
    win += over ? above : below;
    lose += over ? below : above;
  }
  const odd = win > 0 ? 1 + lose / win : Infinity;
  return { odd, p: 1 / odd };
}

/** Fator de momentum que se vai esbatendo: o domínio atual pesa no início da janela e volta ao normal com τ = 15'. */
export function decayedMomentum(mom: number, window: number, tauMin = 15) {
  if (window <= 0) return mom;
  return 1 + (mom - 1) * (tauMin / window) * (1 - Math.exp(-window / tauMin));
}
