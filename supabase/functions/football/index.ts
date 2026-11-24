// Dados de futebol para a app. Corpo: { path, params } no formato da API-Football; a resposta vem da Sportmonks
// (odds: API-Football, com a ESPN de recurso). Ver _shared/data.ts.
import { admin, cors, json, validate, type Params } from '../_shared/apifootball.ts';
import { footballData } from '../_shared/data.ts';
import { smMatch } from '../_shared/sportmonks.ts';
import { matchStats, playerCards, refereeStats } from '../_shared/referees.ts';
import { smExtra } from '../_shared/smextra.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Método não suportado.' }, 405);

  // Dados públicos: basta o token passar no gateway (`verify_jwt`), seja de uma sessão ou a chave anónima — esta é a
  // que a cache da Vercel (/api/football) usa, para muitas pessoas no mesmo jogo darem um só pedido aqui.
  let body: { path?: string; params?: Params };
  try {
    body = await req.json();
  } catch {
    return json({ error: 'Pedido inválido.' }, 400);
  }
  const path = String(body.path ?? '');
  const params = body.params ?? {};
  // Detalhe ao vivo da Sportmonks (bola, tendências, linha do tempo). Jogos antigos ligam-se pela hora e equipas.
  if (path === 'sm/match') {
    const id = Number(params.fixture);
    if (!Number.isInteger(id) || id <= 0) return json({ error: 'Jogo inválido.' }, 400);
    const text = (v: unknown) => (typeof v === 'string' && v.length <= 80 ? v : undefined);
    const fx = { ts: Number(params.ts) || undefined, home: text(params.home), away: text(params.away), league: Number(params.league) || undefined };
    return json(await smMatch(id, fx));
  }
  // Cartões por árbitro, por jogo e por jogador: calculado e guardado no servidor (partilhado por todos os utilizadores).
  if (path === 'referees' || path === 'matchstats' || path === 'playercards') {
    const league = Number(params.league);
    const season = Number(params.season);
    if (!Number.isInteger(league) || league <= 0 || !Number.isInteger(season) || season < 2000 || season > 2100) return json({ error: 'Liga inválida.' }, 400);
    return json(await (path === 'referees' ? refereeStats : path === 'matchstats' ? matchStats : playerCards)(league, season));
  }
  // Extras da Sportmonks: TV, ausências, meteorologia, treinadores, rivais, troféus, transferências, números da época.
  if (path === 'sm/extra') return json(await smExtra(params));
  const invalid = validate(path, params);
  if (invalid) return json({ error: invalid }, 400);

  const result = await footballData(path, params);
  return json({ ...result, usage: await usage() });
});

/** Uso do dia da API-Football (só informativo na app): lido no máximo uma vez por minuto em cada instância. */
let usageMemo: { at: number; value: unknown } | null = null;
async function usage() {
  if (usageMemo && Date.now() - usageMemo.at < 60_000) return usageMemo.value;
  const { data } = await admin.from('api_usage').select('calls, remaining').eq('day', new Date().toISOString().slice(0, 10)).maybeSingle();
  usageMemo = { at: Date.now(), value: data };
  return data;
}
