// Login dentro da app nativa: Google no Safari da app, Apple nativo, e os links dos emails a voltar à app.
import { App } from '@capacitor/app';
import { Browser } from '@capacitor/browser';
import { AUTH_CALLBACK, AppleSignIn, isNative } from './native';
import { supabase } from './supabase';

type Listener = (msg: string | null) => void;
let onResult: Listener = () => {};

/** O ecrã de login regista aqui onde mostrar erros que chegam pelo link de retorno. */
export const onAuthResult = (fn: Listener) => {
  onResult = fn;
  return () => {
    if (onResult === fn) onResult = () => {};
  };
};

/** app.stakely://auth-callback?code=… (Google, confirmação de conta, link mágico, repor palavra-passe). */
async function handleUrl(url: string) {
  if (!url.startsWith(AUTH_CALLBACK)) return;
  void Browser.close().catch(() => {});
  const u = new URL(url.replace('#', url.includes('?') ? '&' : '?'));
  const err = u.searchParams.get('error_description') ?? u.searchParams.get('error');
  if (err) return onResult(err.replace(/\+/g, ' '));
  const code = u.searchParams.get('code');
  if (!code) return;
  const { error } = await supabase.auth.exchangeCodeForSession(code);
  onResult(error ? error.message : null);
}

let started = false;
/** Chamado uma vez no arranque (main.tsx). */
export function initNativeAuth() {
  if (!isNative || started) return;
  started = true;
  void App.addListener('appUrlOpen', ({ url }) => void handleUrl(url));
  // A app pode ter sido aberta pelo próprio link (estava fechada).
  void App.getLaunchUrl().then((r) => {
    if (r?.url) void handleUrl(r.url);
  });
}

export async function googleNative(): Promise<string | null> {
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo: AUTH_CALLBACK, skipBrowserRedirect: true },
  });
  if (error || !data.url) return error?.message ?? 'Não foi possível abrir o Google.';
  await Browser.open({ url: data.url, presentationStyle: 'popover' });
  return null;
}

function randomNonce() {
  const b = crypto.getRandomValues(new Uint8Array(32));
  return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
}

/** "Iniciar sessão com a Apple": devolve o erro em texto, ou null (também null se o utilizador cancelar). */
export async function appleNative(): Promise<string | null> {
  const nonce = randomNonce();
  let r: Awaited<ReturnType<typeof AppleSignIn.authorize>>;
  try {
    r = await AppleSignIn.authorize({ nonce });
  } catch (e) {
    const code = (e as { code?: string }).code;
    return code === 'CANCELED' ? null : (e as Error).message || 'Não foi possível entrar com a Apple.';
  }
  const { error } = await supabase.auth.signInWithIdToken({ provider: 'apple', token: r.identityToken, nonce });
  if (error) return error.message;
  // O servidor troca o código (uso único, 5 min) por um refresh_token, para revogar o acesso se a conta for apagada.
  if (r.authorizationCode) void supabase.functions.invoke('account', { body: { action: 'apple-link', code: r.authorizationCode } }).catch(() => {});
  // A Apple só manda o nome no primeiro login.
  const name = [r.givenName, r.familyName].filter(Boolean).join(' ');
  if (name) void supabase.auth.updateUser({ data: { full_name: name } });
  return null;
}
