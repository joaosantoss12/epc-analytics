// Craques — o pool de jogadores de onde saem as cartas, montado com os planteis e as estatísticas reais da Sportmonks.
// Uma liga de cada vez: primeiro os clubes da época (1 pedido), depois o plantel atual de cada clube com as
// estatísticas de cada jogador (`squads/teams/{id}`, 1 pedido por clube, aos bocados de TEAMS_PER_STEP). No mesmo
// pedido vêm a época atual da liga e a anterior de todas as ligas do jogo: a forma de longo prazo do OVR também conta
// para quem chegou de outra liga. Cada liga é refeita de 7 em 7 dias (≈ 21 pedidos por liga), por isso as cartas são
// "vivas": o OVR sobe e desce com a forma do jogador. Avança pelo `state` do jogo e por um cron a cada minuto (ação
// `poolTick`, migração 0010). O plantel inteiro (também quem ainda não jogou) fica guardado para a carreira.
// Por cima disto, as notas do EA SPORTS FC (`eafc.ts`): quem lá estiver fica com o OVR e os atributos da EA.
//
// IDs: o pool começou com a API-Football. Os jogadores e clubes que já existiam ficam com o ID antigo (encontrados
// pelo nome, idade e clube), para não estragar coleções e carreiras; os novos ficam com ID_OFFSET + ID da Sportmonks.
// O mapa fica guardado em `game:smids` e nunca muda.
import { admin } from './apifootball.ts';
import { footballData } from './data.ts';
import { applyEa, eaDue, eaFetchStep, eaKey, indexOf, matchEa, type EaIndex, type EaRow, type EaState } from './eafc.ts';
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
import { seasonId } from './smdata.ts';
import { currentRate, sm, type Raw as SmRaw } from './sportmonks.ts';

const POOL_KEY = 'game:pool';
const LOCK_KEY = 'game:pool:lock';
const IDS_KEY = 'game:smids';
const squadKey = (team: number) => `game:squad:${team}`;
const CLUBS_KEY = 'game:clubs';
const rawKey = (league: number) => `game:smraw:${league}`;
/** Clubes pedidos em cada passo (um pedido cada). */
const TEAMS_PER_STEP = 6;
const PAUSE_MS = 300;
/** Teto próprio de pedidos por dia (uma volta completa a todas as ligas são ~500). */
const POOL_DAILY = 800;
const REFRESH_MS = 7 * 86400_000;
const LOCK_MS = 3 * 60_000;
/** Depois de um erro da Sportmonks, só se tenta outra vez daqui a 15 minutos. */
const RETRY_MS = 15 * 60_000;
/** Jogadores não atualizados há mais do que isto (mudaram para uma liga fora do jogo) deixam de sair nos packs e nos onzes da IA. */
export const FRESH_DAYS = 45;
/** Uma época com menos jogadores do que isto ainda vai no início: usa-se a anterior. */
const MIN_PLAYERS = 100;
/** Com menos do que isto de pedidos na hora (segundo a Sportmonks), o pool espera: o resto do site vem primeiro. */
const MIN_REMAINING = 400;
/** IDs novos (jogadores e clubes que não existiam no tempo da API-Football). */
export const ID_OFFSET = 1_000_000_000;

interface LeagueState {
  /** Ano da época (2026 = 2026/2027 ou 2026). */
  season: number;
  /** Próximo clube a pedir (1 = o primeiro); 0 quando não há nenhuma volta a decorrer. */
  next: number;
  total: number;
  builtAt: string | null;
  count: number;
  /** Volta a decorrer: época atual e anterior desta liga na Sportmonks, épocas anteriores das outras ligas e clubes. */
  sid?: number;
  prev?: number | null;
  seasons?: number[];
  teams?: { id: number; n: string; l: string | null }[];
  /** Montada com a Sportmonks (as do tempo da API-Football ficam por refazer). */
  sm?: boolean;
}
interface PoolState {
  leagues: Record<string, LeagueState>;
  /** Pedidos feitos hoje pelo pool (dia UTC). */
  day?: string;
  calls?: number;
  retryAt?: string;
  /** Último erro (para o `poolTick` mostrar). */
  err?: string;
  /** Notas da EA: quando foi buscada cada liga. */
  ea?: EaState;
}

/** Jogador do plantel de um clube (também quem ainda não tem minutos). */
export interface SquadPlayer {
  id: number;
  n: string;
  age: number | null;
  pos: Pos;
  ph: string | null;
}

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
  /** Época anterior (desta liga ou de outra do jogo): minutos e nota ×100. */
  h?: [number, number | null];
}

/** Pessoa de um plantel da Sportmonks, com o que chega para a encontrar no pool antigo. */
interface Person {
  i: number;
  /** Nome a mostrar, primeiro e último nome. */
  n: string;
  f: string;
  l: string;
  /** Data de nascimento. */
  b: string | null;
  age: number | null;
  t: number;
  pos: Pos;
  ph: string | null;
}
interface RawCache {
  rows: Raw[];
  /** As mesmas pessoas na época anterior desta liga (para o início de época). */
  prev: Raw[];
  people: Person[];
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
  /** Liga a ser montada: clube `page` de `pages`. */
  building: { league: number; page: number; pages: number } | null;
  stale: boolean;
  /** Último erro e quando volta a tentar. */
  err?: string;
  retryAt?: string;
}

/**
 * Época a usar para cada liga. As europeias vão de agosto a maio e as de ano civil de fevereiro/março a dezembro; a
 * época nova só entra quando já leva umas 6 jornadas (outubro e junho), porque com 2 ou 3 jogos a nota média ainda
 * é quase só sorte. Se mesmo assim houver poucos jogadores com minutos, `poolStep` volta à anterior sozinho.
 */
/** Ligas que jogam de janeiro a dezembro (Brasil, Argentina, MLS, China). */
const CALENDAR_YEAR = new Set([71, 128, 253, 169]);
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
  // Estado do tempo da API-Football (com páginas e épocas anteriores à parte): as voltas a meio recomeçam.
  const leagues: Record<string, LeagueState> = {};
  for (const [id, l] of Object.entries(s.leagues ?? {})) leagues[id] = l.sid || l.sm ? l : { season: l.season, next: 0, total: 0, builtAt: l.builtAt, count: l.count };
  return { leagues, day: s.day, calls: s.calls ?? 0, retryAt: s.retryAt, err: s.err, ea: s.ea };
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

/** Liga já montada com a Sportmonks (as do tempo da API-Football contam como por fazer). */
const smBuilt = (st: LeagueState | undefined) => !!st?.builtAt && st.sm === true;

export async function poolStatus(): Promise<PoolStatus> {
  const state = await loadState();
  const now = Date.now();
  let done = 0;
  let stale = false;
  let building: PoolStatus['building'] = null;
  for (const l of LEAGUES) {
    const st = state.leagues[l.id];
    if (smBuilt(st)) done++;
    if (!smBuilt(st) || now - Date.parse(st.builtAt!) > REFRESH_MS) stale = true;
    if (st && st.next > 0) building = { league: l.id, page: st.next - 1, pages: st.total };
  }
  // À espera depois de um erro, ou já gastou o teto de hoje: não vale a pena acordar o passo.
  if ((state.retryAt && Date.parse(state.retryAt) > now) || (state.day === today() && (state.calls ?? 0) >= POOL_DAILY)) stale = false;
  // A EA não gasta pedidos da Sportmonks: uma liga devida acorda o passo na mesma.
  if (eaDue(state.ea, LEAGUES.map((l) => l.id), now) != null) stale = true;
  const built = LEAGUES.filter((l) => (state.leagues[l.id]?.count ?? 0) > 0).map((l) => l.id);
  const players = built.reduce((s, id) => s + state.leagues[id].count, 0);
  return { ready: built.length > 0, done, total: LEAGUES.length, built, players, building, stale, err: state.err, retryAt: state.retryAt };
}

/** Trabalho a fazer: a volta que vai a meio; depois uma liga nunca feita (pela ordem de LEAGUES); depois a mais antiga com mais de 7 dias. */
function target(state: PoolState): number | null {
  const now = Date.now();
  const ids = LEAGUES.map((l) => l.id);
  const going = ids.find((id) => (state.leagues[id]?.next ?? 0) > 0);
  if (going != null) return going;
  const never = ids.find((id) => !smBuilt(state.leagues[id]));
  if (never != null) return never;
  const old = ids
    .filter((id) => now - Date.parse(state.leagues[id].builtAt!) > REFRESH_MS)
    .sort((a, b) => Date.parse(state.leagues[a].builtAt!) - Date.parse(state.leagues[b].builtAt!));
  return old.length ? old[0] : null;
}

// ───────────── Sportmonks → linhas ─────────────

const SM_POS: Record<number, Pos> = { 24: 'GR', 25: 'DEF', 26: 'MED', 27: 'AV' };
const n = (v: unknown) => Number(v) || 0;

function ageFrom(b: string | null | undefined, now = new Date()): number | null {
  if (!b) return null;
  const [y, m, d] = b.split('-').map(Number);
  if (!y) return null;
  let a = now.getUTCFullYear() - y;
  if (now.getUTCMonth() + 1 < m || (now.getUTCMonth() + 1 === m && now.getUTCDate() < d)) a--;
  return a;
}
const photoOf = (p: string | null | undefined) => (p && !p.includes('placeholder') ? p : null);

type Detail = { type_id: number; value?: Record<string, number> };
/** Valor de um tipo de estatística da época (`total`, ou `average` na nota). */
const stat = (d: Detail[], type: number, k = 'total') => n(d.find((x) => x.type_id === type)?.value?.[k]);

/** Estatísticas de uma época (a entrada com mais minutos, se mudou de clube a meio) → linha para as contas. */
function rowOf(person: Person, nat: string | null, team: { n: string; l: string | null }, list: SmRaw[]): Raw | null {
  if (!list.length) return null;
  const s = list.reduce((a, b) => (stat(b.details ?? [], 119) > stat(a.details ?? [], 119) ? b : a));
  const d: Detail[] = s.details ?? [];
  const min = stat(d, 119);
  if (min < 90) return null;
  const rating = stat(d, 118, 'average');
  const acc = stat(d, 1584);
  return {
    id: person.i,
    name: person.n,
    photo: person.ph,
    nat,
    age: person.age,
    team: person.t,
    teamName: team.n,
    logo: team.l,
    pos: person.pos,
    min,
    apps: stat(d, 321),
    rating: rating > 0 ? rating : null,
    g: stat(d, 52),
    a: stat(d, 79),
    son: stat(d, 86),
    kp: stat(d, 117),
    acc: acc > 0 && acc <= 100 ? acc : null,
    tk: stat(d, 78),
    int: stat(d, 100),
    blk: stat(d, 97),
    dt: stat(d, 105),
    dw: stat(d, 106),
    dr: stat(d, 109),
    sv: stat(d, 57),
    gc: stat(d, 88),
    cap: stat(d, 40) > 0 ? 1 : 0,
  };
}

/** Um plantel da Sportmonks: as pessoas, a linha da época atual e a da anterior desta liga. */
function readSquad(rows: SmRaw[], team: { id: number; n: string; l: string | null }, st: LeagueState, out: RawCache) {
  const others = new Set((st.seasons ?? []).filter((x) => x !== st.sid && x !== st.prev));
  for (const r of rows) {
    const p = r.player;
    const pos = SM_POS[p?.position_id ?? r.position_id];
    if (!p?.id || !pos) continue;
    const person: Person = {
      i: p.id,
      n: String(p.display_name || p.common_name || p.name || `Jogador ${p.id}`).trim(),
      f: String(p.firstname ?? ''),
      l: String(p.lastname ?? ''),
      b: p.date_of_birth ?? null,
      age: ageFrom(p.date_of_birth),
      t: team.id,
      pos,
      ph: photoOf(p.image_path),
    };
    out.people.push(person);
    const nat = p.nationality?.name ?? null;
    const stats: SmRaw[] = (p.statistics ?? []).filter((s: SmRaw) => s.has_values !== false);
    const cur = rowOf(person, nat, team, stats.filter((s) => s.season_id === st.sid));
    const prev = rowOf(person, nat, team, stats.filter((s) => s.season_id === st.prev));
    // Forma de longo prazo: a época anterior com mais minutos (desta liga ou de outra do jogo).
    const past = [prev, rowOf(person, nat, team, stats.filter((s) => others.has(s.season_id)))]
      .filter((x): x is Raw => !!x)
      .sort((a, b) => b.min - a.min)[0];
    if (cur) out.rows.push(past ? { ...cur, h: [past.min, past.rating == null ? null : Math.round(past.rating * 100)] } : cur);
    if (prev) out.prev.push(prev);
  }
}

// ───────────── IDs antigos (API-Football) ─────────────

interface IdMap {
  /** Jogador da Sportmonks → id no jogo. */
  p: Record<string, number>;
  /** Clube da Sportmonks → id no jogo. */
  c: Record<string, number>;
}
async function loadIds(): Promise<IdMap> {
  const { data } = await admin.from('api_cache').select('data').eq('key', IDS_KEY).maybeSingle();
  const m = (data?.data ?? {}) as Partial<IdMap>;
  return { p: m.p ?? {}, c: m.c ?? {} };
}
const saveIds = (m: IdMap) => admin.from('api_cache').upsert({ key: IDS_KEY, data: m, fetched_at: new Date().toISOString() });

/** Linhas do pool ainda com IDs da API-Football. */
async function oldRows() {
  const out: { id: number; name: string; age: number | null; club_id: number }[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await admin.from('game_players').select('id, name, age, club_id').lt('id', ID_OFFSET).order('id').range(from, from + 999);
    if (error || !data?.length) break;
    out.push(...data);
    if (data.length < 1000) break;
  }
  return out;
}

/**
 * Dá um id no jogo a cada pessoa e clube desta liga que ainda não tenha. Quem já estava no pool antigo é encontrado
 * pelo nome, idade e clube (o mesmo encontro das notas da EA) e fica com o id antigo; o clube fica com o id antigo
 * mais votado pelos seus jogadores encontrados (pelo menos 3). Os outros ficam com ID_OFFSET + id da Sportmonks.
 */
async function mapIds(people: Person[], teams: number[], ids: IdMap): Promise<boolean> {
  const todo = people.filter((x) => ids.p[x.i] == null);
  const freeTeams = teams.filter((t) => ids.c[t] == null);
  if (!todo.length && !freeTeams.length) return false;
  const old = await oldRows();
  const claimed = new Set(Object.values(ids.p));
  const free = old.filter((r) => !claimed.has(r.id));
  const fake = (x: Person): EaRow => ({ i: x.i, f: x.f, l: x.l, c: x.n, b: x.b, t: x.t, o: 0, a: [], g: [] });
  const found = todo.length ? matchEa(free.map((r) => ({ id: r.id, name: r.name, age: r.age, club: r.club_id })), indexOf(todo.map(fake))) : new Map<number, EaRow>();
  for (const [oid, r] of found) ids.p[r.i] = oid;
  for (const x of todo) ids.p[x.i] ??= ID_OFFSET + x.i;

  if (freeTeams.length) {
    const clubOf = new Map(old.map((r) => [r.id, r.club_id]));
    const votes: [team: number, club: number, n: number][] = [];
    for (const t of freeTeams) {
      const v = new Map<number, number>();
      let total = 0;
      for (const x of people) {
        const club = x.t === t ? clubOf.get(ids.p[x.i]) : undefined;
        if (club == null || club >= ID_OFFSET) continue;
        v.set(club, (v.get(club) ?? 0) + 1);
        total++;
      }
      for (const [club, k] of v) if (k >= 3 && k >= total * 0.4) votes.push([t, club, k]);
    }
    const taken = new Set(Object.values(ids.c));
    for (const [t, club] of votes.sort((a, b) => b[2] - a[2])) {
      if (ids.c[t] != null || taken.has(club)) continue;
      ids.c[t] = club;
      taken.add(club);
    }
    for (const t of freeTeams) ids.c[t] ??= ID_OFFSET + t;
  }
  return true;
}

// ───────────── O passo ─────────────

/**
 * Um passo do pool: até TEAMS_PER_STEP planteis de uma liga. Quando acabam, junta-se a classificação, calcula-se o
 * OVR e os atributos, gravam-se os jogadores e os planteis e refaz-se a lista de clubes da IA. Chamado em segundo
 * plano pelo `state` do jogo e pelo cron, sem nunca bloquear o utilizador.
 */
export async function poolStep(): Promise<void> {
  if (!(await lock())) return;
  try {
    const state = await loadState();
    // Notas da EA primeiro (uma liga por passo, de 7 em 7 dias): não gastam pedidos à Sportmonks.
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
    const rate = await currentRate();
    if (rate && rate.remaining < MIN_REMAINING) {
      state.err = `à espera: só ${rate.remaining} pedidos na hora`;
      await saveState(state);
      return;
    }
    let budget = Math.min(TEAMS_PER_STEP, POOL_DAILY - (state.calls ?? 0));
    if (budget <= 0) return;
    const id = target(state);
    if (id == null) return;

    let made = 0;
    const call = async <T>(path: string, params: Record<string, string | number> = {}) => {
      if (made++) await new Promise((ok) => setTimeout(ok, PAUSE_MS));
      budget--;
      state.calls = (state.calls ?? 0) + 1;
      return await sm<T>(path, params);
    };
    const failed = async (save: PromiseLike<unknown> | null, err: string) => {
      state.err = `${id}: ${err}`.slice(0, 300);
      state.retryAt = new Date(Date.now() + RETRY_MS).toISOString();
      await Promise.all([saveState(state), save]);
    };

    const prev = state.leagues[id];
    let st: LeagueState;
    let cache: RawCache;
    if (prev && prev.next > 0 && prev.sid) {
      st = prev;
      cache = await loadRaw(id);
    } else {
      // Volta nova: épocas (da cache das ligas, quase sempre sem pedidos) e clubes da época.
      const year = poolSeason(id);
      const sid = await seasonId(id, year);
      if (!sid) {
        // Liga sem época na Sportmonks: fica como está e volta a tentar daqui a uma semana.
        state.leagues[id] = { season: year, next: 0, total: 0, builtAt: new Date().toISOString(), count: prev?.count ?? 0, sm: true };
        await saveState(state);
        return;
      }
      const seasons: number[] = [sid];
      for (const l of LEAGUES) {
        const s = await seasonId(l.id, poolSeason(l.id) - 1);
        if (s) seasons.push(s);
      }
      const r = await call<SmRaw[]>(`football/teams/seasons/${sid}`, { per_page: 50 });
      if (r.error || !r.data) return await failed(null, r.error ?? 'sem clubes');
      const teams = r.data.map((t) => ({ id: Number(t.id), n: String(t.name ?? ''), l: t.image_path ?? null }));
      st = {
        season: year,
        next: 1,
        total: teams.length,
        builtAt: prev?.builtAt ?? null,
        count: prev?.count ?? 0,
        sid,
        prev: await seasonId(id, year - 1),
        seasons: [...new Set(seasons)],
        teams,
      };
      state.leagues[id] = st;
      cache = { rows: [], prev: [], people: [] };
    }

    const filters = `playerStatisticSeasons:${st.seasons!.join(',')}`;
    while (budget > 0 && st.next <= st.total) {
      const team = st.teams![st.next - 1];
      const r = await call<SmRaw[]>(`football/squads/teams/${team.id}`, { include: 'player.statistics.details;player.nationality', filters });
      if (r.error) return await failed(saveRaw(id, cache), r.error);
      readSquad(r.data ?? [], team, st, cache);
      st.next++;
    }
    state.retryAt = undefined;
    state.err = undefined;
    if (st.next <= st.total) {
      await Promise.all([saveState(state), saveRaw(id, cache)]);
      return;
    }

    // Liga completa: ids no jogo, classificação, OVR.
    const idMap = await loadIds();
    if (await mapIds(cache.people, st.teams!.map((t) => t.id), idMap)) await saveIds(idMap);
    const gid = (i: number) => idMap.p[i] ?? ID_OFFSET + i;
    const cid = (t: number) => idMap.c[t] ?? ID_OFFSET + t;
    const remap = (r: Raw): Raw => ({ ...r, id: gid(r.id), team: cid(r.team) });
    const rowsNow = cache.rows.map(remap);
    const rowsPrev = cache.prev.map(remap);

    const started = new Date().toISOString();
    let season = st.season;
    let rows: DbPlayer[] = [];
    if (rowsNow.length) {
      const table = await standings(id, season, cid);
      rows = buildPlayers(id, season, rowsNow, table);
    }
    if (rows.length < MIN_PLAYERS && rowsPrev.length) {
      // Início de época, ainda com poucos minutos: conta a época anterior (do plantel de agora).
      season--;
      rows = buildPlayers(id, season, rowsPrev, await standings(id, season, cid));
    }
    if (rows.length) applyEa(rows, await eaIndex());
    for (let i = 0; i < rows.length; i += 500) {
      const { error } = await admin.from('game_players').upsert(rows.slice(i, i + 500));
      if (error) return await failed(saveRaw(id, cache), error.message);
    }
    // Quem estava nesta liga e já não veio (saiu para fora do jogo, ou a linha antiga da API-Football que não se
    // encontrou) deixa já de sair nos packs e nos onzes, para não haver o mesmo jogador duas vezes.
    if (rows.length >= MIN_PLAYERS)
      await admin.from('game_players').update({ updated_at: '2000-01-01T00:00:00Z' }).eq('league', id).lt('updated_at', started);
    // Planteis inteiros (a carreira usa-os para os suplentes que ainda não jogaram).
    const at = new Date().toISOString();
    const byTeam = new Map<number, SquadPlayer[]>();
    for (const x of cache.people) {
      const list = byTeam.get(x.t) ?? [];
      list.push({ id: gid(x.i), n: x.n, age: x.age, pos: x.pos, ph: x.ph });
      byTeam.set(x.t, list);
    }
    const squads = [...byTeam].map(([t, players]) => ({ key: squadKey(cid(t)), data: { players }, fetched_at: at }));
    if (squads.length) await admin.from('api_cache').upsert(squads);

    state.leagues[id] = { season, next: 0, total: 0, builtAt: at, count: rows.length || st.count, sm: true };
    await Promise.all([saveState(state), deleteRaw(id)]);
    await rebuildClubs();
  } finally {
    await unlock();
  }
}

/**
 * Força de cada clube na liga, em pontos por jogo: os desta época, puxados para os da anterior enquanto ainda há
 * poucos jogos (a anterior vale 14 jornadas: manda até meio da época; um promovido parte do nível dos últimos). As
 * classificações vêm da cache partilhada da app (IDs da Sportmonks, passados aqui para os do jogo).
 */
async function standings(league: number, season: number, cid: (t: number) => number): Promise<Map<number, number>> {
  type Row = { team?: { id?: number }; points?: number; all?: { played?: number } };
  const get = async (year: number) => {
    const out = new Map<number, [number, number]>();
    const r = await footballData('standings', { league, season: year });
    const groups = ((r.data as { response?: { league?: { standings?: Row[][] } }[] } | null)?.response ?? [])[0]?.league?.standings ?? [];
    // Ligas com fase final (Bélgica, Escócia, Grécia...) trazem vários grupos: conta a primeira vez de cada clube.
    for (const g of groups) for (const x of g) if (x.team?.id && !out.has(cid(x.team.id))) out.set(cid(x.team.id), [n(x.points), n(x.all?.played)]);
    return out;
  };
  const [cur, prev] = await Promise.all([get(season), get(season - 1)]);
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

async function loadRaw(league: number): Promise<RawCache> {
  const { data } = await admin.from('api_cache').select('data').eq('key', rawKey(league)).maybeSingle();
  const c = (data?.data ?? {}) as Partial<RawCache>;
  return { rows: c.rows ?? [], prev: c.prev ?? [], people: c.people ?? [] };
}
const saveRaw = (league: number, c: RawCache) => admin.from('api_cache').upsert({ key: rawKey(league), data: c, fetched_at: new Date().toISOString() });
const deleteRaw = (league: number) => admin.from('api_cache').delete().eq('key', rawKey(league));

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
  262: [84, 65, 50],
  253: [83, 64, 50],
  169: [80, 62, 48],
  95: [76, 60, 47],
  141: [80, 63, 49],
  136: [80, 63, 49],
  79: [81, 63, 49],
  62: [79, 62, 48],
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
function buildPlayers(league: number, season: number, raw: Raw[], table: Map<number, number>): DbPlayer[] {
  const byId = new Map<number, Raw>();
  for (const r of raw) {
    const o = byId.get(r.id);
    if (!o || r.min > o.min) byId.set(r.id, r);
  }
  const all = [...byId.values()];
  const past = (r: Raw) => r.h;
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
