// Registo anónimo de visitas (página de Tráfego dos administradores). Sem cookies de terceiros:
// um ID aleatório por browser (visitante) e outro por separador (sessão de 30 min).
import { Preferences } from '@capacitor/preferences';
import { isNative, isIOSApp } from './native';
import { anonKey, supabase, supabaseUrl } from './supabase';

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

/**
 * Robôs não contam: browsers automatizados/headless e crawlers, e o simulador iOS do build no GitHub Actions
 * (abre a app com o argumento `-CapacitorStorage.epc_no_track 1`, que o Preferences lê).
 */
const BOT_UA = /Headless|bot\b|crawl|spider|slurp|Lighthouse|PageSpeed|Vercel|facebookexternalhit/i;
let noTrack: boolean | null = null;
const skip: Promise<boolean> = (async () => {
  if (navigator.webdriver || BOT_UA.test(navigator.userAgent)) return true;
  if (isIOSApp) return !!(await Preferences.get({ key: 'epc_no_track' })).value;
  return false;
})()
  .catch(() => false)
  .then((v) => (noTrack = v));

let last = { path: '', at: 0 };
let firstRef: string | null | undefined;

/** Regista a visita a uma página (ignora repetições imediatas da mesma página). */
export function trackView(path: string) {
  const now = Date.now();
  if (path === last.path && now - last.at < 3000) return;
  last = { path, at: now };
  startStay(path.slice(0, 200) || '/');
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
  void skip.then((no) => (no ? undefined : supabase.from('page_views').insert(row).then(() => undefined, () => undefined)));
}

// ── Estadia em cada página: tempo visível e pedidos ao servidor (página de Tráfego) ──

const MAX_SECS = 30 * 60;
let stay: { path: string; visibleMs: number; since: number | null; requests: number } | null = null;
const realFetch = typeof window !== 'undefined' ? window.fetch.bind(window) : undefined;

/** Conta os pedidos ao Supabase (dados e funções) feitos enquanto a página está aberta. Os do próprio registo não contam. */
function countRequests() {
  if (!realFetch || !supabaseUrl || (window as { __epcFetch?: boolean }).__epcFetch) return;
  (window as { __epcFetch?: boolean }).__epcFetch = true;
  window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    try {
      const u = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (stay && u.startsWith(supabaseUrl) && !/\/rest\/v1\/page_(views|leaves)/.test(u) && !u.includes('/auth/v1/')) stay.requests++;
    } catch {
      /* contar nunca pode partir um pedido */
    }
    return realFetch(input, init);
  };
}

type Leave = { visitor: string; session: string; path: string; secs: number; requests: number };
/** Troços por enviar: vão todos num só pedido quando o separador é escondido ou fechado (menos carga no servidor). */
let pending: Leave[] = [];

/** Fecha o troço atual e guarda-o; com `send`, envia tudo o que está pendente (keepalive: chega mesmo a fechar o separador). */
function flushStay(ids: { visitor: string; session: string }, send = false) {
  collect(ids);
  if (!send || !pending.length || !realFetch || noTrack !== false) return;
  const rows = pending;
  pending = [];
  void realFetch(`${supabaseUrl}/rest/v1/page_leaves`, {
    method: 'POST',
    keepalive: true,
    headers: { apikey: anonKey, Authorization: `Bearer ${anonKey}`, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
    body: JSON.stringify(rows),
  }).catch(() => undefined);
}

function collect(ids: { visitor: string; session: string }) {
  if (!stay || !realFetch || noTrack !== false) return;
  const ms = stay.visibleMs + (stay.since != null ? Date.now() - stay.since : 0);
  const secs = Math.min(MAX_SECS, Math.round(ms / 1000));
  const row = { ...ids, path: stay.path, secs, requests: Math.min(5000, stay.requests) };
  stay.visibleMs = 0;
  stay.since = document.visibilityState === 'visible' ? Date.now() : null;
  stay.requests = 0;
  if (secs < 1 && row.requests === 0) return;
  // O keepalive tem limite de 64 KB: com muitas páginas sem esconder o separador, guarda só as últimas.
  pending = [...pending, row].slice(-100);
}

let listening = false;
function ids() {
  return {
    visitor: stored(typeof localStorage === 'undefined' ? undefined : localStorage, 'stakely:vid'),
    session: stored(typeof sessionStorage === 'undefined' ? undefined : sessionStorage, 'stakely:sid', 30 * 60_000),
  };
}

/** Começa a medir a página nova (e envia a anterior). */
function startStay(path: string) {
  countRequests();
  if (stay) flushStay(ids());
  stay = { path, visibleMs: 0, since: document.visibilityState === 'visible' ? Date.now() : null, requests: 0 };
  if (listening) return;
  listening = true;
  // Separador escondido ou fechado: envia o que já há; ao voltar, o tempo recomeça a contar.
  document.addEventListener('visibilitychange', () => {
    if (!stay) return;
    if (document.visibilityState === 'hidden') flushStay(ids(), true);
    else stay.since = Date.now();
  });
  window.addEventListener('pagehide', () => stay && flushStay(ids(), true));
}
