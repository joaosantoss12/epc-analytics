// Envio de emails das funções. Gmail (ou outro SMTP) com SMTP_USER + SMTP_PASS (palavra-passe de aplicação),
// senão a Resend com RESEND_API_KEY + EMAIL_FROM. Sem nenhum dos dois devolve false (quem chama decide o que fazer).
import nodemailer from 'npm:nodemailer@6.9.16';

export interface Mail {
  to: string;
  subject: string;
  html: string;
  text: string;
}

export const emailReady = () => Boolean((Deno.env.get('SMTP_USER') && Deno.env.get('SMTP_PASS')) || Deno.env.get('RESEND_API_KEY'));

export async function sendEmail(m: Mail): Promise<boolean> {
  const user = Deno.env.get('SMTP_USER');
  const pass = Deno.env.get('SMTP_PASS');
  const name = Deno.env.get('EMAIL_NAME') || 'EPC Analytics';
  try {
    if (user && pass) {
      // Porta 465 (TLS direto): as funções da Supabase não deixam sair pela 25 nem pela 587.
      const t = nodemailer.createTransport({ host: Deno.env.get('SMTP_HOST') || 'smtp.gmail.com', port: 465, secure: true, auth: { user, pass } });
      await t.sendMail({ from: `"${name}" <${Deno.env.get('EMAIL_FROM') || user}>`, to: m.to, subject: m.subject, html: m.html, text: m.text });
      return true;
    }
    const key = Deno.env.get('RESEND_API_KEY');
    if (!key) return false;
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: `${name} <${Deno.env.get('EMAIL_FROM') || 'onboarding@resend.dev'}>`, to: [m.to], subject: m.subject, html: m.html, text: m.text }),
    });
    if (!r.ok) console.error('resend', r.status, await r.text());
    return r.ok;
  } catch (e) {
    console.error('email', (e as Error).message);
    return false;
  }
}
