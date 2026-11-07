// Lógica dos bots de alertas: o que conta como "bate" num jogo ao vivo e como se liquida o mercado no fim.
// Sem imports de propósito: há uma cópia igual em supabase/functions/_shared/bots.ts (o cron usa essa).
// Ao mudar este ficheiro, copia-o para lá.

/** Filtro de golos: exato ('0', '1', '2'), mínimo ('1+', '2+', '3+') ou máximo ('-1' = 1 ou menos). */
export type GoalChip = 'any' | '0' | '1' | '2' | '-1' | '1+' | '2+' | '3+';
export type DiffChip = 'any' | '0' | '1' | '2+';
export type RedChip = 'any' | '0' | '1+';
export type Period = 'any' | '1h' | 'ht' | '2h';
export type ScoreState = 'any' | 'draw' | 'home' | 'away';

export interface BotConfig {
  period: Period;
  minFrom: number;
  /** 90 = até ao fim (inclui compensação). */
  minTo: number;
  score: ScoreState;
  goals: GoalChip;
  diff: DiffChip;
  goals1h: GoalChip;
  goals2h: GoalChip;
  reds: RedChip;
  /** Como se juntam as condições "Ao vivo": todas (E) ou pelo menos uma (OU). */
  logic: 'and' | 'or';
  silent: boolean;
  /** Minutos até poder voltar a disparar no mesmo jogo; null = só uma vez por jogo. */
  refire: number | null;
}

export const DEFAULT_CONFIG: BotConfig = {
  period: 'any',
  minFrom: 0,
  minTo: 90,
  score: 'any',
  goals: 'any',
  diff: 'any',
  goals1h: 'any',
  goals2h: 'any',
  reds: 'any',
  logic: 'and',
  silent: false,
  refire: null,
};

/** Máximo de disparos no mesmo jogo, mesmo com reenvio ligado. */
export const MAX_FIRES = 5;

export type MarketGroup = 'Aviso' | 'Resultado' | 'Golos';
export const MARKETS: { key: string; label: string; group: MarketGroup }[] = [
  { key: 'none', label: 'Só avisar', group: 'Aviso' },
  { key: 'home', label: 'Vitória casa', group: 'Resultado' },
  { key: 'draw', label: 'Empate', group: 'Resultado' },
  { key: 'away', label: 'Vitória fora', group: 'Resultado' },
  { key: 'next_goal', label: 'Mais um golo', group: 'Golos' },
  { key: 'ht_o05', label: 'Over 0.5 1ª parte', group: 'Golos' },
  { key: '2h_o05', label: 'Over 0.5 2ª parte', group: 'Golos' },
  { key: 'o15', label: 'Over 1.5', group: 'Golos' },
  { key: 'o25', label: 'Over 2.5', group: 'Golos' },
  { key: 'o35', label: 'Over 3.5', group: 'Golos' },
  { key: 'u15', label: 'Under 1.5', group: 'Golos' },
  { key: 'u25', label: 'Under 2.5', group: 'Golos' },
  { key: 'u35', label: 'Under 3.5', group: 'Golos' },
  { key: 'btts', label: 'Ambas marcam', group: 'Golos' },
  { key: 'home_o05', label: 'Casa marca', group: 'Golos' },
  { key: 'away_o05', label: 'Fora marca', group: 'Golos' },
];
export const marketName = (k: string | null | undefined) => MARKETS.find((m) => m.key === k)?.label ?? 'Só avisar';

/** O mínimo de um jogo ao vivo que o avaliador precisa (formato da API-Football). */
export interface LiveGame {
  fixture: { id: number; status: { short: string; elapsed: number | null } };
  league: { id: number };
  goals: { home: number | null; away: number | null };
  score?: { halftime?: { home: number | null; away: number | null } | null };
  events?: { type: string; detail: string }[];
}

export const IN_PLAY = ['1H', 'HT', '2H'];

export function snapshot(f: LiveGame) {
  const h = f.goals.home ?? 0;
  const a = f.goals.away ?? 0;
  const st = f.fixture.status.short;
  const ht = f.score?.halftime;
  const g1 = st === '1H' || ht?.home == null ? h + a : (ht.home ?? 0) + (ht.away ?? 0);
  return {
    status: st,
    minute: f.fixture.status.elapsed ?? 0,
    h,
    a,
    total: h + a,
    g1,
    g2: st === '1H' ? 0 : h + a - g1,
    reds: (f.events ?? []).filter((e) => e.type === 'Card' && e.detail === 'Red Card').length,
  };
}

export function goalOk(v: number, c: GoalChip) {
  if (c === 'any') return true;
  if (c === '-1') return v <= 1;
  if (c.endsWith('+')) return v >= Number(c[0]);
  return v === Number(c);
}

/** As condições "Ao vivo" que estão ligadas, já avaliadas. */
function liveChecks(c: BotConfig, s: ReturnType<typeof snapshot>): boolean[] {
  const out: boolean[] = [];
  if (c.goals !== 'any') out.push(goalOk(s.total, c.goals));
  if (c.diff !== 'any') {
    const d = Math.abs(s.h - s.a);
    out.push(c.diff === '2+' ? d >= 2 : d === Number(c.diff));
  }
  if (c.goals1h !== 'any') out.push(goalOk(s.g1, c.goals1h));
  if (c.goals2h !== 'any') out.push(s.status !== '1H' && s.status !== 'HT' && goalOk(s.g2, c.goals2h));
  if (c.reds !== 'any') out.push(c.reds === '0' ? s.reds === 0 : s.reds >= 1);
  return out;
}

/** O jogo bate no bot agora? Período, minuto e marcador têm de bater sempre; o resto segue E/OU. */
export function matches(cfg: Partial<BotConfig>, leagues: number[], f: LiveGame): boolean {
  const c = { ...DEFAULT_CONFIG, ...cfg };
  if (leagues.length && !leagues.includes(f.league.id)) return false;
  const s = snapshot(f);
  if (!IN_PLAY.includes(s.status)) return false;
  if (c.period === '1h' && s.status !== '1H') return false;
  if (c.period === '2h' && s.status !== '2H') return false;
  if (c.period === 'ht' && s.status !== 'HT') return false;
  if (s.status !== 'HT') {
    if (s.minute < c.minFrom) return false;
    if (c.minTo < 90 && s.minute > c.minTo) return false;
  }
  if (c.score === 'draw' && s.h !== s.a) return false;
  if (c.score === 'home' && s.h <= s.a) return false;
  if (c.score === 'away' && s.a <= s.h) return false;
  const checks = liveChecks(c, s);
  if (!checks.length) return true;
  return c.logic === 'and' ? checks.every(Boolean) : checks.some(Boolean);
}

export type Outcome = 'win' | 'loss' | 'void';

/**
 * Liquida o mercado com o resultado aos 90' (`ft`) e ao intervalo (`ht`).
 * `at` é o marcador no momento do alerta — só "Mais um golo" precisa dele.
 */
export function settle(market: string, ft: { h: number; a: number }, ht: { h: number; a: number }, at: { h: number; a: number }): Outcome | null {
  const t = ft.h + ft.a;
  const ok = (b: boolean): Outcome => (b ? 'win' : 'loss');
  switch (market) {
    case 'home': return ok(ft.h > ft.a);
    case 'draw': return ok(ft.h === ft.a);
    case 'away': return ok(ft.a > ft.h);
    case 'next_goal': return ok(t > at.h + at.a);
    case 'ht_o05': return ok(ht.h + ht.a >= 1);
    case '2h_o05': return ok(t - ht.h - ht.a >= 1);
    case 'o15': return ok(t >= 2);
    case 'o25': return ok(t >= 3);
    case 'o35': return ok(t >= 4);
    case 'u15': return ok(t <= 1);
    case 'u25': return ok(t <= 2);
    case 'u35': return ok(t <= 3);
    case 'btts': return ok(ft.h > 0 && ft.a > 0);
    case 'home_o05': return ok(ft.h > 0);
    case 'away_o05': return ok(ft.a > 0);
    default: return null;
  }
}

const GOAL_TXT: Record<Exclude<GoalChip, 'any'>, string> = {
  '0': '0 golos',
  '1': '1 golo',
  '2': '2 golos',
  '-1': '1 golo ou menos',
  '1+': '1 ou mais golos',
  '2+': '2 ou mais golos',
  '3+': '3 ou mais golos',
};

/** Resumo em frases curtas, para o cartão e a pré-visualização. */
export function describe(cfg: Partial<BotConfig>): { when: string[]; live: string[] } {
  const c = { ...DEFAULT_CONFIG, ...cfg };
  const when: string[] = [];
  if (c.period === 'ht') when.push('Ao intervalo');
  else {
    const p = c.period === '1h' ? '1ª parte' : c.period === '2h' ? '2ª parte' : '';
    const m = c.minFrom === 0 && c.minTo >= 90 ? '' : c.minTo >= 90 ? `a partir do ${c.minFrom}'` : `entre ${c.minFrom}' e ${c.minTo}'`;
    const s = [p, m].filter(Boolean).join(', ');
    when.push(s ? s[0].toUpperCase() + s.slice(1) : 'Qualquer minuto');
  }
  if (c.score === 'draw') when.push('Empatado');
  if (c.score === 'home') when.push('Casa a ganhar');
  if (c.score === 'away') when.push('Fora a ganhar');
  const live: string[] = [];
  if (c.goals !== 'any') live.push(`${GOAL_TXT[c.goals]} no jogo`);
  if (c.diff !== 'any') live.push(c.diff === '0' ? 'Sem diferença no marcador' : `Diferença de ${c.diff === '2+' ? '2 ou mais' : c.diff}`);
  if (c.goals1h !== 'any') live.push(`${GOAL_TXT[c.goals1h]} na 1ª parte`);
  if (c.goals2h !== 'any') live.push(`${GOAL_TXT[c.goals2h]} na 2ª parte`);
  if (c.reds !== 'any') live.push(c.reds === '0' ? 'Sem vermelhos' : 'Com vermelho');
  return { when, live };
}
