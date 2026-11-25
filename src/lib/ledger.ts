// Registo global (tabela `ledger` na Supabase, função `ledger`): cada previsão mostrada a alguém, e uma fotografia de
// todos os mercados com odds dos jogos por começar, ficam guardadas para todos e são liquidadas no servidor. É daqui
// que saem os pesos modelo/mercado aprendidos (ledger_weights) e o ROI/CLV por fonte e por força da IA, sem o
// enviesamento de cada um só ver os jogos que abre.
import { FAMILIES, marketFamily, setLearnedWeights, setLedgerPerf, type Family, type LearnedWeight } from './engine';
import { hasSupabase, supabase } from './supabase';
import type { Settle } from './tipLog';

export interface LedgerRow {
  fixture: number;
  source: string;
  key: string;
  q: number;
  league?: number | null;
  /** Início do jogo (segundos). */
  kickoff?: number | null;
  minute?: number | null;
  model?: number | null;
  market?: number | null;
  odd?: number | null;
  strength?: string | null;
  settle?: Settle | null;
}

const SENT_KEY = 'stakely.ledgerSent';
const MAX_SENT = 6000;
const FLUSH_MS = 5000;
const RETRY_MS = 30000;

/** Linhas já enviadas (fixture:fonte:mercado), para não as repetir: a 1.ª escrita é a que conta no servidor. */
const sent: Set<string> = (() => {
  try {
    return new Set(JSON.parse(localStorage.getItem(SENT_KEY) ?? '[]') as string[]);
  } catch {
    return new Set();
  }
})();
const saveSent = () => {
  try {
    localStorage.setItem(SENT_KEY, JSON.stringify([...sent].slice(-MAX_SENT)));
  } catch {
    /* sem armazenamento: pode repetir, o servidor ignora */
  }
};

let queue: (LedgerRow & { family: Family })[] = [];
/** Início e liga de um jogo (do histórico de tips), para as linhas que chegam sem eles. */
let resolve: ((fixture: number) => { kickoff: number; league: number } | null) | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
const idOf = (r: { fixture: number; source: string; key: string }) => `${r.fixture}:${r.source}:${r.key}`;
const round = (x: number | null | undefined, d = 4) => (x == null || !isFinite(x) ? null : Math.round(x * 10 ** d) / 10 ** d);

async function flush() {
  timer = null;
  if (!queue.length || !hasSupabase) return;
  const { data } = await supabase.auth.getSession();
  // Sem sessão não se guarda (a função pede conta); a fila fica para quando houver.
  if (!data.session) return;
  // Sem a hora do jogo o servidor não sabe quando liquidar: essas esperam pelos dados do jogo (próximo envio).
  for (const r of queue)
    if (r.kickoff == null) {
      const m = resolve?.(r.fixture);
      if (m) Object.assign(r, { kickoff: m.kickoff, league: r.league ?? m.league });
    }
  const ready = queue.filter((r) => r.kickoff != null).slice(0, 300);
  // As que ainda esperam pela hora do jogo voltam a ser vistas daqui a pouco (os dados do jogo chegam depois).
  if (!ready.length) {
    if (queue.length) timer = setTimeout(flush, RETRY_MS);
    return;
  }
  queue = queue.filter((r) => !ready.includes(r));
  const rows = ready;
  const { error } = await supabase.functions.invoke('ledger', { body: { action: 'record', rows } }).catch((e) => ({ error: e }));
  if (error) {
    queue.unshift(...rows.filter((r) => !queue.some((x) => idOf(x) === idOf(r))));
    queue = queue.slice(0, 2000);
    return;
  }
  for (const r of rows) sent.add(idOf(r));
  saveSent();
  if (queue.length) timer = setTimeout(flush, queue.some((r) => r.kickoff != null) ? FLUSH_MS : RETRY_MS);
}

export const ledger = {
  setResolver(fn: typeof resolve) {
    resolve = fn;
  },
  /** Junta linhas à fila (as já enviadas ou com probabilidade fora de 0–1 ficam de fora). */
  push(rows: LedgerRow[]) {
    for (const r of rows) {
      const q = round(r.q);
      if (q == null || q <= 0 || q >= 1 || sent.has(idOf(r)) || queue.some((x) => idOf(x) === idOf(r))) continue;
      queue.push({ ...r, q, model: round(r.model), market: round(r.market), odd: round(r.odd, 3), family: marketFamily(r.key) });
    }
    if (queue.length > 2000) queue = queue.slice(-2000);
    if (queue.length && !timer) timer = setTimeout(flush, FLUSH_MS);
  },
  /** Odds de fecho de um jogo (uma vez por jogo e dispositivo): dão o CLV das linhas de antes do apito. */
  closing(fixture: number, odds: Record<string, number>, fair: Record<string, number>) {
    const id = `${fixture}:closing`;
    if (!hasSupabase || sent.has(id) || !Object.keys(odds).length) return;
    sent.add(id);
    saveSent();
    supabase.auth.getSession().then(({ data }) => {
      if (data.session) supabase.functions.invoke('ledger', { body: { action: 'closing', fixture, odds, fair } }).catch(() => null);
    });
  },
};

/** Pesos aprendidos no registo global: lidos ao abrir a app (a tabela é pública e pequena). */
export async function loadLearnedWeights() {
  if (!hasSupabase) return;
  // Histórico real das tips do motor (acerto e ROI por mercado, faixa e liga; só grupos com ≥ 50 tips).
  supabase
    .from('ledger_perf')
    .select('scope, grp, band, league, n, hit, avg_q, n_odd, roi, roi_se')
    .like('scope', 'motor%')
    .then(({ data: rows, error: e }) => {
      if (!e && rows) setLedgerPerf(rows);
    });
  const { data, error } = await supabase.from('ledger_weights').select('family, w, n, ll_model, ll_market');
  if (error || !data) return;
  const out: Partial<Record<Family, LearnedWeight>> = {};
  for (const r of data as { family: string; w: number; n: number; ll_model: number | null; ll_market: number | null }[])
    if ((FAMILIES as readonly string[]).includes(r.family)) out[r.family as Family] = { w: r.w, n: r.n, llModel: r.ll_model, llMarket: r.ll_market };
  setLearnedWeights(out);
}

export interface LedgerSummary {
  source: string;
  strength: string;
  n: number;
  hit: number | null;
  avg_q: number | null;
  n_odd: number;
  roi: number | null;
  n_clv: number;
  clv: number | null;
  open: number;
}

/** Resumo global por fonte e força (só com sessão). */
export async function ledgerSummary(): Promise<LedgerSummary[]> {
  if (!hasSupabase) return [];
  const { data, error } = await supabase.from('ledger_summary').select('*');
  if (error) throw error;
  return (data ?? []) as LedgerSummary[];
}
