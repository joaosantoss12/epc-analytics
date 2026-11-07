import { supabase } from '../lib/supabase';
import type { Formation, MatchResult, Player, Pos, Rarity, Style } from './core';

// Ligação à função `game` e as formas das respostas dela. Tudo o que vale fichas, cartas ou Elo é decidido lá;
// aqui só se pede e se mostra.

export interface PoolStatus {
  ready: boolean;
  done: number;
  total: number;
  /** Ligas com cartas (os packs de liga só aparecem para estas). */
  built: number[];
  players: number;
  building: { league: number; page: number; pages: number } | null;
  stale: boolean;
}

export interface Squad {
  formation?: Formation;
  style?: Style;
  slots?: (number | null)[];
}

export interface Profile {
  user_id: string;
  club: string;
  crest: unknown;
  coins: number;
  elo: number;
  best_elo: number;
  w: number;
  d: number;
  l: number;
  gf: number;
  ga: number;
  pvp: number;
  dw: number;
  dd: number;
  dl: number;
  streak: number;
  last_daily: string | null;
  day: string | null;
  day_matches: number;
  beaten: number[];
  squad: Squad;
  /** 0 enquanto o onze guardado tiver lugares vazios (aí não aparece como adversário online). */
  squad_ovr: number;
  created_at: string;
}

/** Carta como vem do servidor: o jogador (`pid`) chega à parte, na lista `players`. */
export interface CardRow {
  id: number;
  pid: number;
  at: string;
}
export interface PackRow {
  id: number;
  kind: string;
  created_at: string;
}
export interface Daily {
  claimed: boolean;
  streak: number;
  /** Dia da série (1–7) do próximo prémio. */
  next: number;
}

/** Jogador como ficou gravado num jogo (as cartas mudam todas as semanas; o jogo não). */
export interface SnapPlayer {
  id: number;
  n: string;
  ph: string | null;
  pos: Pos;
  o: number;
  nc: string | null;
  cl: string | null;
  r: Rarity;
}
export interface Snap {
  f: Formation;
  s: Style;
  ps: (SnapPlayer | null)[];
}
/** Um lado do jogo: clube de alguém (com emblema) ou clube real da IA (com logo e liga). */
export interface Side {
  name: string;
  crest?: unknown;
  logo?: string | null;
  league?: number;
  /** Nível do bot, quando o adversário online era um bot. */
  bot?: string;
}
export interface MatchData {
  h: Side;
  a: Side;
  home: Snap;
  away: Snap;
  res: MatchResult;
  reward: number;
  bonus?: number;
  /** O n.º do jogo no dia do clube da casa e a parte do prémio que deu (1, 0,3 ou 0; metade se repetiu o clube). */
  n: number;
  share?: number;
  /** Contra a máquina: já era pelo menos o 3.º jogo de hoje contra este clube. */
  rep?: boolean;
  /** Só na temporada: de que lado jogou o clube do jogador, o nome da prova e quem ganhou nos penáltis. */
  me?: 0 | 1;
  comp?: string;
  pens?: 0 | 1 | null;
}
export interface MatchLite {
  id: number;
  kind: 'ai' | 'pvp' | 'season' | 'career';
  home: string;
  away: string | null;
  away_club?: number | null;
  hg: number;
  ag: number;
  home_elo: number;
  away_elo: number;
  reward: number;
  away_reward: number;
  created_at: string;
  h: Side;
  a: Side;
  /** De que lado está quem pediu: 0 jogou em casa (desafiou), 1 defendeu (ou, na temporada, jogou fora). */
  side: 0 | 1;
  /** Prova do jogo de temporada ("Liga Portugal · Jornada 5"). */
  comp?: string | null;
}
export interface MatchFull extends MatchLite {
  seed: number;
  data: MatchData;
}

export interface AiClubRow {
  id: number;
  name: string;
  logo: string | null;
  league: number;
  ovr: number;
  f: Formation;
  s: Style;
  beaten: boolean;
}
export interface Opponent {
  id: string;
  club: string;
  crest: unknown;
  elo: number;
  ovr: number;
  f: string | null;
  pvp: number;
  def: [number, number, number];
  left: number;
}
/** Bot do modo online: Elo fixo, onze novo todos os dias. */
export interface BotOpponent {
  id: string;
  level: number;
  club: string;
  crest: unknown;
  elo: number;
  ovr: number;
  f: string | null;
  left: number;
}
export interface LadderRow {
  id: string;
  me: boolean;
  club: string;
  crest: unknown;
  elo: number;
  best: number;
  pvp: number;
  def: number;
  ovr: number;
}

/** Tudo o que uma resposta pode trazer para atualizar o estado da app (cada ação traz só o que mudou). */
export interface Delta {
  pool?: PoolStatus;
  profile?: Profile | null;
  coins?: number;
  cards?: CardRow[];
  addCards?: CardRow[];
  removeCards?: number[];
  players?: Player[];
  packs?: PackRow[];
  inbox?: MatchLite[];
  daily?: Daily | null;
  today?: string;
  opened?: { kind: string; cards: number[] };
  match?: MatchFull;
  claimed?: { coins: number; streak: number; reward: number; pack: boolean };
  sold?: number;
}

/** Erro com a mensagem do servidor, já em português, e o estado HTTP (0 sem ligação). */
export class GameError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export async function call<T>(action: string, body: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase.functions.invoke('game', { body: { action, ...body } });
  if (data && typeof data === 'object' && 'error' in data && data.error) throw new GameError(String(data.error), 400);
  if (error) {
    // FunctionsHttpError: a mensagem real vem no corpo da resposta.
    const ctx = (error as { context?: unknown }).context;
    const res = ctx instanceof Response ? ctx : null;
    const b = res ? await res.json().catch(() => null) : null;
    throw new GameError(b?.error ?? 'Sem ligação ao jogo. Verifica a internet e tenta outra vez.', res?.status ?? 0);
  }
  return data as T;
}
