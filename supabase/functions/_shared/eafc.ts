// Notas do EA SPORTS FC: a base de dados de ratings do site da EA (sem API oficial). A página das ratings é uma app
// Next.js e o JSON de cada página (`/_next/data/{build}/…/ratings.json`) aceita o filtro de clubes, 100 jogadores de
// cada vez: uma liga são 6 a 8 pedidos, de 7 em 7 dias, com uma pausa entre eles. Nada disto gasta quota da
// API-Football. O `drop-api.ea.com` que o site também usa ainda serve a edição anterior, por isso não serve.
// Cada jogador do pool que se encontre na EA (nome, idade e clube) fica com o OVR e os atributos da EA; os outros
// ficam com o OVR calculado pelas estatísticas. Sem base de dados: quem grava e lê o `api_cache` é o `gamepool.ts`.
import { rarityOf, type Pos } from './gamecore.ts';

/** Liga do jogo (id da API-Football) → grupos de equipas da EA. O Brasileirão quase não existe na EA (só o Bahia):
 * vão também as taças sul-americanas, onde estão os grandes do Brasil. */
export const EA_GROUPS: Record<number, number[]> = {
  94: [308],
  39: [13],
  140: [53],
  135: [31],
  78: [19],
  61: [16],
  88: [10],
  71: [2267, 1003, 1014],
  40: [14],
  144: [4],
  203: [68],
  179: [50],
  197: [63],
  128: [353],
  307: [350],
  253: [39],
  262: [341],
  169: [2012],
  141: [54],
  136: [32],
  79: [20],
  62: [17],
};

/** Jogador da EA, só com o que o jogo usa. */
export interface EaRow {
  i: number;
  f: string;
  l: string;
  c: string | null;
  /** Data de nascimento, AAAA-MM-DD. */
  b: string | null;
  /** Clube na EA. */
  t: number;
  o: number;
  /** Atributos de jogador de campo (ATA, CRI, DEF, FIS) e de guarda-redes (REF, SEG, DIS, LID). */
  a: number[];
  g: number[];
}

export const EA_MS = 7 * 86400_000;
const EA_RETRY_MS = 6 * 3600_000;
const SITE = 'https://www.ea.com';
const PAGE = '/games/ea-sports-fc/ratings';
const TEAMS_PER_CALL = 3;
const PAUSE_MS = 1000;
const HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36',
  Accept: 'application/json,text/html;q=0.9',
  'Accept-Language': 'en',
};
export const eaKey = (league: number) => `game:ea:${league}`;

/** O que o pool guarda sobre a EA no seu `state`. */
export interface EaState {
  /** Id do build da página (muda quando a EA publica o site; aí os pedidos dão 404). */
  build?: string;
  /** Quando foi buscada cada liga (id → ISO). */
  at?: Record<string, string>;
  retryAt?: string;
}

const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));
const wait = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

/** A liga a ir buscar à EA: a primeira (pela ordem de `ids`) que nunca foi buscada ou tem mais de 7 dias. */
export function eaDue(ea: EaState | undefined, ids: number[], now = Date.now()): number | null {
  if (ea?.retryAt && Date.parse(ea.retryAt) > now) return null;
  return ids.find((id) => EA_GROUPS[id] && (!ea?.at?.[id] || now - Date.parse(ea.at[id]) > EA_MS)) ?? null;
}

async function buildId(): Promise<string> {
  const r = await fetch(SITE + PAGE, { headers: HEADERS });
  const html = await r.text();
  const id = /"buildId":"([^"]+)"/.exec(html)?.[1];
  if (!r.ok || !id) throw new Error(`EA: página das ratings sem build (${r.status})`);
  return id;
}

interface EaPage {
  pageProps?: {
    ratingDetails?: { items?: EaItem[]; totalItems?: number };
    ratingsFilters?: { teamGroups?: { id: number | string; teams?: { id: number | string }[] }[] };
  };
}
interface EaItem {
  id: number | string;
  overallRating: number;
  firstName?: string | null;
  lastName?: string | null;
  commonName?: string | null;
  birthdate?: string | null;
  team?: { id?: number | string } | null;
  stats?: Record<string, { value?: number } | undefined>;
}

/** Um pedido ao JSON da página. Com o build velho, vai buscar o novo uma vez e repete. */
async function dataPage(ea: EaState, q: string): Promise<EaPage> {
  for (let tries = 0; tries < 2; tries++) {
    ea.build ??= await buildId();
    const r = await fetch(`${SITE}/_next/data/${ea.build}${PAGE}.json?franchiseSlug=ea-sports-fc&${q}`, { headers: HEADERS });
    if (r.status === 404) {
      ea.build = undefined;
      continue;
    }
    if (!r.ok) throw new Error(`EA: ${r.status}`);
    return (await r.json()) as EaPage;
  }
  throw new Error('EA: build não encontrado');
}

/** "11/21/1998 0:00" → "1998-11-21". */
function birth(s: string | null | undefined): string | null {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(s ?? '');
  return m ? `${m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}` : null;
}

function toRow(p: EaItem): EaRow | null {
  const s = (k: string) => Number(p.stats?.[k]?.value) || 0;
  if (!p.id || !p.overallRating || !p.team?.id) return null;
  // Os ids vêm umas vezes como número, outras como texto.
  const avg = (...xs: number[]) => Math.round(xs.reduce((a, b) => a + b, 0) / xs.length);
  return {
    i: Number(p.id),
    f: p.firstName ?? '',
    l: p.lastName ?? '',
    c: p.commonName || null,
    b: birth(p.birthdate),
    t: Number(p.team.id),
    o: Number(p.overallRating),
    a: [s('sho'), avg(s('pas'), s('dri')), s('def'), avg(s('phy'), s('pac'))],
    g: [avg(s('gkReflexes'), s('gkDiving')), avg(s('gkHandling'), s('gkPositioning')), s('gkKicking'), avg(s('composure'), s('reactions'))],
  };
}

/** Todos os jogadores da EA dos clubes de uma liga do jogo. */
export async function fetchLeague(ea: EaState, league: number): Promise<EaRow[]> {
  // Um pedido sem jogadores (team=0) traz só os filtros: as equipas de cada grupo.
  const filters = await dataPage(ea, 'team=0');
  const groups = filters.pageProps?.ratingsFilters?.teamGroups ?? [];
  const teams = [...new Set(groups.filter((g) => EA_GROUPS[league].includes(Number(g.id))).flatMap((g) => (g.teams ?? []).map((t) => Number(t.id))))];
  const out = new Map<number, EaRow>();
  for (let i = 0; i < teams.length; i += TEAMS_PER_CALL) {
    const ids = teams.slice(i, i + TEAMS_PER_CALL).join(',');
    for (let page = 1, got = 0; ; page++) {
      await wait(PAUSE_MS);
      const d = (await dataPage(ea, `team=${ids}&page=${page}`)).pageProps?.ratingDetails;
      const items = d?.items ?? [];
      for (const p of items) {
        const r = toRow(p);
        if (r) out.set(r.i, r);
      }
      got += items.length;
      if (!items.length || got >= (d?.totalItems ?? 0) || page >= 5) break;
    }
  }
  return [...out.values()];
}

/**
 * Um passo da EA: vai buscar a liga devida e devolve-a (null se não havia nada a fazer ou se falhou). Um erro
 * (site em baixo, bloqueio) adia a EA 6 horas sem parar o resto do pool.
 */
export async function eaFetchStep(ea: EaState, ids: number[]): Promise<{ league: number; rows: EaRow[] } | null> {
  const id = eaDue(ea, ids);
  if (id == null) return null;
  ea.at ??= {};
  try {
    const rows = await fetchLeague(ea, id);
    if (rows.length < 20) throw new Error(`EA: só ${rows.length} jogadores na liga ${id}`);
    ea.at[id] = new Date().toISOString();
    ea.retryAt = undefined;
    return { league: id, rows };
  } catch (e) {
    console.error('eafc', e);
    ea.retryAt = new Date(Date.now() + EA_RETRY_MS).toISOString();
    return null;
  }
}

// ───────────── Correspondência com os jogadores do jogo ─────────────

export interface EaIndex {
  rows: EaRow[];
  /** Palavra do nome → jogadores da EA com ela. */
  byToken: Map<string, EaRow[]>;
}

const norm = (s: string | null | undefined) =>
  (s ?? '')
    .toLowerCase()
    .replace(/ø/g, 'o')
    .replace(/æ/g, 'ae')
    .replace(/ß/g, 'ss')
    .replace(/[łŁ]/g, 'l')
    .replace(/đ/g, 'd')
    .replace(/ı/g, 'i')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z]+/g, ' ')
    .trim();
const tokens = (r: EaRow) => new Set([...norm(`${r.f} ${r.l}`).split(' '), ...norm(r.c).split(' ')].filter(Boolean));

/** Índice das ligas da EA juntas (sem repetir quem está em duas, como nas taças sul-americanas). */
export function indexOf(rows: EaRow[]): EaIndex {
  rows = [...new Map(rows.map((r) => [r.i, r])).values()];
  const byToken = new Map<string, EaRow[]>();
  for (const r of rows)
    for (const t of tokens(r)) {
      if (t.length < 3) continue;
      const list = byToken.get(t) ?? [];
      list.push(r);
      byToken.set(t, list);
    }
  return { rows, byToken };
}

/** Quão bem um nome da API-Football ("G. Prestianni", "Tomás Araújo", "Rafa") bate com um jogador da EA (0 a 3). */
export function nameScore(api: string, r: EaRow): number {
  const a = norm(api).split(' ').filter(Boolean);
  if (!a.length) return 0;
  const first = norm(r.f);
  const full = norm(`${r.f} ${r.l}`);
  const common = norm(r.c);
  const joined = a.join(' ');
  if (joined === common || joined === full) return 3;
  const all = tokens(r);
  const initial = a.length > 1 && a[0].length === 1;
  const rest = initial ? a.slice(1) : a;
  if (!rest.every((t) => all.has(t))) {
    const last = rest[rest.length - 1];
    return last.length >= 4 && all.has(last) ? 1 : 0;
  }
  if (initial) return first.startsWith(a[0]) || common.startsWith(a[0]) ? 2.5 : 1.5;
  return rest.length >= 2 ? 2.5 : 2;
}

function ageOf(b: string | null, now: Date): number | null {
  if (!b) return null;
  const [y, m, d] = b.split('-').map(Number);
  let age = now.getUTCFullYear() - y;
  if (now.getUTCMonth() + 1 < m || (now.getUTCMonth() + 1 === m && now.getUTCDate() < d)) age--;
  return age;
}

export interface EaQuery {
  id: number;
  name: string;
  age: number | null;
  /** Clube na API-Football. */
  club: number;
}

/**
 * Jogador da EA de cada jogador do jogo. Primeiro só pelo nome e pela idade (no máximo um ano de diferença); os
 * encontros seguros dizem qual é o clube da EA de cada clube da API; depois, com o clube a contar, decide-se cada
 * um. Cada jogador da EA vai para um só, o de melhor nota.
 */
export function matchEa(qs: EaQuery[], idx: EaIndex, now = new Date()): Map<number, EaRow> {
  const cands = qs.map((q) => {
    const words = norm(q.name).split(' ').filter((t) => t.length >= 3);
    const seen = new Set<EaRow>();
    for (const w of words) for (const r of idx.byToken.get(w) ?? []) seen.add(r);
    const list: { r: EaRow; s: number }[] = [];
    for (const r of seen) {
      let s = nameScore(q.name, r);
      if (!s) continue;
      const ea = ageOf(r.b, now);
      if (q.age != null && ea != null) {
        if (Math.abs(ea - q.age) > 1) continue;
      } else s -= 0.5;
      list.push({ r, s });
    }
    return list.sort((x, y) => y.s - x.s);
  });
  const sure = (list: { s: number }[]) => list.length && list[0].s >= 2.5 && (list.length < 2 || list[1].s < list[0].s);

  // Clube da EA de cada clube da API: o mais votado pelos encontros seguros, com pelo menos 3 votos.
  const votes = new Map<number, Map<number, number>>();
  qs.forEach((q, i) => {
    if (!sure(cands[i])) return;
    const v = votes.get(q.club) ?? new Map<number, number>();
    v.set(cands[i][0].r.t, (v.get(cands[i][0].r.t) ?? 0) + 1);
    votes.set(q.club, v);
  });
  const clubOf = new Map<number, number>();
  for (const [club, v] of votes) {
    const [t, n] = [...v].sort((a, b) => b[1] - a[1])[0];
    if (n >= 3) clubOf.set(club, t);
  }

  const picks: { q: number; r: EaRow; s: number }[] = [];
  qs.forEach((q, i) => {
    const list = cands[i].map((c) => ({ r: c.r, s: c.s + (clubOf.get(q.club) === c.r.t ? 1.5 : 0) })).sort((x, y) => y.s - x.s);
    if (list.length && list[0].s >= 2.5 && (list.length < 2 || list[1].s < list[0].s)) picks.push({ q: q.id, r: list[0].r, s: list[0].s });
  });
  picks.sort((a, b) => b.s - a.s);
  const used = new Set<number>();
  const out = new Map<number, EaRow>();
  for (const p of picks) {
    if (used.has(p.r.i) || out.has(p.q)) continue;
    used.add(p.r.i);
    out.set(p.q, p.r);
  }
  return out;
}

/** Os cinco atributos do jogo com as notas da EA. A Forma continua a ser a do jogador nas estatísticas da época,
 * à mesma distância do OVR. */
export function eaRating(r: EaRow, pos: Pos, ovr: number, attrs: number[]): { o: number; at: number[] } {
  const base = (pos === 'GR' ? r.g : r.a).map((x) => clamp(x, 25, 99));
  const form = clamp((attrs[4] ?? ovr) - ovr + r.o, 25, 99);
  return { o: r.o, at: [...base, form] };
}

interface PoolRow {
  id: number;
  name: string;
  age: number | null;
  club_id: number;
  pos: Pos;
  ovr: number;
  attrs: number[];
  rarity: number;
  stats: { ea?: 'm' | 's' } | null;
}

/**
 * Põe as notas da EA nas linhas do pool que se encontrem. As que ficam sem par (estatísticas, noutra escala: a EA
 * é mais avara) passam para a escala da EA por uma reta feita com os pares da mesma chamada (uma liga); marcadas
 * com `stats.ea`, nunca são passadas duas vezes. Devolve as linhas que mudaram.
 */
export function applyEa<T extends PoolRow>(rows: T[], idx: EaIndex): T[] {
  if (!idx.rows.length) return [];
  const m = matchEa(
    rows.map((r) => ({ id: r.id, name: r.name, age: r.age, club: r.club_id })),
    idx,
  );
  const changed = new Set<T>();
  const set = (row: T, o: number, at: number[], mark: 'm' | 's') => {
    if (o === row.ovr && at.every((x, k) => x === row.attrs[k]) && row.stats?.ea === mark) return;
    row.ovr = o;
    row.attrs = at;
    row.rarity = rarityOf(o);
    row.stats = { ...(row.stats ?? {}), ea: mark } as T['stats'];
    changed.add(row);
  };
  // Pares (OVR das estatísticas, OVR da EA) para a reta: só de linhas ainda na escala das estatísticas.
  const xs: number[] = [];
  const ys: number[] = [];
  for (const row of rows) {
    const e = m.get(row.id);
    if (!e) continue;
    if (!row.stats?.ea) {
      xs.push(row.ovr);
      ys.push(e.o);
    }
    const { o, at } = eaRating(e, row.pos, row.ovr, row.attrs);
    set(row, o, at, 'm');
  }
  if (xs.length >= 30) {
    const mx = xs.reduce((a, b) => a + b, 0) / xs.length;
    const my = ys.reduce((a, b) => a + b, 0) / ys.length;
    const sxx = xs.reduce((a, x) => a + (x - mx) ** 2, 0);
    const b = clamp(sxx ? xs.reduce((a, x, i) => a + (x - mx) * (ys[i] - my), 0) / sxx : 1, 0.3, 1.5);
    for (const row of rows) {
      if (m.has(row.id) || row.stats?.ea) continue;
      const o = clamp(Math.round(my + b * (row.ovr - mx)), 40, 95);
      set(row, o, row.attrs.map((x) => clamp(x + o - row.ovr, 25, 99)), 's');
    }
  }
  return [...changed];
}
