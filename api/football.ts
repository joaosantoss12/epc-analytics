// Cache partilhada dos dados de futebol na CDN da Vercel. Com muita gente no mesmo jogo, a CDN responde a quase
// todos e só deixa passar um pedido de tempos a tempos até à função `football` da Supabase (que tem a sua cache).
// GET /api/football?path=fixtures&p={"id":123}  ·  a chave anónima (pública) vem no cabeçalho `apikey`.
export const config = { runtime: 'edge' };

const FN = 'https://lvhwobfsqizszebrksub.supabase.co/functions/v1/football';
const today = () => new Date().toISOString().slice(0, 10);

/** Segundos na CDN: curto no que muda ao vivo, longo no que quase não muda. A função tem a cache "a sério". */
function life(path: string, p: Record<string, unknown>): number {
  if (path === 'sm/match') return 8;
  if (path === 'fixtures') {
    if (p.live || p.id || p.ids) return 10;
    if (p.date) return String(p.date) === today() ? 30 : 300;
    return 600;
  }
  if (path === 'odds/live') return 15;
  if (path === 'fixtures/statistics') return 30;
  if (path === 'standings') return p.live ? 30 : 600;
  if (path === 'sm/extra') return 300;
  if (path === 'odds') return 300;
  return 900; // árbitros, marcadores, equipas, confrontos, últimos jogos
}

export default async function handler(req: Request): Promise<Response> {
  if (req.method !== 'GET') return new Response('Método não suportado.', { status: 405 });
  const url = new URL(req.url);
  const path = url.searchParams.get('path') ?? '';
  let params: Record<string, unknown>;
  try {
    params = JSON.parse(url.searchParams.get('p') ?? '{}');
  } catch {
    return Response.json({ error: 'Pedido inválido.' }, { status: 400 });
  }
  if (!/^[\w/]{1,40}$/.test(path) || !params || typeof params !== 'object' || Array.isArray(params)) return Response.json({ error: 'Pedido inválido.' }, { status: 400 });
  const key = req.headers.get('apikey') ?? '';
  if (!key) return Response.json({ error: 'Sem chave.' }, { status: 401 });

  let res: Response;
  try {
    res = await fetch(FN, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: key, Authorization: `Bearer ${key}` },
      body: JSON.stringify({ path, params }),
    });
  } catch {
    return Response.json({ error: 'O servidor de jogos não respondeu.' }, { status: 502, headers: { 'Cache-Control': 'no-store' } });
  }
  const body = await res.text();
  // Erros também ficam uns segundos: se a Supabase estiver aflita, não se lhe atira com o mesmo pedido de toda a gente.
  const ok = res.ok && !body.startsWith('{"error"');
  const s = ok ? life(path, params) : 5;
  return new Response(body, {
    status: res.status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': `public, max-age=0, s-maxage=${s}, stale-while-revalidate=${ok ? (s <= 30 ? s : s * 3) : 5}`,
    },
  });
}
