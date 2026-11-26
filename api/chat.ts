// Chat pela cache da Vercel: em vez de uma ligação Realtime por pessoa (a Supabase cortava às ~350), cada um pergunta
// aqui de segundo a segundo e meio. A CDN responde a quase todos; só ~1 pedido por segundo (por região) chega à base de dados.
//   GET /api/chat?room=chat          → { sig }          pulso minúsculo (1 s na CDN): mudou alguma coisa?
//   GET /api/chat?room=chat&sig=abc  → { sig, rows }    as últimas 40 mensagens dessa versão (cada versão é um URL próprio)
// A chave anónima (pública) vem no cabeçalho `apikey`.
export const config = { runtime: 'edge' };

const RPC = 'https://lvhwobfsqizszebrksub.supabase.co/rest/v1/rpc/chat_recent';

async function hash(s: string) {
  const d = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(s));
  return [...new Uint8Array(d)].slice(0, 8).map((b) => b.toString(16).padStart(2, '0')).join('');
}

export default async function handler(req: Request): Promise<Response> {
  if (req.method !== 'GET') return new Response('Método não suportado.', { status: 405 });
  const url = new URL(req.url);
  const room = url.searchParams.get('room');
  const want = url.searchParams.get('sig');
  if (room !== 'chat' && room !== 'tips') return Response.json({ error: 'Sala inválida.' }, { status: 400 });
  if (want != null && !/^[0-9a-f]{1,16}$/.test(want)) return Response.json({ error: 'Pedido inválido.' }, { status: 400 });
  const key = req.headers.get('apikey') ?? '';
  if (!key) return Response.json({ error: 'Sem chave.' }, { status: 401 });

  let body: string;
  try {
    const res = await fetch(RPC, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: key, Authorization: `Bearer ${key}` },
      body: JSON.stringify({ p_room: room }),
    });
    body = await res.text();
    if (!res.ok) throw new Error(body);
  } catch {
    // Uns segundos de cache também no erro: se a base de dados estiver aflita, não leva com toda a gente ao mesmo tempo.
    return Response.json({ error: 'O chat não respondeu.' }, { status: 502, headers: { 'Cache-Control': 'public, max-age=0, s-maxage=3' } });
  }
  const sig = await hash(body);
  const headers = { 'Content-Type': 'application/json; charset=utf-8' };
  if (want == null)
    return new Response(JSON.stringify({ sig }), { headers: { ...headers, 'Cache-Control': 'public, max-age=0, s-maxage=1, stale-while-revalidate=1' } });
  // Cada versão tem o seu URL: pode ficar na CDN (quem chega com a mesma versão já não vai à base de dados).
  return new Response(`{"sig":"${sig}","rows":${body}}`, { headers: { ...headers, 'Cache-Control': 'public, max-age=0, s-maxage=60' } });
}
