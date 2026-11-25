// Apostas Premium EPC: dia (hora de Lisboa), preço (app_settings) e entrega de uma compra paga (registo + email).
// A entrega é chamada pelo webhook do Stripe e ao voltar do checkout; é idempotente e o email só sai uma vez.
import { admin } from './apifootball.ts';
import { sendEmail } from './email.ts';

export const PRICE_KEY = 'premium_price';
export const DEFAULT_PRICE = 15;
export const SITE = 'https://epc-analytics-app.vercel.app';

/** Data de hoje em Lisboa (AAAA-MM-DD). */
export const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Lisbon' }).format(new Date());

export async function premiumPrice(): Promise<number> {
  const { data } = await admin.from('app_settings').select('value').eq('key', PRICE_KEY).maybeSingle();
  const n = Number(data?.value);
  return n >= 1 && n <= 500 ? n : DEFAULT_PRICE;
}

export interface Tip {
  id: string;
  day: string;
  match: string;
  league: string | null;
  kickoff: string | null;
  pick: string;
  odd: number | null;
  analysis: string | null;
  result: string;
}

export interface PaidSession {
  id: string;
  payment_status?: string;
  amount_total?: number | null;
  metadata?: Record<string, string> | null;
  customer_details?: { email?: string | null } | null;
  customer_email?: string | null;
}

export const isPremiumSession = (s: PaidSession) => s.metadata?.app === 'stakely' && s.metadata?.kind === 'premium';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const fmtDay = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('pt-PT', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Europe/Lisbon' });
const fmtTime = (t: string) => new Date(t).toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Lisbon' });

function mailFor(t: Tip) {
  const odd = t.odd ? Number(t.odd).toFixed(2) : null;
  const meta = [t.league, t.kickoff ? `${fmtTime(t.kickoff)} (hora de Lisboa)` : null].filter(Boolean).join(' · ');
  const row = (k: string, v: string) =>
    `<tr><td style="padding:6px 0;color:#8a94a6;font-size:13px;width:90px">${k}</td><td style="padding:6px 0;color:#f2f4f8;font-size:15px;font-weight:600">${esc(v)}</td></tr>`;
  const html = `<!doctype html><html><body style="margin:0;background:#0b0f17;font-family:Inter,Segoe UI,Arial,sans-serif">
<div style="max-width:560px;margin:0 auto;padding:28px 18px">
  <p style="margin:0 0 6px;color:#f5b301;font-size:12px;font-weight:700;letter-spacing:.08em">APOSTA PREMIUM EPC</p>
  <h1 style="margin:0 0 18px;color:#f2f4f8;font-size:22px">A tua aposta de ${esc(fmtDay(t.day))}</h1>
  <div style="background:#141a26;border:1px solid #232b3b;border-radius:14px;padding:18px">
    <table style="width:100%;border-collapse:collapse">
      ${row('Jogo', t.match)}
      ${meta ? row('Quando', meta) : ''}
      ${row('Aposta', t.pick)}
      ${odd ? row('Odd', odd) : ''}
    </table>
    ${t.analysis ? `<p style="margin:14px 0 0;padding-top:14px;border-top:1px solid #232b3b;color:#c5ccd8;font-size:14px;line-height:1.6;white-space:pre-line">${esc(t.analysis)}</p>` : ''}
  </div>
  <p style="margin:22px 0"><a href="${SITE}/premium" style="display:inline-block;background:#f5b301;color:#111;text-decoration:none;font-weight:700;padding:12px 20px;border-radius:10px">Ver na EPC Analytics</a></p>
  <p style="margin:0;color:#6b7486;font-size:12px;line-height:1.5">Aposta com responsabilidade: nenhuma aposta é certa. Só para maiores de 18 anos.</p>
</div></body></html>`;
  const text = [
    `Aposta Premium EPC — ${fmtDay(t.day)}`,
    '',
    `Jogo: ${t.match}`,
    meta ? `Quando: ${meta}` : '',
    `Aposta: ${t.pick}`,
    odd ? `Odd: ${odd}` : '',
    t.analysis ? `\n${t.analysis}` : '',
    '',
    `Ver na app: ${SITE}/premium`,
  ]
    .filter((l) => l !== '')
    .join('\n');
  return { subject: `A tua Aposta Premium EPC · ${t.match}`, html, text };
}

/** Regista a compra (se ainda não estiver) e manda o email uma só vez. Devolve false se a sessão não estiver paga. */
export async function fulfill(s: PaidSession): Promise<boolean> {
  if (!isPremiumSession(s) || s.payment_status !== 'paid') return false;
  const { user_id, tip_id } = s.metadata!;
  const email = s.customer_details?.email ?? s.customer_email ?? null;
  const { error } = await admin
    .from('premium_purchases')
    .upsert({ user_id, tip_id, stripe_session_id: s.id, amount_cents: s.amount_total ?? 0, email }, { onConflict: 'stripe_session_id', ignoreDuplicates: true });
  if (error && !/duplicate/i.test(error.message)) throw error;

  // Quem marcar primeiro o envio é quem manda (webhook e regresso do checkout podem chegar juntos).
  const { data: claim } = await admin
    .from('premium_purchases')
    .update({ emailed_at: new Date().toISOString() })
    .eq('stripe_session_id', s.id)
    .is('emailed_at', null)
    .select('id, email')
    .maybeSingle();
  if (!claim?.email) return true;
  const { data: tip } = await admin.from('premium_tips').select('*').eq('id', tip_id).single();
  const sent = tip ? await sendEmail({ to: claim.email, ...mailFor(tip as Tip) }) : false;
  if (!sent) await admin.from('premium_purchases').update({ emailed_at: null }).eq('id', claim.id);
  return true;
}
