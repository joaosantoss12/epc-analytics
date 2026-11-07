// Webhook do bot. O utilizador abre t.me/<bot>?start=<código> a partir das Definições e fica ligado.
import { admin, json } from '../_shared/apifootball.ts';
import { sendTelegram } from '../_shared/telegram.ts';

Deno.serve(async (req) => {
  const secret = Deno.env.get('TELEGRAM_WEBHOOK_SECRET');
  if (!secret || req.headers.get('x-telegram-bot-api-secret-token') !== secret) return json({ error: 'forbidden' }, 403);

  const update = await req.json().catch(() => null);
  const msg = update?.message;
  if (!msg?.text || !msg.chat?.id) return json({ ok: true });

  const [cmd, code] = String(msg.text).trim().split(/\s+/);
  if (cmd !== '/start') {
    await sendTelegram(msg.chat.id, 'Liga a tua conta nas Definições do Stakely → Telegram.');
    return json({ ok: true });
  }
  if (!code || !/^[a-f0-9]{12}$/.test(code)) {
    await sendTelegram(msg.chat.id, 'Olá! Para receberes alertas, usa o botão "Ligar Telegram" nas Definições do Stakely.');
    return json({ ok: true });
  }

  const { data } = await admin
    .from('profiles')
    .update({ telegram_chat_id: msg.chat.id, telegram_link_code: null })
    .eq('telegram_link_code', code)
    .select('nickname')
    .maybeSingle();
  await sendTelegram(
    msg.chat.id,
    data ? `✅ Conta ligada${data.nickname ? `, ${data.nickname}` : ''}! Vais receber aqui os teus alertas.` : 'Código inválido ou já usado. Gera um novo nas Definições.',
  );
  return json({ ok: true });
});
