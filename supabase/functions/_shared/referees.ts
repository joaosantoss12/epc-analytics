// Cartões (por árbitro e por equipa) e cantos numa liga/época. A API não dá médias destas: junta-se a lista da época
// (já em cache) com as estatísticas de cada jogo (`fixtures?ids=`, 20 jogos por pedido).
// Fica guardado só um resumo por jogo e de 12 em 12h pedem-se apenas os jogos que acabaram entretanto,
// por isso os utilizadores nunca chamam a API diretamente aqui. O mesmo pedido traz os jogadores (minutos, amarelos,
// faltas), que dão os amarelos por jogador, e os eventos, que dão o minuto de cada golo, sem pedidos extra.
import { admin, apiFootball, callApi, usageToday, type Result } from './apifootball.ts';

const FINISHED = ['FT', 'AET', 'PEN'];
const TTL = 12 * 3600;
const CHUNK = 20;
const MAX_CHUNKS = 25; // teto por atualização (500 jogos)
/** Jogos guardados antes de haver jogadores ou minutos dos golos: voltam a ser pedidos aos poucos (teto por atualização e por liga). */
const BACKFILL_CHUNKS = 6;
/**
 * Cantos da 1ª parte: só `fixtures/statistics?half=true` os dá, um pedido por jogo (só há dados desde a época 2024).
 * Recolhem-se aos poucos, dos jogos mais recentes para trás: no máximo isto por atualização e só com o dia abaixo de metade do teto.
 */
const HALF_PER_UPDATE = 24;
const HALF_FROM_SEASON = 2024;

/** Jogador que entrou em campo: [id, lado (0 casa, 1 fora), minutos, levou amarelo (0/1), faltas cometidas, titular (0/1)]. */
type Appearance = [number, 0 | 1, number, 0 | 1, number, 0 | 1];
/** Golo: [minuto (os descontos ficam no último minuto da parte: 45 ou 90; prolongamento 91–120), lado que marcou (0 casa, 1 fora)]. */
type Goal = [number, 0 | 1];
/** Cartão: [minuto (descontos no 45 ou 90), lado (0 casa, 1 fora), tipo (0 amarelo, 1 segundo amarelo, 2 vermelho direto)]. */
type Booking = [number, 0 | 1, 0 | 1 | 2];
/**
 * Por jogo: árbitro, equipas, [amarelos casa, vermelhos casa, amarelos fora, vermelhos fora] [cantos casa, cantos fora], [remates à baliza casa, fora],
 * os jogadores e os golos com minuto (null = sem dados; `k`/`s`/`p`/`g` ausente = guardado antes de haver esse dado, volta a ser pedido uma vez).
 */
type Game = { r: string; h: number; a: number; c: [number, number, number, number] | null; k?: [number, number] | null; s?: [number, number] | null; p?: Appearance[] | null; g?: Goal[] | null; y?: Booking[] | null; kh?: [number, number] | null };
/** `names`: nome de cada jogador (por id), guardado uma vez e não em cada jogo. `og`: de que lado a API põe os autogolos (ver `goals`). */
type Store = { games: Record<string, Game>; names?: Record<string, string>; og?: 'team' | 'flip' };

interface ApiFixture {
  fixture: { id: number; referee: string | null; status: { short: string } };
  teams: { home: { id: number }; away: { id: number } };
  goals?: { home: number | null; away: number | null };
  score?: { halftime?: { home: number | null; away: number | null } };
  events?: { type: string; detail: string; comments?: string | null; time?: { elapsed: number | null; extra?: number | null }; team: { id: number } }[];
  statistics?: { team: { id: number }; statistics: { type: string; value: number | string | null }[] }[];
  players?: {
    team: { id: number };
    players: {
      player: { id: number; name: string };
      statistics?: { games?: { minutes: number | null; substitute?: boolean }; cards?: { yellow: number | null; red: number | null }; fouls?: { committed: number | null } }[];
    }[];
  }[];
}

/** Mesmo árbitro escrito de formas diferentes ("A. Taylor", "Anthony Taylor, England") → "a taylor". */
export function refereeKey(raw: string): string {
  const name = raw.split(',')[0].normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z\s.-]/g, '').trim();
  const parts = name.split(/[\s.]+/).filter(Boolean);
  if (parts.length < 2) return parts[0] ?? '';
  return `${parts[0][0]} ${parts[parts.length - 1]}`;
}
const cleanName = (raw: string) => raw.split(',')[0].trim();

/** Par [casa, fora] de uma estatística do jogo ('Corner Kicks', 'Shots on Goal'…). */
function teamStat(f: ApiFixture, type: string): [number, number] | null {
  if (f.statistics?.length !== 2) return null;
  const get = (team: number) => f.statistics?.find((s) => s.team.id === team)?.statistics.find((s) => s.type === type)?.value;
  const h = get(f.teams.home.id);
  const a = get(f.teams.away.id);
  return h == null && a == null ? null : [Number(h) || 0, Number(a) || 0];
}

function cards(f: ApiFixture): Game['c'] {
  const stat = (team: number, type: string) => {
    const v = f.statistics?.find((s) => s.team.id === team)?.statistics.find((s) => s.type === type)?.value;
    return v == null ? 0 : Number(v) || 0;
  };
  if (f.statistics?.length === 2) return [stat(f.teams.home.id, 'Yellow Cards'), stat(f.teams.home.id, 'Red Cards'), stat(f.teams.away.id, 'Yellow Cards'), stat(f.teams.away.id, 'Red Cards')];
  if (!f.events?.length) return null;
  const c: [number, number, number, number] = [0, 0, 0, 0];
  for (const e of f.events) {
    if (e.type !== 'Card') continue;
    const d = e.detail.toLowerCase();
    const red = d.includes('red') || d.includes('second');
    const i = (e.team.id === f.teams.home.id ? 0 : 2) + (red ? 1 : 0);
    c[i]++;
  }
  return c;
}

/**
 * Minuto e lado de cada golo. Só fica se bater certo com o resultado final (e com o do intervalo, quando há): eventos
 * em falta ou trocados dão null, e um jogo sem minutos vale mais do que um com minutos errados. Os autogolos não vêm
 * sempre com a mesma equipa: experimenta-se a equipa do evento e a outra, e fica a leitura que bate com o resultado.
 * Quando as duas batem (autogolos dos dois lados), vale a forma que os outros jogos da liga já mostraram.
 */
function goals(f: ApiFixture, store: Store): Game['g'] {
  const gh = f.goals?.home;
  const ga = f.goals?.away;
  if (gh == null || ga == null) return null;
  if (gh + ga === 0) return [];
  if (!f.events?.length) return null;
  const home = f.teams.home.id;
  const away = f.teams.away.id;
  const ev = f.events.filter((e) => e.type === 'Goal' && e.detail !== 'Missed Penalty' && !/shootout/i.test(e.comments ?? ''));
  if (ev.some((e) => !e.time?.elapsed || (e.team.id !== home && e.team.id !== away))) return null;
  const ht = f.score?.halftime;
  const read = (flip: boolean) => {
    const out: Goal[] = ev.map((e) => [e.time!.elapsed!, (e.team.id === home) !== (flip && e.detail === 'Own Goal') ? 0 : 1]);
    const n = (side: 0 | 1, upTo = 999) => out.filter(([m, s]) => s === side && m <= upTo).length;
    const ok = n(0) === gh && n(1) === ga && (ht?.home == null || ht.away == null || (n(0, 45) === ht.home && n(1, 45) === ht.away));
    return ok ? out.sort((a, b) => a[0] - b[0]) : null;
  };
  const asIs = read(false);
  if (!ev.some((e) => e.detail === 'Own Goal')) return asIs;
  const flipped = read(true);
  if (asIs && flipped) return store.og === 'flip' ? flipped : asIs;
  if (asIs || flipped) store.og = asIs ? 'team' : 'flip';
  return asIs ?? flipped;
}

/** Minuto de cada cartão (Planeamento Live: cartões por parte e nos últimos minutos). Sem eventos, ou um cartão sem minuto, dá null. */
function bookings(f: ApiFixture): Game['y'] {
  if (!f.events?.length) return null;
  const out: Booking[] = [];
  for (const e of f.events) {
    if (e.type !== 'Card') continue;
    const side = e.team.id === f.teams.home.id ? 0 : e.team.id === f.teams.away.id ? 1 : null;
    if (side == null || !e.time?.elapsed) return null;
    const d = e.detail.toLowerCase();
    out.push([e.time.elapsed, side, d.includes('second') ? 1 : d.includes('red') ? 2 : 0]);
  }
  return out.sort((a, b) => a[0] - b[0]);
}

/** Quem jogou (a API dá null em vez de 0 nas contagens; suplentes que não entraram ficam de fora). */
function appearances(f: ApiFixture, names: Record<string, string>): Game['p'] {
  if (!f.players?.length) return null;
  const out: Appearance[] = [];
  for (const t of f.players) {
    const side = t.team.id === f.teams.home.id ? 0 : t.team.id === f.teams.away.id ? 1 : null;
    if (side == null) continue;
    for (const p of t.players ?? []) {
      const s = p.statistics?.[0];
      const min = Number(s?.games?.minutes) || 0;
      if (!p.player?.id || min <= 0) continue;
      if (p.player.name) names[p.player.id] = p.player.name;
      out.push([p.player.id, side, min, (Number(s?.cards?.yellow) || 0) > 0 ? 1 : 0, Number(s?.fouls?.committed) || 0, s?.games?.substitute ? 0 : 1]);
    }
  }
  return out.length ? out : null;
}

export interface RefereeRow {
  key: string;
  name: string;
  games: number;
  yellow: number;
  red: number;
  /** Cartões por equipa nos jogos deste árbitro. */
  teams: Record<string, { games: number; yellow: number; red: number }>;
}

function summarise(store: Store): RefereeRow[] {
  const rows = new Map<string, RefereeRow & { names: Map<string, number> }>();
  for (const g of Object.values(store.games)) {
    if (!g.c || !g.r) continue;
    const key = refereeKey(g.r);
    if (!key) continue;
    const row = rows.get(key) ?? { key, name: '', games: 0, yellow: 0, red: 0, teams: {}, names: new Map() };
    const name = cleanName(g.r);
    row.names.set(name, (row.names.get(name) ?? 0) + 1);
    row.games++;
    row.yellow += g.c[0] + g.c[2];
    row.red += g.c[1] + g.c[3];
    for (const [id, y, r] of [
      [g.h, g.c[0], g.c[1]],
      [g.a, g.c[2], g.c[3]],
    ]) {
      const t = (row.teams[id] ??= { games: 0, yellow: 0, red: 0 });
      t.games++;
      t.yellow += y;
      t.red += r;
    }
    rows.set(key, row);
  }
  // Nome mostrado: a forma mais completa (a mais comprida) com que aparece.
  return [...rows.values()]
    .map(({ names, ...r }) => ({ ...r, name: [...names.keys()].sort((a, b) => b.length - a.length)[0] }))
    .sort((a, b) => b.games - a.games);
}

/** Resumo por jogo da época (cartões e cantos), atualizado de 12 em 12h só com os jogos novos. */
async function loadStore(league: number, season: number): Promise<{ store: Store; cached: boolean; fetchedAt?: string; error?: string }> {
  const key = `referees?league=${league}&season=${season}`;
  const { data: hit } = await admin.from('api_cache').select('data, fetched_at').eq('key', key).maybeSingle();
  const store: Store = (hit?.data as { store?: Store })?.store ?? { games: {} };
  const age = hit ? (Date.now() - new Date(hit.fetched_at).getTime()) / 1000 : Infinity;
  if (hit && age < TTL) return { store, cached: true, fetchedAt: hit.fetched_at };

  // Mesma chave de cache que a app usa para a época (12h, ou 7 dias se já acabou).
  const season_ = await apiFootball('fixtures', { league, season, timezone: 'Europe/Lisbon' });
  const list = ((season_.data as { response?: ApiFixture[] })?.response ?? []).filter((f) => FINISHED.includes(f.fixture.status.short));
  const ids = list.map((f) => f.fixture.id);
  const isNew = (id: number) => {
    const g = store.games[id];
    return g?.k === undefined || g.s === undefined;
  };
  const batches = chunks(ids.filter(isNew), MAX_CHUNKS);
  // Os jogadores, os minutos dos golos e os dos cartões chegaram depois: os jogos já guardados sem eles voltam a ser pedidos uma vez,
  // dos mais recentes para trás, no máximo 6 pedidos por atualização e só enquanto o dia vai abaixo de metade do teto
  // (nunca tira quota ao resto).
  const old = ids.filter((id) => !isNew(id) && (store.games[id].p === undefined || store.games[id].g === undefined || store.games[id].y === undefined)).sort((a, b) => b - a);
  if (old.length) {
    const u = await usageToday();
    const spare = Math.floor(u.limit / 2) - u.calls - batches.length;
    batches.push(...chunks(old, Math.max(0, Math.min(BACKFILL_CHUNKS, spare))));
  }

  let error = season_.error;
  const names = (store.names ??= {});
  for (const batch of batches) {
    const r = await callApi('fixtures', { ids: batch.join('-') });
    if (r.error) {
      error = r.error;
      break;
    }
    for (const f of (r.data?.response as ApiFixture[]) ?? [])
      store.games[f.fixture.id] = {
        r: f.fixture.referee ?? '',
        h: f.teams.home.id,
        a: f.teams.away.id,
        c: cards(f),
        k: teamStat(f, 'Corner Kicks'),
        s: teamStat(f, 'Shots on Goal'),
        p: appearances(f, names),
        g: goals(f, store),
        y: bookings(f),
      };
  }

  // Cantos da 1ª parte (casa, fora), aos poucos. `kh` null = a API não tem esse dado para o jogo (não volta a ser pedido).
  if (!error && season >= HALF_FROM_SEASON) {
    const want = ids.filter((id) => store.games[id]?.k && store.games[id].kh === undefined).sort((a, b) => b - a);
    if (want.length) {
      const u = await usageToday();
      const take = want.slice(0, Math.max(0, Math.min(HALF_PER_UPDATE, Math.floor(u.limit / 2) - u.calls)));
      for (let i = 0; i < take.length && !error; i += 4) {
        const part = take.slice(i, i + 4);
        const got = await Promise.all(part.map((id) => callApi('fixtures/statistics', { fixture: id, half: 'true' })));
        got.forEach((r, j) => {
          if (r.error) error = r.error;
          else store.games[part[j]].kh = halfCorners(r.data?.response, store.games[part[j]]);
        });
      }
    }
  }

  const now = new Date().toISOString();
  // Se falhou, volta a tentar daqui a 1h (e não em cada pedido).
  const at = error ? new Date(Date.now() - (TTL - 3600) * 1000).toISOString() : now;
  await admin.from('api_cache').upsert({ key, data: { store }, fetched_at: at });
  return { store, cached: false, fetchedAt: now, error };
}

type HalfStats = { team: { id: number }; statistics_1h?: { type: string; value: number | string | null }[] }[];

/** Cantos da 1ª parte [casa, fora] da resposta de `fixtures/statistics?half=true`; null se a API não tiver o dado. */
function halfCorners(response: unknown, g: Game): [number, number] | null {
  const rows = (response as HalfStats) ?? [];
  const one = (team: number) => {
    const list = rows.find((x) => x.team?.id === team)?.statistics_1h;
    const stat = list?.find((x) => x.type === 'Corner Kicks');
    if (!stat) return null;
    const v = stat.value == null ? 0 : Number(stat.value);
    return Number.isFinite(v) ? v : null;
  };
  const h = one(g.h);
  const a = one(g.a);
  if (h == null || a == null) return null;
  // Não pode passar o total do jogo.
  if (g.k && (h > g.k[0] || a > g.k[1])) return null;
  return [h, a];
}

/** Até `max` grupos de 20 jogos (um pedido cada). */
function chunks(ids: number[], max: number): number[][] {
  const out: number[][] = [];
  for (let i = 0; i < ids.length && out.length < max; i += CHUNK) out.push(ids.slice(i, i + CHUNK));
  return out;
}

const result = (response: unknown[], s: Awaited<ReturnType<typeof loadStore>>): Result => ({
  data: { response, paging: null },
  cached: s.cached,
  fetchedAt: s.fetchedAt,
  ...(s.error ? { error: s.error, stale: true } : {}),
});

export async function refereeStats(league: number, season: number): Promise<Result> {
  const s = await loadStore(league, season);
  return result(summarise(s.store), s);
}

/** Cartões, cantos, remates à baliza e minutos dos golos de cada jogo terminado (Construtor, análise e distribuição dos golos). */
export async function matchStats(league: number, season: number): Promise<Result> {
  const s = await loadStore(league, season);
  return result(
    Object.entries(s.store.games).map(([id, g]) => ({ id: Number(id), r: g.r, h: g.h, a: g.a, c: g.c, k: g.k ?? null, s: g.s ?? null, g: g.g ?? null, y: g.y ?? null, kh: g.kh ?? null })),
    s,
  );
}

/** Época de um jogador na liga (só os jogos com jogadores guardados) e os cartões por jogo da equipa dele. */
export interface PlayerCardRow {
  id: number;
  name: string;
  /** Equipa do jogo mais recente. */
  team: number;
  games: number;
  starts: number;
  min: number;
  /** Minutos nos jogos em que foi titular. */
  smin: number;
  /** Jogos com amarelo. */
  yc: number;
  fouls: number;
  /** Cartões (amarelos + vermelhos) por jogo da equipa, null sem estatísticas. */
  tc: number | null;
}

function playerRows(store: Store): PlayerCardRow[] {
  const teams = new Map<number, [number, number]>();
  const rows = new Map<number, PlayerCardRow & { last: number }>();
  for (const [gid, g] of Object.entries(store.games)) {
    if (g.c)
      for (const [t, n] of [
        [g.h, g.c[0] + g.c[1]],
        [g.a, g.c[2] + g.c[3]],
      ]) {
        const x = teams.get(t) ?? [0, 0];
        x[0]++;
        x[1] += n;
        teams.set(t, x);
      }
    if (!g.p) continue;
    const at = Number(gid); // os ids dos jogos crescem com o calendário
    for (const [id, side, min, yc, fouls, start] of g.p) {
      const team = side ? g.a : g.h;
      const r = rows.get(id) ?? { id, name: store.names?.[id] ?? '', team, games: 0, starts: 0, min: 0, smin: 0, yc: 0, fouls: 0, tc: null, last: 0 };
      r.games++;
      r.min += min;
      r.yc += yc;
      r.fouls += fouls;
      if (start) {
        r.starts++;
        r.smin += min;
      }
      if (at > r.last) {
        r.last = at;
        r.team = team;
      }
      rows.set(id, r);
    }
  }
  // Fica quem já jogou o equivalente a um jogo inteiro (o resto não chega para um ritmo).
  return [...rows.values()]
    .filter((r) => r.min >= 90 && r.name)
    .map(({ last: _, ...r }) => {
      const t = teams.get(r.team);
      return { ...r, tc: t?.[0] ? t[1] / t[0] : null };
    });
}

/** Amarelos, faltas e minutos de cada jogador da liga (do mesmo resumo por jogo, sem pedidos extra). */
export async function playerCards(league: number, season: number): Promise<Result> {
  const s = await loadStore(league, season);
  return result(playerRows(s.store), s);
}
