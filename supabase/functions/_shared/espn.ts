// Odds de recurso da ESPN (DraftKings), quando a API-Football não tem ou não responde (plano grátis: 100 pedidos/dia).
// Só 1X2, golos acima/abaixo e handicap. O jogo liga-se pela hora e pelos nomes; o calendário do dia fica em cache.
import { age, read, similar, write } from './cache.ts';

const BASE = 'https://site.api.espn.com/apis/site/v2/sports/soccer';

/** Liga (ID da API-Football) → slug na ESPN. As restantes procuram-se no calendário geral ("all"). */
const SLUG: Record<number, string> = {
  94: 'por.1', 39: 'eng.1', 40: 'eng.2', 45: 'eng.fa', 140: 'esp.1', 141: 'esp.2', 143: 'esp.copa_del_rey',
  135: 'ita.1', 136: 'ita.2', 137: 'ita.coppa_italia', 78: 'ger.1', 79: 'ger.2', 81: 'ger.dfb_pokal', 61: 'fra.1',
  62: 'fra.2', 66: 'fra.coupe_de_france', 88: 'ned.1', 144: 'bel.1', 179: 'sco.1', 197: 'gre.1', 203: 'tur.1',
  128: 'arg.1', 71: 'bra.1', 262: 'mex.1', 253: 'usa.1', 307: 'ksa.1', 169: 'chn.1', 13: 'conmebol.libertadores',
};

type Line = { line?: string | number; odds?: string | number };
type Market = { close?: Line; current?: Line; open?: Line };
interface EspnOdds {
  moneyline?: { home?: Market; away?: Market; draw?: Market };
  total?: { over?: Market; under?: Market };
  pointSpread?: { home?: Market; away?: Market };
}
interface Game {
  ts: number;
  home: string;
  away: string;
  odds: EspnOdds | null;
}

async function get<T>(url: string): Promise<T | null> {
  try {
    const r = await fetch(url, { headers: { Accept: 'application/json', 'User-Agent': 'Stakely/1.0' } });
    if (!r.ok) console.error('espn', r.status, url);
    return r.ok ? ((await r.json()) as T) : null;
  } catch (e) {
    console.error('espn', String(e), url);
    return null;
  }
}

const ymd = (ts: number) => new Date(ts * 1000).toISOString().slice(0, 10).replace(/-/g, '');

async function board(slug: string, day: string): Promise<Game[] | null> {
  const key = `espn:board2?slug=${slug}&day=${day}`;
  const hit = await read(key);
  const today = ymd(Date.now() / 1000) === day;
  if (hit && age(hit) < (today ? 3600 : 3 * 3600)) return hit.data as Game[];
  const res = await get<{
    events?: { date: string; competitions: { competitors: { homeAway: string; team: { displayName: string } }[]; odds?: EspnOdds[] }[] }[];
  }>(`${BASE}/${slug}/scoreboard?dates=${day}${slug === 'all' ? '&limit=1000' : ''}`);
  if (!res) return (hit?.data as Game[]) ?? null;
  const list = (res.events ?? []).map((e) => {
    const c = e.competitions[0];
    const t = c?.competitors ?? [];
    const o = c?.odds?.[0];
    return {
      ts: Date.parse(e.date) / 1000,
      home: t.find((x) => x.homeAway === 'home')?.team.displayName ?? '',
      away: t.find((x) => x.homeAway === 'away')?.team.displayName ?? '',
      odds: o ? { moneyline: o.moneyline, total: o.total, pointSpread: o.pointSpread } : null,
    };
  });
  await write(key, list);
  return list;
}

/** Odd americana ("+150", "-200", "EVEN") → decimal. */
function decimal(v: unknown): number | null {
  const s = String(v ?? '').trim().toUpperCase();
  if (s === 'EVEN') return 2;
  const n = Number(s.replace('+', ''));
  if (!Number.isFinite(n) || n === 0) return null;
  const d = n > 0 ? 1 + n / 100 : 1 + 100 / -n;
  return Math.round(d * 100) / 100;
}
const pick = (m?: Market) => m?.close ?? m?.current ?? m?.open;
const num = (l: unknown) => {
  const n = Number(String(l ?? '').replace(/^[ou]/i, ''));
  return Number.isFinite(n) ? n : null;
};
const signed = (n: number) => (n > 0 ? `+${n}` : String(n));

export interface Bookmaker {
  id: number;
  name: string;
  bets: { id: number; name: string; values: { value: string; odd: string }[] }[];
}

function toBookmaker(o: EspnOdds): Bookmaker | null {
  const bets: Bookmaker['bets'] = [];
  const ml = o.moneyline;
  const h = decimal(pick(ml?.home)?.odds);
  const d = decimal(pick(ml?.draw)?.odds);
  const a = decimal(pick(ml?.away)?.odds);
  if (h && d && a)
    bets.push({ id: 1, name: 'Match Winner', values: [{ value: 'Home', odd: h.toFixed(2) }, { value: 'Draw', odd: d.toFixed(2) }, { value: 'Away', odd: a.toFixed(2) }] });
  const ov = pick(o.total?.over);
  const un = pick(o.total?.under);
  const line = num(ov?.line ?? un?.line);
  const po = decimal(ov?.odds);
  const pu = decimal(un?.odds);
  if (line != null && po && pu)
    bets.push({ id: 5, name: 'Goals Over/Under', values: [{ value: `Over ${line}`, odd: po.toFixed(2) }, { value: `Under ${line}`, odd: pu.toFixed(2) }] });
  const sh = pick(o.pointSpread?.home);
  const sa = pick(o.pointSpread?.away);
  const lh = num(sh?.line);
  const la = num(sa?.line);
  const ph = decimal(sh?.odds);
  const pa = decimal(sa?.odds);
  if (lh != null && la != null && ph && pa)
    bets.push({ id: 4, name: 'Asian Handicap', values: [{ value: `Home ${signed(lh)}`, odd: ph.toFixed(2) }, { value: `Away ${signed(la)}`, odd: pa.toFixed(2) }] });
  return bets.length ? { id: 0, name: 'DraftKings (ESPN)', bets } : null;
}

/** Odds da ESPN para um jogo (hora em epoch s, nomes das equipas, liga da API-Football). */
export async function espnOdds(fx: { ts: number; home: string; away: string; league: number }): Promise<Bookmaker | null> {
  const slugs = SLUG[fx.league] ? [SLUG[fx.league], 'all'] : ['all'];
  // A ESPN agrupa os dias pela hora dos EUA: jogos de madrugada (UTC) podem estar no dia anterior.
  const days = [...new Set([ymd(fx.ts), ymd(fx.ts - 5 * 3600)])];
  for (const slug of slugs)
    for (const day of days) {
      let best: { g: Game; score: number } | null = null;
      for (const g of (await board(slug, day)) ?? []) {
        if (Math.abs(g.ts - fx.ts) > 45 * 60) continue;
        const score = similar(fx.home, g.home) + similar(fx.away, g.away);
        if (score >= 1 && (!best || score > best.score)) best = { g, score };
      }
      if (best) return best.g.odds ? toBookmaker(best.g.odds) : null;
    }
  return null;
}
