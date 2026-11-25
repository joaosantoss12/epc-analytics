// Ponto único dos dados de futebol da app, no formato da API-Football e com cache partilhada. Duas fontes, cada liga
// numa só (afdata.ts): as do mapa LEAGUE vêm da Sportmonks (smdata.ts), as restantes (competições europeias, taças,
// divisões inferiores…) da API-Football. Jogos com IDs abaixo de SM_MIN_ID são da API-Football; equipas com IDs a
// partir de AF_TEAM também. As odds estão em odds.ts.
import { afFixtureList, afLeague, isAfTeam, merge, shift, shifted, unshift } from './afdata.ts';
import { apiFootball, cacheKey, callApi, ttl, type Params, type Result } from './apifootball.ts';
import { age, read, write } from './cache.ts';
import { oddsData, type Games } from './odds.ts';
import { smData, type Out } from './smdata.ts';
import { SM_MIN_ID, type Raw } from './sportmonks.ts';

const isOdds = (path: string) => path === 'odds' || path === 'odds/live';

/** Jogos da Sportmonks para o módulo de odds (pela cache daqui, para não repetir pedidos). */
export const games: Games = {
  async day(d) {
    const r = await footballData('fixtures', { date: d, timezone: 'Europe/Lisbon' });
    return ((r.data as { response?: Raw[] })?.response ?? []) as Raw[];
  },
  async one(id) {
    const r = await footballData('fixtures', { id });
    return ((r.data as { response?: Raw[] })?.response?.[0] ?? null) as Raw | null;
  },
};

/** Estatísticas de um jogo terminado não mudam: uma semana. Ao vivo, 2 minutos. */
async function statsTtl(p: Params) {
  const hit = await read(`sm1|fixtures?id=${p.fixture}`);
  const status = (hit?.data as { response?: Raw[] })?.response?.[0]?.fixture?.status?.short;
  return ['FT', 'AET', 'PEN'].includes(status) ? 7 * 86400 : 120;
}

/** IDs de jogo separados entre Sportmonks e API-Football (antigos). */
function splitIds(ids: string) {
  const all = ids.split('-').map(Number);
  return { sm: all.filter((x) => x >= SM_MIN_ID), af: all.filter((x) => x < SM_MIN_ID) };
}

const asOut = (r: Result): Out => (r.error && !r.cached ? { error: r.error } : { data: r.data as Out['data'] });

/** A API-Football não tem classificação ao vivo ("The live field do not exist"): pede-se a normal. */
const afParams = (path: string, p: Params) => {
  if (path !== 'standings' || !('live' in p)) return p;
  const { live: _, ...rest } = p;
  return rest;
};

/** Pedido que vai à API-Football (IDs de equipa traduzidos à ida e à volta). */
const toAf = async (path: string, p: Params) => shifted(await apiFootball(path, unshift(afParams(path, p))));

/** Este pedido é para a API-Football? */
function goesToAf(path: string, p: Params, src: unknown) {
  const id = Number(p.id ?? p.fixture) || 0;
  if (id) return id < SM_MIN_ID;
  if (isAfTeam(p.team)) return true;
  if (p.h2h) return String(p.h2h).split('-').some(isAfTeam);
  if (p.league) return afLeague(p.league, src);
  return false;
}

/** Pedido sem cache (resumos calculados no servidor e alertas). Os jogos do dia e ao vivo da API-Football têm cache curta. */
export async function dataCall(path: string, q: Params): Promise<Out> {
  const { src, ...p } = q;
  if (isOdds(path)) return oddsData(path, p, games);
  if (path === 'fixtures' && (p.live || p.date) && !p.league) {
    const [a, b] = await Promise.all([smData(path, p), afFixtureList(p)]);
    return asOut(merge({ data: a.data ?? { response: [] }, cached: false, error: a.error }, b));
  }
  if (path === 'fixtures' && p.ids) {
    const { sm, af } = splitIds(String(p.ids));
    const [a, b] = await Promise.all([
      sm.length ? smData('fixtures', { ids: sm.join('-') }) : Promise.resolve<Out>({ data: { response: [], paging: null } }),
      af.length ? callApi('fixtures', { ids: af.join('-') }) : Promise.resolve({ data: { response: [] as unknown[], paging: null } }),
    ]);
    if (a.error && (b.error || !af.length)) return { error: a.error };
    return { data: { response: [...(a.data?.response ?? []), ...shift((b.data?.response as unknown[]) ?? [])], paging: null } };
  }
  if (goesToAf(path, p, src)) {
    const r = await callApi(path, unshift(afParams(path, p)));
    return r.error ? { error: r.error } : { data: shift(r.data) as Out['data'] };
  }
  return smData(path, p);
}

/** Pedido no formato da API-Football, com cache partilhada (e os últimos dados guardados se a fonte falhar). */
export async function footballData(path: string, q: Params): Promise<Result> {
  const { src, ...p } = q;
  // Odds: odds.ts decide a fonte. Jogos, equipas, confrontos e ligas da API-Football vão lá.
  if (!isOdds(path) && goesToAf(path, p, src)) return toAf(path, p);
  if (path === 'fixtures' && p.ids) {
    const { sm, af } = splitIds(String(p.ids));
    if (!sm.length) return toAf(path, p);
    if (af.length) {
      const [a, b] = await Promise.all([footballData(path, { ...p, ids: sm.join('-') }), toAf(path, { ...p, ids: af.join('-') })]);
      const list = (r: Result) => ((r.data as { response?: unknown[] })?.response ?? []) as unknown[];
      return { ...a, data: { response: [...list(a), ...list(b)], paging: null }, error: a.error ?? b.error };
    }
  }
  // Dia e ao vivo: as duas fontes juntas (cada uma com as suas ligas).
  if (path === 'fixtures' && (p.date || p.live) && !p.league && !p.ids) {
    const [a, b] = await Promise.all([smCached(path, p), afFixtureList(p)]);
    return merge(a, b);
  }
  // Últimos / próximos jogos de uma equipa: a Sportmonks não tem as provas europeias, que vêm da API-Football.
  if (path === 'fixtures' && p.team && (p.last || p.next) && !p.league) return withEurope(await smCached(path, p), p);
  return smCached(path, p);
}

/** Champions, Liga Europa e Conference (API-Football). */
const EUROPE = [2, 3, 848];
const GENERIC = new Set(['fc', 'cf', 'afc', 'sc', 'ac', 'cd', 'sl', 'fk', 'sk', 'bk', 'if', 'ss', 'as', 'us', 'club', 'de', 'the']);
/** Nome comparável entre fontes ("FC Porto" = "Porto", "Atlético" = "Atletico"). */
const norm = (name: unknown) =>
  String(name ?? '')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w && !GENERIC.has(w))
    .join(' ');

/**
 * Junta aos jogos da Sportmonks os da equipa nas provas europeias desta época. As equipas das duas fontes têm IDs
 * diferentes, por isso liga-se pelo nome, e a equipa pedida fica com o ID e o emblema da Sportmonks (a app sabe
 * de que lado está). Só usa as listas das épocas europeias, que estão em cache e são partilhadas (nada por equipa).
 */
async function withEurope(base: Result, p: Params): Promise<Result> {
  const list = ((base.data as { response?: Raw[] })?.response ?? []) as Raw[];
  const team = Number(p.team);
  const me = list.map((f) => (f.teams?.home?.id === team ? f.teams.home : f.teams?.away?.id === team ? f.teams.away : null)).find(Boolean) as Raw | undefined;
  if (!me?.name) return base;
  const name = norm(me.name);
  const now = new Date();
  const season = now.getUTCFullYear() - (now.getUTCMonth() < 6 ? 1 : 0);
  const lists = await Promise.all(EUROPE.map((league) => footballData('fixtures', { league, season, timezone: 'Europe/Lisbon' }).catch(() => null)));
  const last = !!p.last;
  const nowS = Date.now() / 1000;
  const seen = new Set(list.map((f) => f.fixture?.id));
  const extra: Raw[] = [];
  for (const r of lists)
    for (const f of ((r?.data as { response?: Raw[] })?.response ?? []) as Raw[]) {
      const side = norm(f.teams?.home?.name) === name ? 'home' : norm(f.teams?.away?.name) === name ? 'away' : null;
      if (!side || seen.has(f.fixture?.id)) continue;
      const done = ['FT', 'AET', 'PEN'].includes(f.fixture?.status?.short);
      if (last ? !done : f.fixture?.timestamp < nowS || done) continue;
      extra.push({ ...f, teams: { ...f.teams, [side]: { ...f.teams[side], id: me.id, logo: me.logo ?? f.teams[side].logo } } });
    }
  if (!extra.length) return base;
  const n = Number(p.last ?? p.next) || 10;
  const all = [...list, ...extra].sort((a, b) => (last ? b.fixture.timestamp - a.fixture.timestamp : a.fixture.timestamp - b.fixture.timestamp)).slice(0, n);
  return { ...base, data: { ...(base.data as object), response: all } };
}

/** Pedido à Sportmonks (ou odds) com cache partilhada. */
async function smCached(path: string, p: Params): Promise<Result> {
  // Detalhe de um jogo com outra marca desde que traz as fotos dos jogadores nos onzes (a cache antiga não as tem).
  const key = `${path === 'fixtures' && p.id ? 'sm1p' : 'sm1'}|${cacheKey(path, p)}`;
  const hit = await read(key);
  const life = path === 'fixtures/statistics' ? await statsTtl(p) : ttl(path, p);
  if (hit && age(hit) < life) return { data: hit.data, cached: true, fetchedAt: hit.fetched_at };

  const res = isOdds(path) ? await oddsData(path, p, games) : await smData(path, p);
  if (res.error || !res.data) {
    const error = res.error ?? 'Sem resposta.';
    if (hit) return { data: hit.data, cached: true, stale: true, error, fetchedAt: hit.fetched_at };
    return { data: { response: [], paging: null }, cached: false, error };
  }
  await write(key, res.data);
  return { data: res.data, cached: false, fetchedAt: new Date().toISOString() };
}
