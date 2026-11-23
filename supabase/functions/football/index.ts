// Proxy autenticado para a API-Football. Corpo: { path, params }.
import { admin, apiFootball, cors, json, validate, type Params } from '../_shared/apifootball.ts';
import { espnMomentum } from '../_shared/espn.ts';
import { fotmobMatch } from '../_shared/fotmob.ts';
import { smMatch } from '../_shared/sportmonks.ts';
import { matchStats, playerCards, refereeStats } from '../_shared/referees.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Método não suportado.' }, 405);

  const token = req.headers.get('Authorization')?.replace('Bearer ', '');
  const { data: user } = await admin.auth.getUser(token ?? '');
  if (!user?.user) return json({ error: 'Sessão inválida.' }, 401);

  let body: { path?: string; params?: Params };
  try {
    body = await req.json();
  } catch {
    return json({ error: 'Pedido inválido.' }, 400);
  }
  const path = String(body.path ?? '');
  const params = body.params ?? {};
  // ESPN, FotMob e Sportmonks (bola ao vivo, tendências, relato): não passam pela API-Football nem contam para a quota.
  if (path === 'espn/momentum' || path === 'fotmob/match' || path === 'sm/match') {
    const id = Number(params.fixture);
    if (!Number.isInteger(id) || id <= 0) return json({ error: 'Jogo inválido.' }, 400);
    const text = (v: unknown) => (typeof v === 'string' && v.length <= 80 ? v : undefined);
    const fx = { ts: Number(params.ts) || undefined, home: text(params.home), away: text(params.away), league: Number(params.league) || undefined };
    return json(await (path === 'espn/momentum' ? espnMomentum(id, fx) : path === 'sm/match' ? smMatch(id, fx) : fotmobMatch(id, fx)));
  }
  // Cartões por árbitro, por jogo e por jogador: calculado e guardado no servidor (partilhado por todos os utilizadores).
  if (path === 'referees' || path === 'matchstats' || path === 'playercards') {
    const league = Number(params.league);
    const season = Number(params.season);
    if (!Number.isInteger(league) || league <= 0 || !Number.isInteger(season) || season < 2000 || season > 2100) return json({ error: 'Liga inválida.' }, 400);
    return json(await (path === 'referees' ? refereeStats : path === 'matchstats' ? matchStats : playerCards)(league, season));
  }
  const invalid = validate(path, params);
  if (invalid) return json({ error: invalid }, 400);

  const result = await apiFootball(path, params);
  const { data: usage } = await admin.from('api_usage').select('calls, remaining').eq('day', new Date().toISOString().slice(0, 10)).maybeSingle();
  return json({ ...result, usage });
});
