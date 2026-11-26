// Chat da app: "Conversa" (texto) e "Tips" (apostas partilhadas). Tabela `chat_messages`, lida pela função `chat_feed`.
// Tempo real sem ligações: com o chat aberto, cada um pergunta à cache da Vercel (/api/chat) de 1,5 em 1,5 s se algo
// mudou; só quando muda é que descarrega as últimas mensagens (iguais para todos, também na cache). Aguenta milhares
// de pessoas (o Realtime da Supabase cortava às ~350). As próprias mensagens aparecem logo (pedido direto).
import { useSyncExternalStore } from 'react';
import { fixturesOn, type Fixture } from './football';
import type { SlipItem } from './slip';
import { anonKey, supabase, viaCdn } from './supabase';
import type { Bet, BetStatus } from './types';

export type ChatRoom = 'chat' | 'tips';

export interface ChatTipLeg {
  home: string;
  away: string;
  home_logo?: string | null;
  away_logo?: string | null;
  competition?: string | null;
  market: string;
  odd: number;
  /** Dia (AAAA-MM-DD) ou data/hora ISO do jogo. */
  date?: string | null;
  /** O jogo na API (sem eventos/estatísticas): dá o resultado ao vivo e o "Ver jogo". */
  fixture?: Fixture | null;
  /** Resolvido no servidor (cron de hora a hora). */
  result?: 'won' | 'lost' | 'void' | null;
}

export interface ChatTip {
  kind: 'single' | 'multiple';
  odd: number;
  legs: ChatTipLeg[];
  moment?: 'pre' | 'live';
  status?: BetStatus;
  /** Comentário de quem partilha. */
  note?: string | null;
  /** Aposta de onde veio (o servidor usa o estado dela quando não consegue ler o mercado). */
  bet_id?: string | null;
  /** Quando o servidor a resolveu sozinho. */
  settled_at?: string | null;
  auto?: boolean;
  /** Resultado posto à mão por um admin (o cron já não mexe). */
  manual?: boolean;
  /** Metida por um admin só no histórico (não aparece na lista do chat). */
  history?: boolean;
}

export interface ChatMsg {
  id: number;
  user_id: string;
  body: string | null;
  tip: ChatTip | null;
  created_at: string;
  nickname: string | null;
  favorite_team: string | null;
  favorite_league: string | null;
  /** Logo da equipa marcada com a estrela, quando o perfil não tem equipa favorita. */
  favorite_logo?: string | null;
  is_admin: boolean;
  reactions?: ChatReaction[];
}

export interface ChatReaction {
  e: string;
  n: number;
  mine: boolean;
}
export const REACTIONS = ['🔥', '💰', '👍', '👎', '😂'] as const;

export async function chatFeed(room: ChatRoom, opts: { before?: number; after?: number; limit?: number } = {}) {
  const { data, error } = await supabase.rpc('chat_feed', {
    p_room: room,
    p_before: opts.before ?? null,
    p_after: opts.after ?? null,
    p_limit: opts.limit ?? 50,
  });
  if (error) throw new Error(error.message);
  return (data ?? []) as ChatMsg[];
}

const friendly = (m: string) =>
  /row-level security/i.test(m) ? 'Para escreveres no chat precisas de um plano ativo e de um nickname (Definições).' : m.replace(/^.*?:\s*(?=Estás|Muitas)/, '');

/** Todas as tips partilhadas (também as perdidas, que saem do chat), entre dois dias (hora de Lisboa). */
export async function chatTipsHistory(from: string | null, to: string | null) {
  const { data, error } = await supabase.rpc('chat_tips_history', { p_from: from, p_to: to });
  if (error) throw new Error(error.message);
  return (data ?? []) as ChatMsg[];
}

export async function chatSend(room: ChatRoom, content: { body?: string; tip?: ChatTip }) {
  const { error } = await supabase.from('chat_messages').insert({ room, body: content.body ?? null, tip: content.tip ?? null });
  if (error) throw new Error(friendly(error.message));
  ping(room, {});
}

/** Admin: mete uma tip no histórico, com a data em que foi dada (não aparece na lista do chat). */
export async function chatTipAdminAdd(tip: ChatTip, at: string | null) {
  const { data, error } = await supabase.rpc('chat_tip_admin_add', { p_tip: tip, p_at: at });
  if (error) throw new Error(error.message);
  return data as number;
}

/** Admin: muda o resultado de uma tip (green/red/void/pending). Devolve a tip atualizada. */
export async function chatTipAdminStatus(id: number, status: 'green' | 'red' | 'void' | 'pending') {
  const { data, error } = await supabase.rpc('chat_tip_admin_status', { p_id: id, p_status: status });
  if (error) throw new Error(error.message);
  return data as ChatTip;
}

export async function chatDelete(id: number, room: ChatRoom) {
  const { data, error } = await supabase.rpc('chat_delete', { p_id: id });
  if (error) throw new Error(error.message);
  if (!data) throw new Error('Não foi possível apagar esta mensagem.');
  ping(room, { deleted: id });
}

/** Liga/desliga uma reação e devolve as reações atualizadas da mensagem. */
export async function chatReact(id: number, emoji: string, room: ChatRoom) {
  const { data, error } = await supabase.rpc('chat_react', { p_id: id, p_emoji: emoji });
  if (error) throw new Error(/apagada/i.test(error.message) ? 'Esta mensagem foi apagada.' : error.message);
  ping(room, { react: id });
  return (data ?? []) as ChatReaction[];
}

export async function chatReacts(ids: number[]) {
  const { data, error } = await supabase.rpc('chat_reacts', { p_ids: ids });
  if (error) throw new Error(error.message);
  return (data ?? []) as { id: number; reactions: ChatReaction[] }[];
}

// --- Avisos locais (o que eu próprio enviei/apaguei/reagi, nesta página) ---
type Ping = { room: ChatRoom; deleted?: number; react?: number };
const listeners = new Set<(p: Ping) => void>();

function ping(room: ChatRoom, extra: { deleted?: number; react?: number }) {
  const p: Ping = { room, ...extra };
  // Quem reage já tem as reações novas.
  if (!extra.react) listeners.forEach((f) => f(p));
}

/** Ouve o que se faz nesta página (enviar, apagar). As mensagens dos outros chegam por `chatPulse`/`chatRecent`. */
export function onChatPing(f: (p: Ping) => void) {
  listeners.add(f);
  return () => {
    listeners.delete(f);
  };
}

// --- Mensagens dos outros pela cache da Vercel ---
/** Há cache (site num domínio nosso): pergunta-se de 1,5 em 1,5 s. Sem ela (app iOS, localhost), direto e mais devagar. */
export const CHAT_POLL_MS = viaCdn ? 1500 : 6000;

/** Versão atual da sala (muda com mensagens novas, apagadas ou reações). null = sem cache: usar `chatFeed`. */
export async function chatPulse(room: ChatRoom): Promise<string | null> {
  if (!viaCdn || !anonKey) return null;
  const r = await fetch(`/api/chat?room=${room}`, { headers: { apikey: anonKey } });
  if (!r.ok) throw new Error('O chat não respondeu.');
  return ((await r.json()) as { sig: string }).sig;
}

/** As últimas 40 mensagens da sala nessa versão (sem "mine" nas reações: cada um guarda as suas). */
export async function chatRecent(room: ChatRoom, sig: string): Promise<{ sig: string; rows: ChatMsg[] }> {
  const r = await fetch(`/api/chat?room=${room}&sig=${sig}`, { headers: { apikey: anonKey } });
  if (!r.ok) throw new Error('O chat não respondeu.');
  return r.json();
}

// --- Abrir o chat e partilhar uma aposta a partir de qualquer página ---
interface UiState {
  open: boolean;
  tab: ChatRoom;
  draft: ChatTip | null;
}
let ui: UiState = { open: false, tab: 'chat', draft: null };
const uiSubs = new Set<() => void>();
const setUi = (patch: Partial<UiState>) => {
  ui = { ...ui, ...patch };
  uiSubs.forEach((f) => f());
};
export const chatUi = {
  open: (tab?: ChatRoom) => setUi({ open: true, ...(tab ? { tab } : {}) }),
  close: () => setUi({ open: false }),
  tab: (tab: ChatRoom) => setUi({ tab }),
  share: (draft: ChatTip) => setUi({ draft }),
  cancelShare: () => setUi({ draft: null }),
};
export function useChatUi() {
  return useSyncExternalStore(
    (f) => (uiSubs.add(f), () => uiSubs.delete(f)),
    () => ui,
  );
}

/** Jogo aberto no ecrã (modal do jogo): as tips partilhadas de lá ficam logo ligadas a ele. */
let screenFixture: Fixture | null = null;
export const setScreenFixture = (f: Fixture | null) => {
  screenFixture = f;
};

// --- Construir a tip ---
const splitMatch = (m: string) => {
  const [home, away] = m.split(/\s+(?:vs\.?|-|–|x)\s+/i);
  return away ? { home: home.trim(), away: away.trim() } : { home: m.trim(), away: '' };
};

export function tipFromItem(i: Omit<SlipItem, 'id'>): ChatTip {
  return { kind: 'single', odd: i.odd, legs: [{ ...splitMatch(i.match), market: i.market, odd: i.odd, competition: i.competition ?? null, date: i.date ?? null }] };
}

export function tipFromItems(items: Omit<SlipItem, 'id'>[]): ChatTip {
  if (items.length === 1) return tipFromItem(items[0]);
  const legs = items.map((i) => tipFromItem(i).legs[0]);
  return { kind: 'multiple', odd: +legs.reduce((a, l) => a * (l.odd || 1), 1).toFixed(2), legs };
}

export function tipFromBet(b: Bet): ChatTip {
  const base = { odd: b.odd, moment: b.moment, status: b.status, bet_id: b.id };
  if (b.legs?.length)
    return {
      ...base,
      kind: 'multiple',
      legs: b.legs.map((l) => ({ home: l.home, away: l.away, home_logo: l.home_logo, away_logo: l.away_logo, competition: l.competition ?? b.competition, market: l.market, odd: l.odd, date: l.date ?? b.event_date })),
    };
  const teams = b.home || b.away ? { home: b.home ?? '', away: b.away ?? '' } : splitMatch(b.selection ?? b.player ?? '—');
  const market = [b.market, b.home || b.away ? b.selection : null, b.player].filter(Boolean).join(' · ') || '—';
  return {
    ...base,
    kind: b.bet_type === 'multiple' ? 'multiple' : 'single',
    legs: [{ ...teams, home_logo: b.home_logo, away_logo: b.away_logo, competition: b.competition, market, odd: b.odd, date: b.event_date }],
  };
}

// --- Ligar cada jogo da tip ao jogo da API (pelo dia e pelos nomes das equipas) ---
const STOP = new Set(['fc', 'cf', 'sc', 'cd', 'ac', 'sl', 'afc', 'fk', 'sk', 'club', 'clube', 'de', 'do', 'da', 'the', 'and', 'cp', 'sad', 'ud', 'rc', 'rcd', 'ss', 'as', 'us', 'bk', 'if']);
const words = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length > 1 && !STOP.has(w));
function same(a: string, b: string) {
  const x = words(a), y = words(b);
  if (!x.length || !y.length) return false;
  const jx = x.join(''), jy = y.join('');
  if (jx.includes(jy) || jy.includes(jx)) return true;
  return x.some((w) => w.length >= 4 && y.includes(w));
}
const matches = (f: Fixture, home: string, away: string) =>
  (same(f.teams.home.name, home) && (!away || same(f.teams.away.name, away))) || (!!away && same(f.teams.home.name, away) && same(f.teams.away.name, home));

export const lisbonDay = (d: string) => (/^\d{4}-\d{2}-\d{2}$/.test(d) ? d : new Date(d).toLocaleDateString('sv-SE', { timeZone: 'Europe/Lisbon' }));

/** O jogo sem o detalhe pesado (eventos, estatísticas, onzes), para guardar na mensagem. */
export const slimFixture = (f: Fixture): Fixture => ({ fixture: f.fixture, league: f.league, teams: f.teams, goals: f.goals, score: f.score });

export async function linkFixtures(tip: ChatTip): Promise<ChatTip> {
  const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Lisbon' });
  const legs = await Promise.all(
    tip.legs.map(async (l) => {
      if (l.fixture || !l.home) return l;
      const sf = screenFixture;
      if (sf && matches(sf, l.home, l.away)) return withFixture(l, sf);
      try {
        const day = l.date ? lisbonDay(l.date) : today;
        const list = await fixturesOn(day);
        const f = list.response.find((x) => matches(x, l.home, l.away));
        return f ? withFixture(l, f) : l;
      } catch {
        return l;
      }
    }),
  );
  return { ...tip, legs };
}
const withFixture = (l: ChatTipLeg, f: Fixture): ChatTipLeg => ({
  ...l,
  home_logo: l.home_logo || f.teams.home.logo,
  away_logo: l.away_logo || f.teams.away.logo,
  competition: l.competition || f.league.name,
  date: f.fixture.date,
  fixture: slimFixture(f),
});

/** "hoje 14:32", "ontem 09:10" ou "12/11 14:32". */
export function chatTime(iso: string) {
  const d = new Date(iso);
  const t = d.toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit' });
  const day = (x: Date) => x.toLocaleDateString('sv-SE');
  const now = new Date();
  if (day(d) === day(now)) return `hoje ${t}`;
  if (day(d) === day(new Date(now.getTime() - 86400000))) return `ontem ${t}`;
  return `${d.toLocaleDateString('pt-PT', { day: '2-digit', month: '2-digit' })} ${t}`;
}
