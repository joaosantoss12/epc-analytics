// "Iniciar sessão com a Apple": trocar o authorizationCode por um refresh_token e revogá-lo ao apagar a conta
// (regra 5.1.1(v) da App Store). Secrets: APPLE_TEAM_ID, APPLE_SIGNIN_KEY_ID e APPLE_SIGNIN_KEY_P8
// (conteúdo do .p8 da chave "Sign in with Apple" criada em developer.apple.com → Keys).
const CLIENT_ID = 'app.stakely'; // na app nativa o client_id é o bundle ID

export interface AppleKey {
  teamId: string;
  keyId: string;
  p8: string;
}

export const appleKeyFromEnv = (get: (k: string) => string | undefined): AppleKey | null => {
  const teamId = get('APPLE_TEAM_ID'), keyId = get('APPLE_SIGNIN_KEY_ID'), p8 = get('APPLE_SIGNIN_KEY_P8');
  return teamId && keyId && p8 ? { teamId, keyId, p8 } : null;
};

const b64url = (b: Uint8Array | string) =>
  btoa(typeof b === 'string' ? b : String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/** client_secret: JWT ES256 assinado com a chave .p8, válido 5 minutos. */
export async function clientSecret(k: AppleKey, now = Date.now()): Promise<string> {
  const pem = k.p8.replace(/\\n/g, '\n').replace(/-----[^-]+-----|\s/g, '');
  const der = Uint8Array.from(atob(pem), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey('pkcs8', der, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const iat = Math.floor(now / 1000);
  const head = b64url(JSON.stringify({ alg: 'ES256', kid: k.keyId }));
  const body = b64url(JSON.stringify({ iss: k.teamId, iat, exp: iat + 300, aud: 'https://appleid.apple.com', sub: CLIENT_ID }));
  const sig = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, new TextEncoder().encode(`${head}.${body}`)));
  return `${head}.${body}.${b64url(sig)}`;
}

async function post(path: string, form: Record<string, string>, f: typeof fetch) {
  const r = await f(`https://appleid.apple.com/auth/${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(form),
  });
  const text = await r.text();
  if (!r.ok) throw new Error(`Apple ${path}: ${r.status} ${text.slice(0, 200)}`);
  return text ? (JSON.parse(text) as Record<string, unknown>) : {};
}

/** authorizationCode (válido 5 min, uso único) → refresh_token. */
export async function exchangeCode(k: AppleKey, code: string, f: typeof fetch = fetch): Promise<string> {
  const j = await post('token', { client_id: CLIENT_ID, client_secret: await clientSecret(k), code, grant_type: 'authorization_code' }, f);
  if (typeof j.refresh_token !== 'string') throw new Error('A Apple não devolveu refresh_token');
  return j.refresh_token;
}

/** Revoga o acesso: a app deixa de aparecer em "Apps que usam o ID Apple" do utilizador. */
export async function revokeToken(k: AppleKey, refreshToken: string, f: typeof fetch = fetch): Promise<void> {
  await post('revoke', { client_id: CLIENT_ID, client_secret: await clientSecret(k), token: refreshToken, token_type_hint: 'refresh_token' }, f);
}
