// Ponto único dos dados de futebol da app: tudo vem da Sportmonks (smdata.ts) no formato da API-Football, com cache
// partilhada; as odds continuam na API-Football com a ESPN de recurso (odds.ts). Jogos antigos guardados em apostas e
// tips têm IDs da API-Football (abaixo de SM_MIN_ID) e esses continuam a ir lá.
import { apiFootball, cacheKey, callApi, ttl, type Params, type Result } from './apifootball.ts';
import { age, read, write } from './cache.ts';
import { oddsData, type Games } from './odds.ts';
import { smData, type Out } from './smdata.ts';
import { SM_MIN_ID, type Raw } from './sportmonks.ts';

const isOdds = (path: string) => path === 'odds' || path === 'odds/live';

/** Jogos da Sportmonks para o módulo de odds (pela cache daqui, para não repetir pedidos). */
const games: Games = {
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

/** Pedido sem cache (resumos calculados no servidor e alertas). */
export async function dataCall(path: string, p: Params): Promise<Out> {
  if (path === 'fixtures' && p.ids) {
    const { sm, af } = splitIds(String(p.ids));
    const [a, b] = await Promise.all([
      sm.length ? smData('fixtures', { ids: sm.join('-') }) : Promise.resolve<Out>({ data: { response: [], paging: null } }),
      af.length ? callApi('fixtures', { ids: af.join('-') }) : Promise.resolve({ data: { response: [] as unknown[], paging: null } }),
    ]);
    if (a.error && (b.error || !af.length)) return { error: a.error };
    return { data: { response: [...(a.data?.response ?? []), ...((b.data?.response as unknown[]) ?? [])], paging: null } };
  }
  if (isOdds(path)) return oddsData(path, p, games);
  return smData(path, p);
}

/** Pedido no formato da API-Football, com cache partilhada (e os últimos dados guardados se a fonte falhar). */
export async function footballData(path: string, p: Params): Promise<Result> {
  const id = Number(p.id ?? p.fixture) || 0;
  // Jogos antigos (IDs da API-Football): detalhe e estatísticas continuam lá. As odds tratam disto em odds.ts.
  if (id && id < SM_MIN_ID && !isOdds(path)) return apiFootball(path, p);
  if (path === 'fixtures' && p.ids) {
    const { sm, af } = splitIds(String(p.ids));
    if (!sm.length) return apiFootball(path, p);
    if (af.length) {
      const [a, b] = await Promise.all([footballData(path, { ...p, ids: sm.join('-') }), apiFootball(path, { ...p, ids: af.join('-') })]);
      const list = (r: Result) => ((r.data as { response?: unknown[] })?.response ?? []) as unknown[];
      return { ...a, data: { response: [...list(a), ...list(b)], paging: null }, error: a.error ?? b.error };
    }
  }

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
