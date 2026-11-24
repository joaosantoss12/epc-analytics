// Craques — regras do jogo de cartas, partilhadas pela função `game` (Deno) e pela app (browser).
// Sem imports nem APIs de nenhum dos lados. O servidor é a autoridade (fichas, packs, resultados);
// a app usa o mesmo código só para mostrar o que o servidor vai calcular (força do onze, entrosamento).

export type Pos = 'GR' | 'DEF' | 'MED' | 'AV';
export type Rarity = 0 | 1 | 2 | 3;
export type Style = 'posse' | 'contra' | 'pressao' | 'bloco';
export type Formation = '4-3-3' | '4-4-2' | '3-5-2' | '5-3-2' | '4-5-1' | '3-4-3';

export interface SeasonStats {
  season: number;
  apps: number;
  min: number;
  goals: number;
  assists: number;
  rating: number | null;
  /** De onde vem o OVR: 'm' as notas da EA, 's' as estatísticas passadas para a escala da EA; sem o campo, só as estatísticas. */
  ea?: 'm' | 's';
}

/** Jogador do pool: OVR e atributos saem da época real (nota média, minutos, números por 90'). */
export interface Player {
  id: number;
  name: string;
  photo: string | null;
  nat: string;
  natCode: string | null;
  age: number | null;
  clubId: number;
  club: string;
  clubLogo: string | null;
  league: number;
  pos: Pos;
  ovr: number;
  /** Cinco atributos, pela ordem de `attrLabels(pos)`. */
  attrs: number[];
  rarity: Rarity;
  stats?: SeasonStats | null;
}

/** Uma carta é uma cópia de um jogador na coleção de alguém (pode haver repetidas). */
export interface Card {
  id: number;
  at: string;
  p: Player;
}

// ───────────── Ligas, raridades, posições ─────────────

export const LEAGUES = [
  { id: 94, name: 'Liga Portugal', europe: true },
  { id: 39, name: 'Premier League', europe: true },
  { id: 140, name: 'LaLiga', europe: true },
  { id: 135, name: 'Serie A', europe: true },
  { id: 78, name: 'Bundesliga', europe: true },
  { id: 61, name: 'Ligue 1', europe: true },
  { id: 88, name: 'Eredivisie', europe: true },
  { id: 71, name: 'Brasileirão', europe: false },
  { id: 40, name: 'Championship', europe: false },
  { id: 144, name: 'Liga belga', europe: true },
  { id: 203, name: 'Superliga turca', europe: true },
  { id: 179, name: 'Liga escocesa', europe: true },
  { id: 197, name: 'Liga grega', europe: true },
  { id: 128, name: 'Liga argentina', europe: false },
  { id: 307, name: 'Liga saudita', europe: false },
  { id: 262, name: 'Liga MX', europe: false },
  { id: 253, name: 'MLS', europe: false },
  { id: 169, name: 'Superliga chinesa', europe: false },
  { id: 95, name: 'Liga Portugal 2', europe: false },
  { id: 141, name: 'LaLiga 2', europe: false },
  { id: 136, name: 'Serie B', europe: false },
  { id: 79, name: '2. Bundesliga', europe: false },
  { id: 62, name: 'Ligue 2', europe: false },
] as const;
/** Ligas que já saíram do jogo (as cartas e carreiras antigas continuam a mostrar o nome). */
const OLD_LEAGUES: Record<number, string> = { 218: 'Liga austríaca' };
export const leagueName = (id: number) => LEAGUES.find((l) => l.id === id)?.name ?? OLD_LEAGUES[id] ?? 'Liga';

export const RARITIES = [
  { name: 'Comum', min: 0 },
  { name: 'Rara', min: 70 },
  { name: 'Épica', min: 78 },
  { name: 'Lendária', min: 85 },
] as const;
export const rarityOf = (ovr: number): Rarity => (ovr >= 85 ? 3 : ovr >= 78 ? 2 : ovr >= 70 ? 1 : 0);

export const POS_NAME: Record<Pos, string> = { GR: 'Guarda-redes', DEF: 'Defesa', MED: 'Médio', AV: 'Avançado' };
export const POS_ORDER: Pos[] = ['GR', 'DEF', 'MED', 'AV'];

const FIELD_ATTRS = [
  ['ATA', 'Ataque'],
  ['CRI', 'Criação'],
  ['DEF', 'Defesa'],
  ['FIS', 'Físico'],
  ['FOR', 'Forma'],
] as const;
const GK_ATTRS = [
  ['REF', 'Reflexos'],
  ['SEG', 'Segurança'],
  ['DIS', 'Distribuição'],
  ['LID', 'Liderança'],
  ['FOR', 'Forma'],
] as const;
export const attrLabels = (pos: Pos) => (pos === 'GR' ? GK_ATTRS : FIELD_ATTRS);

/** Venda rápida: cresce depressa com o OVR, mas um pack devolve sempre bem menos do que custou. */
export const sellValue = (ovr: number) => Math.max(5, Math.round((6 * 1.14 ** (ovr - 50)) / 5) * 5);

// ───────────── Packs e recompensas ─────────────

export interface PackDef {
  id: string;
  name: string;
  size: number;
  price: number;
  /** Peso de cada raridade (Comum, Rara, Épica, Lendária) por carta. */
  weights: readonly [number, number, number, number];
  /** Pelo menos uma carta desta raridade ou melhor. */
  guarantee?: Rarity;
  league?: number;
  blurb: string;
  shop: boolean;
}

export const PACKS: PackDef[] = [
  { id: 'treino', name: 'Treino', size: 5, price: 1000, weights: [70, 25, 4.5, 0.5], blurb: 'Cinco cartas para encher o plantel.', shop: true },
  { id: 'estadio', name: 'Estádio', size: 6, price: 3000, weights: [45, 40, 13, 2], guarantee: 1, blurb: 'Seis cartas, uma Rara ou melhor garantida.', shop: true },
  { id: 'elite', name: 'Elite', size: 4, price: 10000, weights: [15, 50, 30, 5], guarantee: 2, blurb: 'Quatro cartas, uma Épica ou melhor garantida.', shop: true },
  { id: 'icone', name: 'Ícone', size: 1, price: 40000, weights: [0, 0, 0, 1], guarantee: 3, blurb: 'Uma única carta: Lendária, sem falhar.', shop: true },
  ...LEAGUES.map((l) => ({
    id: `liga-${l.id}`,
    name: l.name,
    size: 5,
    price: 2000,
    weights: [55, 35, 9, 1] as const,
    league: l.id,
    blurb: `Cinco cartas, só da ${l.name}.`,
    shop: true,
  })),
  { id: 'boasvindas', name: 'Boas-vindas', size: 15, price: 0, weights: [80, 20, 0, 0], blurb: 'O plantel inicial do teu clube.', shop: false },
];
export const packById = (id: string) => PACKS.find((p) => p.id === id);

/** Composição do pack de boas-vindas: dá para um 4-4-2 completo logo à primeira. */
export const WELCOME_POS: Pos[] = ['GR', 'GR', 'DEF', 'DEF', 'DEF', 'DEF', 'DEF', 'MED', 'MED', 'MED', 'MED', 'AV', 'AV', 'AV', 'AV'];
export const START_COINS = 1500;

/** Prémio diário pelo dia da série (1–7); ao 7.º dia vem também um pack Estádio. Igual ao `game_daily` no SQL. */
export const DAILY = [200, 250, 300, 400, 500, 650, 800] as const;

/**
 * Jogos por dia: os primeiros dão prémio inteiro, os seguintes 30% e, a partir daí, já não dão fichas (contam para
 * as estatísticas e para a Elo, mas não se enriquece a carregar no "saltar"). Quem tem PRO tem as duas fasquias
 * mais altas. Há ainda um teto de jogos para não se abusar.
 */
export const FULL_REWARD_MATCHES = 10;
export const SOME_REWARD_MATCHES = 25;
export const FULL_REWARD_MATCHES_PRO = 15;
export const SOME_REWARD_MATCHES_PRO = 40;
export const SOME_REWARD = 0.3;
/** Parte do prémio que o n.º-ésimo jogo do dia ainda dá (1, 0,3 ou 0). */
export const rewardShare = (n: number, pro: boolean) =>
  n <= (pro ? FULL_REWARD_MATCHES_PRO : FULL_REWARD_MATCHES) ? 1 : n <= (pro ? SOME_REWARD_MATCHES_PRO : SOME_REWARD_MATCHES) ? SOME_REWARD : 0;
/** Contra o mesmo clube no mesmo dia: a partir do 3.º jogo, metade (vale mais variar o adversário). */
export const SAME_CLUB_FULL = 2;
export const DAY_CAP = 60;
/** Teto para quem tem PRO. */
export const DAY_CAP_PRO = 500;
export const PVP_SAME_RIVAL = 3;
/** Quem tem PRO pode repetir mais vezes o mesmo adversário online. */
export const PVP_SAME_RIVAL_PRO = 10;

/**
 * Bots do modo online: seis níveis de força, com Elo fixo (o deles nunca mexe). O onze muda todos os dias,
 * montado a partir do pool com jogadores perto do OVR alvo. Quem os desafia mexe metade do Elo.
 */
export const BOT_LEVELS = [
  { id: 'b1', name: 'Iniciante', ovr: 58, elo: 850, c1: '#6B7280' },
  { id: 'b2', name: 'Amador', ovr: 64, elo: 1000, c1: '#22C55E' },
  { id: 'b3', name: 'Semiprofissional', ovr: 70, elo: 1150, c1: '#38BDF8' },
  { id: 'b4', name: 'Profissional', ovr: 76, elo: 1300, c1: '#A855F7' },
  { id: 'b5', name: 'Elite', ovr: 82, elo: 1450, c1: '#F5B300' },
  { id: 'b6', name: 'Lendário', ovr: 88, elo: 1650, c1: '#EF4444' },
] as const;
export type BotLevel = (typeof BOT_LEVELS)[number];
export const BOT_K = 16;
export const botClub = (b: BotLevel) => `Bot ${b.name}`;
export const botCrest = (b: BotLevel, level: number): Crest => ({ shape: 3, pattern: 0, c1: b.c1, c2: '#121826', ini: `B${level}` });

export type Outcome = 'W' | 'D' | 'L';
export const outcomeOf = (gf: number, ga: number): Outcome => (gf > ga ? 'W' : gf < ga ? 'L' : 'D');

/** Estrelas de dificuldade de um adversário, pela força do onze. */
export const starsOf = (ovr: number) => (ovr < 62 ? 1 : ovr < 68 ? 2 : ovr < 74 ? 3 : ovr < 80 ? 4 : 5);

/**
 * Prémio contra a máquina: cresce com a força do adversário (60 contra um 55, 300 contra um 85+). Empatar dá 35% e
 * perder só 10%, para que jogar contra quem não se consegue bater não compense.
 */
export function aiReward(oppOvr: number, o: Outcome, goals: number) {
  const win = Math.min(300, 60 + 8 * Math.max(0, oppOvr - 55));
  const base = o === 'W' ? win : o === 'D' ? win * 0.35 : win * 0.1;
  return Math.round((base + 5 * Math.min(goals, 5)) / 5) * 5;
}
export const pvpReward = (o: Outcome, goals: number) => (o === 'W' ? 250 : o === 'D' ? 100 : 30) + 5 * Math.min(goals, 5);
/** Quem defende ganha um pouco quando o onze dele segura o resultado. */
export const defenseReward = (o: Outcome) => (o === 'W' ? 60 : o === 'D' ? 30 : 0);
export const firstWinBonus = (ovr: number) => 50 * starsOf(ovr);

// ───────────── Elo e divisões ─────────────

export const START_ELO = 1000;
export function eloDelta(mine: number, theirs: number, score: number, k: number) {
  const expected = 1 / (1 + 10 ** ((theirs - mine) / 400));
  return Math.round(k * (score - expected));
}
export const DIVISIONS = [
  { name: 'Bairro', min: 0 },
  { name: 'Distrital', min: 900 },
  { name: 'Regional', min: 1050 },
  { name: 'Nacional', min: 1200 },
  { name: 'Elite', min: 1400 },
  { name: 'Lenda', min: 1600 },
] as const;
export function divisionOf(elo: number) {
  let i = 0;
  while (i + 1 < DIVISIONS.length && elo >= DIVISIONS[i + 1].min) i++;
  return i;
}

// ───────────── Táticas ─────────────

export const FORMATIONS: Record<Formation, { lines: readonly [number, number, number]; mod: { att: number; mid: number; def: number } }> = {
  '4-3-3': { lines: [4, 3, 3], mod: { att: 3, mid: 0, def: -2 } },
  '4-4-2': { lines: [4, 4, 2], mod: { att: 1, mid: 0, def: 0 } },
  '3-5-2': { lines: [3, 5, 2], mod: { att: 1, mid: 3, def: -3 } },
  '5-3-2': { lines: [5, 3, 2], mod: { att: -2, mid: -1, def: 4 } },
  '4-5-1': { lines: [4, 5, 1], mod: { att: -3, mid: 3, def: 1 } },
  '3-4-3': { lines: [3, 4, 3], mod: { att: 4, mid: 0, def: -3 } },
};
export const FORMATION_LIST = Object.keys(FORMATIONS) as Formation[];

/** Posição de cada um dos 11 lugares: GR, defesas, médios, avançados. */
export function slotsOf(f: Formation): Pos[] {
  const [d, m, a] = FORMATIONS[f].lines;
  return ['GR', ...Array<Pos>(d).fill('DEF'), ...Array<Pos>(m).fill('MED'), ...Array<Pos>(a).fill('AV')];
}

/**
 * Estilos de jogo. `poss` empurra a posse (em logit), `q` multiplica a qualidade das próprias ocasiões
 * e `oppQ` a das ocasiões do adversário. Os valores cumprem e^poss · q / oppQ ≈ 1 em todos, por isso
 * entre equipas iguais nenhum estilo é melhor do que os outros: mudam o tipo de jogo (posse, golos,
 * cartões), e a vantagem só aparece no confronto direto, em pedra-papel-tesoura (`BEATS`): vale
 * cerca de 12 pontos percentuais de vitórias, o mesmo que 2 de OVR. A pressão, com mais ritmo e mais
 * golos, decide mais jogos; por isso tem um `q` um pouco mais baixo.
 */
export const STYLES: Record<Style, { name: string; desc: string; poss: number; q: number; oppQ: number; tempo: number; cards: number }> = {
  posse: { name: 'Posse', desc: 'Muita bola e paciência: mais remates, mas contra defesas arrumadas.', poss: 0.32, q: 0.8, oppQ: 1.1, tempo: 0.95, cards: 0.9 },
  contra: { name: 'Contra-ataque', desc: 'Cede a bola e mata em transições rápidas, com espaço nas costas.', poss: -0.32, q: 1.17, oppQ: 0.85, tempo: 1, cards: 1 },
  pressao: { name: 'Pressão alta', desc: 'Asfixia a saída de bola. Jogo partido, com mais remates, golos e cartões.', poss: 0.12, q: 0.96, oppQ: 1.06, tempo: 1.12, cards: 1.3 },
  bloco: { name: 'Bloco baixo', desc: 'Linhas juntas atrás. Poucos golos para qualquer lado — bom para o mais fraco.', poss: -0.4, q: 1.04, oppQ: 0.7, tempo: 0.88, cards: 1.05 },
};
export const STYLE_LIST = Object.keys(STYLES) as Style[];
/** Quem cada estilo bate: a paciência desmonta o bloco, o bloco tira o espaço ao contra-ataque, etc. */
export const BEATS: Record<Style, Style> = { posse: 'bloco', bloco: 'contra', contra: 'pressao', pressao: 'posse' };
export const BEAT_REASON: Record<Style, string> = {
  posse: 'a paciência desmonta o bloco',
  bloco: 'sem espaço nas costas, o contra-ataque morre',
  contra: 'explora o espaço que a pressão deixa',
  pressao: 'rouba a bola à saída de quem a quer ter',
};
export const beatenBy = (s: Style) => STYLE_LIST.find((x) => BEATS[x] === s)!;
/** 1 se `a` ganha o duelo de estilos a `b`, -1 se perde, 0 se é neutro. */
export const matchup = (a: Style, b: Style) => (BEATS[a] === b ? 1 : BEATS[b] === a ? -1 : 0);
const STYLE_EDGE = 0.1;

// ───────────── Força do onze ─────────────

/** Perda de rendimento de um jogador fora da posição natural. */
export function penalty(natural: Pos, slot: Pos): number {
  if (natural === slot) return 0;
  if (slot === 'GR') return 35;
  if (natural === 'GR') return 30;
  if ((natural === 'DEF' && slot === 'AV') || (natural === 'AV' && slot === 'DEF')) return 15;
  return natural === 'DEF' || slot === 'DEF' ? 8 : 6;
}

/**
 * Entrosamento (0–1): pares de jogadores do mesmo clube contam muito, da mesma nacionalidade algo,
 * da mesma liga pouco. Dá até +`CHEM_MAX` a todos os jogadores do onze.
 */
export const CHEM_MAX = 3;
export function chemistry(players: (Player | null)[]): number {
  const xs = players.filter((p): p is Player => !!p);
  let s = 0;
  for (let i = 0; i < xs.length; i++)
    for (let j = i + 1; j < xs.length; j++) {
      const a = xs[i];
      const b = xs[j];
      if (a.clubId === b.clubId) s += 3;
      if (a.nat && a.nat === b.nat) s += 1.5;
      if (a.league === b.league) s += 0.5;
    }
  return Math.min(1, s / 60);
}

export interface Lineup {
  formation: Formation;
  style: Style;
  /** 11 lugares, pela ordem de `slotsOf(formation)`. */
  players: (Player | null)[];
}

export interface TeamRating {
  att: number;
  mid: number;
  def: number;
  gk: number;
  /** Força do onze: média dos OVR (já com penalizações de posição) mais o bónus de entrosamento. */
  ovr: number;
  chem: number;
  bonus: number;
  pens: number[];
  complete: boolean;
}

type Line = 'att' | 'mid' | 'def';
/** Contributo de cada posição para cada linha: peso e mistura dos atributos (ATA, CRI, DEF, FIS, FOR). */
const MIX: Record<Line, Partial<Record<Pos, { w: number; v: readonly number[] }>>> = {
  att: { AV: { w: 1, v: [0.55, 0.25, 0, 0.1, 0.1] }, MED: { w: 0.45, v: [0.3, 0.5, 0, 0.1, 0.1] }, DEF: { w: 0.12, v: [0.3, 0.3, 0.2, 0.1, 0.1] } },
  mid: { MED: { w: 1, v: [0.05, 0.45, 0.25, 0.15, 0.1] }, AV: { w: 0.35, v: [0.2, 0.5, 0, 0.2, 0.1] }, DEF: { w: 0.3, v: [0, 0.35, 0.35, 0.2, 0.1] } },
  def: { DEF: { w: 1, v: [0, 0.1, 0.6, 0.2, 0.1] }, MED: { w: 0.4, v: [0, 0.1, 0.5, 0.3, 0.1] }, AV: { w: 0.08, v: [0, 0, 0.5, 0.4, 0.1] } },
};
const GK_MIX = [0.45, 0.3, 0.1, 0.05, 0.1];
const EMPTY = 25;

const dot = (a: number[], v: readonly number[]) => a.reduce((s, x, i) => s + x * (v[i] ?? 0), 0);

export function rate(l: Lineup): TeamRating {
  const slots = slotsOf(l.formation);
  const ps = slots.map((_, i) => l.players[i] ?? null);
  const chem = chemistry(ps);
  const bonus = Math.round(CHEM_MAX * chem * 10) / 10;
  const pens = ps.map((p, i) => (p ? penalty(p.pos, slots[i]) : 0));
  const value = (i: number, v: readonly number[] | null) => {
    const p = ps[i];
    if (!p) return EMPTY;
    // Fora do sítio (GR no campo ou o contrário), os atributos não servem de nada: vale o OVR já penalizado.
    if ((p.pos === 'GR') !== (slots[i] === 'GR') || !v) return p.ovr - pens[i] + bonus;
    return 0.5 * p.ovr + 0.5 * dot(p.attrs, v) - pens[i] + bonus;
  };
  const line = (k: Line) => {
    let sum = 0;
    let w = 0;
    slots.forEach((pos, i) => {
      const m = MIX[k][pos];
      if (!m) return;
      sum += m.w * value(i, m.v);
      w += m.w;
    });
    return (w ? sum / w : EMPTY) + FORMATIONS[l.formation].mod[k];
  };
  const complete = ps.every(Boolean);
  const mean = ps.reduce((s, p, i) => s + (p ? p.ovr - pens[i] : 0), 0) / 11;
  return {
    att: line('att'),
    mid: line('mid'),
    def: line('def'),
    gk: value(0, GK_MIX),
    ovr: Math.round(mean + (complete ? bonus : 0)),
    chem,
    bonus,
    pens,
    complete,
  };
}

/** Melhor onze possível com estas cartas para uma tática: primeiro na posição natural, depois o que sobrar. */
export function bestXI<T extends { p: Player }>(pool: T[], f: Formation): (T | null)[] {
  const slots = slotsOf(f);
  const sorted = [...pool].sort((a, b) => b.p.ovr - a.p.ovr);
  const used = new Set<number>();
  const out: (T | null)[] = Array(11).fill(null);
  for (let i = 0; i < 11; i++) {
    const c = sorted.find((x) => x.p.pos === slots[i] && !used.has(x.p.id));
    if (c) {
      out[i] = c;
      used.add(c.p.id);
    }
  }
  for (let i = 0; i < 11; i++) {
    if (out[i]) continue;
    let best: T | null = null;
    let bestV = -Infinity;
    for (const c of sorted) {
      if (used.has(c.p.id)) continue;
      const v = c.p.ovr - penalty(c.p.pos, slots[i]);
      if (v > bestV) {
        bestV = v;
        best = c;
      }
    }
    if (best) {
      out[i] = best;
      used.add(best.p.id);
    }
  }
  return out;
}

/** A tática que dá mais força a um conjunto de cartas (usada para os onzes da IA). */
export function bestLineup<T extends { p: Player }>(pool: T[]): { formation: Formation; xi: (T | null)[]; rating: TeamRating } {
  let best: { formation: Formation; xi: (T | null)[]; rating: TeamRating } | null = null;
  for (const f of FORMATION_LIST) {
    const xi = bestXI(pool, f);
    const rating = rate({ formation: f, style: 'posse', players: xi.map((c) => c?.p ?? null) });
    if (!best || rating.ovr > best.rating.ovr) best = { formation: f, xi, rating };
  }
  return best!;
}

/** Estilo natural de uma equipa, pelo perfil das linhas. */
export function naturalStyle(r: TeamRating): Style {
  if (r.att - r.def >= 2.5) return 'pressao';
  if (r.def - r.att >= 2.5) return 'bloco';
  return r.mid >= (r.att + r.def) / 2 ? 'posse' : 'contra';
}

// ───────────── Simulação ─────────────

/** Gerador determinístico (mulberry32): a mesma semente dá sempre o mesmo jogo. */
export function rng32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pickIndex(rng: () => number, weights: number[]): number {
  const total = weights.reduce((s, w) => s + w, 0);
  if (total <= 0) return -1;
  let r = rng() * total;
  for (let i = 0; i < weights.length; i++) {
    r -= weights[i];
    if (r < 0) return i;
  }
  return weights.length - 1;
}

/** Raridade de cada carta de um pack, respeitando a garantia (uma carta sobe se nenhuma lá chegou). */
export function drawRarities(def: PackDef, rng: () => number): Rarity[] {
  const out = Array.from({ length: def.size }, () => pickIndex(rng, [...def.weights]) as Rarity);
  const g = def.guarantee;
  if (g != null && Math.max(...out) < g) {
    const r = pickIndex(rng, def.weights.map((x, i) => (i >= g ? x : 0)));
    out[0] = (r >= 0 ? r : g) as Rarity;
  }
  return out;
}

export type EventType = 'kick' | 'goal' | 'chance' | 'save' | 'yellow' | 'red' | 'ht' | 'ft';
export interface MatchEvent {
  m: number;
  /** Minutos de compensação (45+x, 90+x). */
  x?: number;
  t: EventType;
  s?: 0 | 1;
  /** Lugar (0–10) do jogador no onze do lado `s`. */
  p?: number;
  a?: number;
  xg?: number;
  sc?: [number, number];
}
export interface SideStats {
  poss: number;
  shots: number;
  on: number;
  xg: number;
  corners: number;
  fouls: number;
  yellow: number;
  red: number;
}
export interface MatchResult {
  score: [number, number];
  events: MatchEvent[];
  stats: [SideStats, SideStats];
  /** Nota (0–10) de cada lugar do onze, por lado. */
  ratings: [number[], number[]];
  mvp: [0 | 1, number];
  strength: [number, number];
}

const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));
/** Desvio da forma do dia e probabilidade de um dia mau (−10%). Calibrados para um 90 perder com um 70 ~7 vezes em 100. */
const DAY_SD = 0.06;
const BAD_DAY = 0.12;
const SHOOT_W: Record<Pos, number> = { AV: 1, MED: 0.45, DEF: 0.12, GR: 0 };
const ASSIST_W: Record<Pos, number> = { AV: 0.6, MED: 1, DEF: 0.35, GR: 0.02 };
const FOUL_W: Record<Pos, number> = { DEF: 1.4, MED: 1.2, AV: 0.8, GR: 0.15 };

/**
 * Jogo minuto a minuto. A posse sai da força do meio-campo; cada ataque pode dar remate, com xG que
 * depende do ataque contra a defesa, do estilo e do guarda-redes. Expulsões tiram 10% à equipa.
 * Calibrado para ~2,5 golos entre equipas iguais e ~70% de vitórias de um 85 contra um 70 (o fraco ainda ganha ~1 em 8).
 * `homeAdv` está em logit de posse (0,08 ≈ +2 pontos de posse).
 */
export function simulate(home: Lineup, away: Lineup, seed: number, homeAdv = 0): MatchResult {
  const rng = rng32(seed);
  const L = [home, away] as const;
  const R = [rate(home), rate(away)] as const;
  const S = [STYLES[home.style], STYLES[away.style]] as const;
  const duel = matchup(home.style, away.style);
  const q = [S[0].q * S[1].oppQ * (1 + STYLE_EDGE * duel), S[1].q * S[0].oppQ * (1 - STYLE_EDGE * duel)];
  const tempo = (S[0].tempo + S[1].tempo) / 2;
  const slots = [slotsOf(home.formation), slotsOf(away.formation)] as const;
  const blank = (): SideStats => ({ poss: 0, shots: 0, on: 0, xg: 0, corners: 0, fouls: 0, yellow: 0, red: 0 });
  const stats: [SideStats, SideStats] = [blank(), blank()];
  const ind = [0, 1].map(() => Array.from({ length: 11 }, () => ({ g: 0, a: 0, on: 0, sv: 0, y: 0, red: false })));
  const score: [number, number] = [0, 0];
  const events: MatchEvent[] = [{ m: 0, t: 'kick' }];
  const reds = [0, 0];
  const extra = [1 + Math.floor(rng() * 3), 2 + Math.floor(rng() * 4)];
  // Forma do dia: cada equipa entra em campo um pouco acima ou abaixo do que vale (e, de vez em quando, num dia
  // mesmo mau). É daqui que vêm as surpresas: o fraco ganha ao forte poucas vezes, mas ganha.
  const day = [0, 1].map(() => {
    const g = (rng() + rng() + rng() - 1.5) / 0.5;
    return clamp(1 + DAY_SD * g - (rng() < BAD_DAY ? 0.1 : 0), 0.75, 1.2);
  });
  let possSum = 0;
  let ticks = 0;

  const attr = (s: number, i: number, k: number) => L[s].players[i]?.attrs[k] ?? 50;
  const active = (s: number, i: number) => !!L[s].players[i] && !ind[s][i].red;
  const pickPlayer = (s: number, w: Record<Pos, number>, k: number, skip = -1) =>
    pickIndex(
      rng,
      slots[s].map((pos, i) => {
        if (i === skip || !active(s, i)) return 0;
        // GR fora da baliza quase não remata nem assiste; quem já tem amarelo tem mais cuidado.
        const real = L[s].players[i]!.pos === 'GR' && pos !== 'GR' ? 0.2 : 1;
        const careful = k < 0 && ind[s][i].y ? 0.35 : 1;
        return w[pos] * real * careful * (k >= 0 ? (attr(s, i, k) / 70) ** 2 : 1);
      }),
    );

  for (let half = 0; half < 2; half++) {
    const first = half ? 46 : 1;
    const last = (half ? 90 : 45) + extra[half];
    for (let t = first; t <= last; t++) {
      const m = Math.min(t, half ? 90 : 45);
      const x = t - m || undefined;
      const f = [day[0] * 0.9 ** reds[0], day[1] * 0.9 ** reds[1]];
      const midRatio = (R[1].mid * f[1]) / (R[0].mid * f[0]);
      const share = clamp(1 / (1 + midRatio ** 3 * Math.exp(-(S[0].poss - S[1].poss + homeAdv))), 0.2, 0.8);
      possSum += share;
      ticks++;

      for (const s of [0, 1] as const) {
        if (rng() < 0.12 * S[s].cards) {
          stats[s].fouls++;
          if (rng() < 0.16) {
            const i = pickPlayer(s, FOUL_W, -1);
            if (i >= 0) {
              ind[s][i].y++;
              stats[s].yellow++;
              if (ind[s][i].y >= 2) {
                ind[s][i].red = true;
                reds[s]++;
                stats[s].red++;
                events.push({ m, x, t: 'red', s, p: i });
              } else events.push({ m, x, t: 'yellow', s, p: i });
            }
          }
        }
        if (rng() < 0.0005) {
          const i = pickPlayer(s, FOUL_W, -1);
          if (i >= 0) {
            ind[s][i].red = true;
            reds[s]++;
            stats[s].red++;
            events.push({ m, x, t: 'red', s, p: i });
          }
        }
      }

      if (rng() >= 0.3 * tempo) continue;
      const s = rng() < share ? 0 : 1;
      const o = 1 - s;
      if (rng() >= 0.85) {
        // Ataque cortado sem remate: às vezes acaba em canto.
        if (rng() < 0.5) stats[s].corners++;
        continue;
      }
      const ratio = (R[s].att * f[s]) / (R[o].def * f[o]);
      const xg = clamp((0.023 + 0.31 * rng() ** 2.6) * ratio ** 2 * q[s], 0.01, 0.85);
      stats[s].shots++;
      stats[s].xg += xg;
      const shooter = pickPlayer(s, SHOOT_W, 0);
      const gk = clamp(1 - (R[o].gk * f[o] - 70) / 220, 0.8, 1.2);
      const pg = Math.min(0.92, xg * gk);
      const r = rng();
      if (r < pg) {
        score[s]++;
        stats[s].on++;
        const a = rng() < 0.75 ? pickPlayer(s, ASSIST_W, 1, shooter) : -1;
        if (shooter >= 0) {
          ind[s][shooter].g++;
          ind[s][shooter].on++;
        }
        if (a >= 0) ind[s][a].a++;
        events.push({ m, x, t: 'goal', s, p: shooter >= 0 ? shooter : undefined, a: a >= 0 ? a : undefined, xg: round2(xg), sc: [score[0], score[1]] });
      } else if (r < pg + (1 - pg) * 0.33) {
        stats[s].on++;
        if (shooter >= 0) ind[s][shooter].on++;
        ind[o][0].sv++;
        if (xg > 0.1 || rng() < 0.3) events.push({ m, x, t: 'save', s, p: shooter >= 0 ? shooter : undefined, xg: round2(xg) });
        if (rng() < 0.45) stats[s].corners++;
      } else {
        if (xg > 0.22) events.push({ m, x, t: 'chance', s, p: shooter >= 0 ? shooter : undefined, xg: round2(xg) });
        if (rng() < 0.3) stats[s].corners++;
      }
    }
    events.push({ m: half ? 90 : 45, x: extra[half], t: half ? 'ft' : 'ht', sc: [score[0], score[1]] });
  }

  const pct = Math.round((100 * possSum) / ticks);
  stats[0].poss = pct;
  stats[1].poss = 100 - pct;
  stats[0].xg = round2(stats[0].xg);
  stats[1].xg = round2(stats[1].xg);

  const ratings = [0, 1].map((s) => {
    const o = 1 - s;
    const res = score[s] > score[o] ? 0.35 : score[s] < score[o] ? -0.3 : 0;
    return slots[s].map((pos, i) => {
      const p = L[s].players[i];
      const me = ind[s][i];
      let r = 6.25 + 0.015 * ((p ? p.ovr - R[s].pens[i] : 40) - 70) + res;
      r += 1.05 * me.g + 0.65 * me.a + 0.12 * me.on;
      if (pos === 'GR') r += (score[o] === 0 ? 0.7 : -0.28 * score[o]) + 0.2 * me.sv;
      else if (pos === 'DEF') r += score[o] === 0 ? 0.4 : -0.12 * score[o];
      r -= 0.35 * Math.min(me.y, 1) + (me.red ? 1.3 : 0);
      r += (rng() - 0.5) * 0.7;
      return Math.round(clamp(r, 3.5, 10) * 10) / 10;
    });
  }) as [number[], number[]];

  let mvp: [0 | 1, number] = [0, 0];
  const winner = score[0] >= score[1] ? 0 : 1;
  for (const s of [0, 1] as const)
    ratings[s].forEach((r, i) => {
      const cur = ratings[mvp[0]][mvp[1]];
      if (r > cur || (r === cur && s === winner)) mvp = [s, i];
    });

  return { score, events, stats, ratings, mvp, strength: [R[0].ovr, R[1].ovr] };
}

function round2(x: number) {
  return Math.round(x * 100) / 100;
}

// ───────────── Emblema do clube ─────────────

export interface Crest {
  shape: number;
  pattern: number;
  c1: string;
  c2: string;
  ini: string;
}
export const CREST_SHAPES = 4;
export const CREST_PATTERNS = 5;
export const defaultCrest = (club: string): Crest => ({ shape: 0, pattern: 1, c1: '#F5B300', c2: '#121826', ini: initials(club) });
export function initials(name: string) {
  const words = name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^A-Za-z0-9 ]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 0 && !/^(fc|cf|sc|de|da|do|dos|das|e|the|club|clube)$/i.test(w));
  const s = words.length >= 2 ? words.slice(0, 3).map((w) => w[0]).join('') : (words[0] ?? 'FC').slice(0, 3);
  return s.toUpperCase();
}
export function validCrest(c: unknown): Crest | null {
  if (!c || typeof c !== 'object') return null;
  const x = c as Record<string, unknown>;
  const hex = (v: unknown) => typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v);
  const int = (v: unknown, n: number) => Number.isInteger(v) && (v as number) >= 0 && (v as number) < n;
  if (!int(x.shape, CREST_SHAPES) || !int(x.pattern, CREST_PATTERNS) || !hex(x.c1) || !hex(x.c2)) return null;
  if (typeof x.ini !== 'string' || !/^[A-Z0-9]{1,3}$/.test(x.ini)) return null;
  return { shape: x.shape as number, pattern: x.pattern as number, c1: x.c1 as string, c2: x.c2 as string, ini: x.ini };
}
export const validClubName = (s: unknown): string | null => {
  if (typeof s !== 'string') return null;
  const t = s.replace(/\s+/g, ' ').trim();
  return t.length >= 3 && t.length <= 24 && /^[\p{L}\p{N} .'\-]+$/u.test(t) ? t : null;
};
