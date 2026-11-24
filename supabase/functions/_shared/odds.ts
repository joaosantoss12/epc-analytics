// Odds: na API-Football (a Sportmonks Growth não tem odds) e, quando esta falha ou não tem o jogo, ESPN.
// Os jogos da app têm IDs da Sportmonks; aqui ligam-se aos da API-Football pela hora e pelos nomes (um pedido por dia,
// guardado) e as respostas voltam com o ID da Sportmonks. Plano grátis da API-Football: 100 pedidos/dia, por isso
// se ela recusar por causa do plano fica-se só com a ESPN durante umas horas, sem gastar mais pedidos.
import { apiFootball, callApi, type Params } from './apifootball.ts';
import { age, lisbonDay, read, similar, write } from './cache.ts';
import { espnOdds } from './espn.ts';
import { LEAGUE, SM_MIN_ID, type Raw } from './sportmonks.ts';
import type { Out } from './smdata.ts';

/** Jogos da Sportmonks (no formato da API-Football) que o módulo de odds precisa de consultar. */
export interface Games {
  day(d: string): Promise<Raw[]>;
  one(id: number): Promise<Raw | null>;
}

const ok = (response: unknown[], paging = { current: 1, total: 1 }): Out => ({ data: { response, paging } });

// --- A API-Football recusou por causa do plano? --------------------------------------------------

const BLOCK = 'af:blocked';
const blocked = async () => {
  const hit = await read(BLOCK);
  return !!hit && age(hit) < 6 * 3600;
};
const noteError = async (error?: string) => {
  if (error && /plan|season|subscription|access/i.test(error)) await write(BLOCK, { error });
};

// --- Ligar jogos Sportmonks ↔ API-Football ---------------------------------------------------------

type AfRow = [id: number, ts: number, league: number, home: string, away: string];

/** Jogos da API-Football num dia de Lisboa (só das ligas do plano). 1 pedido, guardado 6 h (falhas 30 min). */
async function afDay(d: string): Promise<AfRow[] | null> {
  const key = `af:day?d=${d}`;
  const hit = await read(key);
  const rows = hit?.data as AfRow[] | null | undefined;
  if (hit && age(hit) < (rows ? 6 * 3600 : 1800)) return rows ?? null;
  if (await blocked()) return rows ?? null;
  const res = await callApi('fixtures', { date: d, timezone: 'Europe/Lisbon' });
  if (res.error) {
    await noteError(res.error);
    if (!rows) await write(key, null);
    return rows ?? null;
  }
  const list = ((res.data?.response ?? []) as Raw[])
    .filter((f) => LEAGUE[f.league?.id])
    .map((f): AfRow => [f.fixture.id, f.fixture.timestamp, f.league.id, f.teams.home.name, f.teams.away.name]);
  await write(key, list);
  return list;
}

/** O mesmo jogo na API-Football (para as previsões e lesões de lá). Jogos da API-Football devolvem o próprio ID. */
export async function afFixtureId(id: number, games: Games): Promise<number | null> {
  if (id < SM_MIN_ID) return id;
  if (await blocked()) return null;
  const f = await games.one(id);
  if (!f) return null;
  return (await dayMap(lisbonDay(f.fixture.timestamp), games)).get(id) ?? null;
}

/** Mapa Sportmonks → API-Football dos jogos de um dia. */
async function dayMap(d: string, games: Games): Promise<Map<number, number>> {
  const key = `odds:daymap?d=${d}`;
  const hit = await read(key);
  if (hit && age(hit) < 3 * 3600) return new Map(hit.data as [number, number][]);
  const af = await afDay(d);
  if (!af) return new Map((hit?.data as [number, number][]) ?? []);
  const pairs: [number, number][] = [];
  for (const f of await games.day(d)) {
    if (f.fixture.id < SM_MIN_ID) continue; // já é da API-Football
    let best: { id: number; score: number } | null = null;
    for (const [id, ts, league, home, away] of af) {
      if (Math.abs(ts - f.fixture.timestamp) > 45 * 60) continue;
      const names = similar(f.teams.home.name, home) + similar(f.teams.away.name, away);
      if (names < 1) continue;
      const score = names + (league === f.league.id ? 0.5 : 0);
      if (!best || score > best.score) best = { id, score };
    }
    if (best) pairs.push([f.fixture.id, best.id]);
  }
  await write(key, pairs);
  return new Map(pairs);
}

const espnEntry = async (f: Raw) => {
  const bm = await espnOdds({ ts: f.fixture.timestamp, home: f.teams.home.name, away: f.teams.away.name, league: f.league.id });
  return bm ? { league: { id: f.league.id, season: f.league.season }, fixture: { id: f.fixture.id, timestamp: f.fixture.timestamp }, bookmakers: [bm] } : null;
};

/** Reescreve `fixture.id` (API-Football → Sportmonks) e deixa cair os que não se ligaram. */
function remap(list: Raw[], back: Map<number, number>) {
  return list.flatMap((e) => {
    const id = back.get(e?.fixture?.id);
    return id ? [{ ...e, fixture: { ...e.fixture, id } }] : [];
  });
}

/** `odds` e `odds/live` com IDs da Sportmonks. */
export async function oddsData(path: string, p: Params, games: Games): Promise<Out> {
  const fixture = Number(p.fixture) || 0;
  // Apostas e tips antigas guardam IDs da API-Football: vão direto.
  if (fixture && fixture < SM_MIN_ID) {
    const r = await apiFootball(path, p);
    return r.error && !r.cached ? { error: r.error } : { data: r.data as Out['data'] };
  }

  if (fixture) {
    const f = await games.one(fixture);
    if (!f) return { error: 'Jogo não encontrado.' };
    const map = await dayMap(lisbonDay(f.fixture.timestamp), games);
    const af = map.get(fixture);
    if (af && !(await blocked())) {
      const r = await apiFootball(path, { ...p, fixture: af });
      await noteError(r.error);
      const list = ((r.data as { response?: Raw[] })?.response ?? []) as Raw[];
      if (list.length) return ok(remap(list, new Map([[af, fixture]])));
    }
    if (path === 'odds/live') return ok([]);
    const e = await espnEntry(f);
    return ok(e ? [e] : []);
  }

  // Odds de uma liga num dia (com páginas, como na API-Football).
  const d = String(p.date ?? '');
  const league = Number(p.league);
  if (!d || !league) return { error: 'Pedido de odds não suportado.' };
  const page = Number(p.page) || 1;
  // Ligas que só existem na API-Football: os jogos da app já têm os IDs de lá.
  if (!LEAGUE[league]) {
    const r = await apiFootball('odds', p);
    await noteError(r.error);
    const data = r.data as { response?: Raw[]; paging?: { current: number; total: number } } | undefined;
    return ok(data?.response ?? [], data?.paging ?? { current: page, total: page });
  }
  const map = await dayMap(d, games);
  const back = new Map([...map].map(([s, a]) => [a, s]));
  if (map.size && !(await blocked())) {
    const r = await apiFootball('odds', p);
    await noteError(r.error);
    const data = r.data as { response?: Raw[]; paging?: { current: number; total: number } } | undefined;
    if (data?.response?.length) return ok(remap(data.response, back), data.paging ?? { current: page, total: page });
    if (page > 1) return ok([], { current: page, total: page });
  }
  if (page > 1) return ok([], { current: page, total: 1 });
  const list = (await games.day(d)).filter((f) => f.league.id === league && ['NS', 'TBD'].includes(f.fixture.status.short));
  const out = [];
  for (const f of list) {
    const e = await espnEntry(f);
    if (e) out.push(e);
  }
  return ok(out);
}
