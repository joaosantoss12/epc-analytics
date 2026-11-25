// Histórico das tips de cada jogo: tudo o que a Previsão mostrou fica guardado na conta (Supabase, com cópia neste
// dispositivo), mesmo depois de deixar de passar o filtro, e é liquidado sozinho com os eventos e as estatísticas do jogo.
import { useSyncExternalStore } from 'react';
import { isFinished, kickoffAt, type Fixture } from './football';
import { hasSupabase, supabase } from './supabase';
import { ledger } from './ledger';

type Side = 'home' | 'away';
type Count =
  | 'goals'
  | 'goals_home'
  | 'goals_away'
  | 'goals1h'
  | 'goals2h'
  | 'goals1h_home'
  | 'goals1h_away'
  | 'goals2h_home'
  | 'goals2h_away'
  | 'corners'
  | 'corners1h'
  | 'corners2h'
  | 'corners_home'
  | 'corners_away'
  | 'cards'
  | 'cards1h'
  | 'cards2h'
  | 'cards_home'
  | 'cards_away';

/** Como liquidar a tip. Fica fixo no momento em que aparece pela primeira vez. */
export type Settle =
  | { t: 'count'; what: Count; over: boolean; line: number }
  | { t: 'result'; pick: 'home' | 'draw' | 'away' | '1X' | 'X2' | '12'; half?: boolean }
  | { t: 'btts'; yes: boolean }
  /** Handicap de cantos/cartões: contagem do lado + h contra a do outro (linhas .5). */
  | { t: 'diff'; what: 'corners' | 'cards'; side: Side; h: number }
  | { t: 'next'; side: Side | 'none'; from: number }
  | { t: 'window'; side: Side | 'any'; from: number; to: number }
  | { t: 'player'; ev: 'goal' | 'card'; id?: number; name: string; team: number; from: number };

export type TipSource = 'value' | 'live' | 'live-risk' | 'ladder' | 'scorer' | 'yellow' | 'pre' | 'hardcore' | 'hardcore-live' | 'hardcore-players' | 'ia' | 'ia-pre' | 'ia-force';

export interface NewTip {
  key: string;
  label: string;
  sub?: string;
  logo?: string;
  q: number;
  odd?: number | null;
  /** Sem isto, tenta-se ler do `key` (mercados com linha, resultado, ambas marcam, próximo golo). */
  settle?: Settle | null;
  /** Para o registo global: só o modelo, só o mercado (sem margem) e a força da IA. */
  model?: number | null;
  market?: number | null;
  strength?: string | null;
}

export interface LoggedTip {
  id: string;
  source: TipSource;
  label: string;
  sub?: string;
  logo?: string;
  /** Probabilidade quando apareceu, a última vista e a máxima. */
  q0: number;
  q: number;
  qMax: number;
  odd0?: number;
  /** Minuto em que apareceu (null = antes do jogo) e o último em que ainda estava. */
  m0: number | null;
  m: number | null;
  /** Minuto em que deixou de passar o filtro (null = continua). */
  out: number | null;
  t0: number;
  settle: Settle | null;
  /** Resultado final, guardado quando o jogo acaba (as estatísticas usam isto, sem voltar a pedir o jogo). */
  o?: Outcome;
  /** Odd de fecho (a última de pré-jogo, na mesma casa) e a probabilidade sem margem nesse fecho: dão o CLV. */
  oc?: number;
  pc?: number;
}

/** Fontes de pré-jogo: as únicas em que a odd de fecho (CLV) faz sentido. */
export const PRE_SOURCES: TipSource[] = ['pre', 'hardcore', 'value', 'ia-pre'];

/** O jogo, para as estatísticas mostrarem e liquidarem as tips sem o abrir. */
export interface TipMeta {
  home: string;
  away: string;
  league: number;
  leagueName: string;
  ts: number;
}

export interface FixtureLog {
  at: number;
  /** Cantos ao intervalo: dos lances da Sportmonks, ou da estatística se o jogo estava aberto ao intervalo. */
  ht?: number;
  meta?: TipMeta;
  /** Jogo acabado e todas as tips com resultado final. */
  done?: boolean;
  /** Odds de fecho já pedidas (id da casa; fica mesmo que a API não as tenha, para não repetir o pedido). */
  clv?: number;
  tips: Record<string, LoggedTip>;
}

const KEY = 'stakely_tiplog';
const KEEP_DAYS = 180;
let store: Record<string, FixtureLog> = load();
const subs = new Set<() => void>();
/** A cópia local tem tudo o que está em memória (sem espaço, os jogos mais antigos saem só da cópia). */
let cacheFull = true;

function load(): Record<string, FixtureLog> {
  try {
    const raw: Record<string, FixtureLog> = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    const cut = Date.now() - KEEP_DAYS * 864e5;
    return Object.fromEntries(Object.entries(raw).filter(([, v]) => v.at >= cut));
  } catch {
    return {};
  }
}
function commit(fixture?: number | string) {
  store = { ...store };
  // Sem espaço: a cópia local larga os jogos mais antigos (¼ de cada vez) até caber; a conta e a memória ficam com tudo.
  const ids = Object.keys(store).sort((a, b) => store[a].at - store[b].at);
  let copy = store;
  cacheFull = true;
  for (;;) {
    try {
      localStorage.setItem(KEY, JSON.stringify(copy));
      break;
    } catch {
      if (!ids.length) break;
      if (copy === store) copy = { ...store };
      for (const id of ids.splice(0, Math.ceil(ids.length / 4))) delete copy[id];
      cacheFull = false;
    }
  }
  if (fixture != null) touch(fixture);
  subs.forEach((f) => f());
}

const COUNT_OF: Record<string, Count> = {
  home: 'goals_home',
  away: 'goals_away',
  h1: 'goals1h',
  h2: 'goals2h',
  h1home: 'goals1h_home',
  h1away: 'goals1h_away',
  h2home: 'goals2h_home',
  h2away: 'goals2h_away',
  hcorners: 'corners_home',
  acorners: 'corners_away',
  hcards: 'cards_home',
  acards: 'cards_away',
};

/** Lê o mercado a partir da chave do motor (`over_2_5`, `h1_home`, `corners1h_under_4_5`, `next_away`…). */
export function settleFromKey(key: string, minute: number | null): Settle | null {
  let x = key.match(/^(h1_)?(home|draw|away)$/);
  if (x) return { t: 'result', pick: x[2] as 'home', half: !!x[1] };
  if (/^(1X|X2|12)$/.test(key)) return { t: 'result', pick: key as '1X' };
  x = key.match(/^btts_(yes|no)$/);
  if (x) return { t: 'btts', yes: x[1] === 'yes' };
  x = key.match(/^next_(home|away|none)$/);
  if (x) return { t: 'next', side: x[1] as Side, from: minute ?? -1 };
  if (key === 'goal_76') return { t: 'window', side: 'any', from: 75, to: 90 };
  x = key.match(/^(c|k)hcap_(home|away)_([mp])(\d+)_5$/);
  if (x) return { t: 'diff', what: x[1] === 'c' ? 'corners' : 'cards', side: x[2] as Side, h: (x[3] === 'm' ? -1 : 1) * (+x[4] + 0.5) };
  x = key.match(/^(?:(home|away|h1|h2|h1home|h1away|h2home|h2away|corners1h|corners2h|corners|hcorners|acorners|cards1h|cards2h|cards|hcards|acards)_)?(over|under)_(\d+)_5$/);
  if (x) {
    const what = (COUNT_OF[x[1] ?? ''] ?? (x[1] as Count)) || 'goals';
    return { t: 'count', what, over: x[2] === 'over', line: +x[3] + 0.5 };
  }
  return null;
}

export const tipLog = {
  /**
   * Junta as tips mostradas agora por uma fonte. As que já lá estavam e não vieram ficam marcadas como
   * "já não válidas" a partir deste minuto; as que voltam a aparecer ficam ativas outra vez.
   */
  record(fixture: number, source: TipSource, tips: NewTip[], minute: number | null, f?: Fixture) {
    const fx: FixtureLog = store[fixture] ? { ...store[fixture], tips: { ...store[fixture].tips } } : { at: Date.now(), tips: {} };
    let changed = !store[fixture];
    // Equipas, liga e hora logo na 1.ª tip: sem a hora o registo global não sabe quando liquidar e não a envia.
    if (f && !fx.meta && tips.length) {
      fx.meta = { home: f.teams.home.name, away: f.teams.away.name, league: f.league.id, leagueName: f.league.name, ts: kickoffAt(f) };
      changed = true;
    }
    const seen = new Set<string>();
    for (const t of tips) {
      const id = `${source}:${t.key}`;
      seen.add(id);
      const old = fx.tips[id];
      const q = Math.round(t.q * 1000) / 1000;
      if (!old) {
        const how = t.settle !== undefined ? t.settle : settleFromKey(t.key, minute);
        ledger.push([{ fixture, source, key: t.key, q, odd: t.odd, model: t.model, market: t.market, strength: t.strength, minute, settle: how, kickoff: fx.meta?.ts, league: fx.meta?.league }]);
        fx.tips[id] = {
          id,
          source,
          label: t.label,
          sub: t.sub,
          logo: t.logo,
          q0: q,
          q,
          qMax: q,
          odd0: t.odd ?? undefined,
          m0: minute,
          m: minute,
          out: null,
          t0: Date.now(),
          settle: how,
        };
        changed = true;
      } else if (old.q !== q || old.m !== minute || old.out != null || (old.odd0 == null && t.odd)) {
        fx.tips[id] = { ...old, q, qMax: Math.max(old.qMax, q), m: minute, out: null, odd0: old.odd0 ?? t.odd ?? undefined };
        changed = true;
      }
    }
    for (const t of Object.values(fx.tips))
      if (t.source === source && !seen.has(t.id) && t.out == null) {
        fx.tips[t.id] = { ...t, out: minute ?? t.m ?? 0 };
        changed = true;
      }
    if (!changed) return;
    fx.at = Date.now();
    store[fixture] = fx;
    commit(fixture);
  },
  /** Guarda os cantos ao intervalo, para liquidar as linhas de cantos da 1ª parte. */
  halftime(fixture: number, corners: number) {
    const fx = store[fixture];
    if (!fx || fx.ht === corners) return;
    store[fixture] = { ...fx, ht: corners };
    commit(fixture);
  },
  /**
   * Equipas, liga e hora do jogo, para a página de estatísticas. A hora só se corrige se o jogo afinal começou mais de
   * 30 min antes da guardada (data antiga de um jogo remarcado): senão as tips só se liquidavam nessa data.
   */
  meta(fixture: number, f: Fixture) {
    const fx = store[fixture];
    const ts = kickoffAt(f);
    if (!fx || (fx.meta && fx.meta.ts - ts <= 1800)) return;
    store[fixture] = { ...fx, meta: { home: f.teams.home.name, away: f.teams.away.name, league: f.league.id, leagueName: f.league.name, ts } };
    commit(fixture);
  },
  /** Jogo acabado: guarda o resultado final de cada tip e deixa de ser preciso liquidá-lo outra vez. */
  close(fixture: number, f: Fixture) {
    const fx = store[fixture];
    if (!fx || fx.done) return;
    const void_ = VOIDED.includes(f.fixture.status.short);
    const tips = Object.fromEntries(Object.values(fx.tips).map((t) => [t.id, { ...t, o: void_ ? 'void' : settle(t.settle, f, fx) } as LoggedTip]));
    store[fixture] = { ...fx, tips, done: true };
    commit(fixture);
  },
  /** Tudo o que está guardado (o estado atual, não o da última renderização). */
  all() {
    return store;
  },
  /**
   * Odds de fecho de um jogo já começado: guarda-as nas tips de pré-jogo que apareceram antes do apito
   * (as vistas depois já nasceram com a odd de fecho, não dizem nada).
   */
  closing(fixture: number, book: number, odds: Record<string, number>, fair: Record<string, number>) {
    const fx = store[fixture];
    if (!fx) return;
    const kick = (fx.meta?.ts ?? Infinity) * 1000;
    const tips = Object.fromEntries(
      Object.values(fx.tips).map((t) => {
        const k = t.id.slice(t.id.indexOf(':') + 1);
        const ok = PRE_SOURCES.includes(t.source) && t.odd0 && t.t0 < kick - 5 * 60e3 && odds[k] > 1;
        return [t.id, ok ? { ...t, oc: odds[k], pc: fair[k] } : t];
      }),
    );
    store[fixture] = { ...fx, tips, clv: book };
    commit(fixture);
    ledger.closing(fixture, odds, fair);
  },
  /** Para a página de estatísticas: espera pela conta e desce o que mudou noutro dispositivo (no máximo 1×/min). */
  async ready() {
    if (!hasSupabase) return;
    const { data } = await supabase.auth.getSession();
    await syncTipLog(data.session?.user.id ?? null);
    await refresh();
  },
  clear(fixture: number) {
    delete store[fixture];
    commit(fixture);
  },
};

ledger.setResolver((id) => {
  const m = store[id]?.meta;
  return m ? { kickoff: m.ts, league: m.league } : null;
});

/** Adiado, cancelado ou abandonado: as tips ficam sem efeito. */
export const VOIDED = ['PST', 'CANC', 'ABD', 'AWD', 'WO'];

// ───────── Conta (Supabase) ─────────
// Tabela tip_logs: uma linha por utilizador e jogo, com o FixtureLog inteiro em JSON. Ao entrar junta o que está na
// conta com a cópia local; depois cada alteração sobe ao fim de uns segundos (ou ao sair da app) e, ao voltar, desce só
// o que mudou noutro dispositivo. As tips juntam-se pela chave "origem:mercado", por isso nunca ficam repetidas.

const SYNC_KEY = 'stakely_tiplog_sync';
interface Row {
  fixture: number;
  log: FixtureLog;
  updated_at: string;
}

const saved = readSync();
/** Conta a que pertence a cópia local; outra conta neste dispositivo não herda as tips. */
let owner: string | null = saved.user;
/** Hora do servidor da última linha descida ('' = descer tudo). */
let since = saved.user ? saved.since : '';
/** Jogos por subir (guardados também na cópia, para não se perderem ao fechar a app). */
const dirty = new Set<string>(saved.dirty);
let user: string | null = null;
let first: Promise<void> = Promise.resolve();
let busy: Promise<void> | null = null;
let lastPull = 0;
let timer: ReturnType<typeof setTimeout> | undefined;

function readSync(): { user: string | null; since: string; dirty: string[] } {
  try {
    const v = JSON.parse(localStorage.getItem(SYNC_KEY) ?? 'null');
    if (v && typeof v === 'object')
      return {
        user: typeof v.user === 'string' ? v.user : null,
        since: typeof v.since === 'string' ? v.since : '',
        dirty: Array.isArray(v.dirty) ? v.dirty.map(String) : [],
      };
  } catch {
    /* sem cópia */
  }
  return { user: null, since: '', dirty: [] };
}
function saveSync() {
  try {
    // O `since` só vale com a cópia inteira: sem ela, a próxima entrada desce tudo outra vez.
    localStorage.setItem(SYNC_KEY, JSON.stringify({ user: owner, since: cacheFull ? since : '', dirty: [...dirty] }));
  } catch {
    /* fica só nesta sessão */
  }
}

function touch(fixture: number | string) {
  dirty.add(String(fixture));
  saveSync();
  if (!user) return;
  clearTimeout(timer);
  timer = setTimeout(() => void push(), 5000);
}

async function push() {
  clearTimeout(timer);
  const u = user;
  if (!u || !dirty.size) return;
  const ids = [...dirty];
  dirty.clear();
  const up = ids.filter((id) => store[id]).map((id) => ({ user_id: u, fixture: +id, log: store[id], logged_at: new Date(store[id].at).toISOString() }));
  const gone = ids.filter((id) => !store[id]).map(Number);
  let failed = false;
  for (let i = 0; i < up.length && !failed; i += 100) failed = !!(await supabase.from('tip_logs').upsert(up.slice(i, i + 100), { onConflict: 'user_id,fixture' })).error;
  if (!failed && gone.length) failed = !!(await supabase.from('tip_logs').delete().eq('user_id', u).in('fixture', gone)).error;
  if (failed) {
    // Repetir não faz mal (a linha é substituída): tenta outra vez dentro de 1 minuto.
    ids.forEach((id) => dirty.add(id));
    if (user === u) timer = setTimeout(() => void push(), 60e3);
  }
  saveSync();
}

/** Desce da conta o que mudou e junta com a cópia local. Falso se não deu (sem rede, sessão trocada). */
async function pull(): Promise<boolean> {
  const u = user;
  if (!u) return false;
  lastPull = Date.now();
  const cut = new Date(Date.now() - KEEP_DAYS * 864e5).toISOString();
  // 5 min para trás: uma escrita que acabou depois da última leitura pode ter hora anterior (descer 2× não faz mal).
  const after = since ? new Date(Date.parse(since) - 5 * 60e3).toISOString() : '';
  const rows: Row[] = [];
  for (let from = 0; ; from += 1000) {
    let q = supabase.from('tip_logs').select('fixture, log, updated_at').eq('user_id', u).gte('logged_at', cut);
    if (after) q = q.gt('updated_at', after);
    const { data, error } = await q.order('updated_at').order('fixture').range(from, from + 999);
    if (error || user !== u) return false;
    rows.push(...(data as Row[]));
    if (data.length < 1000) break;
  }
  const next = { ...store };
  const seen = new Set<string>();
  let changed = false;
  let top = since;
  for (const r of rows) {
    if (r.updated_at > top) top = r.updated_at;
    if (!r.log || typeof r.log.at !== 'number' || !r.log.tips) continue;
    const id = String(r.fixture);
    seen.add(id);
    const local = next[id];
    const merged = local ? mergeLog(local, r.log) : r.log;
    if (!local || !same(local, merged)) {
      next[id] = merged;
      changed = true;
    }
    // Este dispositivo tinha mais (tips, resultado, odds de fecho): a conta fica com a junção.
    if (!same(merged, r.log)) dirty.add(id);
  }
  // Primeira vez nesta conta: o que só existe aqui (ex.: o histórico de antes de a conta guardar as tips) sobe.
  if (!since) for (const id of Object.keys(next)) if (!seen.has(id)) dirty.add(id);
  since = top;
  if (changed) {
    store = next;
    commit();
  }
  saveSync();
  return true;
}

function refresh(): Promise<void> {
  if (!user) return Promise.resolve();
  if (!busy && Date.now() - lastPull > 60e3)
    busy = first
      .then(pull)
      .then(push)
      .catch(() => {})
      .finally(() => (busy = null));
  return busy ?? Promise.resolve();
}

/** Liga o histórico à conta (null ao sair). Devolve quando a conta e a cópia local estiverem juntas. */
export function syncTipLog(uid: string | null): Promise<void> {
  if (!hasSupabase || uid === user) return first;
  user = uid;
  clearTimeout(timer);
  if (!uid) return (first = Promise.resolve());
  if (owner && owner !== uid) {
    // Cópia de outra conta neste dispositivo: não se mistura.
    store = {};
    dirty.clear();
    since = '';
    commit();
  }
  owner = uid;
  saveSync();
  first = (async () => {
    if (!(await pull())) return;
    await push();
    // Os jogos que saem do período saem também da conta.
    await supabase.from('tip_logs').delete().eq('user_id', uid).lt('logged_at', new Date(Date.now() - KEEP_DAYS * 864e5).toISOString());
  })().catch(() => {});
  return first;
}

if (typeof document !== 'undefined')
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') void push();
    else void refresh();
  });

/** A mesma tip vista em dois sítios: fica a 1ª aparição (prob., odd e minuto de entrada) e o estado mais recente. */
function mergeTip(a: LoggedTip, b: LoggedTip, bNewer: boolean): LoggedTip {
  const orig = b.t0 < a.t0 ? b : a;
  const [old, cur] = bNewer ? [a, b] : [b, a];
  return {
    ...cur,
    q0: orig.q0,
    m0: orig.m0,
    t0: orig.t0,
    settle: orig.settle,
    odd0: orig.odd0 ?? cur.odd0 ?? old.odd0,
    qMax: Math.max(a.qMax, b.qMax),
    o: cur.o ?? old.o,
    oc: cur.oc ?? old.oc,
    pc: cur.pc ?? old.pc,
  };
}

function mergeLog(a: FixtureLog, b: FixtureLog): FixtureLog {
  const bNewer = b.at > a.at;
  const tips = { ...a.tips };
  for (const t of Object.values(b.tips)) tips[t.id] = tips[t.id] ? mergeTip(tips[t.id], t, bNewer) : t;
  return {
    at: Math.max(a.at, b.at),
    ht: a.ht ?? b.ht,
    meta: a.meta ?? b.meta,
    clv: a.clv ?? b.clv,
    // Uma tip nova sem resultado reabre o jogo, para a próxima liquidação a fechar.
    done: (a.done || b.done) && Object.values(tips).every((t) => t.o) ? true : undefined,
    tips,
  };
}

/** Igualdade por valor (o jsonb muda a ordem das chaves; campos undefined contam como ausentes). */
function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  const x = a as Record<string, unknown>;
  const y = b as Record<string, unknown>;
  const kx = Object.keys(x).filter((k) => x[k] !== undefined);
  const ky = Object.keys(y).filter((k) => y[k] !== undefined);
  return kx.length === ky.length && kx.every((k) => same(x[k], y[k]));
}

export function useAllTipLogs(): Record<string, FixtureLog> {
  return useSyncExternalStore(
    (f) => (subs.add(f), () => subs.delete(f)),
    () => store,
  );
}

export function useTipLog(fixture: number): FixtureLog | undefined {
  return useSyncExternalStore(
    (f) => (subs.add(f), () => subs.delete(f)),
    () => store[fixture],
  );
}

// ───────── Liquidação ─────────

export type Outcome = 'won' | 'lost' | 'open' | 'void';

const scored = (e: NonNullable<Fixture['events']>[number]) => e.type === 'Goal' && e.detail !== 'Missed Penalty';
const at = (e: { time: { elapsed: number; extra: number | null } }) => e.time.elapsed + (e.time.extra ?? 0) / 100;
const norm = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z\s.-]/g, '')
    .trim();
/** Mesmo jogador: pelo id, ou pelo apelido na mesma equipa (alguns eventos não trazem ids). */
const samePlayer = (s: Extract<Settle, { t: 'player' }>, e: NonNullable<Fixture['events']>[number]) => {
  if (e.team.id !== s.team) return false;
  if (s.id != null && e.player.id != null) return s.id === e.player.id;
  const a = norm(s.name).split(/[\s.]+/).pop();
  const b = norm(e.player.name ?? '').split(/[\s.]+/).pop();
  return !!a && a === b;
};
const statSum = (f: Fixture, type: string) => {
  const v = (f.statistics ?? []).map((t) => Number(t.statistics.find((s) => s.type === type)?.value ?? NaN));
  return v.length === 2 && v.every((x) => !isNaN(x)) ? v[0] + v[1] : null;
};
/** Estatística de uma só equipa (0 quando a API a omite, null sem estatísticas). */
const statOf = (f: Fixture, side: Side, type: string) => {
  const t = (f.statistics ?? []).find((x) => x.team.id === f.teams[side].id);
  if (!t) return null;
  const v = Number(t.statistics.find((s) => s.type === type)?.value ?? 0);
  return isNaN(v) ? 0 : v;
};
/** Cartões de uma equipa (ou de todas, side = null) num intervalo de minutos; cai na estatística sem eventos. */
const cardsOf = (f: Fixture, side: Side | null, half: 0 | 1 | 2) => {
  const ev = (f.events ?? []).filter((e) => e.type === 'Card' && (side == null || e.team.id === f.teams[side].id) && (half === 0 || (half === 1 ? e.time.elapsed <= 45 : e.time.elapsed > 45)));
  if (ev.length || half) return ev.length;
  if (side == null) return (statSum(f, 'Yellow Cards') ?? 0) + (statSum(f, 'Red Cards') ?? 0);
  return (statOf(f, side, 'Yellow Cards') ?? 0) + (statOf(f, side, 'Red Cards') ?? 0);
};

export function settle(s: Settle | null, f: Fixture, log?: FixtureLog): Outcome {
  if (!s) return 'void';
  const st = f.fixture.status.short;
  const done = isFinished(f);
  const firstHalf = st === '1H';
  const past1h = !['NS', 'TBD', '1H', 'PST', 'CANC'].includes(st);
  const ev = f.events ?? [];
  const minute = f.fixture.status.elapsed ?? 0;
  // Golos aos 90' (prolongamento não conta para estes mercados).
  const g = done && f.score.fulltime.home != null ? f.score.fulltime : f.goals;
  const gh = g.home ?? 0;
  const ga = g.away ?? 0;

  switch (s.t) {
    case 'result': {
      if (s.half) {
        if (!past1h) return 'open';
        const h = f.score.halftime.home ?? (st === 'HT' ? f.goals.home : null);
        const a = f.score.halftime.away ?? (st === 'HT' ? f.goals.away : null);
        if (h == null || a == null) return 'void';
        return (s.pick === 'home' ? h > a : s.pick === 'away' ? a > h : h === a) ? 'won' : 'lost';
      }
      if (!done) return 'open';
      const r = gh > ga ? 'home' : gh < ga ? 'away' : 'draw';
      const ok = s.pick === r || (s.pick === '1X' && r !== 'away') || (s.pick === 'X2' && r !== 'home') || (s.pick === '12' && r !== 'draw');
      return ok ? 'won' : 'lost';
    }
    case 'btts': {
      const both = gh > 0 && ga > 0;
      if (both) return s.yes ? 'won' : 'lost';
      return done ? (s.yes ? 'lost' : 'won') : 'open';
    }
    case 'count': {
      const half = /1h/.test(s.what);
      const ht = f.score.halftime;
      // Golos ao intervalo de cada equipa (no intervalo ou depois); na 1ª parte ainda a decorrer, os atuais.
      const htOf = (side: Side) => (past1h ? ht[side] : firstHalf ? f.goals[side] ?? 0 : 0);
      let n: number | null;
      switch (s.what) {
        case 'goals':
          n = gh + ga;
          break;
        case 'goals_home':
          n = gh;
          break;
        case 'goals_away':
          n = ga;
          break;
        case 'goals1h':
          n = past1h && ht.home != null ? (ht.home ?? 0) + (ht.away ?? 0) : ev.filter((e) => scored(e) && e.time.elapsed <= 45).length || (firstHalf ? (f.goals.home ?? 0) + (f.goals.away ?? 0) : 0);
          break;
        case 'goals1h_home':
        case 'goals1h_away':
          n = htOf(s.what === 'goals1h_home' ? 'home' : 'away');
          break;
        case 'goals2h':
          n = !past1h ? 0 : ht.home == null || ht.away == null ? null : gh + ga - ht.home - ht.away;
          break;
        case 'goals2h_home':
        case 'goals2h_away': {
          const side = s.what === 'goals2h_home' ? 'home' : 'away';
          n = !past1h ? 0 : ht[side] == null ? null : (side === 'home' ? gh : ga) - ht[side]!;
          break;
        }
        case 'corners':
          n = statSum(f, 'Corner Kicks');
          break;
        case 'corners1h':
          n = firstHalf ? statSum(f, 'Corner Kicks') : log?.ht ?? null;
          break;
        case 'corners2h': {
          const all = statSum(f, 'Corner Kicks');
          n = !past1h ? 0 : all == null || log?.ht == null ? null : all - log.ht;
          break;
        }
        case 'corners_home':
        case 'corners_away':
          n = statOf(f, s.what === 'corners_home' ? 'home' : 'away', 'Corner Kicks');
          break;
        case 'cards':
          n = cardsOf(f, null, 0);
          break;
        case 'cards1h':
          n = cardsOf(f, null, 1);
          break;
        case 'cards2h':
          n = cardsOf(f, null, 2);
          break;
        default:
          n = cardsOf(f, s.what === 'cards_home' ? 'home' : 'away', 0);
      }
      const closed = half ? past1h : done;
      if (n == null) return closed ? 'void' : 'open';
      if (n > s.line) return s.over ? 'won' : 'lost';
      return closed ? (s.over ? 'lost' : 'won') : 'open';
    }
    case 'diff': {
      const [a, b] = s.what === 'corners' ? [statOf(f, s.side, 'Corner Kicks'), statOf(f, s.side === 'home' ? 'away' : 'home', 'Corner Kicks')] : [cardsOf(f, s.side, 0), cardsOf(f, s.side === 'home' ? 'away' : 'home', 0)];
      if (!done) return 'open';
      if (a == null || b == null) return 'void';
      return a - b + s.h > 0 ? 'won' : 'lost';
    }
    case 'next': {
      const next = ev.filter((e) => scored(e) && e.time.elapsed > s.from).sort((a, b) => at(a) - at(b))[0];
      if (!next) return done ? (s.side === 'none' ? 'won' : 'lost') : 'open';
      if (s.side === 'none') return 'lost';
      return next.team.id === f.teams[s.side].id ? 'won' : 'lost';
    }
    case 'window': {
      const inWin = (e: (typeof ev)[number]) =>
        scored(e) && e.time.elapsed > s.from && (s.to >= 90 ? true : s.to === 45 ? e.time.elapsed <= 45 : e.time.elapsed <= s.to) && (s.side === 'any' || e.team.id === f.teams[s.side].id);
      if (ev.some(inWin)) return 'won';
      const over = done || (s.to === 45 ? past1h : !firstHalf && st !== 'HT' && minute > s.to);
      return over ? 'lost' : 'open';
    }
    case 'player': {
      const hit = ev.find((e) => samePlayer(s, e) && e.time.elapsed > s.from && (s.ev === 'goal' ? scored(e) && e.detail !== 'Own Goal' : e.type === 'Card'));
      if (hit) return s.ev === 'card' && /^red card$/i.test(hit.detail) ? 'lost' : 'won';
      return done ? 'lost' : 'open';
    }
  }
}
