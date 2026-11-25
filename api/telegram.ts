// Webhook do bot do Telegram. O Telegram não manda o JWT que as funções da Supabase pedem, por isso entra aqui e
// segue para a função `telegram-webhook` com a chave anónima (pública). O segredo do webhook segue no cabeçalho e
// é a função que o confere.
export const config = { runtime: 'edge' };

const FN = 'https://lvhwobfsqizszebrksub.supabase.co/functions/v1/telegram-webhook';

export default async function handler(req: Request): Promise<Response> {
  if (req.method !== 'POST') return new Response('Método não suportado.', { status: 405 });
  const anon = process.env.SUPABASE_ANON_KEY ?? '';
  const res = await fetch(FN, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: anon,
      Authorization: `Bearer ${anon}`,
      'x-telegram-bot-api-secret-token': req.headers.get('x-telegram-bot-api-secret-token') ?? '',
    },
    body: await req.text(),
  });
  return new Response(await res.text(), { status: res.status, headers: { 'Content-Type': 'application/json' } });
}
