import { Preferences } from '@capacitor/preferences';
import { createClient, type SupportedStorage } from '@supabase/supabase-js';
import { isNative } from './native';

const url = import.meta.env.VITE_SUPABASE_URL as string;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string;

if (!url || !anonKey) {
  // eslint-disable-next-line no-console
  console.warn(
    'Faltam VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY no .env — a app arranca mas sem dados.',
  );
}

/** Na app, a sessão fica nas Preferences do sistema (o iOS pode limpar o armazenamento da WebView). */
const nativeStorage: SupportedStorage = {
  getItem: async (key) => (await Preferences.get({ key })).value,
  setItem: (key, value) => Preferences.set({ key, value }),
  removeItem: (key) => Preferences.remove({ key }),
};

export const supabase = createClient(url ?? '', anonKey ?? '', {
  // O fetch global lido a cada pedido: o registo de tráfego (lib/track) conta os pedidos de cada página.
  global: { fetch: (input, init) => fetch(input, init) },
  auth: isNative
    ? // Login com Google e links de email voltam por app.stakely://auth-callback?code=… (ver lib/nativeAuth).
      { persistSession: true, autoRefreshToken: true, flowType: 'pkce', detectSessionInUrl: false, storage: nativeStorage }
    : { persistSession: true, autoRefreshToken: true },
});

export const hasSupabase = Boolean(url && anonKey);

/** Para chamar uma função à mão (com `fetch`), quando a resposta vem aos bocados e o `functions.invoke` não serve. */
export const functionsUrl = `${url ?? ''}/functions/v1`;
export { anonKey, url as supabaseUrl };

/**
 * Dados de futebol pela cache da Vercel (/api/football): muita gente no mesmo jogo dá um só pedido à Supabase.
 * Só no site (no iOS a app não corre num domínio nosso); se a cache falhar, vai direto à função como antes.
 */
export const viaCdn = typeof window !== 'undefined' && /^https?:$/.test(window.location.protocol) && !/^(localhost|127\.|192\.168\.)/.test(window.location.hostname);
export async function footballCall(path: string, params: Record<string, string | number>): Promise<{ data: any; error: unknown }> {
  if (viaCdn && anonKey) {
    try {
      const sorted = Object.fromEntries(Object.entries(params).sort(([a], [b]) => a.localeCompare(b)));
      const qs = new URLSearchParams({ path, p: JSON.stringify(sorted) });
      const r = await fetch(`/api/football?${qs}`, { headers: { apikey: anonKey } });
      if (r.ok && (r.headers.get('content-type') ?? '').includes('json')) return { data: await r.json(), error: null };
    } catch {
      /* cai no caminho direto */
    }
  }
  return supabase.functions.invoke('football', { body: { path, params } });
}
