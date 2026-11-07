// Antevisão para a IA (pré-jogo): só o que a ficha já tem em memória — modelo da liga, odds sem margem, jogos da
// época (forma, casa/fora, classificação calculada), golos marcados/sofridos por bloco de 15', confrontos diretos,
// porquê dos cantos/cartões e teste às cegas. Ao vivo vai o essencial disto (`preContext`), para a IA não ler o jogo
// só pelos minutos jogados. Nenhum pedido extra à API-Football. Curto de propósito: pares [casa, fora], percentagens
// 0–100, 2 casas decimais.
import { isFinished, type Fixture } from './football';
import type { Backtest } from './poisson';
import type { Insight, Metric } from './builder';
import type { MatchStat } from './referees';
import { BUCKETS, goalDist, goalTable, shares, type Venue } from './goalTimes';

type Pair = [number, number];
type P3 = { home: number; draw: number; away: number };

export interface PreInput {
  f: Fixture;
  league: string;
  /** 1X2 final (modelo misturado com o mercado) e as duas partes; o mercado é sem margem (pode faltar). */
  p1x2: P3;
  model1x2: P3;
  market1x2: P3 | null;
  /** Golos esperados [casa, fora], já com o ajuste dos confrontos diretos. */
  goals: Pair;
  scores: { score: string; p: number }[];
  exp: Partial<Record<Metric, Pair>> | null;
  /** Jogos da equipa com menos jogos no modelo (amostra). */
  sample: number;
  insight: Insight | null;
  bt?: Backtest | null;
  /** Jogos desta época que o modelo já carregou (numa taça, também os campeonatos das equipas). */
  season: Fixture[];
  /** Calcular a classificação a partir de `season` (só campeonatos, na fase regular). */
  table: boolean;
  h2h: Fixture[];
  /** Resumo por jogo da época na liga (com os minutos dos golos, onde já os há). */
  stats: MatchStat[];
}

const r2 = (x: number) => Math.round(x * 100) / 100;
const pct = (x: number) => Math.round(x * 1000) / 10;
const pair = (p?: Pair) => (p ? ([r2(p[0]), r2(p[1])] as Pair) : undefined);
const p3 = (p: P3) => ({ casa: pct(p.home), empate: pct(p.draw), fora: pct(p.away) });
const share = (n: number, of: number) => Math.round((100 * n) / of);
const plays = (x: Fixture, team: number) => x.teams.home.id === team || x.teams.away.id === team;

/** Um jogo do ponto de vista de `team`. */
function side(x: Fixture, team: number) {
  const home = x.teams.home.id === team;
  const us = (home ? x.goals.home : x.goals.away) ?? 0;
  const them = (home ? x.goals.away : x.goals.home) ?? 0;
  return { home, us, them, r: us > them ? 'V' : us === them ? 'E' : 'D', opp: home ? x.teams.away.name : x.teams.home.name };
}

/** Registo de uma lista de jogos: V/E/D, golos por jogo, +2.5, ambas marcam, sem sofrer. */
function record(xs: Fixture[], team: number) {
  const n = xs.length;
  if (!n) return undefined;
  const s = xs.map((x) => side(x, team));
  return {
    jogos: n,
    v: s.filter((x) => x.r === 'V').length,
    e: s.filter((x) => x.r === 'E').length,
    d: s.filter((x) => x.r === 'D').length,
    marcados_por_jogo: r2(s.reduce((a, x) => a + x.us, 0) / n),
    sofridos_por_jogo: r2(s.reduce((a, x) => a + x.them, 0) / n),
    mais_2_5_pct: share(s.filter((x) => x.us + x.them > 2.5).length, n),
    ambas_marcam_pct: share(s.filter((x) => x.us > 0 && x.them > 0).length, n),
    sem_sofrer_pct: share(s.filter((x) => x.them === 0).length, n),
  };
}

/** Classificação calculada pelos jogos acabados da fase regular, antes deste jogo (3/1/0, diferença de golos, golos marcados). */
function standings(season: Fixture[], leagueId: number, before: number) {
  const t = new Map<number, { pts: number; gd: number; gf: number; j: number }>();
  for (const x of season) {
    if (x.league.id !== leagueId || !isFinished(x) || x.fixture.timestamp >= before || !/regular season/i.test(x.league.round ?? '')) continue;
    const gh = x.goals.home ?? 0;
    const ga = x.goals.away ?? 0;
    for (const [id, us, them] of [
      [x.teams.home.id, gh, ga],
      [x.teams.away.id, ga, gh],
    ] as const) {
      const r = t.get(id) ?? { pts: 0, gd: 0, gf: 0, j: 0 };
      r.pts += us > them ? 3 : us === them ? 1 : 0;
      r.gd += us - them;
      r.gf += us;
      r.j += 1;
      t.set(id, r);
    }
  }
  const rows = [...t].sort(([, a], [, b]) => b.pts - a.pts || b.gd - a.gd || b.gf - a.gf);
  return (team: number) => {
    const i = rows.findIndex(([id]) => id === team);
    if (i < 0) return undefined;
    const r = rows[i][1];
    return { posicao: i + 1, de: rows.length, pontos: r.pts, jogos: r.j, dif_golos: r.gd };
  };
}

function team(xs: Fixture[], id: number, at: 'casa' | 'fora', before: number, pos?: ReturnType<ReturnType<typeof standings>>) {
  const played = xs.filter((x) => isFinished(x) && x.fixture.timestamp < before && plays(x, id)).sort((a, b) => b.fixture.timestamp - a.fixture.timestamp);
  const venue = played.filter((x) => (x.teams.home.id === id) === (at === 'casa'));
  return {
    // "V 2-1 vs X" = em casa; "D 0-1 @ Y" = fora. O mais recente primeiro.
    forma_ultimos_5: played.slice(0, 5).map((x) => {
      const s = side(x, id);
      return `${s.r} ${s.us}-${s.them} ${s.home ? 'vs' : '@'} ${s.opp}`;
    }),
    epoca: record(played, id),
    [at === 'casa' ? 'em_casa' : 'fora_de_casa']: record(venue, id),
    classificacao: pos,
  };
}

/**
 * Golos marcados e sofridos por bloco de 15' (todos os jogos e só em casa / só fora), mais a parte da liga em cada
 * bloco. Só os jogos com os minutos dos golos; sem nenhum (loja ainda a encher), nada.
 */
function goalBlocks(stats: MatchStat[], home: number, away: number) {
  const dist = (id: number, v: Venue) => {
    const d = goalDist(stats, id, v);
    return d.games ? { jogos: d.games, marcados: d.scored, sofridos: d.conceded } : undefined;
  };
  const casa = dist(home, 'all');
  const fora = dist(away, 'all');
  if (!casa && !fora) return undefined;
  const lg = goalTable(stats).league;
  const ls = lg.reduce((a, b) => a + b, 0) >= 50 ? shares(lg) : null;
  return {
    blocos: BUCKETS,
    casa: { todos_os_jogos: casa, em_casa: dist(home, 'home') },
    fora: { todos_os_jogos: fora, fora_de_casa: dist(away, 'away') },
    liga_pct_dos_golos_por_bloco: ls?.map((x) => pct(x)),
  };
}

/** O que o modelo tira dos blocos: parte dos golos de cada lado na 1ª parte e depois do 75', face à liga. */
function goalTiming(k: Insight | null) {
  const t = k?.timing;
  return t
    ? {
        pct_golos_na_1a_parte: [pct(t.h1[0]), pct(t.h1[1])],
        liga_1a_parte: pct(t.league.h1),
        pct_golos_depois_do_75: [pct(t.late[0]), pct(t.late[1])],
        liga_depois_do_75: pct(t.league.late),
        golos_com_minuto_na_amostra: t.n,
      }
    : undefined;
}

/** As equipas antes do apito: forma, registo da época e casa/fora, classificação, golos por bloco de 15', confrontos. */
function sides(i: PreInput) {
  const { f } = i;
  const home = f.teams.home;
  const away = f.teams.away;
  const before = f.fixture.timestamp || Date.now() / 1000;
  const pos = i.table ? standings(i.season, f.league.id, before) : null;
  const meet = i.h2h
    .filter((x) => isFinished(x) && x.fixture.id !== f.fixture.id)
    .sort((a, b) => b.fixture.timestamp - a.fixture.timestamp)
    .slice(0, 5);
  return {
    casa: team(i.season, home.id, 'casa', before, pos?.(home.id)),
    fora: team(i.season, away.id, 'fora', before, pos?.(away.id)),
    distribuicao_golos: goalBlocks(i.stats, home.id, away.id),
    confrontos_diretos: meet.length
      ? {
          jogos: meet.map((x) => `${x.fixture.date.slice(0, 10)} ${x.teams.home.name} ${x.goals.home ?? 0}-${x.goals.away ?? 0} ${x.teams.away.name}`),
          vitorias: [meet.filter((x) => side(x, home.id).r === 'V').length, meet.filter((x) => side(x, away.id).r === 'V').length],
          empates: meet.filter((x) => side(x, home.id).r === 'E').length,
          golos_por_jogo: r2(meet.reduce((a, x) => a + (x.goals.home ?? 0) + (x.goals.away ?? 0), 0) / meet.length),
        }
      : undefined,
  };
}

const LEGEND =
  'Pares = [casa, fora]. Percentagens de 0 a 100. Forma: V/E/D com o marcador do ponto de vista da equipa ("vs" = em casa, "@" = fora), mais recente primeiro. distribuicao_golos: golos marcados e sofridos em cada bloco de 15 minutos (descontos no último bloco de cada parte), só dos jogos com os minutos dos golos.';

export function preSnapshot(i: PreInput) {
  const { f } = i;
  const home = f.teams.home;
  const away = f.teams.away;
  const e = i.exp ?? {};
  const k = i.insight;
  return {
    legenda: LEGEND,
    jogo: `${home.name} (casa) vs ${away.name} (fora)`,
    liga: i.league,
    ronda: f.league.round || undefined,
    data: f.fixture.date,
    estadio: f.fixture.venue?.name ?? undefined,
    arbitro: f.fixture.referee?.split(',')[0] ?? undefined,
    modelo: {
      prob_1x2: p3(i.p1x2),
      prob_1x2_so_modelo: p3(i.model1x2),
      prob_1x2_mercado_sem_margem: i.market1x2 ? p3(i.market1x2) : undefined,
      golos_esperados: pair(i.goals),
      resultados_mais_provaveis: i.scores.slice(0, 5).map((s) => `${s.score} (${pct(s.p)}%)`),
      medias_esperadas: {
        golos_1a_parte: pair(e.h1),
        cantos: pair(e.corners),
        cartoes: pair(e.cards),
        remates_a_baliza: pair(e.sot),
      },
      jogos_na_amostra: i.sample,
    },
    explicacao: k
      ? {
          cantos: k.corners && { medias_das_equipas: pair(k.corners.base), pelo_volume_de_ataque: pair(k.corners.pressure), final: pair(k.corners.final) },
          cartoes: k.cards && {
            media_base_do_jogo: r2(k.cards.base),
            arbitro: k.cards.ref && { media: r2(k.cards.ref.avg), jogos: k.cards.ref.games },
            confrontos: k.cards.h2h && { media: r2(k.cards.h2h.avg), jogos: k.cards.h2h.games },
            equilibrio: r2(k.cards.close),
            final: pair(k.cards.final),
          },
          golos_no_tempo: goalTiming(k),
        }
      : undefined,
    teste_as_cegas: i.bt
      ? {
          jogos: i.bt.games,
          acerto_1x2: pct(i.bt.acc1x2),
          acerto_mais_menos_2_5: pct(i.bt.accOU),
          acerto_ambas_marcam: pct(i.bt.accBtts),
          erro_de_calibracao: pct(i.bt.calError),
        }
      : undefined,
    ...sides(i),
  };
}

/**
 * Ao vivo: o essencial da antevisão (quem era favorito e por quanto, golos esperados, classificação, forma, registo
 * casa/fora, golos por bloco de 15', confrontos), para a IA juntar o que se sabia das equipas ao que o jogo mostrou.
 */
export function preContext(i: PreInput) {
  const e = i.exp ?? {};
  return {
    legenda: LEGEND,
    prob_1x2: p3(i.p1x2),
    prob_1x2_mercado_sem_margem: i.market1x2 ? p3(i.market1x2) : undefined,
    golos_esperados_jogo_todo: pair(i.goals),
    golos_esperados_1a_parte: pair(e.h1),
    golos_no_tempo: goalTiming(i.insight),
    jogos_na_amostra: i.sample,
    ...sides(i),
  };
}
