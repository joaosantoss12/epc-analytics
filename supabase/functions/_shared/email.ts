// Envio de emails das funções. Gmail (ou outro SMTP) com SMTP_USER + SMTP_PASS (palavra-passe de aplicação),
// senão o Brevo (BREVO_API_KEY + EMAIL_FROM, remetente verificado), senão a Resend com RESEND_API_KEY + EMAIL_FROM. Sem nenhum dos dois devolve false (quem chama decide o que fazer).
import nodemailer from 'npm:nodemailer@6.9.16';

export interface Mail {
  to: string;
  subject: string;
  html: string;
  text: string;
}

export interface Attachment {
  filename: string;
  /** Conteúdo em base64. */
  content: string;
}

export interface BulkMail {
  bcc: string[];
  subject: string;
  html: string;
  text: string;
  attachments?: Attachment[];
}

/**
 * Por onde sai o email: SMTP (Gmail…), Brevo (BREVO_API_KEY + EMAIL_FROM = um remetente verificado no Brevo, sem
 * precisar de domínio), Resend com domínio próprio, ou Resend de teste (só chega ao dono da conta Resend).
 */
export const emailVia = () =>
  Deno.env.get('SMTP_USER') && Deno.env.get('SMTP_PASS')
    ? 'smtp'
    : Deno.env.get('BREVO_API_KEY') && Deno.env.get('EMAIL_FROM')
      ? 'brevo'
      : Deno.env.get('RESEND_API_KEY')
        ? Deno.env.get('EMAIL_FROM')
          ? 'resend'
          : 'resend-test'
        : null;

/**
 * Um email para muita gente, sempre em BCC (ninguém vê os endereços dos outros). Vai em lotes (a Resend aceita 50
 * destinatários por email; o Gmail ~100). O "Para" é o próprio remetente. Devolve quantos lotes falharam e porquê.
 */
export async function sendBulk(m: BulkMail, batch = 45): Promise<{ sent: number; failed: string[] }> {
  const user = Deno.env.get('SMTP_USER');
  const pass = Deno.env.get('SMTP_PASS');
  const name = Deno.env.get('EMAIL_NAME') || 'EPC Analytics';
  const key = Deno.env.get('RESEND_API_KEY');
  const brevo = Deno.env.get('EMAIL_FROM') ? Deno.env.get('BREVO_API_KEY') : undefined;
  const failed: string[] = [];
  let sent = 0;
  const t = user && pass ? nodemailer.createTransport({ host: Deno.env.get('SMTP_HOST') || 'smtp.gmail.com', port: 465, secure: true, auth: { user, pass } }) : null;
  const from = t ? Deno.env.get('EMAIL_FROM') || user! : Deno.env.get('EMAIL_FROM') || 'onboarding@resend.dev';
  for (let i = 0; i < m.bcc.length; i += batch) {
    const bcc = m.bcc.slice(i, i + batch);
    try {
      if (t) {
        await t.sendMail({
          from: `"${name}" <${from}>`,
          to: from,
          bcc,
          subject: m.subject,
          html: m.html,
          text: m.text,
          attachments: (m.attachments ?? []).map((a) => ({ filename: a.filename, content: a.content, encoding: 'base64' })),
        });
      } else if (brevo) {
        const r = await fetch('https://api.brevo.com/v3/smtp/email', {
          method: 'POST',
          headers: { 'api-key': brevo, 'Content-Type': 'application/json', accept: 'application/json' },
          body: JSON.stringify({
            sender: { name, email: from },
            to: [{ email: from }],
            bcc: bcc.map((email) => ({ email })),
            subject: m.subject,
            htmlContent: m.html,
            textContent: m.text,
            attachment: m.attachments?.length ? m.attachments.map((a) => ({ name: a.filename, content: a.content })) : undefined,
          }),
        });
        if (!r.ok) throw new Error(`Brevo ${r.status}: ${(await r.text()).slice(0, 200)}`);
      } else if (key) {
        const r = await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ from: `${name} <${from}>`, to: [from], bcc, subject: m.subject, html: m.html, text: m.text, attachments: m.attachments?.length ? m.attachments : undefined }),
        });
        if (!r.ok) throw new Error(`Resend ${r.status}: ${(await r.text()).slice(0, 200)}`);
      } else throw new Error('Envio de email não configurado.');
      sent += bcc.length;
    } catch (e) {
      failed.push(`lote ${i / batch + 1} (${bcc.length}): ${(e as Error).message}`);
    }
    // A Resend aceita ~2 pedidos por segundo.
    if (i + batch < m.bcc.length) await new Promise((r) => setTimeout(r, 600));
  }
  return { sent, failed };
}

export const emailReady = () => Boolean(emailVia());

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
    const brevo = Deno.env.get('BREVO_API_KEY');
    const from = Deno.env.get('EMAIL_FROM');
    if (brevo && from) {
      const b = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: { 'api-key': brevo, 'Content-Type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({ sender: { name, email: from }, to: [{ email: m.to }], subject: m.subject, htmlContent: m.html, textContent: m.text }),
      });
      if (!b.ok) console.error('brevo', b.status, await b.text());
      return b.ok;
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
