// Sportmonks (plano Growth): fonte de todos os dados de jogos da app (ver smdata.ts) e, aqui, o detalhe ao vivo de um
// jogo: posição da bola a cada ~5 s, tendências minuto a minuto (remates, cantos…), cantos com minuto, cores dos
// equipamentos e onzes prováveis. Tudo fica em cache partilhada no servidor.
// Limite do plano: 2500 pedidos por hora. Cada resposta diz quantos faltam, e a cache dos jogos ao vivo estica quando
// o saldo baixa. O token nunca sai do servidor nem aparece nos registos.
import type { Result } from './apifootball.ts';
import { age, read, similar, write } from './cache.ts';

const BASE = 'https://api.sportmonks.com/v3/';
const token = () => Deno.env.get('SPORTMONKS_TOKEN');

/** Liga na API-Football → liga na Sportmonks (as do plano). A app continua a usar os IDs de liga da API-Football. */
export const LEAGUE: Record<number, number> = {
  94: 462, 95: 465, 96: 468, 39: 8, 40: 9, 45: 24, 140: 564, 141: 567, 143: 570, 135: 384, 136: 387, 137: 390,
  78: 82, 79: 85, 81: 109, 61: 301, 62: 304, 66: 307, 88: 72, 144: 208, 179: 501, 197: 325, 203: 600, 128: 636,
  71: 648, 262: 743, 253: 779, 307: 944, 169: 989, 13: 1122,
};

// --- Pedidos e limite por hora --------------------------------------------------------------------

export interface Rate {
  remaining: number;
  /** Quando o contador volta a 2500 (segundos epoch). */
  reset: number;
}
let rate: Rate | null = null;
const now = () => Date.now() / 1000;

export async function currentRate(): Promise<Rate | null> {
  if (rate && rate.reset > now()) return rate;
  const c = await read('sm:rate');
  const r = c?.data as Rate | undefined;
  rate = r && r.reset > now() ? r : null;
  return rate;
}

export interface Page<T> {
  data?: T;
  pagination?: { has_more?: boolean };
  error?: string;
}

export async function sm<T>(path: string, params: Record<string, string | number> = {}): Promise<Page<T>> {
  const key = token();
  if (!key) return { error: 'A Sportmonks não está configurada no servidor.' };
  const r = await currentRate();
  // Margem para não bater no teto: com o saldo quase a zero só se serve o que está em cache até o contador renovar.
  if (r && r.remaining < 40) return { error: 'Limite de pedidos da Sportmonks quase esgotado nesta hora.' };
  const qs = new URLSearchParams({ ...Object.fromEntries(Object.entries(params).map(([k, v]) => [k, String(v)])), api_token: key });
  try {
    const res = await fetch(`${BASE}${path}?${qs}`, { headers: { Accept: 'application/json' } });
    const body = (await res.json().catch(() => ({}))) as Page<T> & { rate_limit?: { remaining: number; resets_in_seconds: number }; message?: string };
    if (body.rate_limit) {
      rate = { remaining: body.rate_limit.remaining, reset: now() + body.rate_limit.resets_in_seconds };
      await write('sm:rate', rate);
    }
    if (!res.ok) {
      console.error('sportmonks', res.status, path, body.message ?? '');
      return { error: res.status === 429 ? 'Limite de pedidos da Sportmonks esgotado nesta hora.' : 'A Sportmonks não respondeu.' };
    }
    return body;
  } catch (e) {
    console.error('sportmonks', path, String(e).replace(key, '***'));
    return { error: 'A Sportmonks não respondeu.' };
  }
}

// --- Ligar o jogo ---------------------------------------------------------------------------------

interface Row {
  id: number;
  ts: number;
  league: number;
  home: string;
  away: string;
}

interface SmParticipant {
  id: number;
  name: string;
  image_path?: string;
  meta?: { location?: string };
}

/** Todos os jogos do plano num dia (UTC). Hoje e amanhã renovam de 3 em 3 horas; dias passados ficam 7 dias. */
async function day(d: string): Promise<Row[] | null> {
  const key = `sm:day?d=${d}`;
  const hit = await read(key);
  const past = d < new Date(Date.now() - 86400_000).toISOString().slice(0, 10);
  if (hit && age(hit) < (past ? 7 * 86400 : 3 * 3600)) return hit.data as Row[];
  const rows: Row[] = [];
  for (let page = 1; page <= 8; page++) {
    const res = await sm<{ id: number; league_id: number; starting_at_timestamp: number; participants?: SmParticipant[] }[]>(`football/fixtures/date/${d}`, {
      include: 'participants',
      per_page: 50,
      page,
    });
    if (res.error || !res.data) return (hit?.data as Row[]) ?? null;
    for (const f of res.data) {
      const side = (loc: string) => f.participants?.find((p) => p.meta?.location === loc)?.name ?? '';
      rows.push({ id: f.id, ts: f.starting_at_timestamp, league: f.league_id, home: side('home'), away: side('away') });
    }
    if (!res.pagination?.has_more) break;
  }
  await write(key, rows);
  return rows;
}

const ymd = (ts: number) => new Date(ts * 1000).toISOString().slice(0, 10);

interface Fx {
  ts: number;
  home: string;
  away: string;
  league: number;
}

async function findFixture(fixture: number, fx: Fx): Promise<{ id: number | null; failed?: boolean }> {
  const key = `sm:map?fixture=${fixture}`;
  const hit = await read(key);
  const prev = hit?.data as { id: number | null } | undefined;
  // "Não encontrado" volta a tentar-se passados 30 minutos (o calendário do dia só renova de 3 em 3 horas).
  if (hit && prev && (prev.id || age(hit) < 1800)) return { id: prev.id };
  const days = [...new Set([ymd(fx.ts - 3600), ymd(fx.ts), ymd(fx.ts + 3600)])];
  let best: { id: number; score: number } | null = null;
  let failed = false;
  for (const d of days) {
    const rows = await day(d);
    if (!rows) failed = true;
    for (const r of rows ?? []) {
      if (Math.abs(r.ts - fx.ts) > 45 * 60) continue;
      const names = similar(fx.home, r.home) + similar(fx.away, r.away);
      if (names < 1) continue;
      const score = names + (LEAGUE[fx.league] === r.league ? 0.5 : 0);
      if (!best || score > best.score) best = { id: r.id, score };
    }
  }
  if (best || !failed) await write(key, { id: best?.id ?? null });
  return { id: best?.id ?? null, failed: !best && failed };
}

// --- Dados do jogo --------------------------------------------------------------------------------

type Side = 'h' | 'a';

/** Tendências guardadas (tipo da Sportmonks → chave curta). Valores acumulados. */
export const TREND: Record<number, string> = {
  44: 'da', 43: 'att', 42: 'sh', 86: 'on', 41: 'off', 34: 'cor', 45: 'pos', 580: 'bc', 56: 'fouls',
  58: 'blk', 49: 'ib', 50: 'ob', 51: 'offs', 84: 'yc', 83: 'rc', 57: 'sav', 80: 'pas', 81: 'acc',
};
/** Linha do tempo: cantos, remates e foras de jogo com minuto e equipa. */
const TIMELINE: Record<number, string> = { 126: 'corner', 569: 'on', 570: 'off', 1514: 'offside' };

export interface SmData {
  id: number;
  /** Estado da Sportmonks (NS, INPLAY_1ST_HALF, HT, FT…) e fase simplificada. */
  state: string;
  phase: 'pre' | 'live' | 'post';
  home: { id?: number; name: string; color?: string; formation?: string; logo?: string };
  away: { id?: number; name: string; color?: string; formation?: string; logo?: string };
  /** Partes (1, 2, prolongamento…): início/fim em epoch s, descontos e relógio atual da que está a decorrer. */
  periods: { n: number; started: number | null; ended: number | null; added: number | null; ticking: boolean; min: number | null; sec: number | null }[];
  /** [parte, segundos no relógio, x, y]; x e y de 0 a 1, x sempre do ponto de vista da casa (a casa ataca para x = 1). */
  ball: [number, number, number, number][];
  /** chave → lado → [parte, minuto, valor acumulado]. */
  trends: Record<string, Record<Side, [number, number, number][]>>;
  timeline: { m: number; x: number; s: Side; t: string; who?: string }[];
  /** Golos (14), autogolos (15), penáltis (16/17), substituições (18), cartões (19/20/21), VAR (10). */
  events: { m: number; x: number; s: Side; t: number; who?: string; who2?: string; info?: string; res?: string }[];
  /** Relato, do mais recente para o mais antigo. */
  comments: { m: number | null; x: number | null; text: string; goal: boolean; imp: boolean }[];
  /** tipo da Sportmonks → valor de cada lado (estatísticas do jogo). */
  stats: Record<number, { h?: number; a?: number }>;
  /** Onze provável (antes do jogo): `grid` "linha:coluna" como na API-Football. */
  predicted: { s: Side; name: string; num: number | null; grid: string | null; photo: string | null }[];
  attendance?: number;
  /** Hora marcada (epoch s). */
  ts?: number;
}

const LIVE = /^(INPLAY|HT|BREAK|EXTRA_TIME_BREAK|PEN_BREAK)/;
const PRE = new Set(['NS', 'TBA', 'DELAYED', 'POSTPONED', 'PENDING', 'AWAITING_UPDATES']);
const phaseOf = (s: string): SmData['phase'] => (LIVE.test(s) ? 'live' : PRE.has(s) ? 'pre' : 'post');

// deno-lint-ignore no-explicit-any
export type Raw = any;

export function compact(f: Raw): SmData {
  const parts: SmParticipant[] = f.participants ?? [];
  const homeId = parts.find((p) => p.meta?.location === 'home')?.id;
  const side = (pid: number): Side => (pid === homeId ? 'h' : 'a');
  const meta = (t: number) => (f.metadata ?? []).find((m: Raw) => m.type_id === t)?.values;
  const team = (loc: string) => {
    const p = parts.find((x) => x.meta?.location === loc);
    const kit = meta(loc === 'home' ? 161 : 162);
    return {
      ...(p?.id ? { id: p.id } : {}),
      name: p?.name ?? '',
      ...(typeof kit?.participant === 'string' && /^#[0-9a-f]{6}$/i.test(kit.participant) ? { color: kit.participant } : {}),
      ...(meta(159)?.[loc] ? { formation: String(meta(159)[loc]) } : {}),
      ...(p?.image_path ? { logo: p.image_path } : {}),
    };
  };
  const periods = [...(f.periods ?? [])].sort((a: Raw, b: Raw) => a.sort_order - b.sort_order);
  const pn = new Map<number, number>(periods.map((p: Raw, i: number) => [p.id, i + 1]));
  const clock = (t: string) => {
    const [m, s] = String(t).split(':').map(Number);
    return m * 60 + (s || 0);
  };

  const ball = (f.ballcoordinates ?? [])
    .filter((b: Raw) => pn.has(b.period_id) && b.x != null && b.y != null)
    .map((b: Raw) => [pn.get(b.period_id)!, clock(b.timer), Math.round(b.x * 100) / 100, Math.round(b.y * 100) / 100] as [number, number, number, number])
    .sort((a: number[], b: number[]) => a[0] - b[0] || a[1] - b[1]);

  const trends: SmData['trends'] = {};
  for (const t of f.trends ?? []) {
    const k = TREND[t.type_id];
    if (!k || t.minute == null || t.value == null) continue;
    ((trends[k] ??= { h: [], a: [] })[side(t.participant_id)]).push([pn.get(t.period_id) ?? 1, t.minute, Number(t.value)]);
  }
  // Os valores chegam por vezes fora de ordem ou repetidos: ordena, fica com o máximo de cada minuto e nunca desce.
  for (const k of Object.keys(trends))
    for (const s of ['h', 'a'] as Side[]) {
      const list = trends[k][s].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
      const out: [number, number, number][] = [];
      let top = -Infinity;
      for (const [p, m, v] of list) {
        top = k === 'pos' ? v : Math.max(top, v);
        const last = out[out.length - 1];
        if (last && last[0] === p && last[1] === m) last[2] = top;
        else out.push([p, m, top]);
      }
      trends[k][s] = out;
    }

  const at = (e: Raw) => ({ m: Number(e.minute ?? 0), x: Number(e.extra_minute ?? 0), s: side(e.participant_id) });
  const timeline = (f.timeline ?? [])
    .filter((e: Raw) => TIMELINE[e.type_id] && e.minute != null)
    .map((e: Raw) => ({ ...at(e), t: TIMELINE[e.type_id], ...(e.player_name ? { who: e.player_name } : {}) }))
    .sort((a: Raw, b: Raw) => a.m - b.m || a.x - b.x);
  const events = (f.events ?? [])
    .filter((e: Raw) => [10, 14, 15, 16, 17, 18, 19, 20, 21].includes(e.type_id) && e.minute != null && !e.rescinded)
    .map((e: Raw) => ({
      ...at(e),
      t: e.type_id,
      ...(e.player_name ? { who: e.player_name } : {}),
      ...(e.related_player_name ? { who2: e.related_player_name } : {}),
      ...(e.info ? { info: String(e.info).slice(0, 80) } : {}),
      ...(e.result ? { res: e.result } : {}),
    }))
    .sort((a: Raw, b: Raw) => a.m - b.m || a.x - b.x);
  const comments = [...(f.comments ?? [])]
    .sort((a: Raw, b: Raw) => b.order - a.order)
    .map((c: Raw) => ({ m: c.minute ?? null, x: c.extra_minute ?? null, text: String(c.comment ?? '').slice(0, 400), goal: !!c.is_goal, imp: !!c.is_important }));
  const stats: SmData['stats'] = {};
  for (const s of f.statistics ?? []) {
    const v = Number(s.data?.value);
    if (!Number.isFinite(v)) continue;
    (stats[s.type_id] ??= {})[s.location === 'home' ? 'h' : 'a'] = v;
  }
  const predicted = (f.predictedlineups ?? []).map((p: Raw) => ({
    s: side(p.team_id),
    name: String(p.player_name ?? ''),
    num: p.jersey_number ?? null,
    grid: p.formation_field ?? null,
    photo: photoOf(p.player),
  }));
  const state = String(f.state?.developer_name ?? 'NS');
  return {
    id: f.id,
    state,
    phase: phaseOf(state),
    home: team('home'),
    away: team('away'),
    periods: periods.map((p: Raw, i: number) => ({
      n: i + 1,
      started: p.started ?? null,
      ended: p.ended ?? null,
      added: p.time_added ?? null,
      ticking: !!p.ticking,
      min: p.minutes ?? null,
      sec: p.seconds ?? null,
    })),
    ball,
    trends,
    timeline,
    events,
    comments,
    stats,
    predicted,
    ...(meta(578)?.attendance ? { attendance: Number(meta(578).attendance) } : {}),
    ...(f.starting_at_timestamp ? { ts: Number(f.starting_at_timestamp) } : {}),
  };
}

/** Foto do jogador na Sportmonks; a imagem genérica (sem foto) conta como nenhuma. */
export const photoOf = (p: Raw | null | undefined): string | null => {
  const u = typeof p?.image_path === 'string' ? p.image_path : '';
  return u.startsWith('https://') && !u.includes('placeholder') ? u : null;
};

export const INCLUDE = 'participants;state;periods;metadata;ballCoordinates;trends;timeline;events;comments;statistics;predictedLineups.player:image_path';

/** Segundos de cache: ao vivo estica quando o saldo da hora baixa; terminado fica uma semana (depois de assentar). */
async function ttl(d: SmData, ts: number) {
  if (d.phase === 'live') {
    const left = (await currentRate())?.remaining ?? 2500;
    // 1 pedido por minuto por jogo (o site atualiza o detalhe ao vivo de minuto a minuto).
    return left > 800 ? 60 : left > 300 ? 120 : 180;
  }
  if (d.phase === 'pre') return ts - now() < 3600 ? 300 : 1800;
  return now() - ts < 4 * 3600 ? 600 : 7 * 86400;
}

/** IDs de jogo da Sportmonks são todos acima disto; abaixo são jogos antigos da API-Football (apostas e tips guardadas). */
export const SM_MIN_ID = 10_000_000;

/** Dados ao vivo de um jogo. IDs da Sportmonks vão direto; IDs antigos da API-Football ligam-se pela hora e equipas. */
export async function smMatch(fixture: number, given: Partial<Fx>): Promise<Result> {
  const empty = (error: string) => ({ data: { response: [] }, cached: false, error });
  let id: number | null = fixture >= SM_MIN_ID ? fixture : null;
  const ts = given.ts ?? 0;
  if (!id) {
    if (!given.ts || !given.home || !given.away) return empty('Jogo inválido.');
    const found = await findFixture(fixture, { ts: given.ts, home: given.home, away: given.away, league: given.league ?? 0 });
    if (!found.id) return empty(found.failed ? 'A Sportmonks não respondeu. Tenta daqui a pouco.' : 'A Sportmonks não acompanha este jogo (fora das 30 ligas do plano).');
    id = found.id;
  }
  return smFixtureData(id, ts);
}

/** Detalhe compacto de um jogo da Sportmonks (cache partilhada; também serve as estatísticas por parte). */
export async function smFixtureData(id: number, ts = 0): Promise<Result> {
  const empty = (error: string) => ({ data: { response: [] }, cached: false, error });
  const key = `sm2:fixture?id=${id}`;
  const hit = await read(key);
  const cached = hit?.data as SmData | undefined;
  if (hit && cached && age(hit) < (await ttl(cached, ts || cached.ts || 0))) return { data: { response: [cached] }, cached: true, fetchedAt: hit.fetched_at };

  const res = await sm<Raw>(`football/fixtures/${id}`, { include: INCLUDE });
  if (res.error || !res.data) {
    if (cached) return { data: { response: [cached] }, cached: true, stale: true, fetchedAt: hit!.fetched_at };
    return empty(res.error ?? 'A Sportmonks não respondeu.');
  }
  const data = compact(res.data);
  await write(key, data);
  return { data: { response: [data] }, cached: false, fetchedAt: new Date().toISOString() };
}
