// Carreira de treinador — gerir um clube real ao longo de várias temporadas: plantel com contratos e salários,
// mercado de transferências com janelas, propostas dos outros clubes, direção com objetivos e confiança, cansaço,
// lesões, evolução dos jogadores pela idade e pelo potencial, e a formação a lançar miúdos todos os anos.
// Independente das cartas do Craques: usa o mesmo pool de jogadores reais (game_players), o mesmo simulador e o mesmo
// motor de temporada (gameseason.ts), mas com o dinheiro e os jogadores da própria carreira. Só lógica pura, para o
// servidor e a app usarem igual e para se poder testar com dados falsos.
import { rarityOf, type Formation, type Player, type Pos, type Style } from './gamecore.ts';
import { euroZone, isEuropean, ME, table, type EuroComp, type SeasonData } from './gameseason.ts';
import { eaRating, matchEa, type EaIndex } from './eafc.ts';

type Rng = () => number;

/** Jogador do plantel, como ficou na carreira (o pool muda todas as semanas; a carreira tem a sua evolução). */
export interface CPlayer {
  /** Id do jogador no pool; os da formação têm ids negativos. */
  id: number;
  n: string;
  ph: string | null;
  pos: Pos;
  nat: string;
  nc: string | null;
  /** Cinco atributos, já com a evolução da carreira. */
  at: number[];
  o: number;
  age: number;
  pot: number;
  /** Salário por semana, em euros. */
  wage: number;
  /** Última temporada do contrato. */
  until: number;
  /** Forma física, 0–100. */
  fit: number;
  /** Jogos que ainda falha por lesão. */
  inj: number;
  apps: number;
  g: number;
  /** Temporada em que chegou (0 = já estava no clube). */
  in: number;
  /** Veio da formação. */
  yth?: boolean;
  /** Emprestado por outro clube só por esta temporada (volta lá no fim). */
  loan?: { club: string; logo: string | null };
  /** Do fundo do plantel, com o OVR estimado (não tinha minutos para o pool): não conta como referência para outros. */
  rsv?: boolean;
}

export interface Offer {
  id: number;
  pid: number;
  club: number;
  name: string;
  logo: string | null;
  fee: number;
  /** Data do calendário a partir da qual a proposta cai. */
  exp: number;
}

export interface News {
  /** Temporada e data do calendário. */
  s: number;
  d: number;
  t: 'buy' | 'sell' | 'offer' | 'inj' | 'board' | 'youth' | 'contract' | 'info' | 'loan' | 'scout' | 'job';
  m: string;
}

export interface SeasonSummary {
  num: number;
  league: number;
  pos: number;
  teams: number;
  obj: number;
  met: boolean;
  trophies: string[];
  prize: number;
  trust: number;
  scorer: { n: string; g: number } | null;
  /** Clube que treinou nessa temporada (as carreiras antigas não o têm: era sempre o mesmo). */
  club?: string;
  logo?: string | null;
}

/** Convite de outro clube para lá treinar na temporada seguinte. */
export interface Job {
  id: number;
  club: number;
  name: string;
  logo: string | null;
  league: number;
  ovr: number;
}

export interface CareerClub {
  id: number;
  name: string;
  logo: string | null;
  league: number;
}

export interface CareerData {
  club: CareerClub;
  /** Nome do treinador. */
  coach: string;
  num: number;
  s: SeasonData;
  squad: CPlayer[];
  f: Formation;
  st: Style;
  /** Ids do onze, pela ordem dos lugares da tática (null = escolhe sozinho). */
  xi: (number | null)[];
  /** Orçamento de transferências, em euros. */
  budget: number;
  /** Teto da folha salarial, por semana. */
  wageCap: number;
  /** Orçamento de referência do clube (os prémios saem dele). */
  base: number;
  /** Lugar mínimo que a direção pede no campeonato. */
  obj: number;
  /** Confiança da direção, 0–100. A 0, o treinador é despedido. */
  trust: number;
  offers: Offer[];
  news: News[];
  /** Próximo id de proposta e de jogador da formação. */
  seq: number;
  hist: SeasonSummary[];
  /** Fim da temporada (antes de começar a seguinte). */
  end?: SeasonSummary;
  /** Jogadores teus emprestados a outros clubes esta temporada (voltam no fim, um ano mais rodados). */
  away?: (CPlayer & { to: string })[];
  /** Ids dos jogadores que os observadores já viram (potencial verdadeiro à vista). */
  seen?: number[];
  /** Relatórios de observação que ainda há nesta temporada (sem o campo: todos). */
  scouts?: number;
  /** Convites de outros clubes, no fim da temporada. */
  jobs?: Job[];
  /** O plantel já foi completado com reservas (as carreiras antigas fazem-no uma vez ao abrir). */
  filled?: boolean;
  /** Já recebeu o plantel real do clube (os suplentes sem minutos), em vez de reservas inventados. */
  real?: boolean;
  /** As notas do plantel já são as do EA SPORTS FC (as carreiras antigas passam a elas uma vez ao abrir). */
  ea?: boolean;
  /** Despedido no fim da temporada: só pode aceitar um convite ou acabar a carreira. */
  sacked?: boolean;
}

// ───────────── Constantes ─────────────

export const SQUAD_MIN = 16;
export const SQUAD_MAX = 30;
export const MAX_OFFERS = 3;
export const NEWS_KEEP = 30;
/** Fatia do valor que se recebe numa venda rápida (sem esperar por uma proposta). */
export const QUICK_SALE = 0.6;
/** Relatórios de observação por temporada. */
export const SCOUTS = 6;
/** Quantos jogadores o clube pode ter emprestados ao mesmo tempo (para fora e para dentro). */
export const MAX_LOANS = 4;
/** Semanas de salário que custa rescindir um contrato. */
export const RELEASE_WEEKS = 26;

const hash = (n: number) => {
  let x = (n ^ 0x9e3779b9) >>> 0;
  x = Math.imul(x ^ (x >>> 16), 0x85ebca6b) >>> 0;
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35) >>> 0;
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
};
const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));

// ───────────── Valores ─────────────

/** Potencial: sai sempre igual para o mesmo jogador (pelo id), mais folga quanto mais novo. */
export function potentialOf(id: number, ovr: number, age: number) {
  const r = hash(id);
  const room = age <= 19 ? 6 + r * 14 : age <= 21 ? 4 + r * 11 : age <= 23 ? 2 + r * 8 : age <= 26 ? r * 4 : 0;
  return Math.min(95, Math.round(ovr + room));
}

const ageF = (age: number) => (age <= 20 ? 1.4 : age <= 23 ? 1.25 : age <= 27 ? 1 : age <= 30 ? 0.75 : age <= 32 ? 0.5 : 0.3);
const roundMoney = (v: number) => (v >= 1e6 ? Math.round(v / 1e5) * 1e5 : Math.max(10_000, Math.round(v / 1e4) * 1e4));

/** Valor de mercado, em euros: cresce depressa com o OVR, cai com a idade, sobe com o potencial por cumprir. */
export function valueOf(ovr: number, age: number, pot = ovr) {
  return roundMoney(0.05e6 * 1.2 ** (ovr - 50) * ageF(age) * (1 + Math.max(0, pot - ovr) * 0.03));
}

/** Salário de referência, por semana. */
export function wageOf(ovr: number) {
  return Math.max(1500, Math.round((0.05e6 * 1.2 ** (ovr - 50) * 0.0035) / 500) * 500);
}

/** Anos de contrato que um jogador aceita assinar. */
export const contractYears = (age: number) => (age <= 24 ? 5 : age <= 29 ? 4 : 2);

/** Preço que o clube pede: mais se o jogador é titular lá, e mais ainda a um rival da mesma liga. */
export const askingPrice = (value: number, starter: boolean, rival = false) => roundMoney(value * (starter ? 1.5 : 1.15) * (rival ? 1.2 : 1));

/** Resposta do clube a uma proposta. */
export function bidAnswer(fee: number, asking: number): 'yes' | 'counter' | 'no' {
  if (fee >= asking) return 'yes';
  return fee >= asking * 0.85 ? 'counter' : 'no';
}

/**
 * Quem não quer vir: um jogador de um clube bem mais forte, ou uma estrela muito acima do onze (que quer ganhar coisas).
 * A Liga dos Campeões abre a porta a quase todos, menos aos que estão muito acima.
 */
export const refuses = (theirOvr: number, myOvr: number, ucl: boolean, ovr = 0) =>
  ucl ? ovr > myOvr + 10 : theirOvr > myOvr + 4 || ovr > myOvr + 7;

export const wagesOf = (squad: CPlayer[]) => squad.reduce((s, p) => s + p.wage, 0);
export const squadValue = (squad: CPlayer[]) => squad.reduce((s, p) => s + valueOf(p.o, p.age, p.pot), 0);
export const releaseCost = (p: CPlayer) => p.wage * RELEASE_WEEKS;
/** Renovar: só no último ano; o jogador pede mais 15%. */
export const canRenew = (p: CPlayer, num: number) => p.until <= num;
export const renewWage = (p: CPlayer) => Math.max(p.wage, Math.round((wageOf(p.o) * 1.15) / 500) * 500);
export const renewYears = (p: CPlayer) => (p.age <= 29 ? 3 : 1);

/** Forma o jogador do plantel a partir de um jogador do pool. */
export function signPlayer(p: Player, num: number, wage?: number, years?: number): CPlayer {
  const age = p.age ?? 25;
  return {
    id: p.id,
    n: p.name,
    ph: p.photo,
    pos: p.pos,
    nat: p.nat,
    nc: p.natCode,
    at: [...p.attrs],
    o: p.ovr,
    age,
    pot: potentialOf(p.id, p.ovr, age),
    wage: wage ?? wageOf(p.ovr),
    until: num + (years ?? contractYears(age)) - 1,
    fit: 100,
    inj: 0,
    apps: 0,
    g: 0,
    in: num,
  };
}

// ───────────── Observação e empréstimos ─────────────

/**
 * O que se sabe do potencial sem relatório: um intervalo com o verdadeiro lá dentro, mais largo nos novos (onde há
 * mais por saber). Sai sempre igual para o mesmo jogador, para não dar para o adivinhar a recarregar o mercado.
 */
export function potRange(id: number, ovr: number, age: number, pot = potentialOf(id, ovr, age)): [number, number] {
  const w = age <= 21 ? 10 : age <= 25 ? 6 : 2;
  const lo = Math.max(ovr, pot - Math.floor(hash(id * 7 + 3) * (w + 1)));
  return [lo, Math.min(99, Math.max(pot, lo + w))];
}
export const scoutsLeft = (c: CareerData) => c.scouts ?? SCOUTS;

/** O que se paga ao clube para ter um jogador emprestado por uma temporada (o salário é todo nosso). */
export const loanFee = (value: number) => roundMoney(value * 0.1);
/** Emprestar um dos meus: não pode estar no último ano de contrato nem ser ele próprio emprestado. */
export function canLoanOut(p: CPlayer, num: number) {
  if (p.loan) return 'É um jogador emprestado: volta ao clube dele no fim da temporada.';
  if (p.until <= num) return 'Está no último ano de contrato: renova primeiro.';
  return null;
}
export const loansOf = (c: CareerData) => (c.away?.length ?? 0) + c.squad.filter((p) => p.loan).length;

// ───────────── Convites ─────────────

/**
 * No fim da temporada, outros clubes querem o treinador. Quem cumpriu recebe convites de clubes mais fortes (mais se
 * foi campeão); quem foi despedido só recebe de clubes mais fracos. Só ligas com clubes que cheguem para uma temporada.
 */
export function jobOffers(
  c: CareerData,
  clubs: { id: number; name: string; logo: string | null; league: number; ovr: number }[],
  myOvr: number,
  sacked: boolean,
  rng: Rng,
): Job[] {
  const e = c.end;
  if (!e) return [];
  const per = new Map<number, number>();
  for (const k of clubs) per.set(k.league, (per.get(k.league) ?? 0) + 1);
  const ok = clubs.filter((k) => k.id !== c.club.id && (per.get(k.league) ?? 0) >= 8);
  let pool: typeof ok;
  let n: number;
  if (sacked) {
    pool = ok.filter((k) => k.ovr <= myOvr - 2 && k.ovr >= myOvr - 14);
    n = 2;
  } else {
    if (!e.met || c.trust < 50) return [];
    pool = ok.filter((k) => k.ovr > myOvr && k.ovr <= myOvr + (e.pos === 1 ? 8 : 5));
    n = (e.pos === 1 ? 2 : 1) + (rng() < 0.5 ? 1 : 0) - (rng() < 0.25 ? 1 : 0);
  }
  const out: Job[] = [];
  const left = [...pool];
  while (out.length < n && left.length) {
    const k = left.splice(Math.floor(rng() * left.length), 1)[0];
    out.push({ id: c.seq++, club: k.id, name: k.name, logo: k.logo, league: k.league, ovr: Math.round(k.ovr) });
  }
  return out;
}

// ───────────── Direção ─────────────

/** O lugar que a direção pede, pela força do clube entre os da liga. */
export function objectiveOf(rank: number, teams: number) {
  if (rank === 1) return 1;
  if (rank <= 4) return 4;
  if (rank <= 8) return 8;
  if (rank <= teams / 2 + 2) return Math.ceil(teams / 2);
  return teams - 3;
}
export function objectiveText(obj: number, teams: number) {
  if (obj === 1) return 'Ganhar o campeonato';
  if (obj <= 4) return `Acabar nos ${obj} primeiros`;
  if (obj >= teams - 3) return 'Evitar a descida';
  return `Acabar nos ${obj} primeiros`;
}
export const START_TRUST = 60;
export const trustLabel = (t: number) => (t >= 80 ? 'Total' : t >= 60 ? 'Boa' : t >= 40 ? 'Morna' : t >= 20 ? 'Fraca' : 'Por um fio');

/**
 * Orçamentos do clube, pelo valor dos 16 melhores do plantel. Com `prev` (a referência da temporada anterior) a
 * referência só anda 30% para o novo valor: comprar caro não faz a direção dar logo mais (nem vender a tirar).
 */
export function budgetsOf(squad: CPlayer[], prev?: number) {
  const top = [...squad].sort((a, b) => b.o - a.o).slice(0, 16);
  const now = Math.max(0.5e6, squadValue(top) * 0.15);
  const base = roundMoney(prev ? prev * 0.7 + now * 0.3 : now);
  return { base, budget: base, wageCap: Math.round((wagesOf(squad) * 1.12) / 500) * 500 };
}

/** Quanto do dinheiro que sobrou fica para a temporada seguinte (o resto volta para as contas do clube). */
export const CARRY = 0.5;

// ───────────── Janelas ─────────────

/** Jornadas do campeonato já jogadas. */
export function roundsPlayed(s: SeasonData) {
  let n = 0;
  for (let i = 0; i < s.day && i < s.cal.length; i++) if (s.cal[i].c === 'lg') n++;
  return n;
}
/** Mercado aberto: antes da 3.ª jornada, à volta da 2.ª volta e entre temporadas. */
export function windowOpen(c: CareerData) {
  if (c.end) return true;
  const r = roundsPlayed(c.s);
  const half = Math.floor(c.s.lg.fx.length / 2);
  return r < 3 || (r >= half && r < half + 3);
}
export function windowText(c: CareerData) {
  if (c.end) return 'Pré-temporada: mercado aberto';
  const r = roundsPlayed(c.s);
  const half = Math.floor(c.s.lg.fx.length / 2);
  if (r < 3) return `Mercado de verão: fecha à ${3}.ª jornada`;
  if (r < half) return `Mercado fechado: abre à ${half + 1}.ª jornada`;
  if (r < half + 3) return `Mercado de inverno: fecha à ${half + 3}.ª jornada`;
  return 'Mercado fechado até ao fim da temporada';
}

// ───────────── Jogos ─────────────

/** Penalização do cansaço no OVR de um jogo. */
export const fatigue = (fit: number) => Math.round((100 - fit) * 0.1);
export const available = (p: CPlayer) => p.inj === 0;

/** O jogador do plantel como entra no simulador: com o cansaço e com o clube da carreira (entrosamento). */
export function asPlayer(p: CPlayer, club: CareerClub): Player {
  const k = fatigue(p.fit);
  return {
    id: p.id,
    name: p.n,
    photo: p.ph,
    nat: p.nat,
    natCode: p.nc,
    age: p.age,
    clubId: club.id,
    club: club.name,
    clubLogo: club.logo,
    league: club.league,
    pos: p.pos,
    ovr: p.o - k,
    attrs: p.at.map((x) => x - k),
    rarity: rarityOf(p.o),
    stats: null,
  };
}

/**
 * Recuperação de uma data para a seguinte: recupera-se mais quanto mais cansado se está. Quem joga tudo assenta perto
 * dos 75% (−2/−3 no jogo; os veteranos perto dos 65%); quem descansa volta aos 100% em três ou quatro datas.
 * (Antes só se recuperava nas datas sem jogo: numa época com Taça e Europa os titulares acabavam todos nos 20%.)
 */
const recover = (fit: number) => clamp(Math.round(fit + (100 - fit) * 0.3 + 2), 0, 100);

/** Depois de um jogo: os titulares cansam-se (mais os veteranos), alguns lesionam-se; todos recuperam até à data seguinte. */
export function afterMatch(c: CareerData, starters: number[], rng: Rng, events = 1) {
  const on = new Set(starters);
  const hurt: CPlayer[] = [];
  for (const p of c.squad) {
    if (on.has(p.id)) {
      p.apps++;
      const risk = p.fit < 60 ? 0.035 : 0.012;
      p.fit = clamp(p.fit - (12 + Math.floor(rng() * 5)) - (p.age >= 31 ? 4 : 0), 20, 100);
      if (rng() < risk) {
        p.inj = 1 + Math.floor(rng() * 6);
        hurt.push(p);
      }
    } else if (p.inj > 0) p.inj = Math.max(0, p.inj - events);
    for (let i = 0; i < events; i++) p.fit = recover(p.fit);
  }
  return hurt;
}

/** Recuperação nas datas em que o clube não joga (as que `advance` passou à frente). */
export function rest(c: CareerData, events: number) {
  if (events <= 0) return;
  for (const p of c.squad) {
    for (let i = 0; i < events; i++) p.fit = recover(p.fit);
    if (p.inj > 0) p.inj = Math.max(0, p.inj - events);
  }
}

/**
 * Confiança depois de um jogo do campeonato: conta o resultado contra o que era de esperar pela força dos dois onzes
 * (perder com o líder quase não pesa; perder com o último pesa muito). Numa época dentro do esperado fica igual.
 */
export function trustAfter(trust: number, o: 'W' | 'D' | 'L', myOvr: number, oppOvr: number) {
  const expected = clamp(0.5 + (myOvr - oppOvr) * 0.025, 0.15, 0.85);
  const score = o === 'W' ? 1 : o === 'D' ? 0.5 : 0;
  return clamp(Math.round((trust + (score - expected) * 6) * 10) / 10, 0, 100);
}

/** Jogadores no último ano de contrato (saem a custo zero no fim da temporada se não renovarem). */
export const expiring = (c: CareerData) => c.squad.filter((p) => p.until <= c.num);

// ───────────── Propostas dos outros clubes ─────────────

/**
 * Com o mercado aberto, de vez em quando um clube mais forte quer um dos teus. Os melhores atraem mais propostas;
 * o preço anda à volta do valor (às vezes bem acima).
 */
export function maybeOffer(c: CareerData, rng: Rng): Offer | null {
  if (!windowOpen(c) || c.offers.length >= MAX_OFFERS || rng() >= 0.35) return null;
  const taken = new Set(c.offers.map((o) => o.pid));
  const cand = c.squad.filter((p) => !taken.has(p.id) && p.inj === 0 && !p.loan);
  if (!cand.length) return null;
  const w = cand.map((p) => 1.15 ** (p.o - 60));
  let x = rng() * w.reduce((a, b) => a + b, 0);
  let p = cand[0];
  for (let i = 0; i < cand.length; i++) if ((x -= w[i]) <= 0) {
    p = cand[i];
    break;
  }
  const clubs = Object.values(c.s.clubs).filter((k) => k.id !== c.club.id && k.ovr >= p.o - 3);
  const pool = clubs.length ? clubs : Object.values(c.s.clubs);
  if (!pool.length) return null;
  const k = pool[Math.floor(rng() * pool.length)];
  const fee = roundMoney(valueOf(p.o, p.age, p.pot) * (0.8 + rng() * 0.4));
  return { id: c.seq++, pid: p.id, club: k.id, name: k.name, logo: k.logo, fee, exp: c.s.day + 4 };
}

/** Propostas que caducaram (passou a data ou fechou o mercado). */
export function dropStale(c: CareerData) {
  const open = windowOpen(c);
  const ids = new Set(c.squad.map((p) => p.id));
  c.offers = c.offers.filter((o) => open && o.exp > c.s.day && ids.has(o.pid));
}

export function addNews(c: CareerData, t: News['t'], m: string) {
  c.news.unshift({ s: c.num, d: c.s.day, t, m });
  if (c.news.length > NEWS_KEEP) c.news.length = NEWS_KEEP;
}

// ───────────── Formação ─────────────

const FIRST = ['Tiago', 'Rodrigo', 'Diogo', 'Afonso', 'Gonçalo', 'Duarte', 'Martim', 'Rafael', 'Tomás', 'Henrique', 'Lucas', 'Gabriel', 'Simão', 'Vasco', 'Salvador', 'Miguel', 'Leandro', 'Rúben', 'Nuno', 'Bernardo', 'Kevin', 'Yanis', 'Mateo', 'Luka', 'Noah', 'Adam', 'Iker', 'Leon'];
const LAST = ['Silva', 'Costa', 'Ferreira', 'Pereira', 'Almeida', 'Carvalho', 'Ribeiro', 'Lopes', 'Teixeira', 'Moreira', 'Correia', 'Mendes', 'Nunes', 'Soares', 'Vieira', 'Monteiro', 'Cardoso', 'Rocha', 'Neves', 'Pinto', 'Fonseca', 'Barros', 'Matos', 'Brito', 'Sousa', 'Lima', 'Reis', 'Faria'];
const YOUTH_POS: Pos[] = ['GR', 'DEF', 'DEF', 'MED', 'MED', 'MED', 'AV', 'AV'];

/** Um miúdo da formação: OVR baixo, muito potencial, salário mínimo e contrato longo. */
export function youthPlayer(c: CareerData, rng: Rng, pos?: Pos): CPlayer {
  const id = -(c.seq++);
  const p = pos ?? YOUTH_POS[Math.floor(rng() * YOUTH_POS.length)];
  const o = 48 + Math.floor(rng() * 11);
  const pot = Math.min(90, o + 10 + Math.floor(rng() ** 1.8 * 24));
  const base = (k: number) => clamp(Math.round(o + (rng() - 0.5) * 12 + k), 25, 95);
  const at =
    p === 'GR'
      ? [base(4), base(2), base(0), base(-2), base(0)]
      : p === 'DEF'
        ? [base(-8), base(-2), base(8), base(2), base(4)]
        : p === 'MED'
          ? [base(0), base(8), base(0), base(2), base(-2)]
          : [base(8), base(2), base(-10), base(4), base(2)];
  return {
    id,
    n: `${FIRST[Math.floor(rng() * FIRST.length)]} ${LAST[Math.floor(rng() * LAST.length)]}`,
    ph: null,
    pos: p,
    nat: 'Formação',
    nc: null,
    at,
    o,
    age: 17,
    pot,
    wage: 1500,
    until: c.num + 3,
    fit: 100,
    inj: 0,
    apps: 0,
    g: 0,
    in: c.num,
    yth: true,
  };
}

// ───────────── Reservas ─────────────

/**
 * Quantos jogadores de cada posição tem um plantel a sério. O pool do jogo só tem quem já somou minutos na época
 * (os suplentes que nunca jogam, como o segundo e o terceiro guarda-redes, não estão lá), por isso a carreira
 * completa o plantel com reservas até estes números.
 */
export const SQUAD_SHAPE: Record<Pos, number> = { GR: 3, DEF: 8, MED: 8, AV: 5 };

/** Inventado para completar o plantel (os do plantel real têm nome, mas também `rsv`). */
export const isReserve = (p: CPlayer) => p.nat === 'Reserva';

/**
 * Um jogador do fundo do plantel: um pouco abaixo dos piores da posição, contrato curto. Com `real`, é um jogador do
 * plantel verdadeiro do clube que ainda não somou minutos (nome, foto e idade reais, OVR estimado); sem, é inventado.
 */
export function reservePlayer(c: CareerData, rng: Rng, pos: Pos, real?: { id: number; n: string; ph: string | null; age: number | null }): CPlayer {
  const same = c.squad.filter((p) => !p.loan && !p.yth && !p.rsv && !isReserve(p));
  const ref = same.filter((p) => p.pos === pos).map((p) => p.o);
  const all = same.map((p) => p.o).sort((a, b) => a - b);
  // Referência: o pior da posição; sem nenhum, o quartil de baixo do plantel.
  const low = ref.length ? Math.min(...ref) : all.length ? all[Math.floor(all.length / 4)] : 60;
  const age = real?.age ?? 19 + Math.floor(rng() * 13);
  // Os miúdos do plantel principal ainda estão mais longe.
  const o = clamp(low - 1 - Math.floor(rng() * 6) - (age <= 20 ? 3 : 0), 45, 85);
  const p = youthPlayer(c, rng, pos);
  const d = o - p.o;
  return {
    ...p,
    ...(real ? { id: real.id, n: real.n, ph: real.ph, nat: '' } : { nat: 'Reserva' }),
    o,
    at: p.at.map((x) => clamp(x + d, 25, 95)),
    age,
    pot: real ? potentialOf(real.id, o, age) : age <= 23 ? Math.min(90, o + Math.floor(rng() * 9)) : o,
    wage: wageOf(o),
    until: c.num + 1 + Math.floor(rng() * (real ? 3 : 2)),
    in: 0,
    yth: undefined,
    rsv: true,
  };
}

/**
 * Junta ao plantel os jogadores do plantel real que lá não estão: primeiro os das posições com menos gente, depois os
 * outros, até 28 (sobra espaço para contratar).
 */
export function addRealSquad(c: CareerData, real: { id: number; n: string; ph: string | null; age: number | null; pos: Pos }[], rng: Rng): number {
  const have = new Set([...c.squad, ...(c.away ?? [])].map((p) => p.id));
  const left = real.filter((r) => !have.has(r.id));
  const count = (pos: Pos) => c.squad.filter((p) => p.pos === pos && !p.loan).length;
  let n = 0;
  for (const short of [true, false])
    for (const r of [...left]) {
      if (c.squad.length >= SQUAD_MAX - 2) return n;
      if (short && count(r.pos) >= SQUAD_SHAPE[r.pos]) continue;
      c.squad.push(reservePlayer(c, rng, r.pos, r));
      left.splice(left.indexOf(r), 1);
      n++;
    }
  return n;
}

/**
 * Notas da EA no plantel: os jogadores reais (não os da formação nem os inventados) que se encontram na EA ficam com o
 * OVR e os atributos de lá, e o potencial anda o mesmo. Com `shift`, os que não se encontram andam a média do que os
 * outros andaram (para ficarem na mesma escala). Devolve quantos se encontraram.
 */
export function eaSquad(c: CareerData, idx: EaIndex, shift = false): number {
  const all = [...c.squad, ...(c.away ?? [])];
  const real = all.filter((p) => p.id > 0 && !p.yth && !isReserve(p));
  const found = matchEa(real.map((p) => ({ id: p.id, name: p.n, age: p.age, club: c.club.id })), idx);
  const ds: number[] = [];
  for (const p of real) {
    const r = found.get(p.id);
    if (!r) continue;
    const d = r.o - p.o;
    ds.push(d);
    Object.assign(p, eaRating(r, p.pos, p.o, p.at));
    p.pot = Math.max(p.o, Math.min(95, p.pot + d));
  }
  if (shift && ds.length) {
    const d = Math.round(ds.reduce((a, b) => a + b, 0) / ds.length);
    if (d)
      for (const p of all) {
        if (found.has(p.id) && p.id > 0) continue;
        p.o = clamp(p.o + d, 40, 95);
        p.at = p.at.map((x) => clamp(x + d, 25, 99));
        p.pot = Math.max(p.o, Math.min(95, p.pot + d));
      }
  }
  return ds.length;
}

/** Completa o plantel com reservas até ao `SQUAD_SHAPE` de cada posição (sem passar o máximo do plantel). */
export function fillSquad(c: CareerData, rng: Rng): number {
  let n = 0;
  for (const pos of ['GR', 'DEF', 'MED', 'AV'] as Pos[]) {
    let have = c.squad.filter((p) => p.pos === pos && !p.loan).length;
    while (have < SQUAD_SHAPE[pos] && c.squad.length < SQUAD_MAX) {
      c.squad.push(reservePlayer(c, rng, pos));
      have++;
      n++;
    }
  }
  c.filled = true;
  return n;
}

// ───────────── Onze ─────────────

/** O onze que vai a jogo: o escolhido, sem lesionados; os lugares vazios preenchem-se com os melhores disponíveis. */
export function pickXI(c: CareerData, slots: Pos[], penalty: (n: Pos, s: Pos) => number): (CPlayer | null)[] {
  const by = new Map(c.squad.map((p) => [p.id, p]));
  const used = new Set<number>();
  const out: (CPlayer | null)[] = slots.map((_, i) => {
    const id = c.xi[i];
    const p = id == null ? undefined : by.get(id);
    if (!p || !available(p) || used.has(p.id)) return null;
    used.add(p.id);
    return p;
  });
  const free = () => c.squad.filter((p) => available(p) && !used.has(p.id));
  const eff = (p: CPlayer) => p.o - fatigue(p.fit);
  for (let i = 0; i < 11; i++) {
    if (out[i]) continue;
    let best: CPlayer | null = null;
    let bv = -Infinity;
    for (const p of free()) {
      const v = eff(p) - penalty(p.pos, slots[i]) * (p.pos === slots[i] ? 0 : 1);
      if (v > bv) {
        bv = v;
        best = p;
      }
    }
    if (best) {
      out[i] = best;
      used.add(best.id);
    }
  }
  return out;
}

// ───────────── Fim da temporada ─────────────

const TROPHY = { cup: 'Taça', ucl: 'Liga dos Campeões', uel: 'Liga Europa', uecl: 'Liga Conferência' } as const;

/** Balanço da temporada: lugar, troféus, prémio da direção e confiança. */
export function closeSeason(c: CareerData, cupName: string): SeasonSummary {
  const s = c.s;
  const e = s.end!;
  const teams = s.lg.teams.length;
  const trophies: string[] = [];
  if (e.pos === 1) trophies.push('Campeonato');
  if (e.cup === ME) trophies.push(cupName);
  for (const k of ['ucl', 'uel', 'uecl'] as const) if (e[k] === ME) trophies.push(TROPHY[k]);
  // O dinheiro para o mercado da temporada seguinte: entre 40% e 80% da referência pelo lugar, mais os troféus; menos
  // um quarto se o objetivo falhou. Do que sobrou fica no máximo metade da referência (antes somava-se tudo, e um
  // grande ficava com mais de uma referência e meia por ano, a crescer sem fim).
  const met = e.pos <= c.obj;
  let prize = c.base * (0.4 + (0.4 * (teams - e.pos)) / Math.max(1, teams - 1));
  if (e.cup === ME) prize += c.base * 0.1;
  if (s.myEuro) prize += c.base * 0.1;
  if (e.ucl === ME) prize += c.base * 0.4;
  else if (e.uel === ME || e.uecl === ME) prize += c.base * 0.2;
  if (!met) prize *= 0.75;
  prize = roundMoney(prize);
  let trust = c.trust;
  if (met) trust += e.pos === 1 ? 25 : 15;
  else trust -= 8 * (e.pos - c.obj);
  trust += 10 * trophies.filter((t) => t !== 'Campeonato').length;
  c.trust = clamp(trust, 0, 100);
  c.budget = Math.min(c.budget, roundMoney(c.base * CARRY)) + prize;
  const top = [...c.squad].sort((a, b) => b.g - a.g)[0];
  return { num: c.num, league: s.league, pos: e.pos, teams, obj: c.obj, met, trophies, prize, trust: c.trust, scorer: top && top.g ? { n: top.n, g: top.g } : null, club: c.club.name, logo: c.club.logo };
}

/**
 * Passagem de temporada: os jogadores evoluem (os novos sobem pelo potencial e pelos jogos, os veteranos descem),
 * fazem anos, alguns retiram-se, os contratos acabados saem e a formação lança dois miúdos.
 */
export function growSquad(c: CareerData, rng: Rng) {
  // Os emprestados por outros clubes voltam lá; os meus que estavam fora voltam (jogaram quase sempre).
  const back = c.squad.filter((p) => p.loan).map((p) => p.n);
  const home: CPlayer[] = (c.away ?? []).map(({ to: _to, ...p }) => p);
  const returned = home.map((p) => p.n);
  const lent = new Set(home.map((p) => p.id));
  c.squad = [...c.squad.filter((p) => !p.loan), ...home];
  c.away = [];
  const games = Math.max(1, ...c.squad.map((p) => p.apps));
  const gone: string[] = [];
  const left: string[] = [];
  const keep: CPlayer[] = [];
  for (const p of c.squad) {
    const play = lent.has(p.id) ? 0.85 : clamp(p.apps / games, 0.15, 1);
    let d = 0;
    if (p.age <= 23) d = Math.round(Math.max(0, p.pot - p.o) * 0.22 * (0.5 + play) + (rng() * 2 - 1));
    else if (p.age <= 29) d = Math.round(rng() * 2 - 1) + (p.o < p.pot ? 1 : 0);
    else if (p.age <= 31) d = -Math.floor(rng() * 3);
    else d = -1 - Math.floor(rng() * 4);
    d = clamp(d, -5, 6);
    if (p.o + d > p.pot && d > 0) d = Math.max(0, p.pot - p.o);
    p.o = clamp(p.o + d, 40, 95);
    p.at = p.at.map((x) => clamp(x + d, 20, 99));
    p.age++;
    if (p.pot < p.o) p.pot = p.o;
    p.apps = 0;
    p.g = 0;
    p.fit = 100;
    p.inj = 0;
    const retire = p.age >= 38 || (p.age >= 35 && rng() < 0.25 + (70 - Math.min(70, p.o)) * 0.05);
    if (retire) gone.push(p.n);
    else if (p.until < c.num) left.push(p.n);
    else keep.push(p);
  }
  c.squad = keep;
  const youth: string[] = [];
  const room = SQUAD_MAX - c.squad.length;
  const n = Math.min(room, Math.max(2, SQUAD_MIN - c.squad.length));
  for (let i = 0; i < n; i++) {
    const gks = c.squad.filter((p) => p.pos === 'GR').length;
    const y = youthPlayer(c, rng, gks < 2 ? 'GR' : undefined);
    c.squad.push(y);
    youth.push(y.n);
  }
  return { gone, left, youth, back, returned };
}

/** Lugar de cada clube da liga pela força (1 = o mais forte), para o objetivo da direção. */
export function strengthRank(s: SeasonData, myOvr: number) {
  const ovr = (id: number) => (id === ME ? myOvr : (s.clubs[id]?.ovr ?? 60));
  return [...s.lg.teams].sort((a, b) => ovr(b) - ovr(a)).indexOf(ME) + 1;
}

/** Europa da primeira temporada: a que o clube teria pela força entre os da liga. */
export function firstEuro(league: number, rank: number): EuroComp | null {
  return isEuropean(league) ? euroZone(league, rank) : null;
}

/** Lugar atual na liga. */
export const leaguePos = (s: SeasonData) => table(s.lg.teams, s.lg.fx).findIndex((r) => r.id === ME) + 1;

/** Euros por extenso curto: 1,2 M€, 850 mil €. */
export function money(v: number) {
  const a = Math.abs(v);
  const sign = v < 0 ? '−' : '';
  if (a >= 1e6) return `${sign}${(a / 1e6).toLocaleString('pt-PT', { maximumFractionDigits: a >= 1e8 ? 0 : 1 })} M€`;
  if (a >= 1e3) return `${sign}${Math.round(a / 1e3).toLocaleString('pt-PT')} mil €`;
  return `${sign}${Math.round(a)} €`;
}
