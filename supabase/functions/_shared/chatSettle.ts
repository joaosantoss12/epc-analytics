// Resolve sozinho as tips partilhadas no chat (sala "tips"): lê o texto do mercado de cada jogo e compara com o
// resultado oficial (90'). O que o texto não deixa perceber com segurança fica por resolver, e aí usa-se o estado da
// aposta original (quando a tip veio de uma aposta do próprio autor). Um red sai da lista (o feed esconde-os).
import { admin, usageToday } from './apifootball.ts';
import { footballData } from './data.ts';
import { FINISHED, VOIDED, type Fx, type Outcome } from './settle.ts';

const LOCK_KEY = 'chat-settle-lock';
const LOCK_S = 40 * 60;
const MAX_BATCHES = 5;

type Side = 'home' | 'away';
type FxN = Fx & { teams: { home: { id: number; name?: string }; away: { id: number; name?: string } } };
interface Leg {
  home: string;
  away: string;
  market: string;
  fixture?: { fixture: { id: number; date?: string } } | null;
  result?: Outcome | null;
  [k: string]: unknown;
}
interface Tip {
  status?: string | null;
  bet_id?: string | null;
  legs: Leg[];
  [k: string]: unknown;
}

const norm = (s: string) =>
  ` ${s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9.,:+\-/ ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()} `;

const STOP = new Set(['fc', 'cf', 'sc', 'cd', 'ac', 'sl', 'afc', 'fk', 'sk', 'club', 'clube', 'de', 'do', 'da', 'the', 'and', 'cp', 'sad', 'ud', 'rc', 'rcd', 'ss', 'as', 'us', 'bk', 'if', 'city', 'united', 'real', 'sporting', 'athletic', 'atletico', 'fc.', 'vs']);
const nameWords = (s: string) =>
  norm(s)
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 3 && !STOP.has(w));

/** O texto do mercado fala desta equipa? (por alguma palavra própria do nome, do tip ou da API) */
function mentions(m: string, names: (string | undefined)[]) {
  const ws = new Set(names.flatMap((n) => (n ? nameWords(n) : [])));
  for (const w of ws) if (new RegExp(`[^a-z0-9]${w}[^a-z0-9]`).test(m)) return true;
  // Nomes compostos sem palavras próprias (ex. "Man City"): tenta o nome todo.
  return names.some((n) => n && n.trim().length >= 4 && m.includes(norm(n).trim()));
}

const lineOf = (x: string) => Number(x.replace(',', '.'));
const isQuarter = (l: number) => Math.abs((l * 4) % 2) === 1;
function ou(v: number | null, over: boolean, line: number): Outcome | null {
  if (v == null || !isFinite(line) || isQuarter(line)) return null;
  if (v === line) return 'void';
  return v > line === over ? 'won' : 'lost';
}

function statOf(f: Fx, side: Side, type: string) {
  const t = (f.statistics ?? []).find((x) => x.team.id === f.teams[side].id);
  if (!t) return null;
  const v = Number(t.statistics.find((s) => s.type === type)?.value ?? 0);
  return isNaN(v) ? 0 : v;
}

/** Golos de cada equipa no período pedido (0 = jogo, 1 = 1.ª parte, 2 = 2.ª parte); sempre aos 90'. */
function goals(f: Fx, half: 0 | 1 | 2): { home: number; away: number } | null {
  const ft = f.score?.fulltime?.home != null ? f.score.fulltime : f.goals;
  const ht = f.score?.halftime;
  if (ft?.home == null || ft.away == null) return null;
  if (half === 0) return { home: ft.home, away: ft.away };
  if (ht?.home == null || ht.away == null) return null;
  return half === 1 ? { home: ht.home, away: ht.away } : { home: ft.home - ht.home, away: ft.away - ht.away };
}

const OVER = /(?:mais de|over|acima de|\+)\s*(\d+(?:[.,]\d+)?)|[^a-z0-9]o\s?(\d+(?:[.,]\d+)?)(?![0-9])/;
const UNDER = /(?:menos de|under|abaixo de)\s*(\d+(?:[.,]\d+)?)|[^a-z0-9]u\s?(\d+(?:[.,]\d+)?)(?![0-9])/;
function overUnder(m: string): { over: boolean; line: number } | null {
  const o = m.match(OVER);
  const u = m.match(UNDER);
  if (o && !u) return { over: true, line: lineOf(o[1] ?? o[2]) };
  if (u && !o) return { over: false, line: lineOf(u[1] ?? u[2]) };
  return null;
}

/** Resultado de um mercado escrito em texto livre, com o jogo terminado. null = não dá para saber com segurança. */
export function settleText(market: string, f: FxN, leg: { home: string; away: string }): Outcome | null {
  let m = norm(market);
  // Coisas que não se conseguem confirmar só com o resultado e as estatísticas da equipa.
  if (/handicap|asiat|asian|[^a-z]ah[^a-z]|marcador|scorer|jogador|player|remate|shots?[^a-z]|assist|intervalo ?\/ ?final|ht ?\/ ?ft|minuto|primeiro golo|1. golo|first goal|ultimo golo|penalt|fora de jogo|offside|livre|faltas|fouls/.test(m)) return null;
  // "+1.5" / "-0.5" sem falar de golos, cantos ou cartões é um handicap.
  if (/[^0-9a-z.][+-]\d/.test(m) && !/golo|goal|gol[^a-z]|canto|corner|cart|card/.test(m)) return null;
  m = m.replace(/1 ?x ?2/g, ' ');

  const half: 0 | 1 | 2 = /(?:1[a.o]?|primeira|1st|first)\s*(?:parte|tempo|half)|[^a-z]ht[^a-z]|ao intervalo/.test(m)
    ? 1
    : /(?:2[a.o]?|segunda|2nd|second)\s*(?:parte|tempo|half)/.test(m)
      ? 2
      : 0;
  const isHome = mentions(m, [leg.home, f.teams.home.name]);
  const isAway = mentions(m, [leg.away, f.teams.away.name]);
  // "1 Over 0.5" / "2 mais de 1.5": golos da equipa 1 ou 2.
  const num = m.match(/^ ([12]) (?:over|under|mais|menos|o\d|u\d)/)?.[1];
  const side: Side | null = isHome && !isAway ? 'home' : isAway && !isHome ? 'away' : num === '1' || /^ casa[: ]/.test(m) ? 'home' : num === '2' || /^ fora[: ]/.test(m) ? 'away' : null;
  const g = goals(f, half);

  // Resultado exato
  if (/resultado exato|resultado correto|correct score|placar exato/.test(m)) {
    const s = m.match(/(\d+)\s*[-:x]\s*(\d+)/);
    if (!s || !g) return null;
    return g.home === +s[1] && g.away === +s[2] ? 'won' : 'lost';
  }

  // Cantos e cartões: só totais do jogo (ou de uma equipa) com mais/menos.
  const corners = /canto|corner/.test(m);
  const cards = /cartao|cartoes|card|amarelo/.test(m);
  if (corners || cards) {
    const q = overUnder(m);
    if (!q) return null;
    if (half) {
      // Cartões numa parte: pelos eventos (cantos por parte não vêm na API).
      if (corners || !f.events) return null;
      const id = side ? f.teams[side].id : null;
      const n = f.events.filter((e) => e.type === 'Card' && (id == null || e.team.id === id) && (half === 1 ? e.time.elapsed <= 45 : e.time.elapsed > 45)).length;
      return ou(n, q.over, q.line);
    }
    const of = (s: Side) => (corners ? statOf(f, s, 'Corner Kicks') : (() => {
      const y = statOf(f, s, 'Yellow Cards');
      return y == null ? null : y + (statOf(f, s, 'Red Cards') ?? 0);
    })());
    let v: number | null;
    if (side) v = of(side);
    else {
      const a = of('home');
      const b = of('away');
      v = a == null || b == null ? null : a + b;
    }
    return ou(v, q.over, q.line);
  }

  if (!g) return null;

  // Ambas marcam
  if (/ambas|btts|both teams|as duas (?:equipas )?marcam/.test(m)) {
    const no = /[^a-z](?:nao|no)[^a-z]/.test(m);
    const yes = g.home > 0 && g.away > 0;
    return yes !== no ? 'won' : 'lost';
  }

  const res: 'home' | 'draw' | 'away' = g.home > g.away ? 'home' : g.home < g.away ? 'away' : 'draw';

  // Empate anula aposta
  if (/empate anula|draw no bet|[^a-z]dnb[^a-z]/.test(m)) {
    const s = side ?? (/[^a-z]casa[^a-z]|[^0-9.,]1[^0-9.,]/.test(m) ? 'home' : /[^a-z]fora[^a-z]|[^0-9.,]2[^0-9.,]/.test(m) ? 'away' : null);
    if (!s) return null;
    return res === 'draw' ? 'void' : res === s ? 'won' : 'lost';
  }

  // "Não há empate" = 12
  if (/(?:nao ha|sem|nao) empate|no draw/.test(m)) return res !== 'draw' ? 'won' : 'lost';

  // Dupla hipótese
  const draw = /empate|draw|[^a-z]x[^a-z0-9]/.test(m);
  if (/dupla|double chance|[^a-z0-9]1 ?x[^a-z0-9]|[^a-z0-9]x ?2[^a-z0-9]|[^0-9.,]12[^0-9.,]|ou empate|or draw/.test(m)) {
    const pick = /[^a-z0-9]1 ?x[^a-z0-9]/.test(m) || (isHome && !isAway && draw)
      ? '1X'
      : /[^a-z0-9]x ?2[^a-z0-9]/.test(m) || (isAway && !isHome && draw)
        ? 'X2'
        : /[^0-9.,]12[^0-9.,]/.test(m) || (isHome && isAway)
          ? '12'
          : null;
    if (!pick) return null;
    const ok = pick === '1X' ? res !== 'away' : pick === 'X2' ? res !== 'home' : res !== 'draw';
    return ok ? 'won' : 'lost';
  }

  // Mais/menos golos (do jogo, ou da equipa nomeada)
  const q = overUnder(m);
  if (q) return ou(side ? g[side] : g.home + g.away, q.over, q.line);

  // 1X2
  const picks = new Set<'home' | 'draw' | 'away'>();
  if (side) picks.add(side);
  if (/[^a-z]casa[^a-z]|[^a-z]home[^a-z]/.test(m)) picks.add('home');
  if (/[^a-z]fora[^a-z]|[^a-z]away[^a-z]|visitante/.test(m)) picks.add('away');
  if (draw) picks.add('draw');
  const bare = m.trim();
  if (bare === '1') picks.add('home');
  if (bare === '2') picks.add('away');
  if (picks.size !== 1) return null;
  return [...picks][0] === res ? 'won' : 'lost';
}

const BET_STATUS: Record<string, 'green' | 'red' | 'void'> = { green: 'green', half_green: 'green', red: 'red', half_red: 'red', void: 'void' };

export async function chatSettleRun() {
  const { data: lock } = await admin.from('api_cache').select('fetched_at').eq('key', LOCK_KEY).maybeSingle();
  if (lock && Date.now() - new Date(lock.fetched_at).getTime() < LOCK_S * 1000) return { skipped: 'locked' };
  await admin.from('api_cache').upsert({ key: LOCK_KEY, data: {}, fetched_at: new Date().toISOString() });

  const since = new Date(Date.now() - 14 * 86400e3).toISOString();
  const { data: rows } = await admin
    .from('chat_messages')
    .select('id, user_id, tip, created_at')
    .eq('room', 'tips')
    .not('tip', 'is', null)
    .gte('created_at', since)
    .order('id', { ascending: true })
    .limit(600);
  const open = (rows ?? []).filter((r) => {
    const t = r.tip as Tip | null;
    return t && Array.isArray(t.legs) && t.legs.length && (!t.status || t.status === 'pending');
  });
  if (!open.length) return { open: 0 };

  // Jogos com pelo menos 2h desde o início e ainda sem resultado na tip.
  const ready = Date.now() - 2 * 3600e3;
  const ids = new Set<number>();
  for (const r of open)
    for (const l of (r.tip as Tip).legs) {
      const id = l.fixture?.fixture?.id;
      const d = l.fixture?.fixture?.date;
      if (id && !l.result && (!d || new Date(d).getTime() < ready)) ids.add(Number(id));
    }

  const fx = new Map<number, FxN>();
  const list = [...ids];
  if (list.length) {
    const { calls, limit } = await usageToday();
    if (calls > limit * 0.8) return { skipped: 'quota', open: open.length };
    for (let i = 0; i < list.length && i < MAX_BATCHES * 20; i += 20) {
      const r = await footballData('fixtures', { ids: list.slice(i, i + 20).join('-') });
      if (r.error && !r.data) break;
      for (const f of ((r.data as { response?: FxN[] })?.response ?? []) as FxN[]) fx.set(f.fixture.id, f);
    }
  }

  let settled = 0;
  let red = 0;
  for (const r of open) {
    const tip = r.tip as Tip;
    let touched = false;
    const legs = tip.legs.map((l) => {
      if (l.result) return l;
      const f = l.fixture?.fixture?.id ? fx.get(Number(l.fixture.fixture.id)) : undefined;
      const st = f?.fixture.status.short;
      if (!f || !st) return l;
      const out: Outcome | null = VOIDED.includes(st) ? 'void' : FINISHED.includes(st) ? settleText(l.market ?? '', f, l) : null;
      if (!out) return l;
      touched = true;
      return { ...l, result: out };
    });
    let status: 'green' | 'red' | 'void' | null = null;
    if (legs.some((l) => l.result === 'lost')) status = 'red';
    else if (legs.every((l) => l.result)) status = legs.every((l) => l.result === 'void') ? 'void' : 'green';
    // Não deu para ler o mercado: usa o estado da aposta original do autor (se já o marcou).
    if (!status && tip.bet_id) {
      const { data: b } = await admin.from('bets').select('status, user_id').eq('id', tip.bet_id).maybeSingle();
      if (b && b.user_id === r.user_id && BET_STATUS[b.status]) status = BET_STATUS[b.status];
    }
    if (!status && !touched) continue;
    const next: Tip = { ...tip, legs, ...(status ? { status, settled_at: new Date().toISOString(), auto: true } : {}) };
    await admin.from('chat_messages').update({ tip: next }).eq('id', r.id);
    if (status) settled++;
    if (status === 'red') red++;
  }
  return { open: open.length, fixtures: fx.size, settled, red };
}
