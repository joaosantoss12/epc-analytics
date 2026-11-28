// Tips extra da Previsão: golo até ao minuto X, mercados ao vivo (motor em lib/live: golos, resultado, cantos, cartões…),
// marcador e cartão amarelo. Só aparecem quando a probabilidade justifica. Marcadores: 1 pedido por liga, cache de 12h no servidor;
// amarelos: todos os jogadores da liga, do resumo de jogos que o servidor já guarda para cartões e cantos (sem pedidos extra).
// Ritmo de golo ao vivo: os golos não caem por igual nos 90' (o fim de cada parte tem mais), o domínio atual (momentum,
// xG dos remates recentes) pesa no início da janela e esbate-se, e o marcador, as expulsões e o xG do jogo ajustam o resto.
// "Forçar mercado": escolhe-se um mercado (próximo marcador, cantos…) e mostra a melhor aposta nele, mesmo fora do filtro.
import { useEffect, useState, type ReactNode } from 'react';
import { football, isLive, stoppageOf, type Fixture } from '../lib/football';
import { odd as fmtOdd, plainPct } from '../lib/format';
import { fairOdd, type LeagueModel, type predict } from '../lib/poisson';
import type { Metric } from '../lib/builder';
import { cardsLeft, liveMarkets, liveOddsMap, livePlayerOdds, liveSnapshot, type LiveBet, type LiveInput, type LiveOdds } from '../lib/live';
import { aiTips, type AiAnswer, type AiOption, type AiStep } from '../lib/ai';
import { AiPanel } from './AiPanel';
import { decayedMomentum, remainingShare, shareBetween, type Tier } from '../lib/engine';
import { leagueCardTakers, leagueTopScorers } from '../lib/scorers';
import { addBet } from '../lib/slip';
import { SingleBtn } from './SingleBet';
import { nameOdd, scorerOdd } from '../lib/odds';
import { fotmobMatch, type FmMatch } from '../lib/fotmob';
import { useAsync } from '../lib/useAsync';
import type { Timing } from '../lib/goalTimes';
import { tipLog, type NewTip, type Settle } from '../lib/tipLog';
import { Icon, type IconName } from './Icon';
import { MarketIcon } from './MarketIcon';
import { EmptyState, Skeleton } from './ui';
import { Filtered, MIN_EDGE, PickBox, pickFrom, SourceTag, withEv, type PickCand } from './Picks';
import { hardcoreLimits, useTipPrefs } from '../lib/tipPrefs';
import { espnMomentum, threat, type EspnData } from './Momentum';

type Pred = ReturnType<typeof predict>;
type Side = 'home' | 'away';
interface Tip {
  key: string;
  label: string;
  sub?: string;
  logo?: string;
  q: number;
  /** Odd da casa (marcador, antes do jogo). */
  odd?: number;
  settle?: Settle;
}

/** Marcadores e amarelos, para a aposta hardcore do painel da Previsão. */
export interface PlayerTip extends Tip {
  kind: 'scorer' | 'yellow';
  /** Nome completo do mercado ("Marcador: B. Saka"). */
  full: string;
}

/** Jogadores mostrados por lista (do mais provável para o menos). */
const MAX_PLAYERS = 8;
const MIN_GAMES = 3;
/** "Golo até ao minuto X": a sugestão é o primeiro minuto em que a probabilidade passa disto. */
const SWEET_SPOT = 0.65;
/** Mesma ideia para o golo de uma só equipa. */
const SWEET_SIDE = 0.6;

/** Mercados de "Forçar mercado" (os do motor ao vivo, pelo `group`, e os de jogador). */
const FORCE = [
  { key: 'nextscorer', label: 'Próximo marcador' },
  { key: 'scorer', label: 'Marcador' },
  { key: 'next', label: 'Próximo golo' },
  { key: 'result', label: 'Resultado' },
  { key: 'goals', label: 'Golos' },
  { key: 'teamgoals', label: 'Golos por equipa' },
  { key: 'btts', label: 'Ambas marcam' },
  { key: 'h1', label: 'Golos 1ª parte' },
  { key: 'h1result', label: 'Intervalo' },
  { key: 'corners', label: 'Cantos' },
  { key: 'corners1h', label: 'Cantos 1ª parte' },
  { key: 'teamcorners', label: 'Cantos por equipa' },
  { key: 'cards', label: 'Cartões' },
  { key: 'cards1h', label: 'Cartões 1ª parte' },
  { key: 'yellow', label: 'Cartão amarelo' },
];
const PLAYER_FORCE = ['nextscorer', 'scorer', 'yellow'];
/** O mercado forçado fica escolhido ao mudar de separador ou de jogo (nesta sessão). */
let lastForce: string | null = null;

interface ForceOpt {
  key: string;
  label: string;
  sub?: string;
  logo?: string;
  q: number;
  odd: number | null;
  /** Valor face à odd ao vivo (q × odd − 1). */
  edge: number | null;
  conf?: number;
  tier?: Tier;
  score: number;
  /** Nome do mercado na múltipla. */
  full: string;
  /** Já aparece nas tips (ao vivo ou em Jogadores). */
  inTips: boolean;
  /** Porque fica fora das tips. */
  why?: string;
  /** Como se liquida no histórico (sem isto, lê-se do `key`). */
  settle?: Settle;
  /** Odd abaixo da mínima das definições (a odd mínima). */
  belowMin?: number;
}

/**
 * Ordem do mercado forçado: pela pontuação do motor (confiança × probabilidade, com o valor quando há odd ao vivo).
 * A odd mínima das definições não reordena (senão um azarão a 25% passava à frente do favorito): só fica assinalada.
 */
const forceRank = (xs: ForceOpt[], ok: (q: number, odd?: number | null) => boolean, minOdd: number) =>
  [...xs].sort((a, b) => b.score - a.score).map((x) => (ok(x.q, x.odd) ? x : { ...x, belowMin: minOdd }));

/** Minuto efetivo. Fora do tempo regulamentar não há tips ao vivo. */
function clock(f: Fixture): { minute: number; firstHalf: boolean; stoppage: number | null } | null {
  const s = f.fixture.status.short;
  if (s === 'HT') return { minute: 45, firstHalf: false, stoppage: null };
  if (s === '1H' || s === '2H') {
    const minute = Math.min(f.fixture.status.elapsed ?? 0, s === '1H' ? 45 : 90);
    // Nos descontos (45'+x ou 90'+x) o motor conta o que ainda falta deles.
    const stoppage = minute === (s === '1H' ? 45 : 90) ? stoppageOf(f) : null;
    return { minute, firstHalf: s === '1H', stoppage };
  }
  return null;
}

/** Expulsões pesam no ritmo: quem fica com menos marca menos, o adversário mais. */
function redFactors(f: Fixture) {
  const reds = (id: number) => (f.events ?? []).filter((e) => e.team.id === id && e.type === 'Card' && /red|second yellow/i.test(e.detail)).length;
  const rh = reds(f.teams.home.id);
  const ra = reds(f.teams.away.id);
  return { home: 0.75 ** rh * 1.15 ** ra, away: 0.75 ** ra * 1.15 ** rh };
}

const clampTo = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
const stat = (f: Fixture, i: number, type: string) => Number(f.statistics?.[i]?.statistics.find((s) => s.type === type)?.value ?? NaN);
const fmStat = (fm: FmMatch | undefined, key: string) => {
  const s = fm?.stats.all.find((x) => x.key === key);
  return [Number(s?.h ?? NaN), Number(s?.a ?? NaN)];
};

/**
 * Como o jogo está a correr, por lado. Dois fatores que multiplicam o ritmo de golo do modelo:
 * - `base` (dura até ao fim): xG ao vivo (ou remates à baliza) face ao esperado, encolhido para 1 no início; estado do marcador;
 * - `mom` (domínio de agora, esbate-se): momentum dos últimos 15' (lances da Sportmonks) e xG dos remates dos últimos 15'.
 * O esperado até ao minuto usa os blocos de 15' de cada lado (`timing`): quem costuma marcar tarde não fica atrás do
 * esperado só por ainda não ter chegado a parte do jogo em que marca.
 */
function liveForm(f: Fixture, pred: Pred, minute: number, plays: EspnData['plays'] | undefined, fm: FmMatch | undefined, timing?: Timing | null) {
  const base = { home: 1, away: 1 };
  const mom = { home: 1, away: 1 };
  const why: string[] = [];
  const share = pred.xg.home / (pred.xg.home + pred.xg.away || 1);
  let xg = [stat(f, 0, 'expected_goals'), stat(f, 1, 'expected_goals')];
  if (xg.some(isNaN)) xg = fmStat(fm, 'expected_goals');
  // ~3 remates à baliza por golo esperado.
  const sot = [stat(f, 0, 'Shots on Goal'), stat(f, 1, 'Shots on Goal')];
  if (minute >= 10 && xg.every((x) => !isNaN(x))) {
    // O xG ao vivo mede a qualidade das ocasiões: melhor sinal do que só contar remates.
    (['home', 'away'] as const).forEach((side, i) => {
      const exp = pred.xg[side] * goalShareSoFar(minute, timing?.[side]);
      const k = 2;
      base[side] *= clampTo((xg[i] + k * exp) / ((1 + k) * exp || 1), 0.65, 1.5);
    });
    why.push(`xG ao vivo ${xg[0].toFixed(2)}–${xg[1].toFixed(2)}`);
  } else if (minute >= 10 && sot.every((x) => !isNaN(x))) {
    (['home', 'away'] as const).forEach((side, i) => {
      const exp = pred.xg[side] * 3 * goalShareSoFar(minute, timing?.[side]);
      const k = 3; // encolhimento: com pouca amostra vale pouco
      base[side] *= clampTo((sot[i] + k * exp) / ((1 + k) * exp || 1), 0.7, 1.4);
    });
    why.push(`remates à baliza ${sot[0]}–${sot[1]}`);
  }

  // Pontos da curva de momentum nos últimos 15' (−100…100, positivo = casa).
  const recent = (fm?.momentum ?? []).filter(([m]) => m > minute - 15 && m <= minute).map(([, v]) => v);
  if (recent.length >= 5 && minute >= 10) {
    const avg = recent.reduce((a, v) => a + v, 0) / recent.length;
    const sh = 0.5 + avg / 200;
    const d = clampTo((sh - share) * 0.8, -0.2, 0.2);
    mom.home *= 1 + d;
    mom.away *= 1 - d;
    // Intensidade: barras altas (para qualquer lado) = jogo aberto.
    const pace = clampTo(recent.reduce((a, v) => a + Math.abs(v), 0) / recent.length / 35, 0.85, 1.15);
    mom.home *= pace;
    mom.away *= pace;
    if (Math.abs(sh - share) > 0.15) why.push(`momentum ${sh > share ? f.teams.home.name : f.teams.away.name} nos últimos 15'`);
    else if (pace >= 1.08) why.push('jogo aberto nos últimos 15\'');
  } else if (plays?.length && minute >= 10) {
    const t = threat(plays, minute - 15, minute);
    const total = t.h + t.a;
    if (total >= 1) {
      const sh = t.h / total;
      // Desvio da divisão esperada → ±20% no máximo, metade a cada lado.
      const d = clampTo((sh - share) * 0.8, -0.2, 0.2);
      mom.home *= 1 + d;
      mom.away *= 1 - d;
      // Intensidade: muitos lances perigosos nos dois lados = jogo aberto.
      const pace = clampTo(total / 4, 0.85, 1.15);
      mom.home *= pace;
      mom.away *= pace;
      if (Math.abs(sh - share) > 0.15) why.push(`pressão ${sh > share ? f.teams.home.name : f.teams.away.name} nos últimos 15'`);
    }
  }
  // Ocasiões dos últimos 15' (xG de cada remate, se houver mapa de remates) face ao esperado para esse bocado de jogo.
  if (fm?.shots.length && minute >= 15) {
    const got = { home: 0, away: 0 };
    for (const s of fm.shots) if (s.m > minute - 15 && s.m <= minute) got[s.side === 'h' ? 'home' : 'away'] += s.xg;
    (['home', 'away'] as const).forEach((side) => {
      const exp = pred.xg[side] * shareBetween(minute - 15, minute, timing?.[side]);
      const k = 1.5;
      mom[side] *= clampTo((got[side] + k * exp) / ((1 + k) * exp || 1), 0.75, 1.4);
    });
    if (got.home + got.away >= 0.4) why.push(`xG ${got.home.toFixed(2)}–${got.away.toFixed(2)} nos últimos 15'`);
  }

  const diff = (f.goals.home ?? 0) - (f.goals.away ?? 0);
  if (diff !== 0) {
    const w = minute >= 45 ? 1 : 0.5;
    const lead = diff > 0 ? 'home' : 'away';
    const trail = diff > 0 ? 'away' : 'home';
    base[trail] *= 1 + 0.12 * w;
    base[lead] *= 1 - 0.08 * w;
    why.push('marcador');
  }
  return {
    base: { home: clampTo(base.home, 0.5, 1.8), away: clampTo(base.away, 0.5, 1.8) },
    mom: { home: clampTo(mom.home, 0.6, 1.6), away: clampTo(mom.away, 0.6, 1.6) },
    why,
  };
}

const goalShareSoFar = (minute: number, blocks?: readonly number[], stoppage?: number | null) => Math.max(0.02, 1 - remainingShare(minute, blocks, stoppage));

/** Ritmo de golo ao vivo: golos esperados de cada lado entre o minuto atual e `to` (90 = até ao fim, com descontos). */
interface Rates {
  minute: number;
  firstHalf: boolean;
  window: (to: number) => Record<Side, number>;
  /** Domínio atual por lado (1 = normal; ainda sem esbater). */
  mom: Record<Side, number>;
  why: string[];
}

function liveRates(
  f: Fixture,
  pred: Pred,
  minute: number,
  firstHalf: boolean,
  plays: EspnData['plays'] | undefined,
  fm: FmMatch | undefined,
  live: boolean,
  timing?: Timing | null,
  stoppage?: number | null,
): Rates {
  const rf = live ? redFactors(f) : { home: 1, away: 1 };
  const form = live ? liveForm(f, pred, minute, plays, fm, timing) : { base: { home: 1, away: 1 }, mom: { home: 1, away: 1 }, why: [] };
  const window = (to: number) => {
    const len = Math.max(1, to - minute);
    // Parte dos golos de cada lado nesta janela, pelos blocos de 15' desse lado (sem eles, os de sempre).
    const share = (s: Side) => (to >= 90 ? remainingShare(minute, timing?.[s], stoppage) : shareBetween(minute, to, timing?.[s], stoppage));
    const one = (s: Side) => pred.xg[s] * rf[s] * form.base[s] * share(s) * decayedMomentum(form.mom[s], len);
    return { home: one('home'), away: one('away') };
  };
  const why = [...form.why];
  if (rf.home !== 1) why.push('expulsões');
  return { minute, firstHalf, window, mom: form.mom, why };
}

/** Minutos da escada "golo até ao minuto X": de 5 em 5 à frente do minuto atual (no máximo 8, sempre com 45' e 90'). */
function ladderMinutes(minute: number, live: boolean) {
  if (!live) return [15, 30, 45, 60, 75, 90];
  const start = Math.ceil((minute + 5) / 5) * 5;
  let xs: number[] = [];
  for (let x = start; x <= 90; x += 5) xs.push(x);
  if (xs.length > 8) xs = xs.filter((x) => x === start || x % 10 === 0 || x === 45 || x === 90);
  return xs.slice(0, 8);
}

export interface LadderStep {
  to: number;
  /** Golo de qualquer equipa entre agora e o minuto `to`. */
  q: number;
  home: number;
  away: number;
}

function goalLadder(r: Rates, live: boolean): LadderStep[] {
  return ladderMinutes(r.minute, live).map((to) => {
    // Até 45' e até 90' incluem os descontos dessa parte (já contados no último bloco de cada parte).
    const w = r.window(to);
    return { to, q: 1 - Math.exp(-(w.home + w.away)), home: 1 - Math.exp(-w.home), away: 1 - Math.exp(-w.away) };
  });
}

export function ExtraTips({
  f,
  pred,
  model,
  competition,
  exp,
  timing,
  pre,
  n = 0,
  bookOdds,
  book,
  onPlayers,
  onLive,
  view,
}: {
  f: Fixture;
  pred: Pred;
  model: LeagueModel;
  competition: string;
  /** Médias pré-jogo (cantos, cartões…) do construtor; sem elas não há mercados de cantos/cartões ao vivo. */
  exp?: Partial<Record<Metric, [number, number]>>;
  /** Blocos de 15' de cada lado (minutos dos golos das equipas): ritmo de golo ao vivo e escada "golo até ao minuto". */
  timing?: Timing | null;
  /** O essencial da antevisão (classificação, forma, golos por bloco…) para a IA ao vivo; feito só ao pedir a análise. */
  pre?: () => object | null;
  /** Jogos que sustentam as forças (equipa com menos). */
  n?: number;
  /** Odds de pré-jogo da casa (inclui "marca a qualquer momento"). */
  bookOdds?: Record<string, number>;
  /** Nome da casa das odds de pré-jogo. */
  book: string;
  onPlayers?: (tips: PlayerTip[]) => void;
  /** Todos os mercados ao vivo avaliados agora (para o "Top 5 agora" do Resumo). */
  onLive?: (bets: LiveBet[]) => void;
  /**
   * Que secção mostrar: golo até ao minuto + mercados ao vivo, ou marcadores + amarelos. null = nenhuma
   * (continua montado: regista no histórico e mantém as odds ao vivo sem pedidos repetidos ao mudar de separador).
   */
  view: 'live' | 'players' | null;
}) {
  const live = isLive(f);
  const c = live ? clock(f) : null;
  // Ao vivo o que conta é a parte dos golos que ainda está por marcar; antes do jogo, o jogo todo.
  const left = c ? remainingShare(c.minute, undefined, c.stoppage) : 1;
  const rf = live ? redFactors(f) : { home: 1, away: 1 };
  const scorers = useAsync(() => leagueTopScorers(f.league.id), [f.league.id]);
  const yellows = useAsync(() => leagueCardTakers(f.league.id), [f.league.id]);
  // Lances da Sportmonks para o momentum (mesmo pedido do gráfico e das estatísticas).
  const espn = useAsync(() => (live ? espnMomentum(f) : Promise.resolve(null)), [f.fixture.id, live]);
  const fm = useAsync(() => (live ? fotmobMatch(f) : Promise.resolve(null)), [f.fixture.id, live]);
  // Odds ao vivo: de 30 em 30 s (cache curta no servidor e na CDN, partilhada por todos).
  const lodds = useAsync(() => (live ? football<LiveOdds>('odds/live', { fixture: f.fixture.id }, { fresh: true }) : Promise.resolve(null)), [f.fixture.id, live]);
  useEffect(() => {
    if (!live) return;
    const t = setInterval(() => {
      espn.refresh();
      fm.refresh();
    }, 65_000);
    const o = setInterval(() => document.visibilityState === 'visible' && lodds.refresh(), 30_000);
    return () => (clearInterval(t), clearInterval(o));
  }, [live, espn.refresh, fm.refresh, lodds.refresh]);

  const sides = [
    { side: 'home' as const, team: f.teams.home, xg: pred.xg.home * rf.home, form: model.teams.get(f.teams.home.id) },
    { side: 'away' as const, team: f.teams.away, xg: pred.xg.away * rf.away, form: model.teams.get(f.teams.away.id) },
  ];
  const sideOf = (team: number) => sides.find((s) => s.team.id === team);

  // Com onzes conhecidos, só conta quem está em campo: titulares ainda não substituídos e quem já entrou (`assist` é quem sai).
  const xi = new Set((f.lineups ?? []).flatMap((l) => l.startXI.map((p) => p.player.id)).filter((id): id is number => id != null));
  const subs = (f.events ?? []).filter((e) => e.type === 'subst');
  const cameOn = new Set(subs.map((e) => e.player.id).filter((id): id is number => id != null));
  const wentOff = new Set(subs.map((e) => e.assist.id).filter((id): id is number => id != null));
  const plays = (id: number) => !wentOff.has(id) && (!xi.size || xi.has(id) || cameOn.has(id));
  const scored = new Set((f.events ?? []).filter((e) => e.type === 'Goal' && e.detail !== 'Own Goal').map((e) => e.player.id));
  const booked = new Set((f.events ?? []).filter((e) => e.type === 'Card').map((e) => e.player.id));

  // A odd mínima da Previsão vale para todas as tips (a da casa ou, sem ela, a justa).
  const prefs = useTipPrefs();
  const oddOk = (q: number, odd?: number | null) => (odd ?? fairOdd(q)) >= prefs.minOdd;

  // Odds ao vivo de jogadores (quando a casa as dá): vêm no mesmo pedido das odds ao vivo.
  const lpo = livePlayerOdds(lodds.data?.response[0]);
  const scorerPool = (scorers.data?.response ?? []).filter((p) => p.games >= MIN_GAMES && sideOf(p.team) && plays(p.id));
  // Todos os marcadores possíveis (o "Forçar mercado" usa a lista inteira; as tips, só os mais prováveis).
  const scorerAll: Tip[] = scorerPool
    .map((p) => {
      const s = sideOf(p.team)!;
      const avg = s.form?.played ? (s.form.home.for + s.form.away.for) / s.form.played : 0;
      // Ritmo do jogador, ajustado ao ataque previsto da equipa neste jogo face à média dela.
      const boost = avg > 0 ? Math.min(1.6, Math.max(0.6, s.xg / avg)) : 1;
      const q = 1 - Math.exp(-(p.goals / p.games) * boost * left);
      return {
        key: `sc-${p.id}`,
        label: p.name,
        sub: `${p.goals} golos em ${p.games} jogos${scored.has(p.id) ? ' · já marcou' : ''}`,
        logo: s.team.logo,
        q,
        // Ao vivo a probabilidade é só do tempo que falta: a odd de pré-jogo já não é comparável, só a ao vivo.
        odd: c ? nameOdd(lpo.anytime, p.name) : bookOdds ? scorerOdd(bookOdds, s.side, p.name) : undefined,
        settle: { t: 'player' as const, ev: 'goal' as const, id: p.id, name: p.name, team: p.team, from: c?.minute ?? -1 },
      };
    });
  const scorerTips = scorerAll
    .filter((t) => oddOk(t.q, t.odd))
    .sort((a, b) => b.q - a.q)
    .slice(0, MAX_PLAYERS);

  // Amarelo: ritmo por 90' do jogador (encolhido para as faltas que faz) × minutos que deve jogar × o que este jogo pede
  // (cartões esperados da equipa, com o árbitro e a tensão do jogo, face à média dela). Ao vivo, só a parte dos cartões que falta
  // (a 2ª parte tem quase ⅔). A probabilidade é a de quem joga: as casas anulam a aposta se o jogador não entrar.
  const cLeft = c ? cardsLeft(c.minute, c.firstHalf) : 1;
  const yellowAll: Tip[] = (yellows.data?.response ?? [])
    // Sem onzes, só quem costuma jogar (45'+ por jogo em que entra).
    .filter((p) => p.games >= MIN_GAMES && sideOf(p.team) && plays(p.id) && !booked.has(p.id) && (xi.size > 0 || p.avgMin >= 45))
    .map((p) => {
      const s = sideOf(p.team)!;
      const mins = cameOn.has(p.id) ? 90 : xi.has(p.id) ? p.startMin : p.avgMin;
      const want = exp?.cards?.[s.side === 'home' ? 0 : 1];
      const tf = want && p.teamCards ? clampTo(want / p.teamCards, 0.7, 1.5) : 1;
      const q = 1 - Math.exp(-(p.per90 / 90) * Math.min(mins, 95) * tf * cLeft);
      const fouls = p.fouls90 != null ? ` · ${p.fouls90.toFixed(1).replace('.', ',')} faltas/90'` : '';
      return {
        key: `yc-${p.id}`,
        label: p.name,
        sub: `${p.yellow} amarelos em ${p.games} jogos${fouls}`,
        logo: s.team.logo,
        q,
        settle: { t: 'player' as const, ev: 'card' as const, id: p.id, name: p.name, team: p.team, from: c?.minute ?? -1 },
      };
    });
  const yellowTips = yellowAll
    .filter((t) => oddOk(t.q, t.odd))
    .sort((a, b) => b.q - a.q)
    .slice(0, MAX_PLAYERS);

  // Ritmo de golo: ao vivo a partir do minuto atual e ajustado ao jogo; antes do jogo, o modelo puro desde o apito.
  const fmData = fm.data?.response[0] ?? undefined;
  const rates = c
    ? liveRates(f, pred, c.minute, c.firstHalf, espn.data?.response[0]?.plays, fmData, true, timing, c.stoppage)
    : ['NS', 'TBD'].includes(f.fixture.status.short)
      ? liveRates(f, pred, 0, true, undefined, undefined, false, timing)
      : null;
  const ladder = rates && rates.minute < 88 ? goalLadder(rates, !!c) : [];
  const lo = liveOddsMap(lodds.data?.response[0]);
  const liveIn: LiveInput | null =
    c && rates
      ? {
          f,
          minute: c.minute,
          firstHalf: c.firstHalf,
          goals: rates.window(90),
          goals1h: c.firstHalf ? rates.window(45) : null,
          xg: pred.xg,
          corners: exp?.corners,
          cards: exp?.cards,
          mom: rates.mom,
          plays: espn.data?.response[0]?.plays,
          fm: fmData,
          odds: lo,
          bt: model.backtest,
          n,
        }
      : null;
  const lm = liveIn ? liveMarkets(liveIn) : null;
  const why = [...(rates?.why ?? []), ...(lm?.notes ?? [])];

  // Próximo marcador (só em "Forçar mercado"): há mais golos × o próximo é da equipa dele (ritmo ao vivo de cada lado)
  // × a parte dele nos golos da equipa (golos por jogo dele face aos da equipa, no máximo 60%). ~3% são autogolos.
  const left90 = c && rates ? rates.window(90) : null;
  const tot90 = left90 ? left90.home + left90.away : 0;
  const nextScorers: Tip[] =
    left90 && tot90 > 0
      ? scorerPool.map((p) => {
          const s = sideOf(p.team)!;
          const avg = s.form?.played ? (s.form.home.for + s.form.away.for) / s.form.played : pred.xg[s.side];
          const share = clampTo(p.goals / p.games / (avg || 1), 0, 0.6);
          return {
            key: `ns-${p.id}`,
            label: p.name,
            sub: `${p.goals} golos em ${p.games} jogos · ${plainPct(Math.round(share * 100))} dos golos da equipa`,
            logo: s.team.logo,
            q: (1 - Math.exp(-tot90)) * 0.97 * (left90[s.side] / tot90) * share,
            odd: nameOdd(lpo.next, p.name),
          };
        })
      : [];

  // Aposta hardcore (odd alta, ≥ 25%) também ao vivo e nos jogadores, com os mesmos limites do Resumo.
  const hl = hardcoreLimits(prefs);
  const until = (to: number) => (to === 90 ? "fim (90'+)" : `${to}'`);
  const liveCands: PickCand[] = c
    ? [
        ...(lm?.all ?? []).map((b) =>
          withEv({ key: b.key, label: b.label, full: `${b.label}${b.sub.startsWith('1ª parte') ? ' (1ª parte)' : ''} · ao vivo`, q: b.q, odd: b.odd ?? undefined, model: b.model, market: b.market, conf: b.conf, tier: b.tier, kelly: b.kelly, logo: b.logo }),
        ),
        ...ladder.flatMap((s) =>
          (['any', 'home', 'away'] as const).map((w) =>
            withEv({
              key: `${w}_${s.to}`,
              label: `Golo até ao ${until(s.to)}`,
              full: `${w === 'any' ? 'Golo' : `Golo ${f.teams[w].name}`} até ao ${until(s.to)} · ao vivo`,
              q: w === 'any' ? s.q : s[w],
              logo: w === 'any' ? undefined : f.teams[w].logo,
              settle: { t: 'window', side: w, from: c.minute, to: s.to },
            }),
          ),
        ),
      ]
    : [];
  // Ao vivo as probabilidades são do tempo que falta: o teste às cegas (pré-jogo) não se aplica.
  const liveHard = prefs.hardcore && c ? pickFrom(liveCands, hl, 1, false, null) : undefined;
  const playerCands: PickCand[] = [
    ...scorerTips.map((t) => withEv({ key: t.key, label: t.label, full: `Marcador: ${t.label}`, q: t.q, odd: t.odd, logo: t.logo, settle: t.settle })),
    ...yellowTips.map((t) => withEv({ key: t.key, label: t.label, full: `Amarelo: ${t.label}`, q: t.q, logo: t.logo, settle: t.settle })),
  ];
  const playerHard = prefs.hardcore ? pickFrom(playerCands, hl, 1, false, null) : undefined;

  // Histórico: tudo o que aparece fica registado (antes do apito e ao vivo), só com os dados já carregados.
  const id = f.fixture.id;
  const logAt = c ? c.minute : ['NS', 'TBD'].includes(f.fixture.status.short) ? null : undefined;
  // Ponto ideal da escada para o golo de qualquer equipa e para o de cada uma (o que o separador destaca).
  const ladderTips: NewTip[] = (['any', 'home', 'away'] as const).flatMap((w) => {
    const s = ladder.find((x) => (w === 'any' ? x.q : x[w]) >= (w === 'any' ? SWEET_SPOT : SWEET_SIDE) && oddOk(w === 'any' ? x.q : x[w]));
    if (!s) return [];
    return [
      {
        key: `${w}_${s.to}`,
        label: `${w === 'any' ? 'Golo' : `Golo ${f.teams[w].name}`} até ao ${until(s.to)}`,
        logo: w === 'any' ? undefined : f.teams[w].logo,
        q: w === 'any' ? s.q : s[w],
        settle: { t: 'window' as const, side: w, from: c?.minute ?? 0, to: s.to },
      },
    ];
  });
  // Por cima dos filtros próprios do ao vivo: a odd e a confiança mínimas das definições.
  const liveBets = (lm?.bets ?? []).filter((b) => oddOk(b.q, b.odd) && b.conf >= prefs.minConf);

  // Forçar mercado: todas as opções do mercado escolhido, a melhor primeiro (mesmo que não passe o filtro).
  const [force, setForceState] = useState(lastForce);
  const setForce = (k: string | null) => {
    lastForce = k;
    setForceState(k);
  };
  const inLive = new Set(liveBets.map((b) => b.key));
  const minOddWhy = `odd abaixo da mínima (@${fmtOdd(prefs.minOdd)})`;
  const fromLive = (b: LiveBet): ForceOpt => ({
    key: b.key,
    label: b.label,
    sub: b.sub,
    logo: b.logo,
    q: b.q,
    odd: b.odd,
    edge: b.edge,
    conf: b.conf,
    tier: b.tier,
    score: b.score,
    full: `${b.label}${b.sub.startsWith('1ª parte') ? ' (1ª parte)' : ''} · ao vivo`,
    inTips: inLive.has(b.key),
    why: b.miss ?? (!oddOk(b.q, b.odd) ? minOddWhy : b.conf < prefs.minConf ? `confiança ${b.conf}, abaixo da mínima (${prefs.minConf})` : 'nas tips ficou outra linha deste mercado'),
  });
  const fromPlayer = (t: Tip, market: string, shown?: Tip[]): ForceOpt => {
    const edge = t.odd ? t.q * t.odd - 1 : null;
    return {
      key: t.key,
      label: t.label,
      sub: t.sub,
      logo: t.logo,
      q: t.q,
      odd: t.odd ?? null,
      edge,
      score: t.q * (edge != null ? 1 + 3 * edge : 0.75),
      full: `${market}: ${t.label} · ao vivo`,
      inTips: !!shown?.some((x) => x.key === t.key),
      why: !shown ? undefined : !oddOk(t.q, t.odd) ? minOddWhy : `fora dos ${MAX_PLAYERS} mais prováveis`,
      settle: t.settle,
    };
  };
  const forceOpts = (g: string): ForceOpt[] =>
    g === 'nextscorer'
      ? nextScorers.map((t) => fromPlayer(t, 'Próximo marcador'))
      : g === 'scorer'
        ? scorerAll.map((t) => fromPlayer(t, 'Marcador', scorerTips))
        : g === 'yellow'
          ? yellowAll.map((t) => fromPlayer(t, 'Amarelo', yellowTips))
          : (lm?.all ?? []).filter((b) => b.group === g).map(fromLive);
  const playersLoading = (g: string) => (g === 'yellow' ? yellows.loading : PLAYER_FORCE.includes(g) && scorers.loading);
  const forceMarkets = c ? FORCE.filter((m) => m.key === force || playersLoading(m.key) || forceOpts(m.key).length > 0) : [];
  const forced = force && c ? forceRank(forceOpts(force), oddOk, prefs.minOdd) : [];

  // IA: escolhe entre as opções de "Forçar mercado" (motor e jogadores) e a escada do golo até ao minuto,
  // sem as quase impossíveis nem as quase certas; o preço de cada escolha é sempre o do motor, agora.
  const aiPool = new Map<string, ForceOpt & { group: string }>();
  if (c && lm) {
    for (const m of FORCE)
      forceOpts(m.key)
        .filter((o) => o.q >= 0.05 && o.q <= 0.97)
        .sort((a, b) => b.q - a.q)
        .slice(0, PLAYER_FORCE.includes(m.key) ? 8 : 40)
        .forEach((o) => aiPool.has(o.key) || aiPool.set(o.key, { ...o, group: m.label }));
    for (const s of ladder)
      for (const w of ['any', 'home', 'away'] as const) {
        const q = w === 'any' ? s.q : s[w];
        const label = `${w === 'any' ? 'Golo' : `Golo ${f.teams[w].name}`} até ao ${until(s.to)}`;
        if (q >= 0.05 && q <= 0.97)
          aiPool.set(`${w}_${s.to}`, {
            key: `${w}_${s.to}`,
            label,
            logo: w === 'any' ? undefined : f.teams[w].logo,
            q,
            odd: null,
            edge: null,
            score: q,
            full: `${label} · ao vivo`,
            inTips: false,
            group: 'Golo até ao minuto',
            settle: { t: 'window', side: w, from: c.minute, to: s.to },
          });
      }
  }
  const aiAsk = (onStep: (s: AiStep) => void, fresh: boolean) => {
    const options: AiOption[] = [...aiPool.values()].map((o) => ({ k: o.key, g: o.group, l: o.full.replace(/ · ao vivo$/, ''), q: +o.q.toFixed(3), o: o.odd, c: o.conf ?? null }));
    return aiTips('live', id, c!.minute, String(c!.minute), liveSnapshot(liveIn!, why, pre?.()), options, onStep, fresh, undefined, f.league.id);
  };
  // No histórico, com o preço do motor no minuto da análise.
  const aiLog = (a: AiAnswer) =>
    tipLog.record(
      id,
      'ia',
      a.picks.flatMap((p) => {
        const o = aiPool.get(p.key);
        return o ? [{ key: o.key, label: o.full.replace(/ · ao vivo$/, ''), sub: p.reason, logo: o.logo, q: o.q, odd: o.odd, settle: o.settle, strength: p.strength }] : [];
      }),
      a.minute,
      f,
    );
  // IA só para o mercado forçado: as linhas desse mercado (sem as quase impossíveis nem as quase certas), com o
  // preço do motor; a análise fica por mercado e no histórico numa fonte à parte.
  const forceLabel = FORCE.find((m) => m.key === force)?.label ?? '';
  const forcePool = new Map<string, ForceOpt & { group: string }>();
  if (force && c && lm)
    forceOpts(force)
      .filter((o) => o.q >= 0.03 && o.q <= 0.98)
      .sort((a, b) => b.q - a.q)
      .slice(0, PLAYER_FORCE.includes(force) ? 15 : 60)
      .forEach((o) => forcePool.has(o.key) || forcePool.set(o.key, { ...o, group: forceLabel }));
  const forceAsk = (onStep: (s: AiStep) => void, fresh: boolean) => {
    const options: AiOption[] = [...forcePool.values()].map((o) => ({ k: o.key, g: o.group, l: o.full.replace(/ · ao vivo$/, ''), q: +o.q.toFixed(3), o: o.odd, c: o.conf ?? null }));
    return aiTips('force', id, c!.minute, String(c!.minute), liveSnapshot(liveIn!, why, pre?.()), options, onStep, fresh, force!, f.league.id);
  };
  const forceLog = (a: AiAnswer) =>
    tipLog.record(
      id,
      'ia-force',
      a.picks.flatMap((p) => {
        const o = forcePool.get(p.key);
        return o ? [{ key: o.key, label: o.full.replace(/ · ao vivo$/, ''), sub: p.reason, logo: o.logo, q: o.q, odd: o.odd, settle: o.settle, strength: p.strength }] : [];
      }),
      a.minute,
      f,
    );
  const asLive = (b: LiveBet): NewTip => ({ key: b.key, label: b.label, sub: b.sub, logo: b.logo, q: b.q, odd: b.odd });
  const liveTips: NewTip[] = liveBets.filter((b) => !b.risk).map(asLive);
  // As "arrisca" ficam numa fonte à parte, para se medir se a pressão no último terço compensa.
  const riskTips: NewTip[] = liveBets.filter((b) => b.risk).map(asLive);
  const sig = (xs: { key: string; q: number; odd?: number | null }[]) => xs.map((t) => `${t.key}:${t.q.toFixed(2)}:${t.odd ?? ''}`).join('|');
  const asTip = (x?: PickCand): NewTip[] => (x ? [{ key: x.key, label: x.full, logo: x.logo, q: x.q, odd: x.odd, settle: x.settle }] : []);
  const hardTips = asTip(liveHard);
  const playerHardTips = asTip(playerHard);
  const sigs = [sig(scorerTips), sig(yellowTips), sig(ladderTips), sig(liveTips), sig(riskTips), sig(hardTips), sig(playerHardTips)].join('#');
  const ready = { scorer: !scorers.loading, yellow: !yellows.loading, ladder: !live || !fm.loading, live: !lodds.loading && !fm.loading && !espn.loading };
  useEffect(() => {
    if (logAt === undefined) return;
    if (ready.scorer) tipLog.record(id, 'scorer', scorerTips, logAt, f);
    if (ready.yellow) tipLog.record(id, 'yellow', yellowTips, logAt, f);
    if (ready.ladder) tipLog.record(id, 'ladder', ladderTips, logAt, f);
    if (lm && ready.live) tipLog.record(id, 'live', liveTips, logAt, f);
    if (lm && ready.live) tipLog.record(id, 'live-risk', riskTips, logAt, f);
    // Só com o modo ligado (desligá-lo não deve marcar a tip como "já não válida").
    if (c && prefs.hardcore && ready.live) tipLog.record(id, 'hardcore-live', hardTips, logAt, f);
    if (prefs.hardcore && ready.scorer && ready.yellow) tipLog.record(id, 'hardcore-players', playerHardTips, logAt, f);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, logAt, sigs, ready.scorer, ready.yellow, ready.ladder, ready.live, prefs.hardcore]);
  const playerSig = `${sig(scorerTips)}#${sig(yellowTips)}`;
  useEffect(() => {
    if (!ready.scorer || !ready.yellow) return;
    onPlayers?.([
      ...scorerTips.map((t) => ({ ...t, kind: 'scorer' as const, full: `Marcador: ${t.label}` })),
      ...yellowTips.map((t) => ({ ...t, kind: 'yellow' as const, full: `Amarelo: ${t.label}` })),
    ]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playerSig, ready.scorer, ready.yellow]);
  const liveAll = lm?.all ?? [];
  const liveAllSig = liveAll.map((b) => `${b.key}:${b.q.toFixed(3)}:${b.odd ?? ''}:${b.conf}`).join('|');
  useEffect(() => {
    onLive?.(liveAll);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [liveAllSig]);
  const match = `${f.teams.home.name} vs ${f.teams.away.name}`;
  const add = (market: string, q: number, odd?: number, single?: boolean) => addBet({ match, market, odd: odd ?? +fairOdd(q).toFixed(2), competition }, single);
  const hardBox = (pick: PickCand | undefined, bookName: string, note: string, empty: string) =>
    prefs.hardcore && (
      <div className="sm:col-span-2">
        <p className="eyebrow mb-2">Aposta hardcore</p>
        {pick ? (
          <PickBox kind="hardcore" pick={pick} book={bookName} note={note} onAdd={(p, odd, single) => add(p.full, p.q, odd, single)} />
        ) : (
          <Filtered>
            {empty} com odd ≥ {fmtOdd(hl.minOdd)} e pelo menos {plainPct(hl.minProb * 100)} de hipótese.
          </Filtered>
        )}
      </div>
    );
  const hardWhy = (p: PickCand | undefined, base: string) =>
    !p ? '' : `${base}${p.ev == null ? ' Sem odd da casa: compara com a justa.' : p.ev >= MIN_EDGE ? ` Paga ${plainPct(p.ev * 100)} acima do justo.` : ''}`;

  if (view === 'players') {
    if (scorers.loading || yellows.loading)
      return (
        <div className="grid gap-3 sm:grid-cols-2" role="status" aria-label="A carregar jogadores">
          <Skeleton className="h-48 rounded-xl" />
          <Skeleton className="h-48 rounded-xl" />
        </div>
      );
    if (!scorerTips.length && !yellowTips.length)
      return (
        <EmptyState icon="ball" title="Sem jogadores em destaque">
          Ainda não há marcadores nem amarelos com pelo menos {MIN_GAMES} jogos nesta época para estas equipas.
        </EmptyState>
      );
    return (
      <div className="grid gap-3 sm:grid-cols-2">
        {hardBox(
          playerHard,
          book,
          hardWhy(playerHard, `O jogador mais provável com odd alta${c ? ', no tempo que falta' : ''}. Jogadores não entram no teste às cegas: é a tip de mais risco.`),
          'Nenhum jogador',
        )}
        {scorerTips.length > 0 && <TipList icon="ball" title="Marcador" note={c ? 'Marca no tempo que falta.' : 'Marca a qualquer momento.'} tips={scorerTips} onAdd={(t, single) => add(`Marcador: ${t.label}`, t.q, t.odd, single)} />}
        {yellowTips.length > 0 && <TipList icon="flag" title="Cartão amarelo" note={c ? 'Leva amarelo no tempo que falta.' : 'Leva amarelo no jogo.'} tips={yellowTips} onAdd={(t, single) => add(`Amarelo: ${t.label}`, t.q, undefined, single)} />}
      </div>
    );
  }
  if (view !== 'live') return null;
  if (!lm && !ladder.length)
    return (
      <EmptyState icon="zap" title={live ? 'Sem mercados ao vivo agora' : 'Sem mercados ao vivo'}>
        {live ? 'Fora do tempo regulamentar ou nos minutos finais não há tips ao vivo.' : 'O jogo já não está a decorrer. As tips que apareceram ficam no Histórico.'}
      </EmptyState>
    );
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {!live && (
        <p className="flex items-start gap-2 rounded-xl border border-line bg-white/[0.02] px-3 py-2.5 text-[11px] leading-snug text-dim sm:col-span-2">
          <Icon name="info" className="mt-px h-3.5 w-3.5 shrink-0" />
          Os mercados ao vivo (golos, resultado, cantos, cartões…) aparecem aqui quando o jogo começar, com odds e momentum atualizados a cada minuto.
        </p>
      )}
      {c &&
        hardBox(
          liveHard,
          'Odd ao vivo',
          hardWhy(liveHard, `Odd alta com ${plainPct((liveHard?.q ?? 0) * 100)} de hipótese no tempo que falta, pelo ritmo do jogo agora.`),
          'Nada ao vivo agora',
        )}
      {ladder.length > 0 && (
        <GoalLadder
          f={f}
          steps={ladder}
          minute={c?.minute ?? null}
          why={why}
          minOdd={prefs.minOdd}
          onAdd={(s, who, single) =>
            add(
              `${who ? `Golo ${f.teams[who].name}` : 'Golo'} até ao ${s.to === 90 ? 'fim (90\'+)' : `${s.to}'`}${c ? ' · ao vivo' : ''}`,
              who ? s[who] : s.q,
              undefined,
              single,
            )
          }
        />
      )}
      {lm && (
        <LiveMarkets
          bets={liveBets}
          analysed={lm.analysed}
          minute={c!.minute}
          why={why}
          oddsLoading={lodds.loading}
          hasOdds={Object.keys(lo).length > 0}
          onAdd={(b, single) => add(`${b.label}${b.sub.startsWith('1ª parte') ? ' (1ª parte)' : ''} · ao vivo`, b.q, b.odd ?? undefined, single)}
        />
      )}
      {c && lm && (
        <ForceMarket
          markets={forceMarkets}
          value={force}
          onChange={setForce}
          opts={forced}
          loading={!!force && playersLoading(force)}
          onAdd={(o, single) => add(o.full, o.q, o.odd ?? undefined, single)}
        />
      )}
      {c && lm && live && (
        <AiPanel
          key={id}
          mode="live"
          fixture={id}
          stamp={String(c.minute)}
          minute={c.minute}
          pool={aiPool}
          ask={aiAsk}
          onAnswer={aiLog}
          onAdd={(o, single) => add(o.full, o.q, o.odd ?? undefined, single)}
          focus={force && forcePool.size > 0 ? { market: force, label: forceLabel, pool: forcePool, ask: forceAsk, onAnswer: forceLog } : null}
          className="sm:col-span-2"
        />
      )}
    </div>
  );
}

/**
 * Escada "golo até ao minuto X": probabilidade de sair pelo menos um golo entre agora e cada minuto.
 * Destaca o primeiro minuto em que passa os 65% (o melhor equilíbrio entre odd e acerto) e, por equipa, os 60%.
 */
function GoalLadder({
  f,
  steps,
  minute,
  why,
  minOdd,
  onAdd,
}: {
  f: Fixture;
  steps: LadderStep[];
  minute: number | null;
  why: string[];
  /** Odd mínima da Previsão: abaixo dela o minuto fica esbatido e não pode ser o ponto ideal. */
  minOdd: number;
  onAdd: (s: LadderStep, who?: Side, single?: boolean) => void;
}) {
  const [added, setAdded] = useState<Set<string>>(new Set());
  const [who, setWho] = useState<Side | 'any'>('any');
  const [asSingle, setAsSingle] = useState(false);
  const qOf = (s: LadderStep) => (who === 'any' ? s.q : s[who]);
  const target = who === 'any' ? SWEET_SPOT : SWEET_SIDE;
  const sweet = steps.find((s) => qOf(s) >= target && fairOdd(qOf(s)) >= minOdd);
  const label = (to: number) => (to === 90 ? "90'+" : `${to}'`);
  const live = minute != null;
  return (
    <section className="rounded-xl border border-line bg-white/[0.02] sm:col-span-2">
      <header className="flex flex-wrap items-center gap-x-2 gap-y-1 border-b border-line px-3 py-2.5">
        <Icon name="clock" className={`h-4 w-4 ${live ? 'text-win' : 'text-amber'}`} />
        <h3 className="text-sm font-bold">Golo até ao minuto</h3>
        <SourceTag src="motor" />
        {live && <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-win motion-reduce:animate-none" aria-hidden />}
        <div className="ml-auto flex gap-1" role="group" aria-label="Registar como">
          {([false, true] as const).map((v) => (
            <button
              key={String(v)}
              onClick={() => setAsSingle(v)}
              aria-pressed={asSingle === v}
              className={`min-h-8 rounded-md px-2.5 text-[11px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber ${
                asSingle === v ? 'bg-white/[0.12] text-fg' : 'bg-white/[0.04] text-dim hover:text-fg'
              }`}
            >
              {v ? 'Simples' : 'Múltipla'}
            </button>
          ))}
        </div>
        <div className="flex gap-1" role="group" aria-label="Golo de quem">
          {(['any', 'home', 'away'] as const).map((k) => (
            <button
              key={k}
              onClick={() => setWho(k)}
              aria-pressed={who === k}
              className={`min-h-8 rounded-md px-2.5 text-[11px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber ${
                who === k ? 'bg-amber text-ink' : 'bg-white/[0.05] text-sub hover:text-fg'
              }`}
            >
              {k === 'any' ? 'Qualquer' : f.teams[k].name}
            </button>
          ))}
        </div>
        <span className="w-full text-[11px] text-dim">
          {live
            ? `Pelo menos um golo${who === 'any' ? '' : ` do ${f.teams[who].name}`} entre agora (${minute}') e cada minuto. O domínio atual pesa mais nos minutos logo a seguir e esbate-se${
                why.length ? `; ajustado a: ${why.join(', ')}` : ''
              }.`
            : `Pelo menos um golo${who === 'any' ? '' : ` do ${f.teams[who].name}`} desde o apito até cada minuto, pelo modelo e pela distribuição dos golos no tempo. Ao vivo passa a usar o momentum e os eventos do jogo.`}
        </span>
      </header>
      <ul className="grid grid-cols-3 gap-2 p-3 sm:grid-cols-4 lg:grid-cols-8">
        {steps.map((s) => {
          const q = qOf(s);
          const key = `${who}-${s.to}`;
          const isSweet = sweet?.to === s.to;
          const done = added.has(key);
          const low = fairOdd(q) < minOdd;
          return (
            <li key={s.to}>
              <button
                onClick={() => {
                  onAdd(s, who === 'any' ? undefined : who, asSingle);
                  setAdded((x) => new Set(x).add(key));
                }}
                aria-label={`${asSingle ? 'Registar' : 'Adicionar'} golo${who === 'any' ? '' : ` do ${f.teams[who].name}`} até ao ${label(s.to)} ${asSingle ? 'como aposta simples' : 'à múltipla'} (${plainPct(q * 100)})`}
                title={low ? `Odd abaixo da mínima (@${fmtOdd(minOdd)})` : undefined}
                className={`nums relative w-full rounded-lg border px-2 py-2 text-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber ${
                  isSweet ? 'border-amber bg-amber/10' : done ? 'border-win/40 bg-win-soft' : 'border-line bg-white/[0.03] hover:border-amber/60'
                } ${low && !done ? 'opacity-40' : ''}`}
              >
                {done && <Icon name="check" className="absolute right-1 top-1 h-3 w-3 text-win" />}
                <span className="block text-[11px] text-dim">até {label(s.to)}</span>
                <span className={`block text-sm font-bold ${q >= target ? 'text-win' : ''}`}>{plainPct(q * 100)}</span>
                <span className="block text-[11px] text-sub">@{fmtOdd(fairOdd(q))}</span>
              </button>
            </li>
          );
        })}
      </ul>
      {sweet && (
        <p className="flex items-center gap-1.5 border-t border-line px-3 py-2 text-[11px] text-sub">
          <Icon name="target" className="h-3.5 w-3.5 shrink-0 text-amber" />
          Ponto ideal: golo{who === 'any' ? '' : ` do ${f.teams[who].name}`} até ao <b className="text-fg">{label(sweet.to)}</b> ({plainPct(qOf(sweet) * 100)}, justa @
          {fmtOdd(fairOdd(qOf(sweet)))}). Só tem valor acima desta odd.
        </p>
      )}
    </section>
  );
}

function TipList({
  icon,
  title,
  note,
  tips,
  onAdd,
}: {
  icon: IconName;
  title: string;
  note: string;
  tips: Tip[];
  onAdd: (t: Tip, single?: boolean) => void;
}) {
  return (
    <section className="rounded-xl border border-line bg-white/[0.02]">
      <header className="flex flex-wrap items-center gap-x-2 gap-y-0.5 border-b border-line px-3 py-2.5">
        <Icon name={icon} className="h-4 w-4 text-amber" />
        <h3 className="text-sm font-bold">{title}</h3>
        <SourceTag src="motor" />
        <span className="w-full text-[11px] text-dim">{note}</span>
      </header>
      <ul className="grid divide-line [&>li+li]:border-t">
        {tips.map((t) => (
          <li key={t.key} className="flex items-center gap-2.5 border-line px-3 py-2.5">
            <MarketIcon k={t.key} logo={t.logo} />
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-semibold leading-snug">{t.label}</span>
              {t.sub && <span className="block text-[11px] leading-snug text-dim">{t.sub}</span>}
            </span>
            <span className="nums shrink-0 text-right">
              <span className={`block text-sm font-bold ${t.q >= 0.6 ? 'text-win' : ''}`}>{plainPct(t.q * 100)}</span>
              <span className="block text-[11px] text-dim" title="Odd justa do modelo: acima disto há valor">
                justa @{fmtOdd(fairOdd(t.q))}
              </span>
              {t.odd && (
                <span className="block text-[11px]" title="Odd da casa">
                  casa <b className={t.q * t.odd > 1 ? 'text-win' : 'text-fg'}>@{fmtOdd(t.odd)}</b>
                </span>
              )}
            </span>
            <SingleBtn icon label={t.label} onClick={() => onAdd(t, true)} />
          </li>
        ))}
      </ul>
    </section>
  );
}

const tierColor = (b: { tier?: Tier }) => (b.tier === 'alta' ? 'text-win' : b.tier === 'média' ? 'text-amber' : 'text-sub');

/**
 * Mercados ao vivo que passam o filtro (confiança e valor), com a melhor aposta do momento em destaque.
 * Com odd ao vivo: valor ≥ 3% e confiança ≥ 55. Sem odd: probabilidade ≥ 62% e confiança ≥ 60, com a odd mínima a pedir.
 */
function LiveMarkets({
  bets,
  analysed,
  minute,
  why,
  oddsLoading,
  hasOdds,
  onAdd,
}: {
  bets: LiveBet[];
  analysed: number;
  minute: number;
  why: string[];
  oddsLoading: boolean;
  hasOdds: boolean;
  onAdd: (b: LiveBet, single?: boolean) => void;
}) {
  // Uma "arrisca" nunca é a melhor aposta: sem outras, aparecem só na lista.
  const top = bets[0] && !bets[0].risk ? bets[0] : undefined;
  const rest = top ? bets.slice(1) : bets;
  const addBtn = (b: LiveBet, big = false) => (
    <span className="flex shrink-0 gap-1.5">
    <SingleBtn icon big={big} label={b.label} onClick={() => onAdd(b, true)} />
    </span>
  );
  const price = (b: LiveBet) =>
    b.odd ? (
      <span className="font-semibold text-win">
        @{fmtOdd(b.odd)} · valor +{plainPct(b.edge! * 100)}
      </span>
    ) : (
      <span className="text-sub" title="Sem odd ao vivo para este mercado: só tem valor a partir desta odd">
        odd mín. @{fmtOdd(b.minOdd)}
      </span>
    );

  return (
    <section className="rounded-xl border border-line bg-white/[0.02] sm:col-span-2">
      <header className="flex flex-wrap items-center gap-x-2 gap-y-0.5 border-b border-line px-3 py-2.5">
        <Icon name="zap" className="h-4 w-4 text-win" />
        <h3 className="text-sm font-bold">Mercados ao vivo</h3>
        <SourceTag src="motor" />
        <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-win motion-reduce:animate-none" aria-hidden />
        <span className="nums ml-auto text-[11px] text-dim">
          {bets.length} de {analysed} passam o filtro
        </span>
        <span className="w-full text-[11px] text-dim">
          {`Aos ${minute}': golos, resultado, ambas marcam, cantos e cartões (jogo e 1ª parte), a partir do histórico das equipas ajustado ao jogo${
            why.length ? ` (${why.join(', ')})` : ''
          }. Só aparece o que tem confiança e valor suficientes${oddsLoading ? '; odds ao vivo a carregar…' : hasOdds ? '' : '; sem odds ao vivo: indicamos a odd mínima'}.`}
        </span>
      </header>

      {!bets.length ? (
        <p className="flex items-center gap-2 px-3 py-4 text-xs text-sub">
          <Icon name="shield" className="h-4 w-4 shrink-0 text-dim" />
          Neste momento nenhum mercado tem confiança e valor suficientes. Atualiza sozinho a cada minuto.
        </p>
      ) : (
        <>
          {top && (
            <div className="m-3 rounded-xl border border-amber/60 bg-amber/10 p-3" aria-live="polite">
              <p className="mb-2 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-amber">
                <Icon name="star" className="h-3.5 w-3.5" />
                Melhor aposta agora
              </p>
              <div className="flex items-center gap-3">
                <MarketIcon k={top.key} logo={top.logo} size="md" />
                <div className="min-w-0 flex-1">
                  <p className="text-base font-bold leading-snug">{top.label}</p>
                  <BetSub text={top.sub} className="mt-0.5" />
                  <p className="nums mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-sub">
                    {price(top)}
                    <span>
                      Confiança <b className={tierColor(top)}>{top.conf}</b>
                    </span>
                    {top.market != null && (
                      <span title="Modelo ao vivo · mercado ao vivo sem margem">
                        Modelo {plainPct(top.model * 100)} · Mercado {plainPct(top.market * 100)}
                      </span>
                    )}
                    {top.kelly > 0 && <span title="¼ de Kelly, em % da banca (máx. 5% por aposta e 8% por jogo)">Stake {(top.kelly * 100).toFixed(1)}%</span>}
                  </p>
                </div>
                <span className="nums shrink-0 text-right">
                  <span className="block text-xl font-bold text-win">{plainPct(top.q * 100)}</span>
                  <span className="block text-[11px] text-dim">justa @{fmtOdd(fairOdd(top.q))}</span>
                </span>
                {addBtn(top, true)}
              </div>
            </div>
          )}

          {rest.length > 0 && (
            <ul className="grid border-t border-line sm:grid-cols-2 [&>li]:border-line max-sm:[&>li+li]:border-t sm:[&>li:nth-child(n+3)]:border-t sm:[&>li:nth-child(odd)]:border-r sm:[&>li:nth-child(odd):last-child]:col-span-2 sm:[&>li:nth-child(odd):last-child]:border-r-0">
              {rest.map((b) => (
                <li key={b.key} className="flex items-center gap-2.5 px-3 py-2.5">
                  <MarketIcon k={b.key} logo={b.logo} />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold leading-snug">
                      {b.risk && (
                        <span title={`${b.risk}. Probabilidade baixa mas preço longo: stake pequena (½ do Kelly).`} className="mr-1.5 inline-flex items-center gap-1 rounded bg-loss/15 px-1.5 py-px align-[1px] text-[10px] font-bold uppercase tracking-wider text-loss">
                          <Icon name="flame" className="h-3 w-3" />
                          Arrisca
                        </span>
                      )}
                      {b.label}
                    </span>
                    <BetSub text={b.risk ? `${b.risk} · ${b.sub}` : b.sub} className="mt-0.5" />
                  </span>
                  <span className="nums shrink-0 text-right text-[11px]">
                    <span className="block text-sm font-bold">{plainPct(b.q * 100)}</span>
                    <span className="block">{price(b)}</span>
                    <span className="block text-dim">
                      Conf. <b className={tierColor(b)}>{b.conf}</b>
                    </span>
                  </span>
                  {addBtn(b)}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}

/**
 * Subtítulo de uma aposta ao vivo: o período (Jogo, 1ª/2ª parte) e o "agora X" em etiquetas, para não se confundir
 * "Mais de 1.5 golos" do jogo com o da 1ª parte; o resto (esperados, leitura sem odd…) fica em texto discreto.
 */
function BetSub({ text, className = '' }: { text: string; className?: string }) {
  const parts = text.split(' · ');
  const chips: ReactNode[] = [];
  const rest: string[] = [];
  for (const [i, x] of parts.entries()) {
    const half = /^([12])ª parte$/.exec(x);
    if (half)
      chips.push(
        <span key={i} className="inline-flex items-center gap-1 rounded bg-sky-500/15 px-1.5 py-px text-[10px] font-bold uppercase tracking-wider text-sky-300">
          <Icon name="clock" className="h-3 w-3" />
          {half[1]}ª parte
        </span>,
      );
    else if (x === 'Jogo')
      chips.push(
        <span key={i} className="rounded bg-white/[0.08] px-1.5 py-px text-[10px] font-bold uppercase tracking-wider text-sub">
          Jogo todo
        </span>,
      );
    else if (/^agora /.test(x))
      chips.push(
        <span key={i} className="nums rounded bg-amber/15 px-1.5 py-px text-[11px] font-bold text-amber">
          Agora <span className="text-fg">{x.slice(6)}</span>
        </span>,
      );
    else rest.push(x);
  }
  return (
    <span className={`flex flex-wrap items-center gap-1.5 text-[11px] leading-snug text-dim ${className}`}>
      {chips}
      {rest.length > 0 && <span>{rest.join(' · ')}</span>}
    </span>
  );
}

const FORCE_NOTE: Record<string, string> = {
  nextscorer: 'Há mais golos × o próximo é da equipa dele (ritmo ao vivo) × a parte dele nos golos da equipa. Só os melhores marcadores da liga que estão em campo.',
  scorer: 'Marca no tempo que falta. Só os melhores marcadores da liga que estão em campo.',
  yellow: 'Leva amarelo no tempo que falta, pelo ritmo dele e pelo que este jogo pede.',
};

/**
 * "Forçar mercado": escolhe-se um mercado e mostra a melhor aposta nele agora, com probabilidade, odd justa e odd ao vivo
 * (quando há), mesmo que não passe o filtro das tips (diz porquê), e as outras opções do mesmo mercado por baixo.
 */
function ForceMarket({
  markets,
  value,
  onChange,
  opts,
  loading,
  onAdd,
}: {
  markets: { key: string; label: string }[];
  value: string | null;
  onChange: (k: string | null) => void;
  opts: ForceOpt[];
  loading: boolean;
  onAdd: (o: ForceOpt, single?: boolean) => void;
}) {
  const [top, ...others] = opts;
  const rest = others.slice(0, 6);
  const name = markets.find((m) => m.key === value)?.label ?? '';
  const addBtn = (o: ForceOpt, big = false) => (
    <span className="flex shrink-0 gap-1.5">
    <SingleBtn icon big={big} label={o.label} onClick={() => onAdd(o, true)} />
    </span>
  );
  const price = (o: ForceOpt) =>
    o.odd ? (
      <span className={`font-semibold ${o.edge! >= 0 ? 'text-win' : 'text-loss'}`} title={o.edge! >= 0 ? 'Odd ao vivo acima da justa' : 'Odd ao vivo abaixo da justa: sem valor'}>
        @{fmtOdd(o.odd)} · valor {o.edge! >= 0 ? '+' : '−'}
        {plainPct(Math.abs(Math.round(o.edge! * 100)))}
      </span>
    ) : (
      <span className="text-sub" title="Sem odd ao vivo para esta aposta: só tem valor a partir desta odd">
        odd mín. @{fmtOdd(1.03 / o.q)}
      </span>
    );

  return (
    <section className="rounded-xl border border-line bg-white/[0.02] sm:col-span-2">
      <header className="flex flex-wrap items-center gap-x-2 gap-y-0.5 border-b border-line px-3 py-2.5">
        <Icon name="target" className="h-4 w-4 text-amber" />
        <h3 className="text-sm font-bold">Forçar mercado</h3>
        <SourceTag src="motor" />
        <span className="w-full text-[11px] text-dim">
          {value && FORCE_NOTE[value]
            ? FORCE_NOTE[value]
            : 'Escolhe um mercado: mostramos a melhor aposta nele agora, com probabilidade e odd, mesmo que não passe o filtro das tips.'}
        </span>
      </header>
      <div className="flex flex-wrap gap-1.5 px-3 py-3" role="group" aria-label="Mercado a forçar">
        {markets.map((m) => (
          <button key={m.key} className={`chip ${value === m.key ? 'chip-on' : ''}`} aria-pressed={value === m.key} onClick={() => onChange(value === m.key ? null : m.key)}>
            {m.label}
          </button>
        ))}
      </div>

      {value &&
        (loading ? (
          <div className="px-3 pb-3" role="status" aria-label="A carregar jogadores">
            <Skeleton className="h-20 rounded-xl" />
          </div>
        ) : !top ? (
          <p className="flex items-center gap-2 border-t border-line px-3 py-4 text-xs text-sub">
            <Icon name="info" className="h-4 w-4 shrink-0 text-dim" />
            {PLAYER_FORCE.includes(value)
              ? 'Sem jogadores com dados suficientes em campo para este mercado.'
              : 'Este mercado não tem nenhuma opção com hipótese real agora (ou já fechou, como a 1ª parte depois do intervalo).'}
          </p>
        ) : (
          <>
            <div className="mx-3 mb-3 rounded-xl border border-amber/60 bg-amber/10 p-3" aria-live="polite">
              <p className="mb-2 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-amber">
                <Icon name="target" className="h-3.5 w-3.5" />
                {top.edge != null && top.edge < 0 ? `Mais forte · ${name} · sem valor agora` : `Melhor aposta · ${name}`}
              </p>
              <div className="flex items-center gap-3">
                <MarketIcon k={top.key} logo={top.logo} size="md" />
                <div className="min-w-0 flex-1">
                  <p className="text-base font-bold leading-snug">{top.label}</p>
                  {top.sub && <p className="text-[11px] leading-snug text-dim">{top.sub}</p>}
                  <p className="nums mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-sub">
                    {price(top)}
                    {top.conf != null && (
                      <span title="Fiabilidade da estimativa (amostra, acordo com o mercado e calibração), não a probabilidade de acertar.">
                        Fiabilidade <b className={tierColor(top)}>{top.conf}</b>
                      </span>
                    )}
                  </p>
                </div>
                <span className="nums shrink-0 text-right">
                  <span className={`block text-xl font-bold ${top.q >= 0.6 ? 'text-win' : ''}`}>{plainPct(top.q * 100)}</span>
                  <span className="block text-[11px] text-dim">justa @{fmtOdd(fairOdd(top.q))}</span>
                </span>
                {addBtn(top, true)}
              </div>
              <p className="mt-2 flex items-start gap-1.5 text-[11px] leading-snug text-sub">
                <Icon name={top.inTips ? 'check' : 'info'} className={`mt-px h-3.5 w-3.5 shrink-0 ${top.inTips ? 'text-win' : 'text-dim'}`} />
                {top.inTips
                  ? 'Também aparece nas tips: passa o filtro normal.'
                  : `Forçada${top.why ? `: fica fora das tips (${top.why})` : ''}. Stake mais pequena do que numa tip normal.`}
              </p>
              {top.belowMin != null && (
                <p className="mt-1 flex items-start gap-1.5 text-[11px] leading-snug text-amber">
                  <Icon name="info" className="mt-px h-3.5 w-3.5 shrink-0" />
                  Odd abaixo da tua mínima (@{fmtOdd(top.belowMin)}, nas Definições).
                </p>
              )}
              {top.edge != null && top.edge < 0 && (
                <p className="mt-1 flex items-start gap-1.5 text-[11px] leading-snug text-sub">
                  <Icon name="info" className="mt-px h-3.5 w-3.5 shrink-0 text-dim" />
                  A odd ao vivo (@{fmtOdd(top.odd!)}) está abaixo da justa: só tem valor a partir de @{fmtOdd(fairOdd(top.q))}.
                </p>
              )}
            </div>
            {rest.length > 0 && (
              <ul className="grid border-t border-line sm:grid-cols-2 [&>li]:border-line max-sm:[&>li+li]:border-t sm:[&>li:nth-child(n+3)]:border-t sm:[&>li:nth-child(odd)]:border-r sm:[&>li:nth-child(odd):last-child]:col-span-2 sm:[&>li:nth-child(odd):last-child]:border-r-0">
                {rest.map((o) => (
                  <li key={o.key} className="flex items-center gap-2.5 px-3 py-2.5">
                    <MarketIcon k={o.key} logo={o.logo} />
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-semibold leading-snug">{o.label}</span>
                      {o.sub && <span className="block text-[11px] leading-snug text-dim">{o.sub}</span>}
                    </span>
                    <span className="nums shrink-0 text-right text-[11px]">
                      <span className="block text-sm font-bold">{plainPct(o.q * 100)}</span>
                      <span className="block text-dim">justa @{fmtOdd(fairOdd(o.q))}</span>
                      {o.odd != null && <span className="block">{price(o)}</span>}
                    </span>
                    {addBtn(o)}
                  </li>
                ))}
              </ul>
            )}
          </>
        ))}
    </section>
  );
}
