// Cache partilhada no servidor (tabela api_cache) e comparação de nomes de equipas entre fontes.
import { admin } from './apifootball.ts';

export interface Cached {
  data: unknown;
  fetched_at: string;
}
export const read = async (key: string) => (await admin.from('api_cache').select('data, fetched_at').eq('key', key).maybeSingle()).data as Cached | null;
/** Hash (SHA-1) do JSON: dados iguais aos guardados → só se atualiza a data (o JSON grande não é reescrito). */
async function hashOf(data: unknown) {
  const buf = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(JSON.stringify(data) ?? 'null'));
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
}
export async function write(key: string, data: unknown, at = new Date()) {
  const fetched_at = at.toISOString();
  const hash = await hashOf(data);
  const same = await admin.from('api_cache').update({ fetched_at }).eq('key', key).eq('hash', hash).select('key');
  if (!same.error && same.data?.length) return same;
  return admin.from('api_cache').upsert({ key, data, fetched_at, hash });
}
export const age = (c: Cached) => (Date.now() - new Date(c.fetched_at).getTime()) / 1000;

const STOP = new Set(['fc', 'cf', 'cd', 'sc', 'ac', 'afc', 'ca', 'cp', 'sd', 'ud', 'club', 'de', 'do', 'da', 'the', 'and', '1', 'calcio']);
const words = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/&/g, ' ')
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length > 1 && !STOP.has(w));

/** 0–1: quanto dois nomes de equipa coincidem ("Sporting CP" ≈ "Sporting", "Man Utd" ≈ "Manchester United"). */
export function similar(a: string, b: string) {
  const A = words(a);
  const B = words(b);
  if (!A.length || !B.length) return 0;
  const hit = A.filter((w) => B.some((v) => v === w || (w.length >= 4 && v.length >= 4 && (v.startsWith(w) || w.startsWith(v))))).length;
  return hit / Math.min(A.length, B.length);
}

// --- Hora de Lisboa -------------------------------------------------------------------------------

const fmt = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Lisbon',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
  timeZoneName: 'longOffset',
});

/** "2026-11-23T20:00:00+00:00" (hora de Lisboa, como a API-Football devolvia com timezone=Europe/Lisbon). */
export function lisbonIso(ts: number) {
  const p = Object.fromEntries(fmt.formatToParts(new Date(ts * 1000)).map((x) => [x.type, x.value]));
  const off = String(p.timeZoneName ?? '').replace('GMT', '') || '+00:00';
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}${off}`;
}
export const lisbonDay = (ts: number) => lisbonIso(ts).slice(0, 10);
