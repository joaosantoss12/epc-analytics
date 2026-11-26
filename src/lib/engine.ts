// Motor de avaliação: junta o modelo (Dixon-Coles) com o preço do mercado sem margem, e daí tira
// probabilidade final, valor (edge), stake (¼ de Kelly) e confiança.
// - Margem retirada pelo método "power" (as odds altas levam mais margem: corrige o viés favorito/azarão).
// - Mistura em logit: o mercado é o melhor preditor isolado, o modelo acrescenta informação onde o mercado é fraco
//   O peso do modelo por tipo de mercado é aprendido contra o próprio mercado (registo global de previsões e
//   resultados, `ledger`); até haver amostra ficam pesos prudentes. Cantos/cartões/remates só ganham peso se o teste às
//   cegas das médias mostrar que acrescentam informação.
// - Confiança = fiabilidade da estimativa (amostra, acordo com o mercado, calibração comprovada), não a probabilidade:
//   um favorito a 80% pode ter confiança baixa e uma odd de 3.0 pode ter confiança alta.
// - Kelly (1956) fracionado a ¼, limitado a 5% da banca por aposta e a 8% por jogo.
import { proofFamily, type Backtest } from './poisson';

// ───────── Margem do mercado ─────────

/** Probabilidades sem margem de um grupo completo de odds (método power: Σ (1/odd)^k = 1). */
function power(odds: number[]): number[] | null {
  const inv = odds.map((o) => 1 / o);
  const over = inv.reduce((s, x) => s + x, 0);
  // Grupo incoerente (sem margem) ou com margem alta (> 12%: casa pouco eficiente nesse mercado, preço pouco
  // informativo): não se usa como referência.
  if (over < 1 || over > 1.12) return null;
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

/** Tipo de mercado (para pesos aprendidos, confiança e registo global). */
export type Family = '1x2' | 'dc' | 'ou' | 'btts' | 'team' | 'ah' | 'half' | 'corners' | 'cards' | 'sot' | 'other';
export const FAMILIES: Family[] = ['1x2', 'dc', 'ou', 'btts', 'team', 'ah', 'half', 'corners', 'cards', 'sot', 'other'];
export const FAMILY_NAME: Record<Family, string> = {
  '1x2': 'Resultado',
  dc: 'Dupla hipótese',
  ou: 'Golos (total)',
  btts: 'Ambas marcam',
  team: 'Golos por equipa',
  ah: 'Handicap / sem empate',
  half: 'Partes',
  corners: 'Cantos',
  cards: 'Cartões',
  sot: 'Remates',
  other: 'Outros',
};

export function marketFamily(key: string): Family {
  if (/^(corners|corners1h|corners2h|hcorners|acorners|chcap)_/.test(key)) return 'corners';
  if (/^(cards|cards1h|cards2h|hcards|acards|khcap)_/.test(key)) return 'cards';
  if (/^(sot|hsot|asot)_/.test(key)) return 'sot';
  if (key === 'home' || key === 'draw' || key === 'away') return '1x2';
  if (key === '1X' || key === 'X2' || key === '12') return 'dc';
  if (/^(over|under)_\d+_5$/.test(key)) return 'ou';
  if (key === 'btts_yes' || key === 'btts_no') return 'btts';
  if (/^(home|away)_(over|under)_/.test(key)) return 'team';
  if (/^(ah_|dnb_)/.test(key)) return 'ah';
  if (/^(h1|h2)/.test(key) || key.startsWith('wb_')) return 'half';
  return 'other';
}

/**
 * Peso por omissão do modelo em cada tipo (o resto é do mercado). Prudentes: nos mercados principais o mercado é muito
 * melhor; nos secundários o modelo ajuda mais. Cantos/cartões/remates já não começam acima dos golos (não havia teste).
 */
const DEFAULT_WEIGHT: Record<Family, number> = { '1x2': 0.3, dc: 0.3, ou: 0.35, btts: 0.35, team: 0.45, ah: 0.4, half: 0.45, corners: 0.4, cards: 0.4, sot: 0.4, other: 0.35 };

/** Teste às cegas de uma contagem (cantos/cartões/remates): jogos testados e skill na log-loss vs. a média da liga. */
export interface StatSkill {
  n: number;
  skill: number;
}

/** Peso aprendido no registo global (por tipo): w ótimo na log-loss e quantas previsões liquidadas o sustentam. */
export interface LearnedWeight {
  w: number;
  n: number;
  /** Log-loss média só do modelo e só do mercado nessas previsões (quem acerta mais). */
  llModel?: number | null;
  llMarket?: number | null;
}
const LEARNED_KEY = 'stakely.learnedWeights';
let learned: Partial<Record<Family, LearnedWeight>> = (() => {
  try {
    return JSON.parse(localStorage.getItem(LEARNED_KEY) ?? '{}') ?? {};
  } catch {
    return {};
  }
})();
/** Guarda os pesos aprendidos (vindos do servidor) e passa a usá-los. */
export function setLearnedWeights(w: Partial<Record<Family, LearnedWeight>>) {
  learned = w;
  try {
    localStorage.setItem(LEARNED_KEY, JSON.stringify(w));
  } catch {
    /* sem armazenamento: fica só nesta sessão */
  }
}
export const learnedWeights = () => learned;

/** Previsões liquidadas para o peso aprendido valer metade (o resto fica no valor por omissão). */
const LEARN_K = 300;

/** Peso por omissão de um tipo (com o teste às cegas das contagens), antes do que o registo global ensinou. */
export function defaultWeight(key: string, stat?: EngineCtx['stat']) {
  const fam = marketFamily(key);
  let def = DEFAULT_WEIGHT[fam];
  // Contagens: o teste às cegas das médias decide (skill ≤ 0 → as médias valem tanto como a média da liga).
  if (fam === 'corners' || fam === 'cards' || fam === 'sot') {
    const b = stat?.[fam];
    def *= b && b.n >= 80 ? clamp(0.7 + b.skill * 10, 0.4, 1.15) : 0.85;
  }
  return def;
}

/** Peso base de um tipo: o aprendido contra o mercado, encolhido para o por omissão com pouca amostra. */
export function baseWeight(key: string, stat?: EngineCtx['stat']) {
  const def = defaultWeight(key, stat);
  const l = learned[marketFamily(key)];
  if (!l || !(l.n > 0)) return def;
  const k = l.n / (l.n + LEARN_K);
  return k * clamp(l.w, 0, 1) + (1 - k) * def;
}

/** Peso do modelo na mistura (0,08–0,6). `n` = jogos que sustentam as forças (equipa com menos). */
export function modelWeight(key: string, n: number, stat?: EngineCtx['stat']) {
  const sample = 0.6 + 0.4 * Math.min(1, n / 20);
  return clamp(baseWeight(key, stat) * sample, 0.08, 0.6);
}

/**
 * Prova da calibração do modelo neste tipo de mercado (0–1): nos mercados de golos, o erro médio das faixas no teste
 * às cegas (previa 70% e bateu 70% → 1); nas contagens, o teste das médias; sem teste, 0,3.
 */
function evidence(key: string, bt: Backtest | null | undefined, stat?: EngineCtx['stat']) {
  const fam = marketFamily(key);
  if (fam === 'corners' || fam === 'cards' || fam === 'sot') {
    const b = stat?.[fam];
    return b && b.n >= 80 ? clamp(0.45 + b.skill * 12, 0.1, 1) : 0.3;
  }
  const pf = proofFamily(key);
  const bands = pf && bt && bt.games >= 80 ? bt.proof?.[pf] : null;
  if (bands) {
    const n = bands.reduce((s, b) => s + b.n, 0);
    if (n >= 60) {
      const err = bands.reduce((s, b) => s + Math.abs(b.q - b.hits), 0) / n;
      // 0 pp de erro → 1; 6 pp → 0,4; ≥ 10 pp → 0.
      return clamp(1 - err * 10, 0, 1);
    }
  }
  // Derivados dos golos (equipa, handicap, partes): saem da mesma matriz calibrada, mas sem prova direta.
  return bt && bt.games >= 80 ? clamp(0.35 + bt.skill * 4, 0.2, 0.6) : 0.3;
}

// ───────── Histórico real das tips sugeridas (registo global, tabela ledger_perf) ─────────
// Taxa de acerto e ROI das tips do motor por mercado (tipo + lado), faixa de probabilidade e liga. Só vem do servidor
// com ≥ 50 tips liquidadas (120 dias). Acerto claramente abaixo do previsto → menos confiança; ROI negativo de forma
// consistente → a tip deixa de passar nos filtros (stake 0). Nunca entram as apostas dos utilizadores.

/** Mercado para o histórico: tipo + lado ("corners:over", "1x2:home", "ah"). Igual a `ledger_group` (SQL). */
export function marketGroup(key: string, fam: Family = marketFamily(key)) {
  const side = /(^|_)over_/.test(key)
    ? 'over'
    : /(^|_)under_/.test(key)
      ? 'under'
      : key === 'btts_yes'
        ? 'yes'
        : key === 'btts_no'
          ? 'no'
          : fam === '1x2' || fam === 'dc'
            ? key
            : null;
  return side ? `${fam}:${side}` : fam;
}
/** Faixa de probabilidade (igual a `ledger_band`). */
export const probBand = (q: number) => (q < 0.4 ? '<40' : q < 0.55 ? '40-55' : q < 0.7 ? '55-70' : q < 0.85 ? '70-85' : '85+');

export interface Perf {
  n: number;
  hit: number;
  q: number;
  nOdd: number;
  roi: number | null;
  se: number | null;
}
const PERF_KEY = 'stakely.ledgerPerf';
let perf: Record<string, Perf> = (() => {
  try {
    return JSON.parse(localStorage.getItem(PERF_KEY) ?? '{}') ?? {};
  } catch {
    return {};
  }
})();
const perfId = (scope: string, grp: string, band: string, league: number) => `${scope}|${grp}|${band}|${league}`;
/** Guarda o histórico do motor (vindo do servidor) e passa a usá-lo. */
export function setLedgerPerf(rows: { scope: string; grp: string; band: string; league: number; n: number; hit: number; avg_q: number; n_odd: number; roi: number | null; roi_se: number | null }[]) {
  perf = Object.fromEntries(rows.map((r) => [perfId(r.scope, r.grp, r.band, r.league), { n: r.n, hit: r.hit, q: r.avg_q, nOdd: r.n_odd, roi: r.roi, se: r.roi_se }]));
  try {
    localStorage.setItem(PERF_KEY, JSON.stringify(perf));
  } catch {
    /* sem armazenamento: fica só nesta sessão */
  }
}

/**
 * Juízo sobre o histórico de um mercado (igual em supabase/functions/_shared/perf.ts). São probabilidades: uma série
 * de azar não pode fazer o motor ou a IA largar um mercado que até é bom. Por isso compara-se o acerto real com o
 * PREVISTO (30% num mercado a odd 3,5 é bom; 55% num "menos" previsto a 75% é mau) e só conta com muitas tips e um
 * desvio que o azar não explica (z = desvios-padrão abaixo do previsto):
 *  - pé atrás: ≥ 100 tips, acerto ≤ 80% do previsto e z ≤ −3 (por azar: ~1 em 700 por mercado);
 *  - evitar:   ≥ 250 tips, acerto ≤ 60% do previsto e z ≤ −4 (por azar: menos de 1 em 30 000).
 * Abaixo disso é variação normal e não muda nada. O histórico é dos últimos 120 dias: um mercado evitado deixa de ter
 * tips novas, as antigas saem da janela e ele volta sozinho.
 */
export const TRACK = { cautionN: 100, avoidN: 250, cautionRatio: 0.8, avoidRatio: 0.6, cautionZ: 3, avoidZ: 4 } as const;
export type TrackVerdict = 'avoid' | 'caution' | null;
export function trackVerdict(n: number, hit: number, q: number): TrackVerdict {
  if (n < TRACK.cautionN || !(q > 0 && q < 1)) return null;
  const z = (hit - q) / Math.sqrt((q * (1 - q)) / n);
  if (n >= TRACK.avoidN && hit <= TRACK.avoidRatio * q && z <= -TRACK.avoidZ) return 'avoid';
  if (hit <= TRACK.cautionRatio * q && z <= -TRACK.cautionZ) return 'caution';
  return null;
}
/** ROI muito negativo com muitas apostas com odd: só pé atrás (as odds variam muito; nunca chega para evitar). */
export const roiCaution = (nOdd: number, roi: number | null, se: number | null) => nOdd >= 150 && roi != null && se != null && roi <= -0.1 && roi + 3 * se < 0;

export interface TrackRecord {
  /** Pontos a tirar à confiança (0–20). */
  pen: number;
  /** Mercado a evitar (muitas tips, muito abaixo do previsto): não passa nos filtros. */
  block: boolean;
  /** Resumo para mostrar ("41% em 120 (previa 52%) · ROI −12%"). */
  note: string | null;
}
const pctS = (x: number) => `${Math.round(x * 100)}%`;

/** Histórico das tips do motor neste mercado (faixa de probabilidade, liga e geral). */
export function trackRecord(key: string, p: number, live = false, league?: number | null): TrackRecord {
  const scope = live ? 'motor-live' : 'motor-pre';
  const grp = marketGroup(key);
  const cands = [perf[perfId(scope, grp, probBand(p), 0)], league ? perf[perfId(scope, grp, '', league)] : undefined, perf[perfId(scope, grp, '', 0)]];
  let pen = 0;
  let block = false;
  let worst: Perf | null = null;
  for (const c of cands) {
    if (!c) continue;
    const v = trackVerdict(c.n, c.hit, c.q);
    // Pé atrás: tira confiança conforme o tamanho da falha (80% do previsto → 10 pontos; máx. 15). Evitar: 20 e trava.
    let pts = v === 'avoid' ? 20 : v === 'caution' ? Math.min(15, Math.round((1 - c.hit / c.q) * 50)) : 0;
    if (!pts && roiCaution(c.nOdd, c.roi, c.se)) pts = 8;
    if (v === 'avoid') block = true;
    if (pts > pen) (pen = pts), (worst = c);
  }
  const note = worst ? `${pctS(worst.hit)} de acerto em ${worst.n} (previa ${pctS(worst.q)})${worst.roi != null ? ` · ROI ${worst.roi >= 0 ? '+' : '−'}${Math.abs(Math.round(worst.roi * 100))}%` : ''}` : null;
  return { pen, block, note };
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
  /** Histórico real das tips do motor neste mercado muito abaixo do previsto em muitas tips: não passa nos filtros. */
  blocked?: boolean;
  /** Resumo desse histórico quando pesa (menos confiança ou travado). */
  track?: string | null;
}

export interface EngineCtx {
  bt?: Backtest | null;
  /** Jogos que sustentam as forças (equipa com menos). */
  n: number;
  /** Teste às cegas das médias de cantos, cartões e remates da liga (`BuilderContext.statSkill`). */
  stat?: Partial<Record<'corners' | 'cards' | 'sot', StatSkill>>;
  /** Liga do jogo (histórico por liga). */
  league?: number | null;
  /** Ao vivo (histórico das tips ao vivo, à parte das de pré-jogo). */
  live?: boolean;
}

export const tierOf = (conf: number): Tier => (conf >= 72 ? 'alta' : conf >= 58 ? 'média' : 'baixa');

/** Máximo por aposta e por jogo (soma das stakes de todas as apostas do mesmo jogo). */
export const KELLY_MAX = 0.05;
export const KELLY_MATCH_MAX = 0.08;

/**
 * Avalia um mercado: probabilidade final, valor, stake e confiança.
 * Confiança (0–100) = quão fiável é a estimativa: amostra das equipas, acordo entre modelo e mercado (sem mercado,
 * neutro) e a calibração comprovada desse tipo de mercado. Não sobe por a aposta ser "favorita".
 */
export function assess(key: string, model: number, odd: number | null | undefined, fair: Record<string, number>, ctx: EngineCtx): Assessment {
  const market = fair[key] ?? null;
  let p = model;
  let agree = 0.45;
  if (market != null && model > 0 && model < 1) {
    const w = modelWeight(key, ctx.n, ctx.stat);
    const d = logit(safe(model)) - logit(safe(market));
    p = sigmoid(w * logit(safe(model)) + (1 - w) * logit(safe(market)));
    // Diferença em logit: 0 → 1; 0,6 (ex. 50% vs 64%) → 0,5; ≥ 1,2 → 0.
    agree = 1 - Math.min(1, Math.abs(d) / 1.2);
  }
  const price = odd && odd > 1 ? odd : null;
  const edge = price ? p * price - 1 : null;
  const tr = trackRecord(key, p, ctx.live, ctx.league);
  const kelly = price && edge! > 0 && !tr.block ? Math.min(KELLY_MAX, edge! / (price - 1) / 4) : 0;
  const r = 0.35 * Math.min(1, ctx.n / 15) + 0.35 * agree + 0.3 * evidence(key, ctx.bt, ctx.stat);
  // 30–95: "alta" (≥ 72) pede amostra, acordo e prova; "média" (≥ 58) pede pelo menos duas delas. O histórico real
  // das tips do motor neste mercado tira até 20 pontos (só com amostra grande: ver `trackVerdict`).
  const conf = Math.max(20, Math.round(100 * (0.3 + 0.65 * r)) - tr.pen);
  return { p, model, market, odd: price, edge, kelly, conf, tier: tierOf(conf), blocked: tr.block || undefined, track: tr.note };
}

/**
 * Limita a exposição por jogo: se as stakes de várias apostas do mesmo jogo somam mais do que `max`, são todas
 * reduzidas na mesma proporção (apostas do mesmo jogo estão correlacionadas: não são riscos independentes).
 */
export function capExposure<T>(items: T[], game: (x: T) => number | string, kelly: (x: T) => number, max = KELLY_MATCH_MAX): Map<T, number> {
  const sum = new Map<number | string, number>();
  for (const x of items) sum.set(game(x), (sum.get(game(x)) ?? 0) + kelly(x));
  return new Map(
    items.map((x) => {
      const s = sum.get(game(x))!;
      return [x, s > max ? (kelly(x) * max) / s : kelly(x)];
    }),
  );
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
