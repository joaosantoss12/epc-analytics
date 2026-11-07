// Craques — o modo Temporada: um campeonato a duas voltas, a taça do país e, nas ligas europeias, a Liga dos
// Campeões, a Liga Europa e a Liga Conferência (no formato de fase de liga), tudo sorteado na hora com os clubes reais da IA. Só lógica pura (sem base de dados nem
// rede), para o servidor e a app usarem igual e para se poder testar com dados falsos. O clube do jogador tem o id 0
// e entra na liga no lugar do clube mais fraco.
import { LEAGUES, type Formation, type Pos, type Style } from './gamecore.ts';

export const ME = 0;
/** "Clube" que não existe: o lugar vazio de uma volta com número ímpar de equipas. */
const BYE = -1;

export interface SClub {
  id: number;
  name: string;
  logo: string | null;
  league: number;
  ovr: number;
  f: Formation;
  s: Style;
  /** Ids dos 11 jogadores, como estavam quando a temporada começou. */
  xi: number[];
}

/** Um jogo: casa, fora e, depois de jogado, o resultado (com o lado que ganhou nos penáltis, se foi preciso). */
export interface Tie {
  h: number;
  a: number;
  r?: [number, number] | [number, number, 0 | 1];
  /** Id do jogo gravado (só os do jogador, para se poderem rever). */
  m?: number;
}
export interface Group {
  teams: number[];
  /** Seis jornadas de dois jogos. */
  fx: Tie[][];
}
export interface Euro {
  /** Formato antigo, grupos de 4 (só nas temporadas começadas antes da fase de liga; nas novas fica vazio). */
  groups: Group[];
  /** Fase de liga: uma tabela só, cada clube com 8 adversários diferentes (6 na Liga Conferência). */
  lp?: { teams: number[]; fx: Tie[][] };
  /** Quantos passam direto aos oitavos; os 2q seguintes vão ao play-off, o resto sai. */
  q?: number;
  /** Eliminatórias a uma mão; cada ronda só é sorteada quando a anterior acaba. */
  ko: Tie[][];
}
export type EuroComp = 'ucl' | 'uel' | 'uecl';
export const EUROS = ['ucl', 'uel', 'uecl'] as const;
export type Comp = 'lg' | 'cup' | EuroComp;
export interface Event {
  c: 'lg' | 'cup' | 'eu';
  r: number;
}
export interface SeasonData {
  num: number;
  league: number;
  /** Os clubes da IA que entram em alguma prova, pelo id. */
  clubs: Record<string, SClub>;
  lg: { teams: number[]; fx: Tie[][] };
  cup: { teams: number[]; byes: number[]; ko: Tie[][] };
  ucl: Euro | null;
  uel: Euro | null;
  /** Não existe nas temporadas antigas. */
  uecl?: Euro | null;
  /** Em que prova europeia joga o clube do jogador (só a partir da 2.ª temporada, conforme a anterior). */
  myEuro: EuroComp | null;
  /** Datas europeias antes das eliminatórias: 8 na fase de liga; sem o campo, 6 (grupos). */
  euD?: number;
  cal: Event[];
  /** Próximo acontecimento do calendário. */
  day: number;
  /** Marcadores do campeonato: id do jogador → [golos, clube, nome]. */
  goals: Record<string, [number, number, string]>;
  /** Jogadores dos clubes da liga (id → [nome, posição]), para dar os golos dos jogos entre clubes da IA. */
  pl?: Record<string, [string, Pos]>;
  /** Preenchido quando acaba. */
  end?: SeasonEnd;
}
export interface SeasonEnd {
  pos: number;
  champion: number;
  cup: number | null;
  ucl: number | null;
  uel: number | null;
  uecl?: number | null;
  coins: number;
  packs: string[];
  /** Prova europeia da temporada seguinte. */
  next: EuroComp | null;
}

// ───────────── Nomes ─────────────

const CUP_NAMES: Record<number, string> = {
  94: 'Taça de Portugal',
  39: 'Taça de Inglaterra',
  140: 'Taça de Espanha',
  135: 'Taça de Itália',
  78: 'Taça da Alemanha',
  61: 'Taça de França',
  88: 'Taça dos Países Baixos',
  71: 'Taça do Brasil',
  40: 'Taça do Championship',
  144: 'Taça da Bélgica',
  203: 'Taça da Turquia',
  179: 'Taça da Escócia',
  197: 'Taça da Grécia',
  218: 'Taça da Áustria',
  128: 'Taça da Argentina',
  307: 'Taça da Arábia Saudita',
};
export const cupName = (league: number) => CUP_NAMES[league] ?? 'Taça';
export const COMP_NAME: Record<EuroComp, string> = { ucl: 'Liga dos Campeões', uel: 'Liga Europa', uecl: 'Liga Conferência' };
export const isEuropean = (league: number) => LEAGUES.some((l) => l.id === league && l.europe);

/** Nome de uma eliminatória pelo número de equipas que ainda lá estão. */
export function koName(teams: number) {
  if (teams <= 2) return 'Final';
  if (teams <= 4) return 'Meias-finais';
  if (teams <= 8) return 'Quartos de final';
  if (teams <= 16) return 'Oitavos de final';
  return `${Math.round(teams / 2)}-avos de final`;
}

// ───────────── Sorteios ─────────────

type Rng = () => number;
function shuffle<T>(xs: T[], rng: Rng): T[] {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Todos contra todos a duas voltas (método do círculo), com casa e fora alternados. */
export function doubleRoundRobin(teams: number[], rng: Rng): Tie[][] {
  const t = shuffle(teams, rng);
  if (t.length % 2) t.push(BYE);
  const n = t.length;
  const first: Tie[][] = [];
  const rot = [...t];
  for (let r = 0; r < n - 1; r++) {
    const round: Tie[] = [];
    for (let i = 0; i < n / 2; i++) {
      const x = rot[i];
      const y = rot[n - 1 - i];
      // O fixo (rot[0]) troca de casa todas as jornadas; os outros pelo lugar no círculo (cada um anda um lugar por
      // jornada, por isso alterna). Pela jornada (r + i) a paridade não mudava e havia séries de 17 jogos em casa.
      const home = i === 0 ? r % 2 === 0 : i % 2 === 0;
      if (x !== BYE && y !== BYE) round.push(home ? { h: x, a: y } : { h: y, a: x });
    }
    first.push(round);
    rot.splice(1, 0, rot.pop()!);
  }
  return [...first, ...first.map((round) => round.map((g) => ({ h: g.a, a: g.h })))];
}

/** Pares ao acaso; um número ímpar de equipas não acontece aqui (as chaves são sempre potências de 2). */
function pairs(teams: number[], rng: Rng): Tie[] {
  const t = shuffle(teams, rng);
  const out: Tie[] = [];
  for (let i = 0; i + 1 < t.length; i += 2) out.push({ h: t[i], a: t[i + 1] });
  return out;
}

const pow2Below = (n: number) => 2 ** Math.floor(Math.log2(Math.max(1, n)));
const pow2Above = (n: number) => 2 ** Math.ceil(Math.log2(Math.max(1, n)));

/** Primeira ronda da taça: os mais fortes passam sem jogar, até a chave ficar numa potência de 2. */
function cupStart(teams: number[], ovr: (id: number) => number, rng: Rng) {
  const size = pow2Above(teams.length);
  const byesN = size - teams.length;
  const sorted = [...teams].sort((a, b) => ovr(b) - ovr(a));
  const byes = sorted.slice(0, byesN);
  const rest = sorted.slice(byesN);
  return { teams, byes, ko: rest.length >= 2 ? [pairs(rest, rng)] : [] };
}

// ───────────── Europa ─────────────

/** Lugares na Liga dos Campeões, na Liga Europa e na Liga Conferência por liga (as melhores ligas levam mais). */
const UCL_SLOTS: Record<number, number> = { 39: 4, 140: 4, 135: 4, 78: 4, 61: 3, 94: 3, 88: 2, 144: 2, 203: 2, 179: 1, 197: 1, 218: 1 };
const UEL_SLOTS: Record<number, number> = { 39: 2, 140: 2, 135: 2, 78: 2, 61: 2, 94: 2, 88: 2, 144: 1, 203: 1, 179: 1, 197: 1, 218: 1 };
const UECL_SLOTS: Record<number, number> = { 39: 1, 140: 1, 135: 1, 78: 1, 61: 1, 94: 1, 88: 1, 144: 1, 203: 1, 179: 1, 197: 1, 218: 1 };

/** A prova europeia a que dá acesso um lugar no campeonato (null fora dos lugares europeus ou numa liga de fora). */
export function euroZone(league: number, pos: number): EuroComp | null {
  if (!isEuropean(league)) return null;
  const u = UCL_SLOTS[league] ?? 1;
  const v = u + (UEL_SLOTS[league] ?? 1);
  if (pos <= u) return 'ucl';
  if (pos <= v) return 'uel';
  if (pos <= v + (UECL_SLOTS[league] ?? 1)) return 'uecl';
  return null;
}

/** Jornadas europeias antes das eliminatórias: 8 na fase de liga, 6 nas temporadas antigas com grupos. */
export const euDays = (s: SeasonData) => s.euD ?? 6;

/**
 * Quem vai a uma prova europeia: por liga, os melhores pela força (não há classificação real de uma temporada que
 * ainda não se jogou), e o resto das vagas para os melhores que sobrarem. Fase de liga com 36 clubes (ou o maior
 * número par que houver, a partir de 12), cada um com `days` adversários diferentes.
 */
function europe(
  pool: SClub[],
  taken: Set<number>,
  base: Record<number, number>,
  rng: Rng,
  force: number | null,
  league: number,
  days: number,
  meta: (id: number) => { ovr: number; league: number },
): Euro | null {
  // O lugar que o jogador ganhou sai da quota da liga dele.
  const slots = force != null ? { ...base, [league]: Math.max(0, (base[league] ?? 0) - 1) } : base;
  const free = pool.filter((c) => !taken.has(c.id)).sort((a, b) => b.ovr - a.ovr);
  const avail = free.length + (force != null ? 1 : 0);
  const n = Math.min(36, avail - (avail % 2));
  if (n < 12) return null;
  // 36 clubes: 8 direto aos oitavos, do 9.º ao 24.º ao play-off. Com menos, a mesma proporção numa chave que feche.
  const q = Math.min(8, pow2Below(Math.floor(n / 3)));
  const size = n - (force != null ? 1 : 0);
  const picked: SClub[] = [];
  const used = new Map<number, number>();
  for (const c of free) {
    if (picked.length >= size) break;
    const k = used.get(c.league) ?? 0;
    if (k < (slots[c.league] ?? 0)) {
      picked.push(c);
      used.set(c.league, k + 1);
    }
  }
  for (const c of free) {
    if (picked.length >= size) break;
    if (!picked.includes(c)) picked.push(c);
  }
  for (const c of picked) taken.add(c.id);
  const ids = picked.map((c) => c.id);
  if (force != null) ids.push(force);
  // Sorteio: as primeiras jornadas de um todos-contra-todos dão sempre adversários diferentes e um jogo por jornada.
  // Das várias tiragens fica a mais justa: clubes do mesmo país a defrontarem-se pesam muito, e a força média dos
  // adversários de cada um deve ser parecida (o papel dos potes na prova a sério).
  let best: Tie[][] = [];
  let bestScore = Infinity;
  const key = (x: number, y: number) => (x < y ? `${x}:${y}` : `${y}:${x}`);
  for (let t = 0; t < 40; t++) {
    const fx = doubleRoundRobin(ids, rng).slice(0, days);
    // Arranjo: um jogo entre clubes do mesmo país troca de adversário com outro jogo da mesma jornada, se a troca não
    // juntar outra vez dois do mesmo país nem repetir um duelo.
    const met = new Set(fx.flatMap((r) => r.map((g) => key(g.h, g.a))));
    const ok = (x: number, y: number) => meta(x).league !== meta(y).league && !met.has(key(x, y));
    for (const round of fx)
      for (const g of round) {
        if (meta(g.h).league !== meta(g.a).league) continue;
        const o = round.find((o) => o !== g && ok(g.h, o.a) && ok(o.h, g.a));
        if (!o) continue;
        met.delete(key(g.h, g.a));
        met.delete(key(o.h, o.a));
        [g.a, o.a] = [o.a, g.a];
        met.add(key(g.h, g.a));
        met.add(key(o.h, o.a));
      }
    const opp = new Map<number, number>();
    let same = 0;
    for (const round of fx)
      for (const g of round) {
        const h = meta(g.h);
        const a = meta(g.a);
        if (h.league === a.league) same++;
        opp.set(g.h, (opp.get(g.h) ?? 0) + a.ovr);
        opp.set(g.a, (opp.get(g.a) ?? 0) + h.ovr);
      }
    const avg = [...opp.values()].map((x) => x / days);
    const mean = avg.reduce((x, y) => x + y, 0) / avg.length;
    const score = same * 50 + avg.reduce((x, y) => x + (y - mean) ** 2, 0) / avg.length;
    if (score < bestScore) {
      bestScore = score;
      best = fx;
    }
  }
  // Casa e fora: em cada jogo recebe quem jogou menos vezes em casa até ali (metade e metade, no fim).
  const home = new Map<number, number>();
  for (const round of best)
    for (const g of round) {
      const hh = home.get(g.h) ?? 0;
      const ah = home.get(g.a) ?? 0;
      if (ah < hh || (ah === hh && rng() < 0.5)) [g.h, g.a] = [g.a, g.h];
      home.set(g.h, (home.get(g.h) ?? 0) + 1);
    }
  return { groups: [], lp: { teams: ids, fx: best }, q, ko: [] };
}

// ───────────── Nova temporada ─────────────

export interface NewSeasonInput {
  num: number;
  league: number;
  /** Todos os clubes da IA (de todas as ligas). */
  clubs: SClub[];
  myOvr: number;
  myEuro: EuroComp | null;
  rng: Rng;
  /** Carreira: o clube do jogador é um clube real que já saiu da lista, e não tira o lugar a mais ninguém. */
  own?: boolean;
}

/** Monta uma temporada inteira: provas, sorteios e calendário. Null se a liga não tem clubes que cheguem. */
export function newSeason({ num, league, clubs, myOvr, myEuro, rng, own }: NewSeasonInput): SeasonData | null {
  const local = clubs.filter((c) => c.league === league).sort((a, b) => b.ovr - a.ovr);
  if (local.length < (own ? 4 : 5)) return null;
  // O clube do jogador entra no lugar do mais fraco; uma liga com mais de 20 fica nas 19 melhores mais ele.
  const lgAi = local.slice(0, Math.min(19, local.length - (own ? 0 : 1)));
  const lgTeams = [...lgAi.map((c) => c.id), ME];
  const by = new Map(clubs.map((c) => [c.id, c]));
  const ovr = (id: number) => (id === ME ? myOvr : (by.get(id)?.ovr ?? 60));

  const used = new Map<number, SClub>(lgAi.map((c) => [c.id, c]));
  let ucl: Euro | null = null;
  let uel: Euro | null = null;
  let uecl: Euro | null = null;
  let euroMine: EuroComp | null = null;
  if (isEuropean(league)) {
    const pool = clubs.filter((c) => isEuropean(c.league));
    // Quem joga na Europa da liga do jogador: os melhores da liga dele, menos os lugares que ele próprio ganhou.
    const taken = new Set<number>();
    const meta = (id: number) => (id === ME ? { ovr: myOvr, league } : { ovr: by.get(id)?.ovr ?? 60, league: by.get(id)?.league ?? 0 });
    ucl = europe(pool, taken, UCL_SLOTS, rng, myEuro === 'ucl' ? ME : null, league, 8, meta);
    uel = ucl && europe(pool, taken, UEL_SLOTS, rng, myEuro === 'uel' ? ME : null, league, 8, meta);
    uecl = uel && europe(pool, taken, UECL_SLOTS, rng, myEuro === 'uecl' ? ME : null, league, 6, meta);
    euroMine = myEuro && { ucl, uel, uecl }[myEuro] ? myEuro : null;
    for (const e of [ucl, uel, uecl]) for (const id of e?.lp?.teams ?? []) if (id !== ME) used.set(id, by.get(id)!);
  }

  const lgFx = doubleRoundRobin(lgTeams, rng);
  const cup = cupStart(lgTeams, ovr, rng);
  const cupRounds = Math.log2(pow2Above(lgTeams.length));
  // Play-off e depois a chave a partir dos oitavos; conta a prova com mais rondas (as outras acabam mais cedo).
  const euroKo = Math.max(0, ...[ucl, uel, uecl].map((e) => (e ? 1 + Math.log2(2 * (e.q ?? 8)) : 0)));

  // Calendário: as provas espalhadas ao longo da temporada, como na vida real (a Europa nas quartas, por assim dizer).
  const slots: { at: number; e: Event }[] = [];
  lgFx.forEach((_, r) => slots.push({ at: (r + 0.5) / lgFx.length, e: { c: 'lg', r } }));
  for (let k = 0; k < cupRounds; k++) slots.push({ at: ((k + 1) / (cupRounds + 1)) * 0.94 + 0.01, e: { c: 'cup', r: k } });
  if (ucl) {
    // Fase de liga em 8 datas (a Liga Conferência só joga nas 6 primeiras), eliminatórias na segunda metade.
    for (let j = 0; j < 8; j++) slots.push({ at: 0.06 + j * 0.055 + 0.001, e: { c: 'eu', r: j } });
    for (let k = 0; k < euroKo; k++) slots.push({ at: 0.52 + (k * 0.4) / Math.max(1, euroKo - 1) + 0.002, e: { c: 'eu', r: 8 + k } });
  }
  slots.sort((a, b) => a.at - b.at);

  return {
    num,
    league,
    clubs: Object.fromEntries([...used.values()].map((c) => [String(c.id), c])),
    lg: { teams: lgTeams, fx: lgFx },
    cup,
    ucl,
    uel,
    uecl,
    myEuro: euroMine,
    euD: 8,
    cal: slots.map((s) => s.e),
    day: 0,
    goals: {},
  };
}

// ───────────── Andamento ─────────────

/** Quem passou numa eliminatória (null se ainda não se jogou). */
export function winner(t: Tie): number | null {
  if (!t.r) return null;
  const [h, a, p] = t.r;
  if (h !== a) return h > a ? t.h : t.a;
  return p === 1 ? t.a : t.h;
}

export interface Row {
  id: number;
  p: number;
  w: number;
  d: number;
  l: number;
  gf: number;
  ga: number;
  pts: number;
}
/** Tabela a partir dos jogos já feitos: pontos, diferença de golos, golos marcados. */
export function table(teams: number[], fx: Tie[][]): Row[] {
  const rows = new Map(teams.map((id) => [id, { id, p: 0, w: 0, d: 0, l: 0, gf: 0, ga: 0, pts: 0 }]));
  for (const round of fx)
    for (const g of round) {
      if (!g.r) continue;
      const [x, y] = g.r;
      const h = rows.get(g.h);
      const a = rows.get(g.a);
      if (!h || !a) continue;
      h.p++;
      a.p++;
      h.gf += x;
      h.ga += y;
      a.gf += y;
      a.ga += x;
      if (x > y) {
        h.w++;
        h.pts += 3;
        a.l++;
      } else if (x < y) {
        a.w++;
        a.pts += 3;
        h.l++;
      } else {
        h.d++;
        a.d++;
        h.pts++;
        a.pts++;
      }
    }
  return [...rows.values()].sort((a, b) => b.pts - a.pts || b.gf - b.ga - (a.gf - a.ga) || b.gf - a.gf || a.id - b.id);
}

/** Os jogos de um acontecimento do calendário, já sorteados se for uma eliminatória nova. */
export function fixturesOf(s: SeasonData, e: Event, rng: Rng): { comp: Comp; ties: Tie[] }[] {
  if (e.c === 'lg') return [{ comp: 'lg', ties: s.lg.fx[e.r] ?? [] }];
  if (e.c === 'cup') {
    if (!s.cup.ko[e.r]) {
      // Ronda nova: sorteio entre quem passou na anterior (e, na segunda, quem passou sem jogar).
      const prev = e.r > 0 ? (s.cup.ko[e.r - 1] ?? []).map(winner).filter((x): x is number => x != null) : [];
      const pool = e.r === 1 ? [...prev, ...s.cup.byes] : prev;
      s.cup.ko[e.r] = pool.length >= 2 ? pairs(pool, rng) : [];
    }
    return [{ comp: 'cup', ties: s.cup.ko[e.r] }];
  }
  const out: { comp: Comp; ties: Tie[] }[] = [];
  const D = euDays(s);
  for (const comp of EUROS) {
    const eu = s[comp];
    if (!eu) continue;
    if (e.r < D) {
      out.push({ comp, ties: lpRound(eu, e.r) });
      continue;
    }
    const k = e.r - D;
    if (!eu.ko[k])
      eu.ko[k] = eu.lp ? koRound(eu, k) : k === 0 ? firstKo(eu, rng) : pairs((eu.ko[k - 1] ?? []).map(winner).filter((x): x is number => x != null), rng);
    out.push({ comp, ties: eu.ko[k] });
  }
  return out;
}

/** Os jogos de uma jornada da fase de liga (ou dos grupos, numa temporada antiga). */
const lpRound = (eu: Euro, r: number): Tie[] => (eu.lp ? (eu.lp.fx[r] ?? []) : eu.groups.flatMap((g) => g.fx[r] ?? []));

/** Ordem de uma chave de n cabeças de série: o 1.º e o 2.º só se podem encontrar na final (1, 8, 4, 5, 2, 7, 3, 6). */
function bracket(n: number): number[] {
  let o = [0];
  while (o.length < n) {
    const m = o.length * 2;
    o = o.flatMap((x) => [x, m - 1 - x]);
  }
  return o;
}

/**
 * Eliminatórias depois da fase de liga, com a chave fixa como na prova a sério: no play-off o 9.º recebe o 24.º, o
 * 10.º o 23.º e por aí fora; nos oitavos cada um dos 8 primeiros recebe o vencedor do play-off que lhe calha (o 1.º o
 * do 16.º–17.º, o 8.º o do 9.º–24.º); daí para a frente segue-se a chave.
 */
function koRound(eu: Euro, k: number): Tie[] {
  const q = eu.q ?? 8;
  const ids = table(eu.lp!.teams, eu.lp!.fx).map((r) => r.id);
  if (k === 0) return Array.from({ length: q }, (_, j) => ({ h: ids[q + j], a: ids[3 * q - 1 - j] }));
  const prev = eu.ko[k - 1] ?? [];
  if (k === 1)
    return bracket(q).flatMap((i) => {
      const w = prev[q - 1 - i] ? winner(prev[q - 1 - i]) : null;
      return w == null ? [] : [{ h: ids[i], a: w }];
    });
  const ws = prev.map(winner).filter((x): x is number => x != null);
  const out: Tie[] = [];
  for (let i = 0; i + 1 < ws.length; i += 2) out.push({ h: ws[i], a: ws[i + 1] });
  return out;
}

/** Primeira eliminatória europeia: cada vencedor de grupo contra um segundo de outro grupo, joga fora o segundo. */
function firstKo(eu: Euro, rng: Rng): Tie[] {
  const tops = eu.groups.map((g) => table(g.teams, g.fx).slice(0, 2).map((r) => r.id));
  const firsts = tops.map((t, i) => ({ id: t[0], g: i }));
  let seconds = shuffle(
    tops.map((t, i) => ({ id: t[1], g: i })),
    rng,
  );
  // Até 20 tentativas para ninguém repetir o adversário do grupo; se não der, fica como saiu.
  for (let tries = 0; tries < 20 && firsts.some((f, i) => seconds[i].g === f.g); tries++) seconds = shuffle(seconds, rng);
  return firsts.map((f, i) => ({ h: seconds[i].id, a: f.id }));
}

/** O jogo do clube do jogador num acontecimento (se joga). */
export function myTie(list: { comp: Comp; ties: Tie[] }[]): { comp: Comp; tie: Tie } | null {
  for (const x of list) for (const t of x.ties) if (t.h === ME || t.a === ME) return { comp: x.comp, tie: t };
  return null;
}

/** O jogador ainda tem jogo neste acontecimento? Uma taça de onde já saiu, ou uma Europa onde não está, não. */
export function involved(s: SeasonData, e: Event): boolean {
  // Com um número ímpar de equipas há jornadas de folga.
  if (e.c === 'lg') return !!s.lg.fx[e.r]?.some((t) => t.h === ME || t.a === ME);
  if (e.c === 'cup') {
    if (e.r === 0) return !s.cup.byes.includes(ME) && (s.cup.ko[0] ?? []).some((t) => t.h === ME || t.a === ME);
    if (e.r === 1 && s.cup.byes.includes(ME)) return true;
    const prev = s.cup.ko[e.r - 1];
    return !!prev?.some((t) => winner(t) === ME);
  }
  const eu = s.myEuro ? s[s.myEuro] : null;
  if (!eu) return false;
  const D = euDays(s);
  // A Liga Conferência tem menos jornadas: nas datas a mais não há jogo.
  if (e.r < D) return lpRound(eu, e.r).some((t) => t.h === ME || t.a === ME);
  const k = e.r - D;
  if (eu.lp) {
    const q = eu.q ?? 8;
    if (k <= 1) {
      const pos = table(eu.lp.teams, eu.lp.fx).findIndex((r) => r.id === ME);
      if (k === 0) return pos >= q && pos < 3 * q;
      if (pos < q) return true;
    }
    return !!eu.ko[k - 1]?.some((t) => winner(t) === ME);
  }
  if (k === 0) return eu.groups.some((g) => g.teams.includes(ME) && table(g.teams, g.fx).slice(0, 2).some((r) => r.id === ME));
  return !!eu.ko[k - 1]?.some((t) => winner(t) === ME);
}

/** Nome do acontecimento para o calendário ("Jornada 12", "Taça de Portugal · Quartos de final"...). */
export function eventName(s: SeasonData, e: Event, comp?: Comp): string {
  if (e.c === 'lg') return `${LEAGUES.find((l) => l.id === s.league)?.name ?? 'Liga'} · Jornada ${e.r + 1}`;
  if (e.c === 'cup') {
    const size = pow2Above(s.cup.teams.length);
    return `${cupName(s.league)} · ${koName(size / 2 ** e.r)}`;
  }
  const c: EuroComp = comp && comp !== 'lg' && comp !== 'cup' ? comp : (s.myEuro ?? 'ucl');
  const eu = s[c] ?? null;
  const D = euDays(s);
  if (e.r < D) return `${COMP_NAME[c]} · ${eu?.lp ? 'Fase de liga' : 'Fase de grupos'}, jornada ${e.r + 1}`;
  return `${COMP_NAME[c]} · ${eu ? euroRoundName(eu, e.r - D) : koName(16 / 2 ** (e.r - D))}`;
}

// ───────────── Jogos entre clubes da IA ─────────────

function poisson(l: number, rng: Rng) {
  const lim = Math.exp(-l);
  let k = 0;
  let p = rng();
  while (p > lim && k < 12) {
    k++;
    p *= rng();
  }
  return k;
}
const gauss = (rng: Rng) => Math.sqrt(-2 * Math.log(1 - rng())) * Math.cos(2 * Math.PI * rng());

/**
 * Resultado rápido entre dois clubes da IA, só pela força: não vale a pena correr o simulador inteiro para dezenas
 * de jogos que o jogador não vê. Leva o fator casa e um "dia" de cada equipa, para haver surpresas como no simulador
 * (a 10 de OVR, o mais forte ganha uns 6 em cada 10).
 */
export function quickScore(h: number, a: number, rng: Rng): [number, number] {
  const d = h - a;
  const fh = Math.exp(0.18 * gauss(rng));
  const fa = Math.exp(0.18 * gauss(rng));
  return [poisson(1.45 * Math.exp(0.035 * d) * fh, rng), poisson(1.15 * Math.exp(-0.035 * d) * fa, rng)];
}

/** Eliminatória (empate decide-se nos penáltis) ou jogo de liga / de grupo. */
export const isKo = (s: SeasonData, e: Event) => e.c === 'cup' || (e.c === 'eu' && e.r >= euDays(s));
/** Probabilidade de a equipa da casa ganhar os penáltis: quase moeda ao ar, com uma pontinha para o mais forte. */
export const pensHome = (h: number, a: number) => Math.min(0.7, Math.max(0.3, 0.5 + (h - a) * 0.01));

const SCORE_WEIGHT: Record<Pos, number> = { AV: 5, MED: 2, DEF: 0.6, GR: 0.02 };

/** Soma um golo a um jogador nos marcadores do campeonato. */
export function addGoal(s: SeasonData, pid: number, club: number, name: string) {
  const g = s.goals[pid];
  s.goals[pid] = [(g?.[0] ?? 0) + 1, club, name];
}

function aiGoals(s: SeasonData, club: number, n: number, rng: Rng) {
  const xi = (s.clubs[club]?.xi ?? []).filter((id) => s.pl?.[id]);
  if (!xi.length) return;
  const w = xi.map((id) => SCORE_WEIGHT[s.pl![id][1]] ?? 1);
  const total = w.reduce((a, b) => a + b, 0);
  for (let k = 0; k < n; k++) {
    let x = rng() * total;
    let i = 0;
    while (i < w.length - 1 && x >= w[i]) x -= w[i++];
    addGoal(s, xi[i], club, s.pl![xi[i]][0]);
  }
}

/** Joga todos os jogos de um acontecimento que ainda não têm resultado e em que o jogador não entra. */
export function playOthers(s: SeasonData, e: Event, fx: { comp: Comp; ties: Tie[] }[], rng: Rng) {
  const ovr = (id: number) => s.clubs[id]?.ovr ?? 60;
  for (const x of fx)
    for (const t of x.ties) {
      if (t.r || t.h === ME || t.a === ME) continue;
      const [hg, ag] = quickScore(ovr(t.h), ovr(t.a), rng);
      t.r = hg === ag && isKo(s, e) ? [hg, ag, rng() < pensHome(ovr(t.h), ovr(t.a)) ? 0 : 1] : [hg, ag];
      if (x.comp === 'lg') {
        aiGoals(s, t.h, hg, rng);
        aiGoals(s, t.a, ag, rng);
      }
    }
}

/**
 * Avança pelo calendário até ao próximo jogo do jogador (ou até ao fim), jogando o que fica pelo caminho. A ronda
 * desse próximo jogo fica já sorteada, para a app mostrar o adversário antes de se jogar.
 */
export function advance(s: SeasonData, rng: Rng) {
  while (s.day < s.cal.length && !involved(s, s.cal[s.day])) {
    const e = s.cal[s.day];
    playOthers(s, e, fixturesOf(s, e, rng), rng);
    s.day++;
  }
  if (s.day < s.cal.length) fixturesOf(s, s.cal[s.day], rng);
}

/** Os jogos de um acontecimento como estão guardados, sem sortear nada (para a app). */
export function peek(s: SeasonData, e: Event): { comp: Comp; ties: Tie[] }[] {
  if (e.c === 'lg') return [{ comp: 'lg', ties: s.lg.fx[e.r] ?? [] }];
  if (e.c === 'cup') return [{ comp: 'cup', ties: s.cup.ko[e.r] ?? [] }];
  const D = euDays(s);
  return EUROS.flatMap((comp) => {
    const eu = s[comp];
    if (!eu) return [];
    return [{ comp, ties: e.r < D ? lpRound(eu, e.r) : (eu.ko[e.r - D] ?? []) }];
  });
}

/** Nome de cada ronda da taça, pela ordem. */
export const cupRoundName = (s: SeasonData, r: number) => koName(pow2Above(s.cup.teams.length) / 2 ** r);
/** Nome de cada eliminatória europeia, pela ordem. */
export const euroRoundName = (eu: Euro, k: number) =>
  eu.lp ? (k === 0 ? 'Play-off' : koName((2 * (eu.q ?? 8)) / 2 ** (k - 1))) : koName((eu.groups.length * 2) / 2 ** k);

// ───────────── Fim da temporada ─────────────

/** Fichas de prémio pela classificação final (o campeão leva o máximo; os últimos ainda levam alguma coisa). */
export function leaguePrize(pos: number, teams: number) {
  const top = 3000;
  return Math.max(250, Math.round((top * (1 - (pos - 1) / Math.max(1, teams - 1)) ** 1.5) / 50) * 50);
}
export const CUP_PRIZE = 1500;
export const UCL_PRIZE = 5000;
export const UEL_PRIZE = 2500;
export const UECL_PRIZE = 1500;

export function seasonEnd(s: SeasonData): SeasonEnd {
  const t = table(s.lg.teams, s.lg.fx);
  const pos = t.findIndex((r) => r.id === ME) + 1;
  const lastCup = s.cup.ko[s.cup.ko.length - 1];
  const cup = lastCup?.length === 1 ? winner(lastCup[0]) : null;
  // A última ronda jogada: uma prova com chave mais pequena acaba antes das datas todas.
  const final = (e?: Euro | null) => {
    const last = (e?.ko ?? []).filter((r) => r?.length).pop();
    return last?.length === 1 ? winner(last[0]) : null;
  };
  const ucl = final(s.ucl);
  const uel = final(s.uel);
  const uecl = final(s.uecl);
  let coins = leaguePrize(pos, s.lg.teams.length);
  const packs: string[] = [];
  if (pos === 1) packs.push('elite');
  else if (pos <= 3) packs.push('treino');
  if (cup === ME) {
    coins += CUP_PRIZE;
    packs.push('estadio');
  }
  if (ucl === ME) {
    coins += UCL_PRIZE;
    packs.push('elite');
  }
  if (uel === ME) {
    coins += UEL_PRIZE;
    packs.push('estadio');
  }
  if (uecl === ME) {
    coins += UECL_PRIZE;
    packs.push('treino');
  }
  // Europa da temporada seguinte, pelos lugares de cada liga (euroZone). Como na vida real, quem ganha a Liga dos
  // Campeões ou a Liga Europa vai à Liga dos Campeões, e quem ganha a taça ou a Liga Conferência pelo menos à Liga
  // Europa. Só nas ligas europeias.
  let next: SeasonEnd['next'] = null;
  if (isEuropean(s.league)) {
    const z = euroZone(s.league, pos);
    if (z === 'ucl' || ucl === ME || uel === ME) next = 'ucl';
    else if (z === 'uel' || cup === ME || uecl === ME) next = 'uel';
    else next = z;
  }
  return { pos, champion: t[0].id, cup, ucl, uel, uecl, coins, packs, next };
}

/** Cartas mais faladas da temporada: os melhores marcadores do campeonato. */
export function topScorers(s: SeasonData, n = 10) {
  return Object.entries(s.goals)
    .map(([id, [g, club, name]]) => ({ id: Number(id), g, club, name }))
    .sort((a, b) => b.g - a.g || a.name.localeCompare(b.name))
    .slice(0, n);
}
