// Registo anónimo de visitas (página de Tráfego dos administradores). Sem cookies de terceiros:
// um ID aleatório por browser (visitante) e outro por separador (sessão de 30 min).
import { isNative, isIOSApp } from './native';
import { supabase } from './supabase';

const rid = () => (crypto.randomUUID?.() ?? `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`).replace(/-/g, '');

function stored(store: Storage | undefined, key: string, ttlMs?: number) {
  try {
    if (!store) return rid();
    const raw = store.getItem(key);
    const [id, at] = (raw ?? '').split('|');
    if (id && (!ttlMs || Date.now() - Number(at) < ttlMs)) {
      if (ttlMs) store.setItem(key, `${id}|${Date.now()}`);
      return id;
    }
    const fresh = rid();
    store.setItem(key, ttlMs ? `${fresh}|${Date.now()}` : fresh);
    return fresh;
  } catch {
    return rid();
  }
}

function device() {
  const ua = navigator.userAgent;
  const os = /iPhone|iPad|iPod/.test(ua) ? 'iOS' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows' : /Mac OS X/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : 'Outro';
  const browser = /Edg\//.test(ua)
    ? 'Edge'
    : /OPR\/|Opera/.test(ua)
      ? 'Opera'
      : /SamsungBrowser/.test(ua)
        ? 'Samsung'
        : /Firefox|FxiOS/.test(ua)
          ? 'Firefox'
          : /Chrome|CriOS/.test(ua)
            ? 'Chrome'
            : /Safari/.test(ua)
              ? 'Safari'
              : 'Outro';
  const w = window.screen?.width ?? window.innerWidth;
  const kind = /iPad|Tablet/.test(ua) || (/Android/.test(ua) && !/Mobile/.test(ua)) ? 'tablet' : /Mobi|iPhone|Android/.test(ua) || w < 640 ? 'mobile' : 'desktop';
  const standalone = window.matchMedia?.('(display-mode: standalone)').matches;
  const app = isIOSApp ? 'ios' : isNative || document.referrer.startsWith('android-app://') ? 'android' : standalone ? 'pwa' : 'web';
  return { os, browser, device: kind, app, screen_w: Math.round(w) };
}

function referrerHost() {
  try {
    const r = document.referrer;
    if (!r) return null;
    const u = new URL(r);
    if (u.host === location.host) return null;
    return u.host.replace(/^www\./, '').slice(0, 200);
  } catch {
    return null;
  }
}

let last = { path: '', at: 0 };
let firstRef: string | null | undefined;

/** Regista a visita a uma página (ignora repetições imediatas da mesma página). */
export function trackView(path: string) {
  const now = Date.now();
  if (path === last.path && now - last.at < 3000) return;
  last = { path, at: now };
  // O referrer só faz sentido na primeira página da sessão.
  const referrer = firstRef === undefined ? (firstRef = referrerHost()) : null;
  const row = {
    visitor: stored(typeof localStorage === 'undefined' ? undefined : localStorage, 'stakely:vid'),
    session: stored(typeof sessionStorage === 'undefined' ? undefined : sessionStorage, 'stakely:sid', 30 * 60_000),
    path: path.slice(0, 200) || '/',
    referrer,
    lang: (navigator.language || '').slice(0, 12) || null,
    ...device(),
  };
  // Sem await: a navegação nunca espera pelo registo, e uma falha não interessa ao utilizador.
  void supabase.from('page_views').insert(row).then(() => undefined, () => undefined);
}
