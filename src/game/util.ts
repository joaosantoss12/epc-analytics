import { defaultCrest, validCrest, type Crest, type Player, type Pos, type Rarity } from './core';
import type { SnapPlayer } from './api';

const int = new Intl.NumberFormat('pt-PT');
const dec = new Intl.NumberFormat('pt-PT', { maximumFractionDigits: 1 });
export const fmt = (n: number) => int.format(n);
export const fmt1 = (n: number) => dec.format(n);

/** Nome curto para o relvado: o apelido (com o "Júnior" ou "Filho" agarrado, que sozinho não diz nada). */
export function shortName(name: string) {
  const parts = name.trim().split(/\s+/);
  if (parts.length < 2) return name;
  const last = parts[parts.length - 1];
  return /^(jr\.?|j[uú]nior|filho|neto|sobrinho|ii|iii)$/i.test(last) ? parts.slice(-2).join(' ') : last;
}

/** Emblema guardado, ou o de origem se vier estragado (o servidor também valida, isto é só para mostrar). */
export const crestOf = (crest: unknown, club: string): Crest => validCrest(crest) ?? defaultCrest(club);

export const leagueLogo = (id: number) => `https://media.api-sports.io/football/leagues/${id}.png`;
export const flagOf = (code: string | null | undefined) => (code ? `https://flagcdn.com/w80/${code.toLowerCase()}.png` : null);

/** O que uma carta mostra: serve tanto para as cartas da coleção como para os onzes gravados nos jogos. */
export interface Face {
  name: string;
  photo: string | null;
  pos: Pos;
  ovr: number;
  natCode: string | null;
  clubLogo: string | null;
  rarity: Rarity;
}
export const faceOf = (p: Player): Face => ({ name: p.name, photo: p.photo, pos: p.pos, ovr: p.ovr, natCode: p.natCode, clubLogo: p.clubLogo, rarity: p.rarity });
export const faceOfSnap = (s: SnapPlayer): Face => ({ name: s.n, photo: s.ph, pos: s.pos, ovr: s.o, natCode: s.nc, clubLogo: s.cl, rarity: s.r });

/** Cores de cada raridade (texto, brilho) para o que não é a própria carta: etiquetas, auras, contornos. */
export const RARITY_TONE: Record<Rarity, { text: string; glow: string; ring: string }> = {
  0: { text: 'text-[#C9D2E0]', glow: '#9AA6B8', ring: 'ring-white/15' },
  1: { text: 'text-[#6FD3FF]', glow: '#3FB8F5', ring: 'ring-[#3FB8F5]/40' },
  2: { text: 'text-[#D3A1FF]', glow: '#B26BFF', ring: 'ring-[#B26BFF]/45' },
  3: { text: 'text-amber', glow: '#F5B300', ring: 'ring-amber/50' },
};

export const prefersReduced = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** Milissegundos até à meia-noite de Lisboa (é quando o prémio diário e os limites de jogos voltam). */
export function msToLisbonMidnight(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Lisbon', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).formatToParts(now);
  const v = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
  return Math.max(0, (86400 - (v('hour') * 3600 + v('minute') * 60 + v('second'))) * 1000);
}
export function countdown(ms: number) {
  const m = Math.ceil(ms / 60000);
  const h = Math.floor(m / 60);
  return h ? `${h} h ${String(m % 60).padStart(2, '0')} min` : `${m} min`;
}

export const when = (iso: string) => {
  const d = new Date(iso);
  const today = new Date().toDateString() === d.toDateString();
  return today
    ? `hoje, ${d.toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit' })}`
    : d.toLocaleDateString('pt-PT', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
};
