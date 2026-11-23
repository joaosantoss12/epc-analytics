// Odds das casas via API-Football, sempre de UMA casa (a escolhida nas Definições).
// Pedir só essa casa (`bookmaker`) também encolhe as respostas: menos páginas, menos pedidos.
import { useData } from '../context/DataContext';
import { football, periodDays, seasonFor, type ApiResult, type OddsEntry, type Period } from './football';
import { lineKey } from './poisson';

/** Casas disponíveis na API-Football (GET /odds/bookmakers). */
export const BOOKMAKERS: { id: number; name: string; pt?: boolean }[] = [
  { id: 32, name: 'Betano', pt: true },
  { id: 6, name: 'Bwin', pt: true },
  { id: 8, name: 'Bet365' },
  { id: 4, name: 'Pinnacle' },
  { id: 3, name: 'Betfair' },
  { id: 11, name: '1xBet' },
  { id: 16, name: 'Unibet' },
  { id: 7, name: 'William Hill' },
  { id: 21, name: '888Sport' },
  { id: 24, name: 'Betway' },
  { id: 26, name: 'Betsson' },
  { id: 34, name: 'Superbet' },
  { id: 1, name: '10Bet' },
  { id: 2, name: 'Marathonbet' },
  { id: 5, name: 'SBO' },
  { id: 9, name: 'Dafabet' },
  { id: 10, name: 'Ladbrokes' },
  { id: 12, name: 'BetFred' },
  { id: 13, name: '188Bet' },
  { id: 15, name: 'Interwetten' },
  { id: 17, name: '5Dimes' },
  { id: 18, name: 'Intertops' },
  { id: 19, name: 'Bovada' },
  { id: 20, name: 'Betcris' },
  { id: 22, name: 'Tipico' },
  { id: 23, name: 'Sportingbet' },
  { id: 25, name: 'Expekt' },
  { id: 27, name: 'NordicBet' },
  { id: 28, name: 'ComeOn' },
  { id: 30, name: 'Netbet' },
  { id: 33, name: 'Fonbet' },
  { id: 36, name: 'BetVictor' },
];
export const DEFAULT_BOOKMAKER = 32;
export const bookmakerName = (id: number) => BOOKMAKERS.find((b) => b.id === id)?.name ?? `Casa ${id}`;

/** Casa escolhida pelo utilizador (a predefinida se ainda não escolheu). */
export function useBookmaker() {
  const { profile } = useData();
  const id = profile?.odds_bookmaker ?? DEFAULT_BOOKMAKER;
  // `label`: o que se mostra no ecrã. Não publicitamos casas: o nome real só aparece nas Definições.
  return { id, name: bookmakerName(id), label: 'Casa' };
}

/** Apostas de linha (Over/Under X.5) → prefixo da chave de mercado (golos do jogo não têm prefixo: `over_2_5`). */
const LINE_BETS: Record<string, string> = {
  'goals over/under': '',
  'goals over/under first half': 'h1_',
  'goals over/under - second half': 'h2_',
  'total - home': 'home_',
  'total - away': 'away_',
  'corners over under': 'corners_',
  'total corners (1st half)': 'corners1h_',
  'home corners over/under': 'hcorners_',
  'away corners over/under': 'acorners_',
  'cards over/under': 'cards_',
  'home team total cards': 'hcards_',
  'away team total cards': 'acards_',
  'total shotongoal': 'sot_',
  'home total shotongoal': 'hsot_',
  'away total shotongoal': 'asot_',
};

const SIDE: Record<string, string> = { Home: 'home', Draw: 'draw', Away: 'away' };
/** Vencedor e "ambas marcam" de cada parte → prefixo. */
const HALF_WINNER: Record<string, string> = { 'first half winner': 'h1_', 'second half winner': 'h2_' };
const HALF_BTTS: Record<string, string> = { 'both teams score - first half': 'h1_', 'both teams to score - second half': 'h2_', 'both teams score - second half': 'h2_' };
const ASIAN: Record<string, string> = { 'asian handicap': '', 'asian handicap first half': 'h1', 'asian handicap (1st half)': 'h1', 'asian handicap (2nd half)': 'h2', 'asian handicap second half': 'h2' };
const SCORER: Record<string, string> = { 'home anytime goal scorer': 'home', 'away anytime goal scorer': 'away' };

/** Converte a aposta da casa para a chave de mercado do modelo. */
export function marketKey(bet: string, value: string): string | null {
  const b = bet.toLowerCase();
  if (b === 'match winner') return { Home: 'home', Draw: 'draw', Away: 'away' }[value] ?? null;
  if (b === 'both teams score') return value === 'Yes' ? 'btts_yes' : value === 'No' ? 'btts_no' : null;
  if (b === 'double chance') return { 'Home/Draw': '1X', 'Draw/Away': 'X2', 'Home/Away': '12' }[value] ?? null;
  if (HALF_WINNER[b]) return SIDE[value] ? `${HALF_WINNER[b]}${SIDE[value]}` : null;
  if (HALF_BTTS[b]) return value === 'Yes' ? `${HALF_BTTS[b]}btts_yes` : value === 'No' ? `${HALF_BTTS[b]}btts_no` : null;
  // "Home/Away" é o resultado sem empate (empate devolve a aposta).
  if (b === 'home/away') return value === 'Home' ? 'dnb_home' : value === 'Away' ? 'dnb_away' : null;
  if (b === 'home win both halves' || b === 'away win both halves') return value === 'Yes' ? (b.startsWith('home') ? 'wb_home' : 'wb_away') : null;
  if (ASIAN[b] != null) {
    // A API escreve a linha do ponto de vista da casa: "Away -0.5" é a equipa de fora com +0.5. Só linhas .5.
    const m = /^(Home|Away) ([+-]?)(\d+)\.5$/.exec(value);
    if (!m) return null;
    const h = (m[2] === '-' ? -1 : 1) * (Number(m[3]) + 0.5) * (m[1] === 'Away' ? -1 : 1);
    return `${ASIAN[b]}ah_${m[1].toLowerCase()}_${h < 0 ? 'm' : 'p'}${lineKey(Math.abs(h))}`;
  }
  if (SCORER[b]) return value.trim() && !/^no /i.test(value) ? `scorer_${SCORER[b]}_${value.trim()}` : null;
  const prefix = LINE_BETS[b];
  if (prefix == null) return null;
  // Só linhas .5 (as inteiras, 9 ou 4, podem ser anuladas e o modelo não as trata).
  const m = /^(Over|Under) (\d+\.5)$/.exec(value);
  return m ? `${prefix}${m[1].toLowerCase()}_${lineKey(Number(m[2]))}` : null;
}

/** Odds de um jogo por chave de mercado (só a casa pedida). */
export function marketOdds(o: OddsEntry | undefined): Record<string, number> {
  const out: Record<string, number> = {};
  for (const bm of o?.bookmakers ?? [])
    for (const bet of bm.bets)
      for (const v of bet.values) {
        const k = marketKey(bet.name, v.value);
        const price = Number(v.odd);
        if (k && price > 1 && out[k] == null) out[k] = price;
      }
  return out;
}

const norm = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z ]/g, ' ')
    .trim();
const surname = (s: string) => norm(s).split(/\s+/).pop() ?? '';

/**
 * Odd de "marca a qualquer momento" de um jogador. A casa e a API escrevem os nomes de forma diferente
 * ("Bukayo Saka" vs "B. Saka"): nome igual ou, sem isso, o apelido, se só houver um jogador com ele nessa equipa.
 */
export function scorerOdd(bo: Record<string, number>, side: 'home' | 'away', name: string): number | undefined {
  const prefix = `scorer_${side}_`;
  return nameOdd(Object.fromEntries(Object.entries(bo).flatMap(([k, v]) => (k.startsWith(prefix) ? [[k.slice(prefix.length), v]] : []))), name);
}

/** Odd de um jogador num mapa nome → odd (como a casa o escreve): nome igual ou o apelido, se só um o tiver. */
export function nameOdd(byName: Record<string, number>, name: string): number | undefined {
  const want = norm(name);
  const last = surname(name);
  const hits: number[] = [];
  for (const [other, v] of Object.entries(byName)) {
    if (norm(other) === want) return v;
    if (last.length > 2 && surname(other) === last) hits.push(v);
  }
  return hits.length === 1 ? hits[0] : undefined;
}

const MAX_PAGES = 3;

async function dayOdds(league: number, date: string, bookmaker: number): Promise<ApiResult<OddsEntry>> {
  const params = { league, season: seasonFor(league), date, bookmaker };
  const first = await football<OddsEntry>('odds', params);
  const total = Math.min(first.paging?.total ?? 1, MAX_PAGES);
  if (total <= 1 || first.error) return first;
  const rest = await Promise.all(Array.from({ length: total - 1 }, (_, i) => football<OddsEntry>('odds', { ...params, page: i + 2 })));
  return { ...first, response: [...first.response, ...rest.flatMap((r) => r.response)] };
}

/** Odds de uma liga em cada dia do período (um pedido por dia; cache de 1h no servidor). */
export async function leagueOdds(league: number, period: Period, bookmaker: number): Promise<ApiResult<OddsEntry>> {
  const all = await Promise.all(periodDays(period).map((d) => dayOdds(league, d, bookmaker)));
  return { ...all[0], response: all.flatMap((r) => r.response), error: all.find((r) => r.error)?.error, stale: all.some((r) => r.stale) };
}

/** Odds de um jogo (1 pedido; cache de 1h no servidor). */
export const fixtureOdds = (fixture: number, bookmaker: number) => football<OddsEntry>('odds', { fixture, bookmaker });

/** Corre `fn` sobre `items` com no máximo `n` pedidos em simultâneo. */
export async function pool<T, R>(items: T[], n: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, worker));
  return out;
}

/** Odds de uma liga só nos dias indicados (os dias em que a liga tem jogos; cache de 1h no servidor). */
export async function leagueOddsOn(league: number, days: string[], bookmaker: number): Promise<ApiResult<OddsEntry>> {
  const all = await pool(days, 3, (d) => dayOdds(league, d, bookmaker));
  return { response: all.flatMap((r) => r.response), error: all.find((r) => r.error)?.error, stale: all.some((r) => r.stale) };
}
