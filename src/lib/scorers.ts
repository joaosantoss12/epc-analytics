// Melhores marcadores de uma liga (GET players/topscorers: 1 pedido por liga, cache de 12h no servidor) e candidatos
// a cartão amarelo (do resumo por jogo do servidor; ver leagueCardTakers).
import { football, seasonFor, type ApiResult } from './football';

interface ApiTopScorer {
  player: { id: number; name: string; firstname: string | null; lastname: string | null };
  statistics: { team: { id: number }; games: { appearences: number | null }; goals: { total: number | null } }[];
}

export interface TopScorer {
  id: number;
  name: string;
  team: number;
  /** Formas do nome já normalizadas ("arnel jakupovic", "a jakupovic"). */
  names: string[];
  goals: number;
  games: number;
}

/** Sem acentos, minúsculas, só letras e espaços. */
const norm = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
const initialLast = (s: string) => {
  const p = norm(s).split(' ');
  return p.length > 1 ? `${p[0][0]} ${p[p.length - 1]}` : p[0];
};

export async function leagueTopScorers(league: number) {
  const r = await football<ApiTopScorer>('players/topscorers', { league, season: seasonFor(league) });
  const response: TopScorer[] = r.response.map((x) => {
    const st = x.statistics[0];
    const full = [x.player.firstname, x.player.lastname].filter(Boolean).join(' ');
    return {
      id: x.player.id,
      name: x.player.name,
      team: st?.team.id ?? 0,
      names: [...new Set([norm(full), norm(x.player.name), initialLast(full), initialLast(x.player.name)].filter(Boolean))],
      goals: st?.goals.total ?? 0,
      games: st?.games.appearences ?? 0,
    };
  });
  return { ...r, response };
}

/** Jogador da casa de apostas ("Arnel Jakupovic") → marcador da lista, da equipa certa. */
export function findScorer(list: TopScorer[], name: string, team: number) {
  const full = norm(name);
  const short = initialLast(name);
  const mine = list.filter((p) => p.team === team);
  return mine.find((p) => p.names.includes(full)) ?? mine.find((p) => p.names.includes(short));
}

interface ApiTopCards {
  player: { id: number; name: string };
  statistics: { team: { id: number }; games: { appearences: number | null }; cards: { yellow: number | null; yellowred: number | null } }[];
}

export interface TopCarded {
  id: number;
  name: string;
  team: number;
  yellow: number;
  games: number;
}

/** Jogadores com mais amarelos da liga (GET players/topyellowcards: 1 pedido por liga, cache de 12h no servidor). */
export async function leagueTopYellow(league: number) {
  const r = await football<ApiTopCards>('players/topyellowcards', { league, season: seasonFor(league) });
  const response: TopCarded[] = r.response.map((x) => {
    const st = x.statistics[0];
    return {
      id: x.player.id,
      name: x.player.name,
      team: st?.team.id ?? 0,
      yellow: (st?.cards.yellow ?? 0) + (st?.cards.yellowred ?? 0),
      games: st?.games.appearences ?? 0,
    };
  });
  return { ...r, response };
}

/** Época de um jogador na liga, do resumo por jogo do servidor (ver supabase/functions/_shared/referees.ts). */
interface PlayerCardRow {
  id: number;
  name: string;
  team: number;
  games: number;
  starts: number;
  min: number;
  /** Minutos nos jogos em que foi titular. */
  smin: number;
  /** Jogos com amarelo. */
  yc: number;
  fouls: number;
  /** Cartões por jogo da equipa (null sem estatísticas). */
  tc: number | null;
}

/** Candidato a cartão amarelo, com o ritmo já estimado. */
export interface CardTaker {
  id: number;
  name: string;
  team: number;
  games: number;
  yellow: number;
  /** Amarelos esperados por 90' em campo. */
  per90: number;
  /** Minutos por jogo em que entra e quando é titular. */
  avgMin: number;
  startMin: number;
  fouls90?: number;
  /** Cartões por jogo da equipa, para comparar com os esperados no jogo de hoje. */
  teamCards?: number;
}

/**
 * Minutos de "prova" do ponto de partida: com 8 jogos inteiros, o ritmo do jogador e o das faltas dele pesam o mesmo
 * (os amarelos são poucos e saem aos saltos; as faltas explicam muito). Sem faltas, a média da liga explica menos: 5 jogos.
 */
const K_CARDS = 720;
const K_CARDS_FLAT = 450;
/** O mesmo para as faltas (estabilizam mais depressa do que os cartões). */
const K_FOULS = 270;

/**
 * Amarelos por 90' de cada jogador: os dele encolhidos para um ponto de partida que são as faltas que faz (também
 * encolhidas para a média) × os amarelos que cada falta dá na liga. Quem faz muitas faltas mas ainda não viu cartões
 * não aparece a zero, e 2 amarelos em 3 jogos não viram 0,67 por jogo. Sem faltas na liga (cobertura fraca), parte da média.
 */
export function cardTakers(rows: PlayerCardRow[]): CardTaker[] {
  const sum = (f: (r: PlayerCardRow) => number) => rows.reduce((a, r) => a + f(r), 0);
  const min = sum((r) => r.min);
  if (!min) return [];
  const yc = sum((r) => r.yc);
  const fouls = sum((r) => r.fouls);
  const lg90 = (yc / min) * 90;
  const fouls90 = (fouls / min) * 90;
  const perFoul = fouls90 >= 0.3 ? yc / fouls : null;
  return rows.map((r) => {
    const f90 = ((r.fouls + (fouls90 * K_FOULS) / 90) / (r.min + K_FOULS)) * 90;
    const prior = perFoul != null ? f90 * perFoul : lg90;
    const k = perFoul != null ? K_CARDS : K_CARDS_FLAT;
    return {
      id: r.id,
      name: r.name,
      team: r.team,
      games: r.games,
      yellow: r.yc,
      per90: ((r.yc + (prior * k) / 90) / (r.min + k)) * 90,
      avgMin: r.min / r.games,
      // Titular quase nunca sai antes da hora de jogo; sem jogos a titular, conta como substituído a meio da 2ª parte.
      startMin: r.starts ? Math.max(60, r.smin / r.starts) : 75,
      fouls90: perFoul != null ? (r.fouls / r.min) * 90 : undefined,
      teamCards: r.tc ?? undefined,
    };
  });
}

/**
 * Candidatos a amarelo de uma liga: todos os jogadores que jogaram (do resumo de jogos que o servidor já guarda para os
 * cartões e cantos, sem pedidos extra). Enquanto esse resumo não tem jogadores, a lista dos mais amarelados (top 20 da liga).
 */
export async function leagueCardTakers(league: number): Promise<ApiResult<CardTaker>> {
  const r = await football<PlayerCardRow>('playercards', { league, season: seasonFor(league) });
  if (r.response.some((p) => p.games >= 3)) return { ...r, response: cardTakers(r.response) };
  const t = await leagueTopYellow(league);
  return {
    ...t,
    response: t.response.map((p) => ({ id: p.id, name: p.name, team: p.team, games: p.games, yellow: p.yellow, per90: p.games ? p.yellow / p.games : 0, avgMin: 90, startMin: 90 })),
  };
}
