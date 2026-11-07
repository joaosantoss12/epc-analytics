// Lances minuto a minuto (remates, cantos, faltas…) da API pública da ESPN, só para o gráfico de momentum.
// Não usa a quota da API-Football: o jogo é ligado ao da ESPN pela hora e pelos nomes das equipas, e tudo fica em cache.
import { admin, type Result } from './apifootball.ts';

const BASE = 'https://site.api.espn.com/apis/site/v2/sports/soccer';

// ID da liga na API-Football → slug na ESPN. As restantes procuram-se no calendário geral ("all").
const SLUG: Record<number, string> = {
  94: 'por.1', 39: 'eng.1', 40: 'eng.2', 140: 'esp.1', 135: 'ita.1', 78: 'ger.1', 61: 'fra.1', 88: 'ned.1',
  144: 'bel.1', 179: 'sco.1', 203: 'tur.1', 2: 'uefa.champions', 3: 'uefa.europa', 848: 'uefa.europa.conf',
  71: 'bra.1', 128: 'arg.1', 253: 'usa.1', 262: 'mex.1',
};

export interface Cached {
  data: unknown;
  fetched_at: string;
}
export const read = async (key: string) => (await admin.from('api_cache').select('data, fetched_at').eq('key', key).maybeSingle()).data as Cached | null;
export const write = (key: string, data: unknown) => admin.from('api_cache').upsert({ key, data, fetched_at: new Date().toISOString() });
export const age = (c: Cached) => (Date.now() - new Date(c.fetched_at).getTime()) / 1000;

async function get<T>(url: string): Promise<T | null> {
  try {
    const r = await fetch(url, { headers: { Accept: 'application/json', 'User-Agent': 'Stakely/1.0' } });
    if (!r.ok) console.error('espn', r.status, url);
    return r.ok ? ((await r.json()) as T) : null;
  } catch (e) {
    console.error('espn', String(e), url);
    return null;
  }
}

// --- Ligar o jogo ---------------------------------------------------------------------------------

const STOP = new Set(['fc', 'cf', 'cd', 'sc', 'ac', 'afc', 'ca', 'cp', 'sd', 'ud', 'club', 'de', 'do', 'da', 'the', 'and', '1', 'calcio']);
const words = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/&/g, ' ')
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length > 1 && !STOP.has(w));

/** 0–1: quanto dois nomes de equipa coincidem ("Sporting CP" ≈ "Sporting", "Man Utd" ≈ "Manchester United"). */
export function similar(a: string, b: string) {
  const A = words(a);
  const B = words(b);
  if (!A.length || !B.length) return 0;
  const hit = A.filter((w) => B.some((v) => v === w || (w.length >= 4 && v.length >= 4 && (v.startsWith(w) || w.startsWith(v))))).length;
  return hit / Math.min(A.length, B.length);
}

interface Board {
  id: string;
  ts: number;
  home: string;
  away: string;
}

async function board(slug: string, day: string): Promise<Board[] | null> {
  const key = `espn:board?slug=${slug}&day=${day}`;
  const hit = await read(key);
  if (hit && age(hit) < 3 * 3600) return hit.data as Board[];
  const res = await get<{ events?: { id: string; date: string; competitions: { competitors: { homeAway: string; team: { displayName: string } }[] }[] }[] }>(
    `${BASE}/${slug}/scoreboard?dates=${day}${slug === 'all' ? '&limit=1000' : ''}`,
  );
  if (!res) return (hit?.data as Board[]) ?? null;
  const list = (res.events ?? []).map((e) => {
    const t = e.competitions[0]?.competitors ?? [];
    return {
      id: e.id,
      ts: Date.parse(e.date) / 1000,
      home: t.find((c) => c.homeAway === 'home')?.team.displayName ?? '',
      away: t.find((c) => c.homeAway === 'away')?.team.displayName ?? '',
    };
  });
  await write(key, list);
  return list;
}

const ymd = (ts: number) => new Date(ts * 1000).toISOString().slice(0, 10).replace(/-/g, '');

interface Fx {
  ts: number;
  home: string;
  away: string;
  league: number;
}

/** ID do jogo na ESPN; `failed` quando a ESPN não respondeu (aí não se guarda o "não encontrado"). */
async function findEvent(fixture: number, fx: Fx): Promise<{ id: string | null; failed?: boolean; why?: string }> {
  const key = `espn:map?fixture=${fixture}`;
  const hit = await read(key);
  // Um "não encontrado" volta a tentar-se passados 5 minutos (a ESPN pode ainda não ter o jogo).
  const prev = hit?.data as { id: string | null; why?: string } | undefined;
  if (hit && prev && (prev.id || age(hit) < 300)) return { id: prev.id, why: prev.why };
  let failed = false;
  // Diagnóstico para a mensagem de erro: onde se procurou e qual o jogo mais próximo em hora.
  const tried: string[] = [];
  let near: { d: number; e: Board } | null = null;

  const slugs = SLUG[fx.league] ? [SLUG[fx.league], 'all'] : ['all'];
  // A ESPN agrupa os dias pela hora dos EUA: jogos de madrugada (UTC) podem estar no dia anterior.
  const days = [...new Set([ymd(fx.ts), ymd(fx.ts - 6 * 3600)])];
  let best: { id: string; score: number } | null = null;
  outer: for (const slug of slugs)
    for (const day of days) {
      const list = await board(slug, day);
      if (!list) failed = true;
      tried.push(`${slug} ${day}: ${list ? list.length : 'falhou'}`);
      for (const e of list ?? []) {
        const d = Math.abs(e.ts - fx.ts);
        if ((similar(fx.home, e.home) || similar(fx.away, e.away)) && (!near || d < near.d)) near = { d, e };
        if (d > 45 * 60) continue;
        const score = similar(fx.home, e.home) + similar(fx.away, e.away);
        if (score >= 1 && (!best || score > best.score)) best = { id: e.id, score };
      }
      if (best && best.score >= 1.5) break outer;
    }
  const why = best
    ? undefined
    : `${tried.join(', ')}; hora ${new Date(fx.ts * 1000).toISOString().slice(0, 16)}Z` +
      (near ? `; mais parecido: ${near.e.home} – ${near.e.away} às ${new Date(near.e.ts * 1000).toISOString().slice(11, 16)}Z` : '; nenhum com nomes parecidos');
  if (best || !failed) await write(key, { id: best?.id ?? null, why });
  return { id: best?.id ?? null, failed: !best && failed, why };
}

// --- Lances ---------------------------------------------------------------------------------------

export interface Play {
  /** Minuto base (45 nos descontos da 1ª parte) e descontos. */
  m: number;
  x: number;
  side: 'h' | 'a';
  /** Tipo da ESPN: shot-on-target, corner-awarded, goal---header… */
  k: string;
  /** Falta cometida no meio-campo defensivo de quem a sofre (vale mais pressão). */
  att?: boolean;
  who?: string;
  /** Segundo jogador (assistência; nas faltas, quem a sofre). */
  who2?: string;
  /** Posição no campo (0–100) do ponto de vista de quem faz o lance (ataca para x = 100), e destino da bola. */
  pos?: [number, number];
  to?: [number, number];
}

interface Summary {
  header?: { competitions?: { status?: { type?: { state?: string } }; competitors?: { homeAway: string; team: { displayName: string } }[] }[] };
  commentary?: { text?: string; time?: { displayValue?: string }; play?: {
      type?: { type?: string };
      team?: { displayName?: string };
      participants?: { athlete?: { displayName?: string } }[];
      fieldPositionX?: number;
      fieldPositionY?: number;
      fieldPosition2X?: number;
      fieldPosition2Y?: number;
    };
  }[];
}

const KEEP = /^(goal|own-goal|penalty|shot-|corner-awarded|foul|offside|yellow-card|red-card)/;

async function plays(id: string) {
  const key = `espn:plays?event=${id}`;
  const hit = await read(key);
  const cached = hit?.data as { state: string; plays: Play[] } | undefined;
  if (hit && cached && age(hit) < (cached.state === 'post' ? 7 * 86400 : cached.state === 'pre' ? 600 : 60)) return { ...cached, cached: true, fetchedAt: hit.fetched_at };

  const s = await get<Summary>(`${BASE}/all/summary?event=${id}`);
  if (!s) return cached ? { ...cached, cached: true, stale: true, fetchedAt: hit!.fetched_at } : null;
  const comp = s.header?.competitions?.[0];
  const home = comp?.competitors?.find((c) => c.homeAway === 'home')?.team.displayName;
  const list: Play[] = [];
  for (const c of s.commentary ?? []) {
    const k = c.play?.type?.type ?? '';
    const team = c.play?.team?.displayName;
    const t = /^(\d+)'(?:\+(\d+)')?/.exec(c.time?.displayValue ?? '');
    if (!KEEP.test(k) || !team || !t) continue;
    list.push({
      m: Number(t[1]),
      x: Number(t[2] ?? 0),
      side: team === home ? 'h' : 'a',
      k,
      ...(k === 'foul' && /attacking half/i.test(c.text ?? '') ? { att: true } : {}),
      ...(c.play?.participants?.[0]?.athlete?.displayName ? { who: c.play.participants[0].athlete.displayName } : {}),
      ...(c.play?.participants?.[1]?.athlete?.displayName ? { who2: c.play.participants[1].athlete.displayName } : {}),
      ...(c.play?.fieldPositionX != null && c.play.fieldPositionY != null ? { pos: [c.play.fieldPositionX, c.play.fieldPositionY] as [number, number] } : {}),
      ...(c.play?.fieldPosition2X != null && c.play.fieldPosition2Y != null ? { to: [c.play.fieldPosition2X, c.play.fieldPosition2Y] as [number, number] } : {}),
    });
  }
  const data = { state: comp?.status?.type?.state ?? 'in', plays: list };
  await write(key, data);
  return { ...data, cached: false, fetchedAt: new Date().toISOString() };
}

/** Lances de um jogo da API-Football (pelo ID), vindos da ESPN. Precisa do detalhe do jogo já em cache. */
export async function espnMomentum(fixture: number, given?: Partial<Fx>): Promise<Result> {
  const empty = (error: string) => ({ data: { response: [] }, cached: false, error });
  // A app manda a hora e as equipas; se faltarem, usa-se o detalhe do jogo em cache.
  let fx: Fx | null = given?.ts && given.home && given.away ? { ts: given.ts, home: given.home, away: given.away, league: given.league ?? 0 } : null;
  if (!fx) {
    const { data } = await admin.from('api_cache').select('data').eq('key', `fixtures?id=${fixture}`).maybeSingle();
    const f = (data?.data as { response?: { fixture: { timestamp: number }; league: { id: number }; teams: { home: { name: string }; away: { name: string } } }[] })?.response?.[0];
    if (f) fx = { ts: f.fixture.timestamp, home: f.teams.home.name, away: f.teams.away.name, league: f.league.id };
  }
  if (!fx) return empty('Jogo ainda não carregado.');

  const { id, failed, why } = await findEvent(fixture, fx);
  if (!id) {
    if (!failed) console.log('espn: sem jogo', fx.home, fx.away, why ?? 'em cache');
    return empty(failed ? 'A fonte dos lances não respondeu. Tenta daqui a pouco.' : 'A ESPN (fonte dos lances) não acompanha este jogo. É comum em taças e ligas secundárias.');
  }
  const p = await plays(id);
  if (!p) return empty('A fonte dos lances não respondeu.');
  return { data: { response: [{ event: id, state: p.state, plays: p.plays }] }, cached: p.cached, stale: 'stale' in p ? p.stale : undefined, fetchedAt: p.fetchedAt };
}
