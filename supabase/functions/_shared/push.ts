// Web Push (VAPID). Sem as chaves configuradas não envia nada.
import webpush from 'npm:web-push@3.6.7';
import { admin } from './apifootball.ts';

const PUB = Deno.env.get('VAPID_PUBLIC_KEY') ?? '';
const PRIV = Deno.env.get('VAPID_PRIVATE_KEY') ?? '';
const SUBJECT = Deno.env.get('VAPID_SUBJECT') ?? 'mailto:stakelyepc@gmail.com';
const ready = Boolean(PUB && PRIV);
if (ready) webpush.setVapidDetails(SUBJECT, PUB, PRIV);

export interface PushSub {
  id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
}
export interface PushMessage {
  title: string;
  body: string;
  url?: string;
  tag?: string;
  silent?: boolean;
}

/** Envia para todas as subscrições; as que já não existem (404/410) são apagadas. */
export async function sendPush(subs: PushSub[], msg: PushMessage) {
  if (!ready) return 0;
  let sent = 0;
  await Promise.all(
    subs.map(async (s) => {
      try {
        await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(msg), { TTL: 600, urgency: 'high' });
        sent++;
      } catch (e) {
        const code = (e as { statusCode?: number }).statusCode;
        if (code === 404 || code === 410) await admin.from('push_subscriptions').delete().eq('id', s.id);
      }
    }),
  );
  return sent;
}
