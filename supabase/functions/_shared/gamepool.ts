// Craques — o pool de jogadores de onde saem as cartas, montado com as estatísticas reais da época
// (API-Football `players`, 20 jogadores por pedido). Uma liga de cada vez, aos bocados de 8 páginas, e só
// enquanto o dia vai abaixo de metade do teto da API, com um teto próprio de POOL_DAILY pedidos por dia:
// nunca tira quota ao resto do site. Cada liga é refeita de 7 em 7 dias (≈300 pedidos por semana para as
// 8 ligas), por isso as cartas são "vivas": o OVR sobe e desce com a forma do jogador. Avança pelo `state` do jogo
// e por um cron a cada minuto (ação `poolTick`, migração 0010). Com as ligas em dia, vai buscando também o plantel
// inteiro de cada clube (`players/squads`, um pedido por clube de 7 em 7 dias, no mesmo teto): os suplentes que ainda
// não jogaram não aparecem nas estatísticas, e a carreira de treinador precisa deles. Por cima disto, as notas do
// EA SPORTS FC (`eafc.ts`, fora da quota da API): quem lá estiver fica com o OVR e os atributos da EA.
import { admin, callApi, usageToday } from './apifootball.ts';
import { applyEa, eaDue, eaFetchStep, eaKey, indexOf, type EaIndex, type EaRow, type EaState } from './eafc.ts';
import {
  bestLineup,
  LEAGUES,
  naturalStyle,
  POS_ORDER,
  rarityOf,
  type Formation,
  type Player,
  type Pos,
  type Rarity,
  type SeasonStats,
  type Style,
} from './gamecore.ts';

const POOL_KEY = 'game:pool';
const LOCK_KEY = 'game:pool:lock';
const squadKey = (team: number) => `game:squad:${team}`;
/** De quanto em quanto tempo se volta a buscar o plantel de cada clube. */
const SQUAD_MS = 7 * 86400_000;
const CLUBS_KEY = 'game:clubs';
const rawKey = (league: number, hist = false) => `game:${hist ? 'hraw' : 'raw'}:${league}`;
const PAGES_PER_STEP = 8;
const PAUSE_MS = 400;
const POOL_DAILY = 2000;
const REFRESH_MS = 7 * 86400_000;
const LOCK_MS = 3 * 60_000;
/** Depois de um erro da API, só se tenta outra vez daqui a 15 minutos. */
const RETRY_MS = 15 * 60_000;
/** Jogadores não atualizados há mais do que isto (mudaram para uma liga fora do jogo) deixam de sair nos packs e nos onzes da IA. */
export const FRESH_DAYS = 45;
/** Uma época com menos jogadores do que isto ainda vai no início: usa-se a anterior. */
const MIN_PLAYERS = 100;
/** Abaixo disto de pedidos ainda disponíveis no plano (segundo a própria API), o pool não gasta nenhum. */
const MIN_REMAINING = 1500;

interface LeagueState {
  season: number;
  /** Próxima página a pedir; 0 quando não há nenhuma volta a decorrer. */
  next: number;
  total: number;
  builtAt: string | null;
  count: number;
  /** Nesta volta já se passou para a época anterior. */
  fallback?: boolean;
  /** Volta à época anterior a decorrer (para a forma de longo prazo do OVR). */
  hist?: { season: number; next: number; total: number };
  /** Época anterior já guardada em `game:hist:{liga}:{época}`. */
  histSeason?: number;
}
interface PoolState {
  leagues: Record<string, LeagueState>;
  /** Pedidos feitos hoje pelo pool (dia UTC, como o `api_usage`). */
  day?: string;
  calls?: number;
  retryAt?: string;
  /** Quando foi buscado o plantel de cada clube (id → ISO). */
  squads?: Record<string, string>;
  /** Próxima vez em que algum plantel fica velho (sem o campo: ver já). */
  sqDue?: string;
  /** Notas da EA: quando foi buscada cada liga. */
  ea?: EaState;
}

/** Jogador do plantel de um clube, como vem de `players/squads` (sem estatísticas). */
export interface SquadPlayer {
  id: number;
  n: string;
  age: number | null;
  pos: Pos;
  ph: string | null;
}
interface ApiSquad {
  players?: { id?: number; name?: string; age?: number | null; position?: string | null; photo?: string | null }[];
}
const SQUAD_POS: Record<string, Pos> = { Goalkeeper: 'GR', Defender: 'DEF', Midfielder: 'MED', Attacker: 'AV' };

/** O plantel inteiro de um clube, se o pool já o foi buscar. */
export async function clubSquad(team: number): Promise<SquadPlayer[] | null> {
  const { data } = await admin.from('api_cache').select('data').eq('key', squadKey(team)).maybeSingle();
  return (data?.data as { players?: SquadPlayer[] } | null)?.players ?? null;
}

/** O mínimo de cada jogador que interessa para as contas (só quem jogou pelo menos 90 minutos). */
interface Raw {
  id: number;
  name: string;
  photo: string | null;
  nat: string | null;
  age: number | null;
  team: number;
  teamName: string;
  logo: string | null;
  pos: Pos;
  min: number;
  apps: number;
  rating: number | null;
  g: number;
  a: number;
  son: number;
  kp: number;
  acc: number | null;
  tk: number;
  int: number;
  blk: number;
  dt: number;
  dw: number;
  dr: number;
  sv: number;
  gc: number;
  cap: 0 | 1;
}

interface ApiPlayer {
  player?: { id?: number; name?: string; age?: number | null; nationality?: string | null; photo?: string | null };
  statistics?: {
    team?: { id?: number; name?: string; logo?: string | null };
    league?: { id?: number | null };
    games?: { appearences?: number | null; minutes?: number | null; position?: string | null; rating?: string | null; captain?: boolean | null };
    shots?: { on?: number | null };
    goals?: { total?: number | null; conceded?: number | null; assists?: number | null; saves?: number | null };
    passes?: { key?: number | null; accuracy?: number | string | null };
    tackles?: { total?: number | null; blocks?: number | null; interceptions?: number | null };
    duels?: { total?: number | null; won?: number | null };
    dribbles?: { success?: number | null };
  }[];
}

/** Linha da tabela `game_players`. */
export interface DbPlayer {
  id: number;
  name: string;
  photo: string | null;
  nat: string;
  nat_code: string | null;
  age: number | null;
  club_id: number;
  club: string;
  club_logo: string | null;
  league: number;
  pos: Pos;
  ovr: number;
  attrs: number[];
  rarity: number;
  stats: SeasonStats | null;
  updated_at?: string;
}

export const toPlayer = (r: DbPlayer): Player => ({
  id: r.id,
  name: r.name,
  photo: r.photo,
  nat: r.nat,
  natCode: r.nat_code,
  age: r.age,
  clubId: r.club_id,
  club: r.club,
  clubLogo: r.club_logo,
  league: r.league,
  pos: r.pos,
  ovr: r.ovr,
  attrs: r.attrs,
  rarity: r.rarity as Rarity,
  stats: r.stats,
});

/** Clube real, adversário dos desafios: o melhor onze com os jogadores que lá jogam, na tática e estilo que lhe ficam melhor. */
export interface AiClub {
  id: number;
  name: string;
  logo: string | null;
  league: number;
  ovr: number;
  f: Formation;
  s: Style;
  /** Ids dos 11 jogadores, pela ordem dos lugares da tática. */
  xi: number[];
}

export interface PoolStatus {
  ready: boolean;
  done: number;
  total: number;
  /** Ligas com cartas (os packs de liga só aparecem para estas). */
  built: number[];
  /** Jogadores no pool, para a coleção mostrar "X de Y". */
  players: number;
  building: { league: number; page: number; pages: number } | null;
  stale: boolean;
}

/**
 * Época a usar para cada liga. As europeias vão de agosto a maio e o Brasileirão do início do ano a dezembro; a
 * época nova só entra quando já leva umas 6 jornadas (outubro e junho), porque com 2 ou 3 jogos a nota média ainda
 * é quase só sorte. Se mesmo assim houver poucos jogadores com minutos, `poolStep` volta à anterior sozinho.
 */
/** Ligas que jogam de janeiro a dezembro (Brasil, Argentina). */
const CALENDAR_YEAR = new Set([71, 128]);
export function poolSeason(league: number, now = new Date()) {
  const y = now.getUTCFullYear();
  const m = now.getUTCMonth();
  if (CALENDAR_YEAR.has(league)) return m >= 5 ? y : y - 1;
  return m >= 9 ? y : y - 1;
}

const today = () => new Date().toISOString().slice(0, 10);

async function loadState(): Promise<PoolState> {
  const { data } = await admin.from('api_cache').select('data').eq('key', POOL_KEY).maybeSingle();
  const s = (data?.data ?? {}) as Partial<PoolState>;
  return { leagues: s.leagues ?? {}, day: s.day, calls: s.calls ?? 0, retryAt: s.retryAt, squads: s.squads ?? {}, sqDue: s.sqDue, ea: s.ea };
}
const saveState = (s: PoolState) => admin.from('api_cache').upsert({ key: POOL_KEY, data: s, fetched_at: new Date().toISOString() });

/** Só um passo de cada vez em todo o servidor. Um cadeado com mais de 3 minutos é de uma função que morreu a meio. */
async function lock(): Promise<boolean> {
  const at = new Date();
  const { error } = await admin.from('api_cache').insert({ key: LOCK_KEY, data: {}, fetched_at: at.toISOString() });
  if (!error) return true;
  const { data } = await admin.from('api_cache').delete().eq('key', LOCK_KEY).lt('fetched_at', new Date(at.getTime() - LOCK_MS).toISOString()).select('key');
  if (!data?.length) return false;
  const { error: again } = await admin.from('api_cache').insert({ key: LOCK_KEY, data: {}, fetched_at: at.toISOString() });
  return !again;
}
const unlock = () => admin.from('api_cache').delete().eq('key', LOCK_KEY);

export async function poolStatus(): Promise<PoolStatus> {
  const state = await loadState();
  const now = Date.now();
  let done = 0;
  let stale = false;
  let building: PoolStatus['building'] = null;
  for (const l of LEAGUES) {
    const st = state.leagues[l.id];
    if (st?.builtAt) done++;
    if (!st?.builtAt || now - Date.parse(st.builtAt) > REFRESH_MS) stale = true;
    if (st && st.next > 0) building = { league: l.id, page: st.next - 1, pages: st.total };
  }
  if (!state.sqDue || Date.parse(state.sqDue) <= now) stale = true;
  // À espera depois de um erro, ou já gastou o teto de hoje: não vale a pena acordar o passo.
  if ((state.retryAt && Date.parse(state.retryAt) > now) || (state.day === today() && (state.calls ?? 0) >= POOL_DAILY)) stale = false;
  // A EA não conta para a quota: uma liga devida acorda o passo na mesma.
  if (eaDue(state.ea, LEAGUES.map((l) => l.id), now) != null) stale = true;
  const built = LEAGUES.filter((l) => (state.leagues[l.id]?.count ?? 0) > 0).map((l) => l.id);
  const players = built.reduce((s, id) => s + state.leagues[id].count, 0);
  return { ready: built.length > 0, done, total: LEAGUES.length, built, players, building, stale };
}

/**
 * Trabalho a fazer: a volta que vai a meio; depois uma liga nunca feita (pela ordem de LEAGUES); depois a mais antiga
 * com mais de 7 dias. Em cada liga, a época anterior vem primeiro, uma vez por época (`hist`).
 */
function target(state: PoolState): { id: number; hist: boolean } | null {
  const now = Date.now();
  const ids = LEAGUES.map((l) => l.id);
  const job = (id: number) => ({ id, hist: (state.leagues[id]?.histSeason ?? 0) !== poolSeason(id) - 1 });
  const histGoing = ids.find((id) => (state.leagues[id]?.hist?.next ?? 0) > 0);
  if (histGoing != null) return { id: histGoing, hist: true };
  const going = ids.find((id) => (state.leagues[id]?.next ?? 0) > 0);
  if (going != null) return { id: going, hist: false };
  const never = ids.find((id) => !state.leagues[id]?.builtAt);
  if (never != null) return job(never);
  const old = ids
    .filter((id) => now - Date.parse(state.leagues[id].builtAt!) > REFRESH_MS)
    .sort((a, b) => Date.parse(state.leagues[a].builtAt!) - Date.parse(state.leagues[b].builtAt!));
  return old.length ? job(old[0]) : null;
}

type Call = (path: string, params: Record<string, string | number>) => ReturnType<typeof callApi>;

/**
 * Um passo do pool: até 8 páginas de uma liga. Primeiro a época anterior inteira (só minutos, nota e clube de cada
 * jogador, guardados de vez), depois a atual. Quando a atual acaba, junta as duas épocas e as classificações, calcula
 * OVR e atributos, grava os jogadores e refaz a lista de clubes da IA. Chamado em segundo plano pelo `state` do jogo,
 * sem nunca bloquear o utilizador.
 */
export async function poolStep(): Promise<void> {
  if (!(await lock())) return;
  try {
    const state = await loadState();
    // Notas da EA primeiro (uma liga por passo, de 7 em 7 dias): não gastam pedidos à API-Football.
    const ids = LEAGUES.map((l) => l.id);
    if (eaDue(state.ea, ids) != null) {
      const done = await eaFetchStep((state.ea ??= {}), ids);
      if (done) await admin.from('api_cache').upsert({ key: eaKey(done.league), data: { rows: done.rows }, fetched_at: new Date().toISOString() });
      await saveState(state);
      if (done) await reapplyEa(done.league);
      return;
    }
    if (state.retryAt && Date.parse(state.retryAt) > Date.now()) return;
    if (state.day !== today()) {
      state.day = today();
      state.calls = 0;
    }
    const [u, { data: usage }] = await Promise.all([usageToday(), admin.from('api_usage').select('remaining').eq('day', today()).maybeSingle()]);
    let budget = Math.min(PAGES_PER_STEP, Math.floor(u.limit / 2) - u.calls, POOL_DAILY - (state.calls ?? 0));
    // Segunda rede: o que a própria API diz que ainda resta no plano hoje, mesmo que o teto do servidor esteja mal posto.
    if (usage?.remaining != null && Number(usage.remaining) < MIN_REMAINING) budget = 0;
    if (budget <= 0) return;
    const job = target(state);

    // Pedidos espaçados (nunca uma rajada contra o limite por minuto da API) e contados no teto do pool.
    let made = 0;
    const call: Call = async (path, params) => {
      if (made++) await new Promise((ok) => setTimeout(ok, PAUSE_MS));
      budget--;
      state.calls = (state.calls ?? 0) + 1;
      return await callApi(path, params);
    };
    const failed = async (save: PromiseLike<unknown> | null) => {
      state.retryAt = new Date(Date.now() + RETRY_MS).toISOString();
      await Promise.all([saveState(state), save]);
    };

    if (job == null) {
      // Ligas em dia: planteis dos clubes, dos que nunca foram buscados ou já têm mais de 7 dias.
      const clubs = await aiClubs();
      const sq = state.squads ?? {};
      state.squads = sq;
      const old = (id: number) => !sq[id] || Date.now() - Date.parse(sq[id]) > SQUAD_MS;
      for (const k of clubs.filter((k) => old(k.id))) {
        if (budget <= 0) break;
        const r = await call('players/squads', { team: k.id });
        if (r.error || !r.data) return await failed(null);
        const t = ((r.data.response as ApiSquad[]) ?? [])[0];
        const players: SquadPlayer[] = (t?.players ?? []).flatMap((p) => {
          const pos = SQUAD_POS[p.position ?? ''];
          return p.id && p.name && pos ? [{ id: p.id, n: p.name, age: p.age ?? null, pos, ph: p.photo ?? null }] : [];
        });
        await admin.from('api_cache').upsert({ key: squadKey(k.id), data: { players }, fetched_at: new Date().toISOString() });
        sq[k.id] = new Date().toISOString();
      }
      state.retryAt = undefined;
      const left = clubs.filter((k) => old(k.id));
      const times = clubs.map((k) => Date.parse(sq[k.id]));
      state.sqDue = left.length ? undefined : new Date((clubs.length ? Math.min(...times) : Date.now()) + SQUAD_MS).toISOString();
      await saveState(state);
      return;
    }
    const id = job.id;

    if (job.hist) {
      const st: LeagueState = state.leagues[id] ?? { season: poolSeason(id), next: 0, total: 0, builtAt: null, count: 0 };
      state.leagues[id] = st;
      const h = st.hist && st.hist.next > 0 ? st.hist : { season: poolSeason(id) - 1, next: 1, total: 0 };
      st.hist = h;
      const rows: Raw[] = h.next > 1 ? await loadRaw(id, true) : [];
      while (budget > 0 && (h.total === 0 || h.next <= h.total)) {
        const r = await call('players', { league: id, season: h.season, page: h.next });
        if (r.error || !r.data) return await failed(h.next > 1 ? saveRaw(id, rows, true) : null);
        const list = (r.data.response as ApiPlayer[]) ?? [];
        h.total = Math.max(1, Number((r.data.paging as { total?: number } | null)?.total) || h.next);
        for (const p of list) {
          const x = toRaw(p, id);
          if (x) rows.push(x);
        }
        h.next++;
        if (!list.length) break;
      }
      state.retryAt = undefined;
      if (h.next <= h.total) {
        await Promise.all([saveState(state), saveRaw(id, rows, true)]);
        return;
      }
      // Época anterior completa: fica só o que o OVR precisa, de vez (já não muda).
      const hist: Hist = {};
      for (const r of rows) if (!hist[r.id] || hist[r.id][0] < r.min) hist[r.id] = [r.min, r.rating == null ? null : Math.round(r.rating * 100), r.team];
      await admin.from('api_cache').upsert({ key: histKey(id, h.season), data: hist, fetched_at: new Date().toISOString() });
      st.histSeason = h.season;
      st.hist = undefined;
      await Promise.all([saveState(state), deleteRaw(id, true)]);
      return;
    }

    const prev = state.leagues[id];
    const st: LeagueState =
      prev && prev.next > 0
        ? prev
        : { season: poolSeason(id), next: 1, total: 0, builtAt: prev?.builtAt ?? null, count: prev?.count ?? 0, histSeason: prev?.histSeason };
    state.leagues[id] = st;
    const raw: Raw[] = st.next > 1 ? await loadRaw(id) : [];
    let empty = false;
    // A última página só se pede com folga para as duas classificações que vêm logo a seguir.
    while (budget > 0 && (st.total === 0 || st.next < st.total || (st.next === st.total && budget >= 3))) {
      const r = await call('players', { league: id, season: st.season, page: st.next });
      if (r.error || !r.data) return await failed(st.next > 1 ? saveRaw(id, raw) : null);
      const list = (r.data.response as ApiPlayer[]) ?? [];
      if (st.next === 1 && !list.length) {
        // Época sem nada ainda: uma vez, tenta a anterior.
        if (!st.fallback) {
          st.season--;
          st.fallback = true;
          continue;
        }
        empty = true;
        break;
      }
      st.total = Math.max(1, Number((r.data.paging as { total?: number } | null)?.total) || st.next);
      for (const p of list) {
        const x = toRaw(p, id);
        if (x) raw.push(x);
      }
      st.next++;
    }
    state.retryAt = undefined;
    if (!empty && st.next <= st.total) {
      await Promise.all([saveState(state), saveRaw(id, raw)]);
      return;
    }

    // Liga completa (ou sem dados nenhuns).
    let rows: DbPlayer[] = [];
    if (!empty) {
      // Numa volta que caiu para a época anterior, essa já é a "época atual": não se conta duas vezes.
      const [hist, table] = await Promise.all([st.fallback ? ({} as Hist) : allHist(state), standings(id, st.season, call)]);
      rows = buildPlayers(id, st.season, raw, hist, table);
      applyEa(rows, await eaIndex());
    }
    if (rows.length < MIN_PLAYERS && !st.fallback && !empty) {
      // Início de época, ainda com poucos minutos: a volta recomeça já com a época anterior, que está completa.
      Object.assign(st, { season: st.season - 1, next: 1, total: 0, fallback: true });
      await Promise.all([saveState(state), deleteRaw(id)]);
      return;
    }
    for (let i = 0; i < rows.length; i += 500) {
      const { error } = await admin.from('game_players').upsert(rows.slice(i, i + 500));
      if (error) return await failed(saveRaw(id, raw));
    }
    state.leagues[id] = {
      season: st.season,
      next: 0,
      total: 0,
      builtAt: new Date().toISOString(),
      count: rows.length || st.count,
      histSeason: st.histSeason,
    };
    await Promise.all([saveState(state), deleteRaw(id)]);
    await rebuildClubs();
  } finally {
    await unlock();
  }
}

/** Época anterior de um jogador: minutos, nota (×100) e clube. */
type Hist = Record<string, [number, number | null, number]>;
const histKey = (league: number, season: number) => `game:hist:${league}:${season}`;

/** A época anterior de todas as ligas já guardadas: quem chegou de outra liga do jogo também traz o seu passado. */
async function allHist(state: PoolState): Promise<Hist> {
  const keys = LEAGUES.flatMap((l) => {
    const s = state.leagues[l.id]?.histSeason;
    return s ? [histKey(l.id, s)] : [];
  });
  if (!keys.length) return {};
  const { data } = await admin.from('api_cache').select('data').in('key', keys);
  const out: Hist = {};
  for (const row of data ?? [])
    for (const [id, h] of Object.entries(row.data as Hist)) if (!out[id] || out[id][0] < h[0]) out[id] = h;
  return out;
}

/**
 * Força de cada clube na liga, em pontos por jogo: os desta época, puxados para os da anterior enquanto ainda há
 * poucos jogos (a anterior vale 14 jornadas: manda até meio da época; um promovido parte do nível dos últimos). Dois
 * pedidos; a tabela anterior fica guardada de vez.
 */
async function standings(league: number, season: number, call: Call): Promise<Map<number, number>> {
  type Row = { team?: { id?: number }; points?: number; all?: { played?: number } };
  const parse = (resp: unknown) => {
    const out = new Map<number, [number, number]>();
    const groups = (resp as { league?: { standings?: Row[][] } }[] | null)?.[0]?.league?.standings ?? [];
    // Ligas com fase final (Bélgica, Escócia, Áustria...) trazem vários grupos: conta a primeira vez de cada clube.
    for (const g of groups) for (const r of g) if (r.team?.id && !out.has(r.team.id)) out.set(r.team.id, [n(r.points), n(r.all?.played)]);
    return out;
  };
  const prevKey = `game:stand:${league}:${season - 1}`;
  const { data: cached } = await admin.from('api_cache').select('data').eq('key', prevKey).maybeSingle();
  let prev: Map<number, [number, number]>;
  if (cached) prev = new Map(cached.data as [number, [number, number]][]);
  else {
    const r = await call('standings', { league, season: season - 1 });
    prev = r.data ? parse(r.data.response) : new Map();
    if (prev.size) await admin.from('api_cache').upsert({ key: prevKey, data: [...prev], fetched_at: new Date().toISOString() });
  }
  const r = await call('standings', { league, season });
  const cur = r.data ? parse(r.data.response) : new Map<number, [number, number]>();
  const ppg = (x: [number, number] | undefined) => (x && x[1] ? x[0] / x[1] : null);
  const prevVals = [...prev.values()].map(ppg).filter((x): x is number => x != null).sort((a, b) => a - b);
  const promoted = prevVals.length ? prevVals[Math.floor(prevVals.length * 0.15)] : 1.1;
  const out = new Map<number, number>();
  for (const id of new Set([...cur.keys(), ...prev.keys()])) {
    const c = cur.get(id);
    const p = ppg(prev.get(id)) ?? promoted;
    const played = c?.[1] ?? 0;
    out.set(id, ((ppg(c) ?? p) * played + p * 14) / (played + 14));
  }
  return out;
}

async function loadRaw(league: number, hist = false): Promise<Raw[]> {
  const { data } = await admin.from('api_cache').select('data').eq('key', rawKey(league, hist)).maybeSingle();
  return ((data?.data as { rows?: Raw[] } | null)?.rows ?? []) as Raw[];
}
const saveRaw = (league: number, rows: Raw[], hist = false) =>
  admin.from('api_cache').upsert({ key: rawKey(league, hist), data: { rows }, fetched_at: new Date().toISOString() });
const deleteRaw = (league: number, hist = false) => admin.from('api_cache').delete().eq('key', rawKey(league, hist));

// A API chama aos avançados "Attacker" numas épocas e "Forward" noutras: os dois contam.
const POS: Record<string, Pos> = { Goalkeeper: 'GR', Defender: 'DEF', Midfielder: 'MED', Attacker: 'AV', Forward: 'AV' };
const n = (v: unknown) => Number(v) || 0;
/** A API manda alguns nomes com entidades HTML (N&apos;Golo). */
const decode = (s: string) =>
  s
    .replace(/&apos;|&#0?39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .trim();

function toRaw(p: ApiPlayer, league: number): Raw | null {
  const id = p.player?.id;
  if (!id || !p.statistics?.length) return null;
  // A entrada da liga com mais minutos (quem mudou de clube dentro da liga tem duas).
  const entries = p.statistics.filter((s) => !s.league?.id || s.league.id === league);
  const s = (entries.length ? entries : p.statistics).reduce((a, b) => (n(b.games?.minutes) > n(a.games?.minutes) ? b : a));
  const min = n(s.games?.minutes);
  const pos = POS[s.games?.position ?? ''];
  if (min < 90 || !pos || !s.team?.id) return null;
  const rating = Number(s.games?.rating);
  const acc = Number(s.passes?.accuracy);
  return {
    id,
    name: decode(p.player?.name ?? '') || `Jogador ${id}`,
    photo: p.player?.photo ?? `https://media.api-sports.io/football/players/${id}.png`,
    nat: p.player?.nationality ?? null,
    age: Number(p.player?.age) || null,
    team: s.team.id,
    teamName: decode(s.team.name ?? ''),
    logo: s.team.logo ?? null,
    pos,
    min,
    apps: n(s.games?.appearences),
    rating: Number.isFinite(rating) && rating > 0 ? rating : null,
    g: n(s.goals?.total),
    a: n(s.goals?.assists),
    son: n(s.shots?.on),
    kp: n(s.passes?.key),
    // Às vezes vem o número de passes certos em vez da percentagem: aí não serve.
    acc: Number.isFinite(acc) && acc > 0 && acc <= 100 ? acc : null,
    tk: n(s.tackles?.total),
    int: n(s.tackles?.interceptions),
    blk: n(s.tackles?.blocks),
    dt: n(s.duels?.total),
    dw: n(s.duels?.won),
    dr: n(s.dribbles?.success),
    sv: n(s.goals?.saves),
    gc: n(s.goals?.conceded),
    cap: s.games?.captain ? 1 : 0,
  };
}

// ───────────── OVR e atributos ─────────────

/** OVR do melhor, do mediano e do pior de cada posição, por liga: as ligas mais fortes dão cartas mais altas. */
const TIERS: Record<number, [number, number, number]> = {
  39: [94, 72, 55],
  140: [94, 71, 55],
  135: [92, 70, 54],
  78: [92, 70, 54],
  61: [91, 68, 53],
  94: [89, 67, 52],
  88: [87, 66, 51],
  71: [88, 67, 52],
  40: [84, 64, 51],
  144: [85, 66, 51],
  203: [87, 67, 52],
  179: [84, 64, 50],
  197: [84, 65, 50],
  218: [83, 64, 50],
  128: [86, 66, 51],
  307: [88, 66, 51],
};
/**
 * Desvio de cada atributo por posição, para as cartas fazerem sentido à vista (um avançado não defende como um
 * central). Escolhidos para quase não mexer na força da linha principal de cada posição no motor.
 */
const OFFSETS: Record<Pos, number[]> = {
  GR: [0, 0, 0, 0, 0],
  DEF: [-16, -4, 2, 1, 0],
  MED: [-4, 3, -2, 0, 0],
  AV: [2, -2, -16, -1, 0],
};
/** Minutos "emprestados" à média da posição nos números por 90': com poucos jogos, ninguém é o melhor por acaso. */
const K = 270;

const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));
const mean = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0);

/** Percentil (0–1) de cada valor no grupo, com empates a meio; sem valor (null) fica a 0,5. */
function pct(xs: (number | null)[]): number[] {
  const idx = xs.map((x, i) => [x, i] as const).filter((e): e is readonly [number, number] => e[0] != null);
  const out = xs.map(() => 0.5);
  if (idx.length < 2) return out;
  idx.sort((a, b) => a[0] - b[0]);
  for (let i = 0; i < idx.length; ) {
    let j = i;
    while (j + 1 < idx.length && idx[j + 1][0] === idx[i][0]) j++;
    const p = (i + j) / 2 / (idx.length - 1);
    for (let k = i; k <= j; k++) out[idx[k][1]] = p;
    i = j + 1;
  }
  return out;
}
const avg = (...cols: number[][]) => cols[0].map((_, i) => mean(cols.map((c) => c[i])));

/**
 * OVR de cada jogador, em percentil dentro da posição na liga. Conta sobretudo a nota média (desta época e da
 * anterior, pesada pelos minutos: duas ou três jornadas não fazem nem desfazem ninguém), depois a força do clube na
 * tabela (um titular do primeiro joga contra melhores e ao lado de melhores) e quanto joga.
 */
function buildPlayers(league: number, season: number, raw: Raw[], hist: Hist, table: Map<number, number>): DbPlayer[] {
  const byId = new Map<number, Raw>();
  for (const r of raw) {
    const o = byId.get(r.id);
    if (!o || r.min > o.min) byId.set(r.id, r);
  }
  const all = [...byId.values()];
  const past = (r: Raw) => hist[r.id];
  // Entra quem já jogou 180 minutos esta época ou quem tem uma época anterior a sério e já se estreou nesta.
  let list = all.filter((r) => r.min >= 180 || (past(r)?.[0] ?? 0) >= 900);
  if (list.length < 120) list = all;
  if (!list.length) return [];

  // Nota média com encolhimento, tudo puxado para 6,7. A época anterior (até 3000 minutos) pesa mais no arranque e
  // vai perdendo peso até 0,6 aos 1800 minutos desta: seis jogos fracos não apagam uma época boa.
  const form = (r: Raw) => {
    const h = past(r);
    const w = 0.6 + 0.9 * Math.max(0, 1 - r.min / 1800);
    const hm = h && h[1] != null ? w * Math.min(h[0], 3000) : 0;
    const hr = h && h[1] != null ? h[1] / 100 : 0;
    return ((r.rating ?? 6.5) * r.min + hr * hm + 6.7 * 360) / (r.min + hm + 360);
  };
  const minutes = (r: Raw) => r.min + 0.6 * Math.min(past(r)?.[0] ?? 0, 3000);
  const maxMin = Math.max(...list.map(minutes), 1);

  // Força do clube: pontos por jogo na tabela, em desvios-padrão dentro da liga. Sem tabela, a nota média do plantel.
  let strength: (team: number) => number;
  const ppg = list.map((r) => table.get(r.team)).filter((x): x is number => x != null);
  if (table.size >= 6 && ppg.length > list.length / 2) {
    const vals = [...table.values()];
    const mu = mean(vals);
    const sd = Math.sqrt(mean(vals.map((x) => (x - mu) ** 2))) || 1;
    const low = Math.min(...vals);
    strength = (t) => clamp(((table.get(t) ?? low) - mu) / sd, -2.5, 2.5) * 0.13;
  } else {
    const teams = new Map<number, { s: number; m: number }>();
    for (const r of list) {
      if (r.rating == null) continue;
      const t = teams.get(r.team) ?? { s: 0, m: 0 };
      t.s += r.rating * r.min;
      t.m += r.min;
      teams.set(r.team, t);
    }
    const teamAvg = new Map([...teams].map(([id, t]) => [id, t.s / t.m]));
    const leagueAvg = mean([...teamAvg.values()]);
    strength = (t) => 0.5 * ((teamAvg.get(t) ?? leagueAvg) - leagueAvg);
  }
  const [top, med, low] = TIERS[league] ?? [86, 64, 50];
  const toOvr = (p: number) => Math.round(p < 0.5 ? low + (med - low) * (p / 0.5) ** 0.9 : med + (top - med) * ((p - 0.5) / 0.5) ** 1.8);
  const at = new Date().toISOString();

  const out: DbPlayer[] = [];
  for (const pos of POS_ORDER) {
    const g = list.filter((r) => r.pos === pos);
    if (!g.length) continue;
    const f = g.map(form);
    // A nota pesa quase tudo; jogar numa equipa melhor e jogar muito também contam.
    const score = g.map((r, i) => f[i] + strength(r.team) + 0.25 * (minutes(r) / maxMin));
    const ovr = pct(score).map(toOvr);
    const attrs = attributes(g, pos, ovr, maxMin, f);
    g.forEach((r, i) => {
      const nat = nation(r.nat);
      out.push({
        id: r.id,
        name: r.name,
        photo: r.photo,
        nat: nat.nat,
        nat_code: nat.code,
        age: r.age,
        club_id: r.team,
        club: r.teamName,
        club_logo: r.logo,
        league,
        pos,
        ovr: ovr[i],
        attrs: attrs[i],
        rarity: rarityOf(ovr[i]),
        stats: { season, apps: r.apps, min: r.min, goals: r.g, assists: r.a, rating: r.rating == null ? null : Math.round(r.rating * 100) / 100 },
        updated_at: at,
      });
    });
  }
  return out;
}

/** Cinco atributos (pela ordem de `attrLabels`) a partir dos números por 90', em percentil dentro da posição. */
function attributes(g: Raw[], pos: Pos, ovr: number[], maxMin: number, form: number[]): number[][] {
  const per90 = (f: (r: Raw) => number) => {
    const total = g.reduce((s, r) => s + f(r), 0);
    const mins = g.reduce((s, r) => s + r.min, 0);
    const mu = mins ? total / mins : 0;
    return g.map((r) => ((f(r) + mu * K) / (r.min + K)) * 90);
  };
  const acc = pct(g.map((r) => r.acc));
  const pForm = pct(form);
  let cols: number[][];
  if (pos === 'GR') {
    const lid = pct(g.map((r) => r.min)).map((x, i) => 0.7 * x + 0.3 * g[i].cap);
    cols = [pct(per90((r) => r.sv)), pct(per90((r) => r.gc).map((x) => -x)), acc, lid, pForm];
  } else {
    const goals = per90((r) => r.g);
    const on = per90((r) => r.son);
    const duel = pct(g.map((r) => (r.dw + 5) / (r.dt + 10)));
    cols = [
      pct(goals.map((x, i) => x + 0.25 * on[i])),
      avg(pct(per90((r) => r.kp)), pct(per90((r) => r.a)), pct(per90((r) => r.dr)), acc),
      avg(pct(per90((r) => r.tk + r.int + r.blk)), duel),
      avg(pct(per90((r) => r.dt)), duel, pct(g.map((r) => r.min / maxMin))),
      pForm,
    ];
  }
  const off = OFFSETS[pos];
  return g.map((_, i) => cols.map((c, k) => clamp(Math.round(ovr[i] + off[k] - 12 + 24 * c[i]), 25, 99)));
}

/** Todas as ligas da EA já guardadas (quem mudou de liga também se encontra). */
export async function eaIndex(): Promise<EaIndex> {
  const { data } = await admin.from('api_cache').select('data').like('key', 'game:ea:%');
  return indexOf((data ?? []).flatMap((d: { data: unknown }) => ((d.data as { rows?: EaRow[] } | null)?.rows ?? []) as EaRow[]));
}

/** O índice da EA, só se a liga do clube já tem notas (senão ainda não se sabe quem é quem). */
export async function eaFor(league: number): Promise<EaIndex | null> {
  const { data } = await admin.from('api_cache').select('key').eq('key', eaKey(league)).maybeSingle();
  return data ? await eaIndex() : null;
}

/** Notas da EA acabadas de chegar para uma liga: passam já para os jogadores dela que estão no pool. */
async function reapplyEa(league: number) {
  const rows: DbPlayer[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await admin.from('game_players').select('*').eq('league', league).order('id').range(from, from + 999);
    if (error || !data?.length) break;
    rows.push(...(data as DbPlayer[]));
    if (data.length < 1000) break;
  }
  const changed = applyEa(rows, await eaIndex());
  for (let i = 0; i < changed.length; i += 500) {
    const { error } = await admin.from('game_players').upsert(changed.slice(i, i + 500));
    if (error) return console.error('eafc upsert', error.message);
  }
  if (changed.length) await rebuildClubs();
}

// ───────────── Clubes da IA ─────────────

async function rebuildClubs() {
  const since = new Date(Date.now() - FRESH_DAYS * 86400_000).toISOString();
  const rows: DbPlayer[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await admin.from('game_players').select('*').gt('updated_at', since).order('id').range(from, from + 999);
    if (error || !data?.length) break;
    rows.push(...(data as DbPlayer[]));
    if (data.length < 1000) break;
  }
  const byClub = new Map<number, Player[]>();
  for (const r of rows) {
    const list = byClub.get(r.club_id) ?? [];
    list.push(toPlayer(r));
    byClub.set(r.club_id, list);
  }
  const clubs: AiClub[] = [];
  for (const [id, ps] of byClub) {
    if (ps.length < 14) continue;
    const best = bestLineup(ps.map((p) => ({ p })));
    if (!best.rating.complete) continue;
    const leagues = new Map<number, number>();
    for (const p of ps) leagues.set(p.league, (leagues.get(p.league) ?? 0) + 1);
    clubs.push({
      id,
      name: ps[0].club,
      logo: ps[0].clubLogo,
      league: [...leagues].sort((a, b) => b[1] - a[1])[0][0],
      ovr: best.rating.ovr,
      f: best.formation,
      s: naturalStyle(best.rating),
      xi: best.xi.map((c) => c!.p.id),
    });
  }
  clubs.sort((a, b) => a.league - b.league || b.ovr - a.ovr);
  await admin.from('api_cache').upsert({ key: CLUBS_KEY, data: { clubs }, fetched_at: new Date().toISOString() });
}

export async function aiClubs(): Promise<AiClub[]> {
  const { data } = await admin.from('api_cache').select('data').eq('key', CLUBS_KEY).maybeSingle();
  return (data?.data as { clubs?: AiClub[] } | null)?.clubs ?? [];
}

// ───────────── Nacionalidades ─────────────

/** Nome em inglês (como vem da API) | nome em português | código da bandeira (flagcdn). */
const NATIONS =
  'Portugal|Portugal|pt;Spain|Espanha|es;France|França|fr;Germany|Alemanha|de;Italy|Itália|it;England|Inglaterra|gb-eng;' +
  'Scotland|Escócia|gb-sct;Wales|País de Gales|gb-wls;Northern Ireland|Irlanda do Norte|gb-nir;Ireland|Irlanda|ie;' +
  'Republic of Ireland|Irlanda|ie;Netherlands|Países Baixos|nl;Belgium|Bélgica|be;Switzerland|Suíça|ch;Austria|Áustria|at;' +
  'Denmark|Dinamarca|dk;Sweden|Suécia|se;Norway|Noruega|no;Finland|Finlândia|fi;Iceland|Islândia|is;Poland|Polónia|pl;' +
  'Czech Republic|Chéquia|cz;Czechia|Chéquia|cz;Slovakia|Eslováquia|sk;Hungary|Hungria|hu;Romania|Roménia|ro;' +
  'Bulgaria|Bulgária|bg;Greece|Grécia|gr;Turkey|Turquia|tr;Türkiye|Turquia|tr;Croatia|Croácia|hr;Serbia|Sérvia|rs;' +
  'Slovenia|Eslovénia|si;Bosnia and Herzegovina|Bósnia|ba;Bosnia & Herzegovina|Bósnia|ba;Bosnia|Bósnia|ba;' +
  'Montenegro|Montenegro|me;North Macedonia|Macedónia do Norte|mk;FYR Macedonia|Macedónia do Norte|mk;' +
  'Macedonia|Macedónia do Norte|mk;Albania|Albânia|al;Kosovo|Kosovo|xk;Ukraine|Ucrânia|ua;Russia|Rússia|ru;' +
  'Belarus|Bielorrússia|by;Georgia|Geórgia|ge;Armenia|Arménia|am;Azerbaijan|Azerbaijão|az;Moldova|Moldávia|md;' +
  'Lithuania|Lituânia|lt;Latvia|Letónia|lv;Estonia|Estónia|ee;Luxembourg|Luxemburgo|lu;Cyprus|Chipre|cy;Malta|Malta|mt;' +
  'Israel|Israel|il;Kazakhstan|Cazaquistão|kz;Faroe Islands|Ilhas Faroé|fo;Andorra|Andorra|ad;Liechtenstein|Liechtenstein|li;' +
  'Gibraltar|Gibraltar|gi;San Marino|San Marino|sm;Brazil|Brasil|br;Argentina|Argentina|ar;Uruguay|Uruguai|uy;' +
  'Colombia|Colômbia|co;Chile|Chile|cl;Peru|Peru|pe;Ecuador|Equador|ec;Paraguay|Paraguai|py;Venezuela|Venezuela|ve;' +
  'Bolivia|Bolívia|bo;Mexico|México|mx;USA|Estados Unidos|us;United States|Estados Unidos|us;Canada|Canadá|ca;' +
  'Costa Rica|Costa Rica|cr;Honduras|Honduras|hn;Panama|Panamá|pa;Jamaica|Jamaica|jm;Haiti|Haiti|ht;' +
  'Guatemala|Guatemala|gt;El Salvador|El Salvador|sv;Cuba|Cuba|cu;Dominican Republic|República Dominicana|do;' +
  'Trinidad and Tobago|Trindade e Tobago|tt;Curacao|Curaçau|cw;Curaçao|Curaçau|cw;Suriname|Suriname|sr;Guyana|Guiana|gy;' +
  'Nicaragua|Nicarágua|ni;Martinique|Martinica|mq;Guadeloupe|Guadalupe|gp;French Guiana|Guiana Francesa|gf;' +
  'Morocco|Marrocos|ma;Algeria|Argélia|dz;Tunisia|Tunísia|tn;Egypt|Egito|eg;Libya|Líbia|ly;Nigeria|Nigéria|ng;Ghana|Gana|gh;' +
  'Senegal|Senegal|sn;Ivory Coast|Costa do Marfim|ci;Côte d\'Ivoire|Costa do Marfim|ci;Cote D\'Ivoire|Costa do Marfim|ci;' +
  'Cameroon|Camarões|cm;Mali|Mali|ml;Burkina Faso|Burkina Faso|bf;Guinea|Guiné|gn;Guinea-Bissau|Guiné-Bissau|gw;' +
  'Equatorial Guinea|Guiné Equatorial|gq;Cape Verde|Cabo Verde|cv;Cape Verde Islands|Cabo Verde|cv;Angola|Angola|ao;' +
  'Mozambique|Moçambique|mz;Sao Tome and Principe|São Tomé e Príncipe|st;Congo DR|RD Congo|cd;DR Congo|RD Congo|cd;' +
  'Congo|Congo|cg;Gabon|Gabão|ga;Benin|Benim|bj;Togo|Togo|tg;Gambia|Gâmbia|gm;Sierra Leone|Serra Leoa|sl;Liberia|Libéria|lr;' +
  'Mauritania|Mauritânia|mr;Niger|Níger|ne;Chad|Chade|td;Central African Republic|República Centro-Africana|cf;' +
  'South Africa|África do Sul|za;Zambia|Zâmbia|zm;Zimbabwe|Zimbabué|zw;Kenya|Quénia|ke;Uganda|Uganda|ug;Tanzania|Tanzânia|tz;' +
  'Ethiopia|Etiópia|et;Sudan|Sudão|sd;Madagascar|Madagáscar|mg;Comoros|Comores|km;Burundi|Burundi|bi;Rwanda|Ruanda|rw;' +
  'Namibia|Namíbia|na;Malawi|Malawi|mw;Eritrea|Eritreia|er;Mauritius|Maurícia|mu;Japan|Japão|jp;Korea Republic|Coreia do Sul|kr;' +
  'South Korea|Coreia do Sul|kr;Korea DPR|Coreia do Norte|kp;China|China|cn;China PR|China|cn;Australia|Austrália|au;' +
  'New Zealand|Nova Zelândia|nz;Iran|Irão|ir;Iraq|Iraque|iq;Saudi Arabia|Arábia Saudita|sa;Qatar|Catar|qa;' +
  'United Arab Emirates|Emirados Árabes Unidos|ae;Jordan|Jordânia|jo;Syria|Síria|sy;Lebanon|Líbano|lb;Palestine|Palestina|ps;' +
  'Uzbekistan|Usbequistão|uz;Indonesia|Indonésia|id;Philippines|Filipinas|ph;Thailand|Tailândia|th;Vietnam|Vietname|vn;' +
  'India|Índia|in;Kyrgyzstan|Quirguistão|kg;Tajikistan|Tajiquistão|tj;Oman|Omã|om;Bahrain|Barém|bh;Kuwait|Kuwait|kw;' +
  'Malaysia|Malásia|my;Singapore|Singapura|sg;Hong Kong|Hong Kong|hk;New Caledonia|Nova Caledónia|nc';
const NAT = new Map(
  NATIONS.split(';').map((s) => {
    const [en, pt, code] = s.split('|');
    return [en.toLowerCase(), { nat: pt, code }] as const;
  }),
);
/** Nacionalidade em português e a bandeira; uma que não está na lista fica com o nome original e sem bandeira. */
export function nation(en: string | null | undefined): { nat: string; code: string | null } {
  const k = (en ?? '').trim();
  if (!k) return { nat: '', code: null };
  return NAT.get(k.toLowerCase()) ?? { nat: k, code: null };
}
