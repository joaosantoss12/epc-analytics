// Tipos e competições da API-Football (só os campos que a app usa).
import { catalogSeason, competitionById } from './competitions';
import { rememberFrom } from './teamLogos';
import { supabase } from './supabase';

export interface Team {
  id: number;
  name: string;
  logo: string;
  winner?: boolean | null;
}
export interface Fixture {
  fixture: {
    id: number;
    date: string;
    timestamp: number;
    referee: string | null;
    venue: { name: string | null; city: string | null };
    /** `extra`: minutos de compensação já jogados (45'+2 → elapsed 45, extra 2). */
    status: { short: string; long: string; elapsed: number | null; extra?: number | null };
    /** Início de cada parte (unix, segundos); a API muitas vezes deixa-os a null. */
    periods?: { first: number | null; second: number | null };
  };
  league: { id: number; name: string; country: string; logo: string; flag: string | null; season: number; round: string };
  teams: { home: Team; away: Team };
  goals: { home: number | null; away: number | null };
  score: { halftime: { home: number | null; away: number | null }; fulltime: { home: number | null; away: number | null } };
  events?: FixtureEvent[];
  statistics?: { team: Team; statistics: { type: string; value: number | string | null }[] }[];
  lineups?: Lineup[];
}
export interface KitColors {
  primary: string;
  number: string;
  border: string;
}
export interface Lineup {
  team: Team & { colors?: { player: KitColors; goalkeeper: KitColors } | null };
  formation: string;
  /** `photo`: foto do jogador (Sportmonks), se houver. */
  startXI: { player: { id?: number; name: string; number: number; pos: string; grid?: string | null; photo?: string | null } }[];
}
export interface FixtureEvent {
  time: { elapsed: number; extra: number | null };
  team: Team;
  player: { id?: number | null; name: string | null };
  assist: { id?: number | null; name: string | null };
  type: string;
  detail: string;
}
export interface OddsEntry {
  fixture: { id: number };
  bookmakers: { id: number; name: string; bets: { id: number; name: string; values: { value: string; odd: string }[] }[] }[];
}

export const LIVE = ['1H', 'HT', '2H', 'ET', 'BT', 'P', 'LIVE', 'INT'];
export const FINISHED = ['FT', 'AET', 'PEN'];
export const isLive = (f: Fixture) => LIVE.includes(f.fixture.status.short);
export const isFinished = (f: Fixture) => FINISHED.includes(f.fixture.status.short);

// Ordem das fases de um jogo normal (BT, a pausa do prolongamento, desempata com ET pelo minuto). INT, SUSP, ABD,
// PST… ficam de fora: aí não se escolhe entre fotografias.
const PHASE: Record<string, number> = { TBD: 0, NS: 0, '1H': 1, HT: 2, '2H': 3, BT: 4, ET: 4, P: 5, FT: 6, AET: 6, PEN: 6 };
const clockOf = (f: Fixture) => (f.fixture.status.elapsed ?? 0) + (f.fixture.status.extra ?? 0) / 100;

/** `a` vai mais à frente no jogo do que `b`: primeiro a fase, depois o minuto (com os descontos). */
export function ahead(a: Fixture, b: Fixture) {
  const pa = PHASE[a.fixture.status.short];
  const pb = PHASE[b.fixture.status.short];
  if (pa == null || pb == null) return false;
  return pa !== pb ? pa > pb : clockOf(a) > clockOf(b);
}

/**
 * `main` com o estado, o resultado e os eventos da fotografia mais adiantada do mesmo jogo. A API-Football às vezes
 * deixa o detalhe (`fixtures?id=`) parado enquanto a lista `live=all` anda (o Shakhtar a 1' no detalhe com 37' na
 * lista): sem isto, o jogo abria no minuto errado e as tips eram todas feitas para esse minuto.
 */
export function latest(main: Fixture, ...others: (Fixture | null | undefined)[]): Fixture {
  let best = main;
  for (const o of others) if (o && o.fixture.id === main.fixture.id && ahead(o, best)) best = o;
  if (best === main) return main;
  const events = (best.events?.length ?? 0) > (main.events?.length ?? 0) ? best.events : main.events;
  return { ...main, fixture: { ...main.fixture, status: best.fixture.status, periods: best.fixture.periods ?? main.fixture.periods }, goals: best.goals, score: best.score, events };
}

/**
 * Hora real do início (unix, segundos). Jogos adiados e remarcados às vezes ficam com a data antiga (o Shakhtar a
 * jogar hoje com data de maio de 2027), o que estraga a procura das odds, a liquidação das tips e o CLV. Num
 * jogo já começado, se a data marcada falhar por mais de 30 min, vale o início da 1.ª parte ou, sem ele, agora menos
 * os minutos jogados (e o intervalo), arredondado ao quarto de hora (é quando os jogos começam).
 */
export function kickoffAt(f: Fixture, now = Date.now() / 1000) {
  const { timestamp: ts, status: s, periods } = f.fixture;
  let real: number | null = null;
  if (periods?.first && periods.first <= now) real = periods.first;
  else if (isLive(f) && PHASE[s.short] != null && s.elapsed != null) real = now - (s.elapsed + (s.short === '1H' ? 0 : s.short === 'HT' ? 5 : 15)) * 60;
  else if (isFinished(f) && ts > now) real = now - 2 * 3600;
  if (real == null || Math.abs(ts - real) <= 1800) return ts;
  return periods?.first === real ? real : Math.round(real / 900) * 900;
}

/** Competições acompanhadas (Previsões, Value Bets, Planeamento, Alertas). */
export const COMPETITIONS: { id: number; name: string; country: string; calendarYear?: boolean }[] = [
  { id: 94, name: 'Liga Portugal', country: 'Portugal' },
  { id: 95, name: 'Liga Portugal 2', country: 'Portugal' },
  { id: 39, name: 'Premier League', country: 'Inglaterra' },
  { id: 40, name: 'Championship', country: 'Inglaterra' },
  { id: 140, name: 'La Liga', country: 'Espanha' },
  { id: 135, name: 'Serie A', country: 'Itália' },
  { id: 78, name: 'Bundesliga', country: 'Alemanha' },
  { id: 61, name: 'Ligue 1', country: 'França' },
  { id: 88, name: 'Eredivisie', country: 'Países Baixos' },
  { id: 71, name: 'Brasileirão', country: 'Brasil', calendarYear: true },
  { id: 2, name: 'Champions League', country: 'Europa' },
  { id: 3, name: 'Europa League', country: 'Europa' },
  { id: 848, name: 'Conference League', country: 'Europa' },
];
export const COMPETITION_IDS = COMPETITIONS.map((c) => c.id);
/** As 30 ligas que vêm da Sportmonks (IDs da API-Football); as restantes do catálogo vêm da API-Football. */
export const PLAN_LEAGUES = [
  94, 95, 96, 39, 40, 45, 140, 141, 143, 135, 136, 137, 78, 79, 81, 61, 62, 66, 88, 144, 179, 197, 203, 128, 71, 262, 253, 307, 169, 13,
];
export const compName = (id: number) => COMPETITIONS.find((c) => c.id === id)?.name ?? competitionById(id)?.name ?? `Liga ${id}`;

/** Época atual: europeias começam em julho; Brasileirão segue o ano civil. VITE_APIFOOTBALL_SEASON força (plano free). */
export function seasonFor(leagueId: number, at = new Date()) {
  const forced = Number(import.meta.env.VITE_APIFOOTBALL_SEASON);
  if (forced) return forced;
  const c = COMPETITIONS.find((x) => x.id === leagueId);
  if (!c) return catalogSeason(leagueId, at); // ligas de "Outras"
  return c.calendarYear ? at.getFullYear() : at.getMonth() >= 6 ? at.getFullYear() : at.getFullYear() - 1;
}

export interface ApiResult<T> {
  response: T[];
  error?: string;
  stale?: boolean;
  cached?: boolean;
  usage?: { calls: number; remaining: number | null } | null;
  paging?: { current: number; total: number };
}

// Memória do separador: evita repetir o mesmo pedido enquanto se navega (o servidor também tem cache).
const memo = new Map<string, { at: number; value: Promise<ApiResult<unknown>> }>();
const MEMO_MS = 60_000;

let lastUsage: ApiResult<unknown>['usage'] = null;
export const apiUsage = () => lastUsage;

export function football<T>(path: string, params: Record<string, string | number>, { fresh = false } = {}): Promise<ApiResult<T>> {
  const key = `${path}?${JSON.stringify(params)}`;
  const hit = memo.get(key);
  if (!fresh && hit && Date.now() - hit.at < MEMO_MS) return hit.value as Promise<ApiResult<T>>;
  const value = supabase.functions.invoke('football', { body: { path, params } }).then(({ data, error }) => {
    if (error || !data) {
      memo.delete(key);
      return { response: [], error: 'Não foi possível contactar o servidor de jogos.' } as ApiResult<T>;
    }
    lastUsage = data.usage ?? lastUsage;
    if (Array.isArray(data.data?.response)) rememberFrom(path, data.data.response);
    return { response: data.data?.response ?? [], paging: data.data?.paging, error: data.error, stale: data.stale, cached: data.cached, usage: data.usage } as ApiResult<T>;
  });
  memo.set(key, { at: Date.now(), value });
  return value;
}

/**
 * `src: 'af'` obriga a ir à API-Football: um modelo de uma competição de lá (Champions, Taça da Liga…) junta os
 * campeonatos com os mesmos IDs de equipa, para os jogos das duas listas serem das mesmas equipas.
 */
type Src = 'af' | undefined;
const seasonParams = (leagueId: number, back: number, src: Src) => ({
  league: leagueId,
  season: seasonFor(leagueId) - back,
  timezone: 'Europe/Lisbon',
  ...(src ? { src } : {}),
});

export const seasonFixtures = (leagueId: number, src?: Src) => football<Fixture>('fixtures', seasonParams(leagueId, 0, src));

/** Época anterior (já terminada): entra no modelo a meio peso. Cache longa no servidor. */
export const previousSeasonFixtures = (leagueId: number, src?: Src) => football<Fixture>('fixtures', seasonParams(leagueId, 1, src));

/** Há duas épocas (terminada): peso ¼ no modelo. Cache de 7 dias no servidor. */
export const olderSeasonFixtures = (leagueId: number, src?: Src) => football<Fixture>('fixtures', seasonParams(leagueId, 2, src));

type ModelData = ApiResult<Fixture> & { previous: Fixture[]; older: Fixture[] };

/** Época atual (a resposta) + a anterior (`previous`) e a de há duas (`older`) para o modelo; se falharem, o modelo usa só o que tiver. */
const leagueModelData = (leagueId: number, src?: Src): Promise<ModelData> =>
  Promise.all([seasonFixtures(leagueId, src), previousSeasonFixtures(leagueId, src), olderSeasonFixtures(leagueId, src)]).then(([current, previous, older]) => ({
    ...current,
    previous: previous.error ? [] : previous.response,
    older: older.error ? [] : older.response,
  }));

/** Taças nacionais: têm poucos jogos por época, por isso o modelo usa os campeonatos do país. */
const CUP_LEAGUES: Record<number, number[]> = {
  96: [94, 95],
  97: [94, 95],
  45: [39, 40],
  48: [39, 40, 41, 42],
  73: [71, 72],
  143: [140, 141],
  137: [135, 136],
  81: [78, 79],
  66: [61, 62],
};

/**
 * Competições continentais: cada equipa joga lá poucas vezes, por isso o modelo junta os campeonatos de onde vêm
 * quase todos os clubes. Só época atual e anterior (menos pedidos à API; tudo em cache partilhada no servidor).
 */
const EUROPE = [39, 140, 135, 78, 61, 94, 88, 144, 203, 179];
const CONTINENTAL_LEAGUES: Record<number, number[]> = {
  2: EUROPE,
  3: EUROPE,
  848: EUROPE,
  11: [71, 128],
  13: [71, 128],
};
/** Ligas domésticas que uma taça ou competição continental junta ao modelo (vazio numa liga normal). */
export const relatedLeagues = (leagueId: number): number[] => CUP_LEAGUES[leagueId] ?? CONTINENTAL_LEAGUES[leagueId] ?? [];
const lightModelData = (leagueId: number, src?: Src): Promise<ModelData> =>
  Promise.all([seasonFixtures(leagueId, src), previousSeasonFixtures(leagueId, src)]).then(([current, previous]) => ({
    ...current,
    previous: previous.error ? [] : previous.response,
    older: [],
  }));

/**
 * Jogos da competição (`response`, para listar) e os dados do modelo. Numa taça ou competição continental, `model`
 * junta os campeonatos domésticos; usa sempre `modelInput()` para alimentar o modelo.
 */
export async function modelFixtures(leagueId: number): Promise<ModelData & { model?: { current: Fixture[]; previous: Fixture[]; older: Fixture[] } }> {
  const national = CUP_LEAGUES[leagueId];
  const domestic = national ?? CONTINENTAL_LEAGUES[leagueId];
  if (!domestic) return leagueModelData(leagueId);
  // Competição da Sportmonks → campeonatos da Sportmonks; da API-Football → os mesmos campeonatos, mas de lá.
  const src: Src = PLAN_LEAGUES.includes(leagueId) ? undefined : 'af';
  const load = national ? leagueModelData : lightModelData;
  const [cup, ...leagues] = await Promise.all([seasonFixtures(leagueId), ...domestic.map((id) => load(id, src))]);
  return {
    ...cup,
    error: cup.error ?? leagues.find((l) => l.error)?.error,
    previous: [],
    older: [],
    model: {
      current: [...cup.response, ...leagues.flatMap((l) => l.response)],
      previous: leagues.flatMap((l) => l.previous),
      older: leagues.flatMap((l) => l.older),
    },
  };
}

/** Jogos que alimentam o modelo: [época atual, anterior, de há duas]. */
export const modelInput = (r: Awaited<ReturnType<typeof modelFixtures>>): [Fixture[], Fixture[], Fixture[]] =>
  r.model ? [r.model.current, r.model.previous, r.model.older] : [r.response, r.previous, r.older];

/** Últimos confrontos diretos entre duas equipas (cache de 1 dia). */
export const headToHead = (home: number, away: number) => football<Fixture>('fixtures/headtohead', { h2h: `${home}-${away}`, last: 10 });

/** Últimos 10 jogos de uma equipa em todas as competições (cache de 12h no servidor). */
/** Últimos 40 jogos (≈ uma época, todas as competições): 1 pedido por equipa, cache de 12h no servidor. */
export const teamLast = (team: number) => football<Fixture>('fixtures', { team, last: 40, timezone: 'Europe/Lisbon' });

/** Equipas de uma competição numa época (cache de 30 dias no servidor: 1 pedido por liga por mês). */
export const leagueTeams = (league: number, season: number) => football<{ team: Team }>('teams', { league, season });

export const fixturesOn = (date: string) => football<Fixture>('fixtures', { date, timezone: 'Europe/Lisbon' });

export const kickoff = (f: Fixture) => new Date(f.fixture.date).toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit' });

/** Minutos de compensação já jogados (45'+2 → 2). Sem `extra` na API, usa o último evento nos descontos. */
export function stoppageOf(f: Fixture) {
  const s = f.fixture.status;
  if (s.elapsed == null) return 0;
  const fromEvents = Math.max(0, ...(f.events ?? []).filter((e) => e.time.elapsed === s.elapsed).map((e) => e.time.extra ?? 0));
  return s.extra ?? ([45, 90, 105, 120].includes(s.elapsed) ? fromEvents : 0);
}

/** Minuto ao vivo com a compensação: 45'+2, 90'+5. */
export function liveMinute(f: Fixture) {
  const s = f.fixture.status;
  if (s.elapsed == null) return '';
  const extra = stoppageOf(f);
  return `${s.elapsed}'${extra ? `+${extra}` : ''}`;
}

export function statusLabel(f: Fixture) {
  const s = f.fixture.status;
  if (s.short === 'HT') return 'Intervalo';
  if (isLive(f)) return liveMinute(f);
  if (isFinished(f)) return 'Terminado';
  if (['PST', 'CANC', 'ABD', 'SUSP'].includes(s.short)) return s.long;
  return kickoff(f);
}

/** Período dos filtros: hoje, amanhã, N dias a partir de hoje, ou um dia concreto (AAAA-MM-DD). */
export type Period = 'today' | 'tomorrow' | '3' | '7' | '14' | (string & {});
const isoDay = (d: Date) => d.toLocaleDateString('sv-SE');
export const isDayPeriod = (p: Period) => /^\d{4}-\d{2}-\d{2}$/.test(p);

/** Dias (AAAA-MM-DD, hora local) que um período cobre. */
export function periodDays(p: Period): string[] {
  if (isDayPeriod(p)) return [p];
  const start = new Date();
  if (p === 'tomorrow') start.setDate(start.getDate() + 1);
  const n = p === 'today' || p === 'tomorrow' ? 1 : Number(p) || 1;
  return Array.from({ length: n }, (_, i) => {
    const d = new Date(start);
    d.setDate(start.getDate() + i);
    return isoDay(d);
  });
}

/** Jogos por jogar de uma resposta da época que caem nos dias do período. */
export function inPeriod(fixtures: Fixture[], p: Period) {
  const days = new Set(periodDays(p));
  return fixtures
    .filter((f) => ['NS', 'TBD'].includes(f.fixture.status.short) && days.has(isoDay(new Date(f.fixture.date))))
    .sort((a, b) => a.fixture.timestamp - b.fixture.timestamp);
}

/** Jogos ainda por jogar de uma resposta da época, nos próximos `days` dias. */
export function upcoming(fixtures: Fixture[], days = 7) {
  const now = Date.now() / 1000 - 3 * 3600;
  const until = now + days * 86400;
  return fixtures
    .filter((f) => ['NS', 'TBD'].includes(f.fixture.status.short) && f.fixture.timestamp >= now && f.fixture.timestamp <= until)
    .sort((a, b) => a.fixture.timestamp - b.fixture.timestamp);
}

export interface StandingSplit {
  played: number;
  win: number;
  draw: number;
  lose: number;
  goals: { for: number; against: number };
}
export interface StandingRow {
  rank: number;
  team: { id: number; name: string; logo: string };
  points: number;
  goalsDiff: number;
  group: string;
  form: string | null;
  description: string | null;
  all: StandingSplit;
  home: StandingSplit;
  away: StandingSplit;
}
/** Classificação da época atual (1 pedido; cache de 6h no servidor, 1 min ao vivo). Pode ter vários grupos. */
export const standings = (leagueId: number, live = false) =>
  football<{ league: { standings: StandingRow[][] } }>('standings', { league: leagueId, season: seasonFor(leagueId), ...(live ? { live: 1 } : {}) });
