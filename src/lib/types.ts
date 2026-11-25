export type BetStatus = 'pending' | 'green' | 'red' | 'half_green' | 'half_red' | 'void' | 'cashout';
export type BetType = 'single' | 'multiple' | 'betbuilder' | 'player';
export type ListKind = 'bookmaker' | 'strategy' | 'competition' | 'market';

export interface Profile {
  id: string;
  nickname: string | null;
  favorite_team: string | null;
  favorite_league: string | null;
  is_public: boolean;
  display_mode: 'eur' | 'units';
  unit_value: number;
  onboarded: boolean;
  pro_until: string | null;
  /** Plano pago (o webhook do Stripe escreve-o); PRO ativo sem plano = acesso dado à mão (conta como ELITE). */
  pro_plan?: PaidPlan | null;
  /** A subscrição foi cancelada: o acesso acaba nesta data e já não renova. */
  pro_cancel_at?: string | null;
  stripe_customer_id: string | null;
  telegram_chat_id: number | null;
  telegram_link_code: string | null;
  /** Casa das odds (ID da API-Football); null/ausente = Betano. */
  odds_bookmaker?: number | null;
  /** Mercados predefinidos que o utilizador tirou das sugestões (Definições). */
  hidden_markets?: string[] | null;
  /** Administrador (páginas internas: tráfego, tips do modelo). Só a base de dados o pode ligar. */
  is_admin?: boolean;
  created_at?: string;
}

/** Ligas, equipas e jogos usam o ID da API-Football; mercados e desportos usam `textRef(nome)`. */
export type FavKind = 'league' | 'team' | 'fixture' | 'market' | 'sport';

/** ID numérico estável para favoritos de texto (mercados, desportos): hash do nome sem acentos nem maiúsculas. */
export function textRef(s: string) {
  const t = s.normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase();
  let h = 0;
  for (let i = 0; i < t.length; i++) h = (Math.imul(31, h) + t.charCodeAt(i)) | 0;
  return (h & 0x7fffffff) || 1;
}
export interface Favorite {
  id: string;
  kind: FavKind;
  ref_id: number;
  name: string;
  logo: string | null;
}

export const isPro = (p: Pick<Profile, 'pro_until'> | null | undefined) => Boolean(p?.pro_until && new Date(p.pro_until) > new Date());

export type PaidPlan = 'pro' | 'master' | 'elite';
export const PLAN_NAME: Record<PaidPlan, string> = { pro: 'PRO', master: 'MASTER', elite: 'ELITE' };
const RANK: Record<PaidPlan, number> = { pro: 1, master: 2, elite: 3 };
/** Plano ativo (null = gratuito). */
export const planOf = (p: Pick<Profile, 'pro_until' | 'pro_plan'> | null | undefined): PaidPlan | null => (isPro(p) ? (p?.pro_plan ?? 'elite') : null);
/** 0 gratuito, 1 PRO, 2 MASTER, 3 ELITE (admins = 3). Igual a `plan_rank()` na base de dados. */
export const planRank = (p: Pick<Profile, 'pro_until' | 'pro_plan' | 'is_admin'> | null | undefined) => {
  if (p?.is_admin) return 3;
  const k = planOf(p);
  return k ? RANK[k] : 0;
};

export interface Bankroll {
  id: string;
  name: string;
  initial_amount: number;
  goal: number | null;
  created_at: string;
}

export interface Movement {
  id: string;
  bankroll_id: string;
  kind: 'deposit' | 'withdraw';
  amount: number;
  happened_on: string;
  note: string | null;
}

export interface Bet {
  id: string;
  bankroll_id: string;
  event_date: string;
  sport: string;
  competition: string | null;
  home: string | null;
  away: string | null;
  /** Logos guardados ao registar (as apostas antigas não os têm). */
  home_logo?: string | null;
  away_logo?: string | null;
  market: string | null;
  selection: string | null;
  player: string | null;
  odd: number;
  stake: number;
  bookmaker: string | null;
  strategy: string | null;
  bet_type: BetType;
  moment: 'pre' | 'live';
  status: BetStatus;
  cashout_amount: number | null;
  note: string | null;
  /** Jogos de uma múltipla (as apostas antigas só têm a descrição em `selection`). */
  legs?: BetLeg[] | null;
  profit: number;
  created_at: string;
}

/** Um jogo de uma múltipla. */
export interface BetLeg {
  competition?: string | null;
  home: string;
  away: string;
  home_logo?: string | null;
  away_logo?: string | null;
  market: string;
  moment?: 'pre' | 'live';
  odd: number;
  date?: string | null;
}

/** Odd total de uma múltipla: as odds multiplicam-se (1.28 × 1.36 = 1.74), não se somam. */
export const legsOdd = (legs: Pick<BetLeg, 'odd'>[]) => (legs.length && legs.every((l) => l.odd > 1) ? Math.round(legs.reduce((a, l) => a * l.odd, 1) * 100) / 100 : 0);

/** Mercados de uma equipa (golos, cantos e cartões só dessa equipa), para as sugestões quando há equipas escolhidas. */
export function teamMarkets(...teams: (string | null | undefined)[]): string[] {
  const out: string[] = [];
  for (const t of teams.map((x) => x?.trim()).filter(Boolean) as string[]) {
    out.push(
      `Vitória ${t}`,
      `${t} marca`,
      `Over 0.5 golos ${t}`,
      `Over 1.5 golos ${t}`,
      `Over 2.5 golos ${t}`,
      `Under 0.5 golos ${t}`,
      `Under 1.5 golos ${t}`,
      `Under 2.5 golos ${t}`,
      `Over 3.5 cantos ${t}`,
      `Over 4.5 cantos ${t}`,
      `Over 1.5 cartões ${t}`,
    );
  }
  return out;
}

export type BetInput = Omit<Bet, 'id' | 'profit' | 'created_at'>;

export type Moment = Bet['moment'];
export const MOMENT_LABEL: Record<Moment, string> = { pre: 'PRE', live: 'LIVE' };
/** Pré-jogo a azul, ao vivo a amarelo: etiqueta do mercado e risco/fundo da linha na Banca. */
export const MOMENT_STYLE: Record<Moment, { tag: string; row: string; stripe: string }> = {
  pre: { tag: 'bg-pre/15 text-pre', row: 'bg-pre/[0.05] hover:bg-pre/[0.09]', stripe: 'shadow-[inset_3px_0_0_#38A3FF]' },
  live: { tag: 'bg-amber/15 text-amber', row: 'bg-amber/[0.05] hover:bg-amber/[0.09]', stripe: 'shadow-[inset_3px_0_0_#F5B300]' },
};

/**
 * Tira um "PRE |", "PRE -", "LIVE:" (ou "Ao vivo -") escrito à mão no início do mercado e passa-o para o momento.
 * Assim as apostas antigas, registadas com o prefixo no texto, ficam com a cor certa na Banca.
 */
export function splitMarket(market: string | null | undefined, moment: Moment): { market: string; moment: Moment } {
  const m = /^\s*(pr[eé](?:[- ]?(?:jogo|live|match))?|live|ao vivo)\s*[|\-–—:·]\s*/i.exec(market ?? '');
  if (!m) return { market: market ?? '', moment };
  return { market: (market ?? '').slice(m[0].length), moment: /^(live|ao vivo)$/i.test(m[1]) ? 'live' : 'pre' };
}

export interface ListItem {
  id: string;
  kind: ListKind;
  name: string;
}

export const STATUS_LABEL: Record<BetStatus, string> = {
  pending: 'Pendente',
  green: 'Ganha',
  red: 'Perdida',
  half_green: '½ Ganha',
  half_red: '½ Perdida',
  void: 'Anulada',
  cashout: 'Cashout',
};

export const STATUS_STYLE: Record<BetStatus, string> = {
  pending: 'bg-wait-soft text-wait',
  green: 'bg-win-soft text-win',
  half_green: 'bg-win-soft text-win',
  red: 'bg-loss-soft text-loss',
  half_red: 'bg-loss-soft text-loss',
  void: 'bg-white/[0.06] text-sub',
  cashout: 'bg-amber-soft text-amber',
};

export const BET_TYPE_LABEL: Record<BetType, string> = {
  single: 'Simples',
  multiple: 'Múltipla',
  betbuilder: 'BetBuilder',
  player: 'Jogador',
};

export const DEFAULT_MARKETS = [
  'Resultado (1X2)', 'Dupla hipótese', 'Over 0.5', 'Over 1.5', 'Over 2.5', 'Under 2.5', 'Under 3.5',
  'Ambas marcam', 'Ambas não marcam', 'Handicap asiático', 'Empate anula', 'Cantos', 'Cartões',
  'Over 0.5 HT', 'Resultado HT', 'Golo do jogador', 'Remates do jogador',
];

/** Predefinidos que continuam nas sugestões (o utilizador pode tirá-los nas Definições). */
export const visibleDefaultMarkets = (p: Pick<Profile, 'hidden_markets'> | null | undefined) => {
  const hidden = new Set(p?.hidden_markets ?? []);
  return DEFAULT_MARKETS.filter((m) => !hidden.has(m));
};

export const SPORTS: Record<string, string> = {
  football: 'Futebol',
  basketball: 'Basquetebol',
  tennis: 'Ténis',
  other: 'Outro',
};
