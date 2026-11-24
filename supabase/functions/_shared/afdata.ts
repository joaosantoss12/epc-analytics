// API-Football ao lado da Sportmonks. Cada liga vem de uma só fonte (sem jogos repetidos): as do mapa LEAGUE vêm da
// Sportmonks, todas as outras (Champions, Liga Europa, Conference, Taça da Liga, League One…) da API-Football.
// Os IDs de equipa das duas fontes são números pequenos e colidiam, por isso as equipas da API-Football saem daqui
// com AF_TEAM somado (só na resposta: a cache guarda os dados tal como vêm) e os pedidos com esses IDs voltam a
// ser traduzidos antes de irem à API.
import { cacheKey, callApi, ttl, type Params, type Result } from './apifootball.ts';
import { age, read, write } from './cache.ts';
import { LEAGUE, type Raw } from './sportmonks.ts';

export const AF_TEAM = 100_000_000;

/** Ligas do catálogo da app (src/lib/competitions.ts) que não estão na Sportmonks: estas vêm da API-Football. */
const CATALOG = [
  94, 95, 96, 97, 39, 40, 41, 42, 45, 48, 140, 141, 143, 135, 136, 137, 78, 79, 81, 61, 62, 66, 88, 89, 144, 179, 203, 197, 207, 218, 119, 113, 103,
  106, 345, 333, 235, 307, 253, 262, 71, 72, 73, 128, 98, 2, 3, 848, 13, 11, 1, 15, 4, 5, 43, 180, 204, 210, 283, 286, 271, 172, 332, 373, 318, 357,
  244, 164, 129, 265, 239, 268, 281, 242, 99, 292, 169, 188, 301, 305, 233, 200, 288, 17, 18, 12, 16, 531, 9, 10,
];
export const AF_LEAGUES = new Set(CATALOG.filter((id) => !LEAGUE[id]));

/** Esta liga vem da API-Football? (`src=af` obriga, para os modelos das competições europeias). */
export const afLeague = (league: unknown, src?: unknown) => !!Number(league) && (src === 'af' || !LEAGUE[Number(league)]);

const TEAM_LOGO = /\/football\/teams\/\d+\.png/;
const PLAYER_PHOTO = (id: number) => `https://media.api-sports.io/football/players/${id}.png`;

/** IDs de equipa da API-Football → espaço próprio; fotos nos jogadores dos onzes. Não altera o original. */
export function shift<T>(x: T): T {
  if (Array.isArray(x)) return x.map(shift) as T;
  if (!x || typeof x !== 'object') return x;
  const o = x as Raw;
  const out: Raw = {};
  for (const k of Object.keys(o)) out[k] = shift(o[k]);
  if (typeof o.id === 'number' && o.id > 0 && o.id < AF_TEAM && typeof o.logo === 'string' && TEAM_LOGO.test(o.logo)) out.id = o.id + AF_TEAM;
  // Onzes: { player: { id, name, number, pos, grid } } sem foto.
  if (o.player && typeof o.player === 'object' && typeof o.player.id === 'number' && o.player.id > 0 && !o.player.photo && 'pos' in o.player) {
    out.player = { ...out.player, photo: PLAYER_PHOTO(o.player.id) };
  }
  return out as T;
}

/** IDs de equipa vindos da app → os da API-Football. */
export function unshift(p: Params): Params {
  const q: Params = { ...p };
  if (Number(q.team) >= AF_TEAM) q.team = Number(q.team) - AF_TEAM;
  if (q.h2h) q.h2h = String(q.h2h).split('-').map((v) => (Number(v) >= AF_TEAM ? Number(v) - AF_TEAM : Number(v))).join('-');
  return q;
}

export const isAfTeam = (id: unknown) => Number(id) >= AF_TEAM;

const list = (r: { data?: unknown }) => (((r.data as { response?: unknown[] })?.response ?? []) as Raw[]);

/**
 * Jogos de um dia ou ao vivo da API-Football, só das ligas de AF_LEAGUES (a resposta completa traz o mundo inteiro
 * e pesa megas). Cache própria com a lista já filtrada.
 */
export async function afFixtureList(p: Params): Promise<Result> {
  const key = `af1|${cacheKey('fixtures', p)}`;
  const hit = await read(key);
  if (hit && age(hit) < ttl('fixtures', p)) return { data: hit.data, cached: true, fetchedAt: hit.fetched_at };
  const res = await callApi('fixtures', p);
  if (res.error) {
    if (hit) return { data: hit.data, cached: true, stale: true, error: res.error, fetchedAt: hit.fetched_at };
    return { data: { response: [], paging: null }, cached: false, error: res.error };
  }
  const data = { response: list(res).filter((f) => AF_LEAGUES.has(Number(f.league?.id))), paging: null };
  await write(key, data);
  return { data, cached: false, fetchedAt: new Date().toISOString() };
}

/** Junta duas respostas (Sportmonks primeiro, API-Football depois, já com IDs deslocados). */
export function merge(a: Result, b: Result): Result {
  const response = [...list(a), ...shift(list(b))];
  response.sort((x, y) => (x.fixture?.timestamp ?? 0) - (y.fixture?.timestamp ?? 0));
  return { ...a, data: { response, paging: null }, error: a.error && b.error ? a.error : undefined, stale: a.stale || b.stale };
}

export const shifted = (r: Result): Result => ({ ...r, data: shift(r.data) });
