// Acesso à API-Football com cache partilhada e teto diário. A key nunca sai do servidor.
import { createClient, type SupabaseClient } from 'jsr:@supabase/supabase-js@2';

const BASE = 'https://v3.football.api-sports.io';
const KEY = Deno.env.get('APIFOOTBALL_KEY') ?? '';
// Plano free = 100/dia. A reserva fica para o que é mais importante (jogos de hoje, ao vivo).
const DAILY_LIMIT = Number(Deno.env.get('APIFOOTBALL_DAILY_LIMIT') ?? 100);
const BIG_PLAN = DAILY_LIMIT >= 5000;
const RESERVE = Number(Deno.env.get('APIFOOTBALL_RESERVE') ?? 10);

export const admin: SupabaseClient = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false },
});

/** Endpoints e parâmetros permitidos — tudo o resto é recusado. */
const ALLOWED: Record<string, string[]> = {
  fixtures: ['id', 'ids', 'date', 'live', 'league', 'season', 'team', 'last', 'next', 'status', 'timezone', 'from', 'to', 'src'],
  odds: ['fixture', 'league', 'season', 'date', 'bookmaker', 'bet', 'page'],
  'odds/live': ['fixture'],
  standings: ['league', 'season', 'live', 'src'],
  'fixtures/headtohead': ['h2h', 'last'],
  'fixtures/statistics': ['fixture', 'half'],
  teams: ['league', 'season', 'src'],
  'players/topscorers': ['league', 'season', 'src'],
  'players/topyellowcards': ['league', 'season', 'src'],
};

export type Params = Record<string, string | number>;

const today = () => new Date().toISOString().slice(0, 10);

/** Tempo de vida da cache em segundos, conforme o quão depressa os dados mudam. */
export function ttl(path: string, p: Params): number {
  if (path === 'fixtures') {
    if (p.live) return 60;
    if (p.id || p.ids) return 90;
    if (p.date) {
      const d = String(p.date);
      if (d < today()) return 86400;
      if (d === today()) return 300;
      return 3600;
    }
    // Época já terminada (a anterior): não muda, cache de 7 dias.
    const y = new Date().getUTCFullYear();
    const s = Number(p.season);
    if (s && !p.last && !p.next && (s < y - 1 || (s === y - 1 && new Date().getUTCMonth() >= 6))) return 7 * 86400;
    return 43200; // época inteira / últimos jogos
  }
  if (path === 'fixtures/statistics') return 120; // jogo terminado: ver statsTtl
  // Com plano pago (teto alto) as odds refrescam depressa; no plano grátis (100/dia) poupa-se a quota.
  if (path === 'odds') return BIG_PLAN ? 900 : 3600;
  if (path === 'odds/live') return BIG_PLAN ? 20 : 120; // 1 pedido por jogo de 20 em 20 s, partilhado por todos
  if (path === 'standings') return p.live ? 60 : 21600;
  if (path === 'players/topscorers' || path === 'players/topyellowcards') return 43200; // 1 pedido por liga de 12 em 12h
  if (path === 'teams') return 30 * 86400; // plantel de equipas da época quase não muda
  return 86400;
}

export function validate(path: string, params: Params): string | null {
  const keys = ALLOWED[path];
  if (!keys) return 'Endpoint não permitido.';
  for (const [k, v] of Object.entries(params)) {
    if (!keys.includes(k)) return `Parâmetro não permitido: ${k}`;
    // `ids`: até 20 jogos separados por hífen (o limite da API-Football).
    if (k === 'ids' ? !/^\d{1,10}(-\d{1,10}){0,19}$/.test(String(v)) : !/^[\w\-:/.]{1,40}$/.test(String(v))) return `Valor inválido em ${k}`;
  }
  return null;
}

export interface Result {
  data: unknown;
  cached: boolean;
  stale?: boolean;
  error?: string;
  fetchedAt?: string;
}

export const cacheKey = (path: string, p: Params) =>
  `${path}?${Object.keys(p)
    .sort()
    .map((k) => `${k}=${p[k]}`)
    .join('&')}`;

export async function apiFootball(path: string, params: Params): Promise<Result> {
  const key = cacheKey(path, params);
  const { data: hit } = await admin.from('api_cache').select('data, fetched_at').eq('key', key).maybeSingle();
  const age = hit ? (Date.now() - new Date(hit.fetched_at).getTime()) / 1000 : Infinity;
  if (hit && age < (path === 'fixtures/statistics' ? await statsTtl(params) : ttl(path, params))) return { data: hit.data, cached: true, fetchedAt: hit.fetched_at };

  const res = await callApi(path, params);
  if (res.error) return fallback(hit, res.error);
  const data = res.data!;
  await admin.from('api_cache').upsert({ key, data, fetched_at: new Date().toISOString() });
  return { data, cached: false, fetchedAt: new Date().toISOString() };
}

/** Pedidos que a API diz que sobram hoje (a última resposta), ou 0 se não se souber. */
const LIVE_FLOOR = 100;
async function apiLeft() {
  const { data } = await admin.from('api_usage').select('remaining').eq('day', today()).maybeSingle();
  return Number(data?.remaining) || 0;
}

/** Um pedido à API (conta para o teto diário), sem passar pela cache. */
export async function callApi(path: string, params: Params): Promise<{ data?: { response: unknown; paging: unknown }; error?: string }> {
  if (!KEY) return { error: 'APIFOOTBALL_KEY não configurada no servidor.' };

  const { data: ok } = await admin.rpc('api_reserve', { p_limit: DAILY_LIMIT - RESERVE });
  // A lista dos jogos ao vivo (1 pedido por minuto, partilhado por todos) continua para lá do teto enquanto a própria
  // API disser que sobram pedidos com folga: sem ela os jogos das provas da API-Football (Champions, Liga Europa…)
  // desaparecem do ao vivo quando o resto gasta a quota do dia.
  if (!ok && !(path === 'fixtures' && params.live && (await apiLeft()) > LIVE_FLOOR))
    return { error: 'Limite diário da API atingido — a mostrar os últimos dados guardados.' };

  const url = `${BASE}/${path}?${new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)]))}`;
  let json: { response?: unknown; errors?: unknown; paging?: unknown };
  let remaining: string | null = null;
  try {
    const r = await fetch(url, { headers: { 'x-apisports-key': KEY } });
    remaining = r.headers.get('x-ratelimit-requests-remaining');
    json = await r.json();
  } catch {
    return { error: 'A API de futebol não respondeu.' };
  }
  if (remaining != null) {
    await admin.from('api_usage').update({ remaining: Number(remaining) }).eq('day', today());
  }

  const errors = json.errors && (Array.isArray(json.errors) ? json.errors : Object.values(json.errors as object));
  if (errors && errors.length) return { error: String(errors[0]) };
  return { data: { response: json.response ?? [], paging: json.paging ?? null } };
}

/** Pedidos de hoje e o teto: o trabalho que pode esperar só corre com a quota do dia folgada. */
export async function usageToday(): Promise<{ calls: number; limit: number }> {
  const { data } = await admin.from('api_usage').select('calls').eq('day', today()).maybeSingle();
  return { calls: Number(data?.calls) || 0, limit: DAILY_LIMIT };
}

/** Estatísticas de um jogo já terminado não mudam: guarda uma semana. Ao vivo, 2 minutos. */
async function statsTtl(p: Params): Promise<number> {
  const { data } = await admin.from('api_cache').select('data').eq('key', `fixtures?id=${p.fixture}`).maybeSingle();
  const status = (data?.data as { response?: { fixture: { status: { short: string } } }[] })?.response?.[0]?.fixture.status.short;
  return status && ['FT', 'AET', 'PEN'].includes(status) ? 7 * 86400 : 120;
}

function fallback(hit: { data: unknown; fetched_at: string } | null, error: string): Result {
  if (hit) return { data: hit.data, cached: true, stale: true, error, fetchedAt: hit.fetched_at };
  return { data: { response: [], paging: null }, cached: false, error };
}

export const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

export const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
