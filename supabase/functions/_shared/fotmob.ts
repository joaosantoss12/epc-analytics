// Momentum, estatísticas (com xG), eventos e remates do FotMob (API não oficial, a mesma que o site usa).
// Endpoints como na biblioteca writeshh/FotMob-API: `matches?date=` para o calendário do dia e `matchDetails?matchId=`.
// Não usa a quota da API-Football: o jogo é ligado ao do FotMob pela hora e pelos nomes, e tudo fica em cache.
import { admin, type Result } from './apifootball.ts';
import { age, read, similar, write } from './espn.ts';

const BASE = 'https://www.fotmob.com/api/data';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36';

async function get<T>(path: string): Promise<T | null> {
  try {
    const r = await fetch(`${BASE}/${path}`, { headers: { Accept: 'application/json', 'User-Agent': UA } });
    if (!r.ok) console.error('fotmob', r.status, path);
    return r.ok ? ((await r.json()) as T) : null;
  } catch (e) {
    console.error('fotmob', String(e), path);
    return null;
  }
}

// --- Ligar o jogo ---------------------------------------------------------------------------------

interface Listed {
  id: number;
  ts: number;
  home: string;
  away: string;
}

async function day(date: string): Promise<Listed[] | null> {
  const key = `fotmob:day?date=${date}`;
  const hit = await read(key);
  if (hit && age(hit) < 3 * 3600) return hit.data as Listed[];
  const res = await get<{ leagues?: { matches?: { id: number; home: { name: string }; away: { name: string }; status?: { utcTime?: string } }[] }[] }>(
    `matches?date=${date}`,
  );
  if (!res) return (hit?.data as Listed[]) ?? null;
  const list = (res.leagues ?? []).flatMap((l) =>
    (l.matches ?? []).map((m) => ({ id: m.id, ts: Date.parse(m.status?.utcTime ?? '') / 1000 || 0, home: m.home.name, away: m.away.name })),
  );
  await write(key, list);
  return list;
}

const ymd = (ts: number) => new Date(ts * 1000).toISOString().slice(0, 10).replace(/-/g, '');

export interface Fx {
  ts: number;
  home: string;
  away: string;
}

/** ID do jogo no FotMob; `failed` quando o FotMob não respondeu (aí não se guarda o "não encontrado"). */
async function findMatch(fixture: number, fx: Fx): Promise<{ id: number | null; failed?: boolean }> {
  const key = `fotmob:map?fixture=${fixture}`;
  const hit = await read(key);
  const prev = hit?.data as { id: number | null } | undefined;
  if (hit && prev && (prev.id || age(hit) < 300)) return { id: prev.id };
  let failed = false;
  let best: { id: number; score: number } | null = null;
  // O FotMob agrupa os dias por fuso: um jogo perto da meia-noite pode estar no dia ao lado.
  for (const date of [...new Set([ymd(fx.ts), ymd(fx.ts - 3 * 3600), ymd(fx.ts + 3 * 3600)])]) {
    const list = await day(date);
    if (!list) failed = true;
    for (const m of list ?? []) {
      if (Math.abs(m.ts - fx.ts) > 45 * 60) continue;
      const score = similar(fx.home, m.home) + similar(fx.away, m.away);
      if (score >= 1 && (!best || score > best.score)) best = { id: m.id, score };
    }
    if (best && best.score >= 1.5) break;
  }
  if (best || !failed) await write(key, { id: best?.id ?? null });
  if (!best) console.log('fotmob: sem jogo', fx.home, fx.away, new Date(fx.ts * 1000).toISOString());
  return { id: best?.id ?? null, failed: !best && failed };
}

// --- Detalhe do jogo -------------------------------------------------------------------------------

type Side = 'h' | 'a';
type Val = number | string | null;
export interface FmStat {
  key: string;
  title: string;
  h: Val;
  a: Val;
}
export interface FmEvent {
  type: 'goal' | 'card' | 'sub';
  m: number;
  x: number;
  side: Side;
  who?: string;
  /** Assistência no golo; quem sai na substituição. */
  who2?: string;
  card?: string;
  own?: boolean;
  pen?: boolean;
}
export interface FmShot {
  m: number;
  x: number;
  side: Side;
  /** Goal, AttemptSaved, Miss, Post… */
  t: string;
  xg: number;
  on: boolean;
  blocked: boolean;
  /** Posição (0–105 × 0–68), sempre a atacar para a direita. */
  pos: [number, number];
  who?: string;
}
export interface FmMatch {
  id: number;
  state: 'pre' | 'in' | 'post';
  /** [minuto, valor −100…100]; positivo = casa. */
  momentum: [number, number][];
  stats: { all: FmStat[]; h1: FmStat[]; h2: FmStat[] };
  events: FmEvent[];
  shots: FmShot[];
}

interface RawStat {
  key?: string;
  title?: string;
  type?: string;
  stats?: Val[];
}
interface Details {
  general?: { homeTeam?: { id: number }; started?: boolean; finished?: boolean };
  content?: {
    matchFacts?: { events?: { events?: Record<string, unknown>[] } };
    stats?: { Periods?: Record<string, { stats?: { stats?: RawStat[] }[] }> };
    shotmap?: { shots?: Record<string, unknown>[] };
    momentum?: { main?: { data?: { minute: number; value: number | null }[] } };
  };
}

function stats(groups?: { stats?: RawStat[] }[]): FmStat[] {
  const out: FmStat[] = [];
  const seen = new Set<string>();
  for (const g of groups ?? [])
    for (const s of g.stats ?? []) {
      if (s.type === 'title' || !s.key || !s.stats || seen.has(s.key)) continue;
      seen.add(s.key);
      out.push({ key: s.key, title: s.title ?? s.key, h: s.stats[0] ?? null, a: s.stats[1] ?? null });
    }
  return out;
}

const name = (v: unknown) => (typeof v === 'string' && v && v !== '<TBD>' ? v : undefined);

function compact(id: number, d: Details): FmMatch {
  const c = d.content ?? {};
  const homeId = d.general?.homeTeam?.id;
  const events: FmEvent[] = [];
  for (const e of c.matchFacts?.events?.events ?? []) {
    const type = e.type === 'Goal' ? 'goal' : e.type === 'Card' ? 'card' : e.type === 'Substitution' ? 'sub' : null;
    if (!type || typeof e.time !== 'number') continue;
    const player = e.player as { name?: string } | undefined;
    const swap = e.swap as { name?: string }[] | undefined;
    events.push({
      type,
      m: e.time,
      x: Number(e.overloadTime) || 0,
      side: e.isHome ? 'h' : 'a',
      ...(type === 'sub' ? { who: name(swap?.[0]?.name), who2: name(swap?.[1]?.name) } : { who: name(player?.name) }),
      ...(type === 'goal' && name(e.assistStr) ? { who2: String(e.assistStr).replace(/^assist by /i, '') } : {}),
      ...(type === 'card' ? { card: String(e.card ?? 'Yellow') } : {}),
      ...(e.ownGoal ? { own: true } : {}),
      ...(e.isPenalty || /penalty/i.test(String(e.goalDescriptionKey ?? '')) ? { pen: true } : {}),
    });
  }
  const shots: FmShot[] = (c.shotmap?.shots ?? []).map((s) => ({
    m: Number(s.min) || 0,
    x: Number(s.minAdded) || 0,
    side: s.teamId === homeId ? 'h' : 'a',
    t: String(s.eventType ?? ''),
    xg: Math.round((Number(s.expectedGoals) || 0) * 1000) / 1000,
    on: !!s.isOnTarget,
    blocked: !!s.isBlocked,
    pos: [Math.round(Number(s.x) * 10) / 10, Math.round(Number(s.y) * 10) / 10],
    ...(name(s.playerName) ? { who: name(s.playerName) } : {}),
  }));
  const P = c.stats?.Periods ?? {};
  const g = d.general ?? {};
  return {
    id,
    state: g.finished ? 'post' : g.started ? 'in' : 'pre',
    momentum: (c.momentum?.main?.data ?? []).filter((p) => p.value != null).map((p) => [p.minute, p.value as number]),
    stats: { all: stats(P.All?.stats), h1: stats(P.FirstHalf?.stats), h2: stats(P.SecondHalf?.stats) },
    events: events.sort((a, b) => a.m - b.m || a.x - b.x),
    shots,
  };
}

async function details(id: number) {
  const key = `fotmob:match?id=${id}`;
  const hit = await read(key);
  const cached = hit?.data as FmMatch | undefined;
  if (hit && cached && age(hit) < (cached.state === 'post' ? 7 * 86400 : cached.state === 'pre' ? 600 : 60)) return { data: cached, cached: true, fetchedAt: hit.fetched_at };
  const d = await get<Details>(`matchDetails?matchId=${id}`);
  if (!d?.general) return cached ? { data: cached, cached: true, stale: true, fetchedAt: hit!.fetched_at } : null;
  const data = compact(id, d);
  await write(key, data);
  return { data, cached: false, fetchedAt: new Date().toISOString() };
}

/** Dados do FotMob de um jogo da API-Football (pelo ID). */
export async function fotmobMatch(fixture: number, given?: Partial<Fx>): Promise<Result> {
  const empty = (error: string) => ({ data: { response: [] }, cached: false, error });
  let fx: Fx | null = given?.ts && given.home && given.away ? { ts: given.ts, home: given.home, away: given.away } : null;
  if (!fx) {
    const { data } = await admin.from('api_cache').select('data').eq('key', `fixtures?id=${fixture}`).maybeSingle();
    const f = (data?.data as { response?: { fixture: { timestamp: number }; teams: { home: { name: string }; away: { name: string } } }[] })?.response?.[0];
    if (f) fx = { ts: f.fixture.timestamp, home: f.teams.home.name, away: f.teams.away.name };
  }
  if (!fx) return empty('Jogo ainda não carregado.');
  const { id, failed } = await findMatch(fixture, fx);
  if (!id) return empty(failed ? 'O FotMob não respondeu. Tenta daqui a pouco.' : 'O FotMob não acompanha este jogo.');
  const r = await details(id);
  if (!r) return empty('O FotMob não respondeu.');
  return { data: { response: [r.data] }, cached: r.cached, stale: 'stale' in r ? r.stale : undefined, fetchedAt: r.fetchedAt };
}
