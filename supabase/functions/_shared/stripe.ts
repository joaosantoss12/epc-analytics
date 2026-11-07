// Stripe via REST (sem SDK): pedidos form-encoded e verificação manual da assinatura do webhook.
const SECRET = Deno.env.get('STRIPE_SECRET_KEY') ?? '';

export const PLANS = {
  monthly: { price: Deno.env.get('STRIPE_PRICE_MONTHLY') ?? '', label: 'Mensal' },
  quarterly: { price: Deno.env.get('STRIPE_PRICE_QUARTERLY') ?? '', label: 'Trimestral' },
  yearly: { price: Deno.env.get('STRIPE_PRICE_YEARLY') ?? '', label: 'Anual' },
} as const;
export type Plan = keyof typeof PLANS;

function encode(obj: Record<string, unknown>, prefix = ''): string[] {
  return Object.entries(obj).flatMap(([k, v]) => {
    const key = prefix ? `${prefix}[${k}]` : k;
    if (v == null) return [];
    if (typeof v === 'object') return encode(v as Record<string, unknown>, key);
    return [`${encodeURIComponent(key)}=${encodeURIComponent(String(v))}`];
  });
}

export async function stripe<T = Record<string, unknown>>(method: 'GET' | 'POST' | 'DELETE', path: string, body?: Record<string, unknown>): Promise<T> {
  const r = await fetch(`https://api.stripe.com/v1/${path}`, {
    method,
    headers: { Authorization: `Bearer ${SECRET}`, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body ? encode(body).join('&') : undefined,
  });
  const j = await r.json();
  if (!r.ok) throw new Error(j?.error?.message ?? 'Erro Stripe');
  return j as T;
}

export const stripeReady = () => Boolean(SECRET);

/** Verifica o cabeçalho Stripe-Signature (t=…,v1=…) com HMAC-SHA256. */
export async function verifySignature(payload: string, header: string | null, secret: string, toleranceSec = 300) {
  if (!header) return false;
  const parts = Object.fromEntries(header.split(',').map((p) => p.split('=') as [string, string]));
  const t = Number(parts.t);
  if (!t || Math.abs(Date.now() / 1000 - t) > toleranceSec) return false;
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${t}.${payload}`));
  const hex = [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, '0')).join('');
  const expected = header
    .split(',')
    .filter((p) => p.startsWith('v1='))
    .map((p) => p.slice(3));
  return expected.some((e) => e.length === hex.length && timingSafe(e, hex));
}

function timingSafe(a: string, b: string) {
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
