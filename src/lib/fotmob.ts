// Dados do FotMob (pelo nosso servidor, sem gastar a quota da API-Football): momentum oficial, estatísticas com xG,
// eventos e remates. Servem de reforço quando a API-Football não tem detalhe do jogo (taças, ligas secundárias).
import { football, kickoffAt, type Fixture, type FixtureEvent } from './football';

type Side = 'h' | 'a';
type Val = number | string | null;
export interface FmStat {
  key: string;
  title: string;
  h: Val;
  a: Val;
}
export interface FmEvent {
  type: 'goal' | 'card' | 'sub';
  m: number;
  x: number;
  side: Side;
  who?: string;
  /** Assistência no golo; quem sai na substituição. */
  who2?: string;
  card?: string;
  own?: boolean;
  pen?: boolean;
}
export interface FmShot {
  m: number;
  x: number;
  side: Side;
  /** Goal, AttemptSaved, Miss, Post… */
  t: string;
  xg: number;
  on: boolean;
  blocked: boolean;
  /** Posição (0–105 × 0–68), sempre a atacar para a direita. */
  pos: [number, number];
  who?: string;
}
export interface FmMatch {
  id: number;
  state: 'pre' | 'in' | 'post';
  /** [minuto, valor −100…100]; positivo = casa. */
  momentum: [number, number][];
  stats: { all: FmStat[]; h1: FmStat[]; h2: FmStat[] };
  events: FmEvent[];
  shots: FmShot[];
}

/** Pedido do jogo no FotMob (mesmos parâmetros em todo o lado, para partilhar a cache). */
export const fotmobMatch = (f: Fixture, fresh = false) =>
  football<FmMatch>('fotmob/match', { fixture: f.fixture.id, ts: kickoffAt(f), home: f.teams.home.name, away: f.teams.away.name, league: f.league.id }, { fresh });

// --- Estatísticas no formato da API-Football (para reutilizar os rótulos e as contas) ------------------

/** Chave do FotMob → tipo da API-Football (as que não estão aqui ficam com a chave do FotMob). */
const TYPE: Record<string, string> = {
  BallPossesion: 'Ball Possession',
  expected_goals: 'expected_goals',
  big_chance: 'big_chance',
  total_shots: 'Total Shots',
  ShotsOnTarget: 'Shots on Goal',
  ShotsOffTarget: 'Shots off Goal',
  blocked_shots: 'Blocked Shots',
  shots_woodwork: 'shots_woodwork',
  shots_inside_box: 'Shots insidebox',
  shots_outside_box: 'Shots outsidebox',
  touches_opp_box: 'touches_opp_box',
  corners: 'Corner Kicks',
  Offsides: 'Offsides',
  fouls: 'Fouls',
  yellow_cards: 'Yellow Cards',
  red_cards: 'Red Cards',
  keeper_saves: 'Goalkeeper Saves',
  passes: 'Total passes',
  accurate_passes: 'Passes accurate',
};

type TeamStats = NonNullable<Fixture['statistics']>[number];

/** Estatísticas do FotMob como as da API-Football: [casa, fora]. "317 (89%)" dá passes certos e precisão. */
export function fmStatistics(list: FmStat[], f: Fixture): [TeamStats, TeamStats] | null {
  if (!list.length) return null;
  const side = (k: 'h' | 'a'): TeamStats['statistics'] => {
    const out: TeamStats['statistics'] = [];
    for (const s of list) {
      const type = TYPE[s.key];
      if (!type) continue;
      const v = s[k];
      if (s.key === 'accurate_passes') {
        const m = /^(\d+)\s*\((\d+)%\)/.exec(String(v ?? ''));
        if (m) out.push({ type, value: Number(m[1]) }, { type: 'Passes %', value: `${m[2]}%` });
        continue;
      }
      out.push({ type, value: s.key === 'BallPossesion' && v != null ? `${v}%` : v });
    }
    return out;
  };
  return [
    { team: f.teams.home, statistics: side('h') },
    { team: f.teams.away, statistics: side('a') },
  ];
}

/** Eventos do FotMob como os da API-Football. */
export function fmEvents(fm: FmMatch, f: Fixture): FixtureEvent[] {
  return fm.events.map((e) => ({
    time: { elapsed: e.m, extra: e.x || null },
    team: e.side === 'h' ? f.teams.home : f.teams.away,
    player: { name: e.who ?? null },
    assist: { name: e.who2 ?? null },
    type: e.type === 'goal' ? 'Goal' : e.type === 'card' ? 'Card' : 'subst',
    detail:
      e.type === 'goal'
        ? e.own ? 'Own Goal' : e.pen ? 'Penalty' : 'Normal Goal'
        : e.type === 'card'
          ? /yellow\s*red|second/i.test(e.card ?? '') ? 'Second Yellow card' : /red/i.test(e.card ?? '') ? 'Red Card' : 'Yellow Card'
          : 'Substitution',
  }));
}

/**
 * Junta o FotMob ao jogo da API-Football: preenche eventos e estatísticas que faltem
 * e acrescenta o xG e as grandes oportunidades quando a API-Football não os tem.
 */
export function withFotmob(f: Fixture, fm: FmMatch | null | undefined): Fixture {
  if (!fm) return f;
  const out = { ...f };
  if (!f.events?.length && fm.events.length) out.events = fmEvents(fm, f);
  const fmStats = fmStatistics(fm.stats.all, f);
  if (fmStats) {
    const [h, a] = f.statistics ?? [];
    if (!h || !a || !h.statistics.length) out.statistics = fmStats;
    else {
      const extra = (mine: TeamStats, theirs: TeamStats) => ({
        ...mine,
        statistics: [...mine.statistics, ...theirs.statistics.filter((s) => ['expected_goals', 'big_chance'].includes(s.type) && !mine.statistics.some((x) => x.type === s.type))],
      });
      out.statistics = [extra(h, fmStats[0]), extra(a, fmStats[1])];
    }
  }
  return out;
}
