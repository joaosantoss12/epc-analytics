// Adaptador Sportmonks → formato da API-Football. A app foi feita sobre as respostas da API-Football ({ response,
// paging }); aqui cada pedido (jogos, classificação, confrontos, estatísticas, melhores marcadores…) vai à Sportmonks e
// volta com a mesma forma, para nada mudar no resto do código. IDs de jogos e equipas passam a ser os da Sportmonks;
// as ligas continuam com os IDs da API-Football (mapa LEAGUE). Sem cache aqui: quem chama (data.ts) guarda.
import type { Params } from './apifootball.ts';
import { age, lisbonDay, lisbonIso, read, write } from './cache.ts';
import { LEAGUE, photoOf, sm, smFixtureData, type Raw, type SmData } from './sportmonks.ts';

export interface Out {
  data?: { response: unknown[]; paging: { current: number; total: number } | null };
  error?: string;
}

const ok = (response: unknown[]): Out => ({ data: { response, paging: { current: 1, total: 1 } } });

/** Liga na Sportmonks → liga na API-Football (as ligas fora do mapa ficam com um ID que não colide). */
const AF_LEAGUE: Record<number, number> = Object.fromEntries(Object.entries(LEAGUE).map(([af, s]) => [s, Number(af)]));
const afLeague = (smId: number) => AF_LEAGUE[smId] ?? 1_000_000 + smId;

// --- Ligas e épocas -------------------------------------------------------------------------------

interface LeagueInfo {
  id: number;
  name: string;
  logo: string;
  country: string;
  flag: string | null;
  seasons: { id: number; name: string }[];
}

async function leagueInfo(afId: number): Promise<LeagueInfo | null> {
  const lid = LEAGUE[afId];
  if (!lid) return null;
  const key = `sm:league?id=${lid}`;
  const hit = await read(key);
  const cached = hit?.data as LeagueInfo | undefined;
  if (hit && cached && age(hit) < 3 * 86400) return cached;
  const res = await sm<Raw>(`football/leagues/${lid}`, { include: 'seasons;country' });
  if (res.error || !res.data) return cached ?? null;
  const l = res.data;
  const info: LeagueInfo = {
    id: lid,
    name: String(l.name ?? ''),
    logo: String(l.image_path ?? ''),
    country: String(l.country?.name ?? ''),
    flag: l.country?.image_path ?? null,
    seasons: (l.seasons ?? []).map((s: Raw) => ({ id: s.id, name: String(s.name ?? '') })),
  };
  await write(key, info);
  return info;
}

/** Época da Sportmonks para o ano da API-Football: 2025 → "2025/2026" (europeias) ou "2025" (ano civil). */
export async function seasonId(afId: number, year: number): Promise<number | null> {
  const info = await leagueInfo(afId);
  return info?.seasons.find((s) => s.name.startsWith(String(year)))?.id ?? null;
}
const yearOf = (name?: string) => Number(String(name ?? '').slice(0, 4)) || null;

// --- Jogo -----------------------------------------------------------------------------------------

const STATUS: Record<string, [string, string]> = {
  NS: ['NS', 'Not Started'],
  TBA: ['TBD', 'Time To Be Defined'],
  DELAYED: ['NS', 'Not Started'],
  PENDING: ['NS', 'Not Started'],
  INPLAY_1ST_HALF: ['1H', 'First Half'],
  HT: ['HT', 'Halftime'],
  INPLAY_2ND_HALF: ['2H', 'Second Half'],
  BREAK: ['BT', 'Break Time'],
  EXTRA_TIME_BREAK: ['BT', 'Break Time'],
  INPLAY_ET: ['ET', 'Extra Time'],
  INPLAY_ET_SECOND_HALF: ['ET', 'Extra Time'],
  PEN_BREAK: ['P', 'Penalty In Progress'],
  INPLAY_PENALTIES: ['P', 'Penalty In Progress'],
  FT: ['FT', 'Match Finished'],
  AET: ['AET', 'Match Finished'],
  FT_PEN: ['PEN', 'Match Finished'],
  POSTPONED: ['PST', 'Adiado'],
  CANCELLED: ['CANC', 'Cancelado'],
  DELETED: ['CANC', 'Cancelado'],
  ABANDONED: ['ABD', 'Abandonado'],
  SUSPENDED: ['SUSP', 'Suspenso'],
  INTERRUPTED: ['INT', 'Interrompido'],
  AWAITING_UPDATES: ['INT', 'Interrompido'],
  AWARDED: ['AWD', 'Technical Loss'],
  WALKOVER: ['WO', 'WalkOver'],
};

const EVENT: Record<number, [string, string]> = {
  14: ['Goal', 'Normal Goal'],
  15: ['Goal', 'Own Goal'],
  16: ['Goal', 'Penalty'],
  17: ['Goal', 'Missed Penalty'],
  18: ['subst', 'Substitution'],
  19: ['Card', 'Yellow Card'],
  20: ['Card', 'Red Card'],
  21: ['Card', 'Second Yellow card'],
  10: ['Var', 'VAR'],
};

/** Estatística da Sportmonks → nome na API-Football (as últimas são extras que a app já mostra). */
export const STAT: Record<number, string> = {
  42: 'Total Shots',
  86: 'Shots on Goal',
  41: 'Shots off Goal',
  58: 'Blocked Shots',
  49: 'Shots insidebox',
  50: 'Shots outsidebox',
  56: 'Fouls',
  34: 'Corner Kicks',
  51: 'Offsides',
  45: 'Ball Possession',
  84: 'Yellow Cards',
  83: 'Red Cards',
  57: 'Goalkeeper Saves',
  80: 'Total passes',
  81: 'Passes accurate',
  82: 'Passes %',
  580: 'big_chance',
  5304: 'expected_goals',
};
const PCT = new Set([45, 82]);
const statValue = (type: number, v: number | null | undefined) => (v == null ? null : PCT.has(type) ? `${Math.round(v)}%` : v);

const POS: Record<number, string> = { 24: 'G', 25: 'D', 26: 'M', 27: 'F' };

const hex = (c: unknown) => (typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c) ? c.slice(1).toUpperCase() : null);
function ink(c: string) {
  const n = parseInt(c, 16);
  const l = (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
  return l > 0.6 ? '0B0F1A' : 'FFFFFF';
}

interface Ctx {
  /** Ano da época (quando já se sabe, p. ex. na lista da época). */
  year?: number;
  league?: { name: string; logo: string; country: string; flag: string | null };
}

/** Jogo da Sportmonks no formato `fixtures` da API-Football (com o que vier incluído). */
export function toFixture(f: Raw, ctx: Ctx = {}) {
  const parts: Raw[] = f.participants ?? [];
  const home = parts.find((p) => p.meta?.location === 'home') ?? parts[0] ?? {};
  const away = parts.find((p) => p.meta?.location === 'away') ?? parts[1] ?? {};
  const team = (p: Raw) => ({ id: Number(p.id) || 0, name: String(p.name ?? ''), logo: String(p.image_path ?? ''), winner: p.meta?.winner ?? null });
  const teamOf = (pid: number) => (pid === home.id ? team(home) : team(away));

  const dev = String(f.state?.developer_name ?? f.state?.state ?? 'NS');
  const [short, long] = STATUS[dev] ?? ['NS', 'Not Started'];

  // Relógio: `minutes` é o minuto absoluto da parte a decorrer; acima do fim da parte são descontos.
  const periods = [...(f.periods ?? [])].sort((a: Raw, b: Raw) => a.sort_order - b.sort_order);
  let elapsed: number | null = null;
  let extra: number | null = null;
  if (short === 'HT') elapsed = 45;
  else if (short === 'FT' || short === 'BT') elapsed = 90;
  else if (short === 'AET' || short === 'PEN') elapsed = 120;
  else if (['1H', '2H', 'ET', 'P', 'INT', 'SUSP'].includes(short)) {
    const p = periods.find((x: Raw) => x.ticking) ?? periods[periods.length - 1];
    if (p?.minutes != null) {
      const end = Number(p.counts_from ?? 0) + Number(p.period_length ?? 45);
      const m = Number(p.minutes);
      if (m > end) {
        elapsed = end;
        extra = m - end;
      } else elapsed = Math.max(1, m);
    } else if (short === '1H') elapsed = 1;
  }
  const started = (type: number) => periods.find((x: Raw) => x.type_id === type)?.started ?? null;

  const score = (desc: string, loc: 'home' | 'away') => {
    const s = (f.scores ?? []).find((x: Raw) => x.description === desc && x.score?.participant === loc);
    return s ? Number(s.score.goals) : null;
  };
  const pair = (desc: string) => ({ home: score(desc, 'home'), away: score(desc, 'away') });
  const pre = ['NS', 'TBD', 'PST', 'CANC'].includes(short);
  const cur = pair('CURRENT');
  const goals = pre && cur.home == null ? { home: null, away: null } : { home: cur.home ?? 0, away: cur.away ?? 0 };
  const done = ['FT', 'AET', 'PEN', 'AWD', 'WO'].includes(short);
  const ft = pair('2ND_HALF');

  const ref = (f.referees ?? []).find((r: Raw) => r.type_id === 6)?.referee;
  const league = f.league;
  const year = ctx.year ?? yearOf(f.season?.name) ?? null;
  const stage = f.stage?.name ? String(f.stage.name) : null;
  const roundName = f.round?.name != null ? String(f.round.name) : null;
  const round = roundName ? `${stage ?? 'Regular Season'} - ${roundName}` : (stage ?? '');

  const out: Raw = {
    fixture: {
      id: f.id,
      referee: ref ? String(ref.common_name ?? ref.name ?? '') || null : null,
      timezone: 'Europe/Lisbon',
      date: lisbonIso(Number(f.starting_at_timestamp)),
      timestamp: Number(f.starting_at_timestamp),
      periods: { first: started(1), second: started(2) },
      venue: { id: f.venue?.id ?? null, name: f.venue?.name ?? null, city: f.venue?.city_name ?? null },
      status: { long, short, elapsed, extra },
    },
    league: {
      id: afLeague(Number(f.league_id)),
      name: String(league?.name ?? ctx.league?.name ?? ''),
      country: String(league?.country?.name ?? ctx.league?.country ?? ''),
      logo: String(league?.image_path ?? ctx.league?.logo ?? ''),
      flag: league?.country?.image_path ?? ctx.league?.flag ?? null,
      season: year,
      round,
    },
    teams: { home: team(home), away: team(away) },
    goals,
    score: {
      halftime: pair('1ST_HALF'),
      fulltime: done ? (ft.home != null ? ft : goals) : { home: null, away: null },
      extratime: pair('EXTRA_TIME'),
      penalty: pair('PENALTY_SHOOTOUT'),
    },
  };

  if (f.events) {
    out.events = (f.events as Raw[])
      .filter((e) => EVENT[e.type_id] && e.minute != null && !e.rescinded)
      .sort((a, b) => a.minute - b.minute || (a.extra_minute ?? 0) - (b.extra_minute ?? 0) || (a.sort_order ?? 0) - (b.sort_order ?? 0))
      .map((e) => {
        const [type, detail] = EVENT[e.type_id];
        return {
          time: { elapsed: Number(e.minute), extra: e.extra_minute ?? null },
          team: teamOf(e.participant_id),
          player: { id: e.player_id ?? null, name: e.player_name ?? null },
          assist: { id: e.related_player_id ?? null, name: e.related_player_name ?? null },
          type,
          detail: type === 'Var' ? String(e.info ?? e.addition ?? 'VAR') : detail,
          comments: e.info ?? null,
        };
      });
  }

  if (f.statistics) {
    const by: Record<'home' | 'away', Map<number, number>> = { home: new Map(), away: new Map() };
    for (const s of f.statistics as Raw[]) {
      const loc = s.location === 'away' || s.participant_id === away.id ? 'away' : 'home';
      const v = Number(s.data?.value);
      if (STAT[s.type_id] && Number.isFinite(v)) by[loc].set(s.type_id, v);
    }
    const types = Object.keys(STAT)
      .map(Number)
      .filter((t) => by.home.has(t) || by.away.has(t));
    out.statistics = types.length
      ? (['home', 'away'] as const).map((loc) => ({
          team: team(loc === 'home' ? home : away),
          statistics: types.map((t) => ({ type: STAT[t], value: statValue(t, by[loc].get(t)) })),
        }))
      : [];
  }

  if (f.lineups) {
    const kit = (loc: string) => (f.metadata ?? []).find((m: Raw) => m.type_id === (loc === 'home' ? 161 : 162))?.values;
    const formation = (loc: string) => (f.formations ?? []).find((x: Raw) => x.location === loc)?.formation ?? '';
    const ls = (f.lineups as Raw[]).filter((l) => l.type_id === 11 || l.type_id === 12);
    const players = (p: Raw, type: number) =>
      ls
        .filter((l) => l.team_id === p.id && l.type_id === type)
        .sort((a, b) => (a.formation_position ?? 99) - (b.formation_position ?? 99))
        .map((l) => ({ player: { id: l.player_id ?? null, name: String(l.player_name ?? ''), number: Number(l.jersey_number) || 0, pos: POS[l.position_id] ?? '', grid: l.formation_field ?? null, photo: photoOf(l.player) } }));
    out.lineups = (['home', 'away'] as const)
      .map((loc) => {
        const p = loc === 'home' ? home : away;
        const c = hex(kit(loc)?.participant);
        const gk = hex(kit(loc)?.goalkeeper) ?? '1F2937';
        return {
          team: { ...team(p), colors: c ? { player: { primary: c, number: ink(c), border: c }, goalkeeper: { primary: gk, number: ink(gk), border: gk } } : null },
          formation: String(formation(loc)),
          startXI: players(p, 11),
          substitutes: players(p, 12),
        };
      })
      .filter((l) => l.startXI.length);

    // Minutos, amarelos e faltas por jogador (só quando os detalhes vêm no pedido: resumo da época no servidor).
    if (ls.some((l) => Array.isArray(l.details))) {
      const det = (l: Raw, t: number) => {
        const v = (l.details ?? []).find((d: Raw) => d.type_id === t)?.data?.value;
        return v == null ? null : Number(v);
      };
      out.players = [home, away].map((p) => ({
        team: { id: p.id },
        players: ls
          .filter((l) => l.team_id === p.id)
          .map((l) => ({
            player: { id: l.player_id, name: String(l.player_name ?? '') },
            statistics: [{ games: { minutes: det(l, 119), substitute: l.type_id === 12 }, cards: { yellow: det(l, 84), red: null }, fouls: { committed: det(l, 56) } }],
          })),
      }));
    }
  }

  // Cantos da 1.ª parte (só quando as tendências de cantos vêm no pedido).
  if (f.trends && f.periods) {
    const first = periods.find((x: Raw) => x.type_id === 1)?.id;
    const h1 = (pid: number) => {
      let v: number | null = null;
      for (const t of f.trends as Raw[]) if (t.type_id === 34 && t.participant_id === pid && t.period_id === first) v = Math.max(v ?? 0, Number(t.value) || 0);
      return v ?? 0;
    };
    if (first) out.corners_1h = [h1(home.id), h1(away.id)];
  }
  return out;
}

// --- Pedidos --------------------------------------------------------------------------------------

const BASE = 'participants;scores;state;league.country;season;round;stage;periods;venue;referees.referee';
// `lineups.player:image_path`: só a foto de cada jogador (o resto do jogador não vem, para a resposta não crescer).
const DETAIL = `${BASE};events;statistics;lineups.player:image_path;formations;metadata`;

/** Todas as páginas de uma lista (per_page 50). */
async function pages(path: string, params: Record<string, string | number>, max = 10): Promise<{ data?: Raw[]; error?: string }> {
  const out: Raw[] = [];
  for (let page = 1; page <= max; page++) {
    const r = await sm<Raw[]>(path, { ...params, per_page: 50, page });
    if (r.error) return out.length ? { data: out } : { error: r.error };
    out.push(...(r.data ?? []));
    if (!r.pagination?.has_more) break;
  }
  return { data: out };
}

const missing = (what: string): Out => ({ error: `A Sportmonks não tem ${what} (fora das ligas do plano).` });

async function fixtures(p: Params): Promise<Out> {
  if (p.id) {
    const r = await sm<Raw>(`football/fixtures/${p.id}`, { include: DETAIL });
    if (r.error) return { error: r.error };
    return ok(r.data ? [toFixture(r.data)] : []);
  }
  if (p.ids) {
    const r = await sm<Raw[]>(`football/fixtures/multi/${String(p.ids).split('-').join(',')}`, {
      include: `${BASE};events;statistics;lineups.details;trends`,
      filters: 'lineupDetailTypes:119,56,84;trendTypes:34',
    });
    if (r.error) return { error: r.error };
    return ok((r.data ?? []).map((f) => toFixture(f)));
  }
  if (p.live) {
    const r = await pages('football/livescores/inplay', { include: `${BASE};events` }, 6);
    if (r.error) return { error: r.error };
    const LIVE = new Set(['1H', 'HT', '2H', 'BT', 'ET', 'P', 'INT', 'SUSP']);
    return ok(r.data!.map((f) => toFixture(f)).filter((f: Raw) => LIVE.has(f.fixture.status.short)));
  }
  if (p.date) {
    const d = String(p.date);
    const r = await pages(`football/fixtures/date/${d}`, { include: BASE, timezone: 'Europe/Lisbon' });
    if (r.error) return { error: r.error };
    return ok(r.data!.filter((f) => lisbonDay(Number(f.starting_at_timestamp)) === d).map((f) => toFixture(f)));
  }
  if (p.league && p.season) {
    const year = Number(p.season);
    const sid = await seasonId(Number(p.league), year);
    if (!sid) return missing('esta liga/época');
    const inc = ['participants', 'scores', 'state', 'round', 'stage', 'venue', 'referees.referee'].map((x) => `fixtures.${x}`).join(';');
    const r = await sm<Raw>(`football/seasons/${sid}`, { include: `league.country;${inc}` });
    if (r.error || !r.data) return { error: r.error ?? 'A Sportmonks não respondeu.' };
    const l = r.data.league;
    const ctx: Ctx = { year, league: l ? { name: l.name, logo: l.image_path, country: l.country?.name ?? '', flag: l.country?.image_path ?? null } : undefined };
    const list = (r.data.fixtures ?? []).map((f: Raw) => toFixture({ ...f, league: f.league ?? l }, ctx));
    return ok(list.sort((a: Raw, b: Raw) => a.fixture.timestamp - b.fixture.timestamp));
  }
  if (p.team && (p.last || p.next)) {
    const rel = p.last ? 'latest' : 'upcoming';
    const inc = ['participants', 'scores', 'state', 'league.country', 'season', 'round', 'stage'].map((x) => `${rel}.${x}`).join(';');
    const r = await sm<Raw>(`football/teams/${p.team}`, { include: inc });
    if (r.error || !r.data) return { error: r.error ?? 'A Sportmonks não respondeu.' };
    const list = (r.data[rel] ?? []).map((f: Raw) => toFixture(f));
    list.sort((a: Raw, b: Raw) => (p.last ? b.fixture.timestamp - a.fixture.timestamp : a.fixture.timestamp - b.fixture.timestamp));
    return ok(list.slice(0, Number(p.last ?? p.next) || 10));
  }
  return { error: 'Pedido de jogos não suportado.' };
}

async function headToHead(p: Params): Promise<Out> {
  const [a, b] = String(p.h2h ?? '').split('-');
  if (!a || !b) return { error: 'Equipas inválidas.' };
  const r = await pages(`football/fixtures/head-to-head/${a}/${b}`, { include: 'participants;scores;state;league.country;season;round;stage;venue' }, 3);
  if (r.error) return { error: r.error };
  const list = r.data!.map((f) => toFixture(f)).sort((x: Raw, y: Raw) => y.fixture.timestamp - x.fixture.timestamp);
  return ok(list.slice(0, Number(p.last) || 10));
}

/** Estatísticas por parte: 1.ª parte = último valor acumulado das tendências na 1.ª parte; 2.ª = total − 1.ª. */
async function statistics(p: Params): Promise<Out> {
  const res = await smFixtureData(Number(p.fixture));
  const d = (res.data as { response?: SmData[] })?.response?.[0];
  if (!d) return { error: res.error ?? 'Sem estatísticas para este jogo.' };
  return ok(halfStats(d, p.half === 'true'));
}

/** Tendência → estatística da API-Football. */
const TREND_STAT: Record<string, number> = { sh: 42, on: 86, off: 41, blk: 58, ib: 49, ob: 50, fouls: 56, cor: 34, offs: 51, pos: 45, yc: 84, rc: 83, sav: 57, pas: 80, acc: 81, bc: 580 };

export function halfStats(d: SmData, halves: boolean) {
  const sides = ['h', 'a'] as const;
  const total = (t: number, s: 'h' | 'a') => d.stats[t]?.[s] ?? null;
  const upTo = (key: string, s: 'h' | 'a', part: number) => {
    let v: number | null = null;
    for (const [p, , val] of d.trends[key]?.[s] ?? []) if (p <= part) v = val;
    return v;
  };
  const row = (s: 'h' | 'a') => {
    const t = s === 'h' ? d.home : d.away;
    return { id: t.id ?? 0, name: t.name, logo: t.logo ?? '' };
  };
  const list = (vals: Map<number, number | null>) =>
    Object.keys(STAT)
      .map(Number)
      .filter((t) => vals.has(t))
      .map((t) => ({ type: STAT[t], value: statValue(t, vals.get(t)) }));
  return sides.map((s) => {
    const full = new Map<number, number | null>();
    for (const t of Object.keys(STAT).map(Number)) if (total(t, s) != null) full.set(t, total(t, s));
    const out: Raw = { team: row(s), statistics: list(full) };
    if (halves) {
      const h1 = new Map<number, number | null>();
      const h2 = new Map<number, number | null>();
      for (const [key, t] of Object.entries(TREND_STAT)) {
        const a = upTo(key, s, 1);
        if (a == null) continue;
        h1.set(t, a);
        const all = total(t, s) ?? upTo(key, s, 9);
        // Posse: a da 1.ª parte e a do jogo são médias; a da 2.ª sai por diferença (partes de igual duração).
        if (all != null && d.periods.length > 1) h2.set(t, t === 45 ? Math.max(0, Math.min(100, 2 * all - a)) : Math.max(0, all - a));
      }
      for (const [m, pas, acc] of [
        [h1, 80, 81],
        [h2, 80, 81],
      ] as const) {
        const n = m.get(pas);
        const k = m.get(acc);
        if (n && k != null) m.set(82, (k / n) * 100);
      }
      out.statistics_1h = list(h1);
      out.statistics_2h = list(h2);
    }
    return out;
  });
}

async function teams(p: Params): Promise<Out> {
  const sid = await seasonId(Number(p.league), Number(p.season));
  if (!sid) return missing('esta liga/época');
  const r = await pages(`football/teams/seasons/${sid}`, {}, 3);
  if (r.error) return { error: r.error };
  return ok(
    r.data!.map((t) => ({
      team: { id: t.id, name: String(t.name ?? ''), code: t.short_code ?? null, country: null, founded: t.founded ?? null, national: !!t.national_team, logo: String(t.image_path ?? '') },
      venue: { id: t.venue_id ?? null },
    })),
  );
}

async function standings(p: Params): Promise<Out> {
  const afId = Number(p.league);
  const year = Number(p.season);
  const sid = await seasonId(afId, year);
  if (!sid) return missing('esta liga/época');
  const info = await leagueInfo(afId);
  const include = 'participant;details;form;group;stage;rule.type';
  // Com jogos a decorrer, a tabela ao vivo (já conta os resultados do momento); sem nada ao vivo vem vazia.
  let r = p.live && LEAGUE[afId] ? await sm<Raw[]>(`football/standings/live/leagues/${LEAGUE[afId]}`, { include }) : { data: [] as Raw[] };
  if (r.error || !r.data?.length || r.data.some((s: Raw) => s.season_id && s.season_id !== sid)) {
    r = await sm<Raw[]>(`football/standings/seasons/${sid}`, { include });
  }
  if (r.error) return { error: r.error };
  const rows = r.data ?? [];
  const groups = new Map<string, { order: number; rows: Raw[] }>();
  for (const s of rows) {
    const d = (t: number) => Number((s.details ?? []).find((x: Raw) => x.type_id === t)?.value ?? 0);
    const label = s.group?.name ?? s.stage?.name ?? info?.name ?? '';
    const k = `${s.stage_id}:${s.group_id ?? ''}`;
    const form = [...(s.form ?? [])]
      .sort((a: Raw, b: Raw) => b.sort_order - a.sort_order)
      .slice(0, 5)
      .map((x: Raw) => x.form)
      .join('');
    const g = groups.get(k) ?? { order: Number(s.stage?.sort_order ?? 0) * 1000 + Number(s.group?.sort_order ?? 0), rows: [] };
    g.rows.push({
      rank: Number(s.position),
      team: { id: s.participant?.id ?? s.participant_id, name: String(s.participant?.name ?? ''), logo: String(s.participant?.image_path ?? '') },
      points: Number(s.points),
      goalsDiff: d(179) || d(133) - d(134),
      group: label,
      form: form || null,
      status: s.result ?? 'same',
      description: s.rule?.type?.name ?? null,
      all: { played: d(129), win: d(130), draw: d(131), lose: d(132), goals: { for: d(133), against: d(134) } },
      home: { played: d(135), win: d(136), draw: d(137), lose: d(138), goals: { for: d(139), against: d(140) } },
      away: { played: d(141), win: d(142), draw: d(143), lose: d(144), goals: { for: d(145), against: d(146) } },
    });
    groups.set(k, g);
  }
  // A fase mais recente primeiro (ex.: grupos de campeão/descida depois da fase regular).
  const table = [...groups.values()].sort((a, b) => b.order - a.order).map((g) => g.rows.sort((a, b) => a.rank - b.rank));
  if (!table.length) return ok([]);
  return ok([{ league: { id: afId, name: info?.name ?? '', country: info?.country ?? '', logo: info?.logo ?? '', flag: info?.flag ?? null, season: year, standings: table } }]);
}

/** Jogos por jogador na época, do resumo dos árbitros (guardado no servidor; não faz pedidos). */
async function appearances(league: number, season: number): Promise<Map<number, number>> {
  const hit = await read(`refs-sm?league=${league}&season=${season}`);
  const games = ((hit?.data as { store?: { games?: Record<string, { p?: [number, number, number][] | null }> } })?.store?.games) ?? {};
  const n = new Map<number, number>();
  for (const g of Object.values(games)) for (const [id] of g.p ?? []) n.set(id, (n.get(id) ?? 0) + 1);
  return n;
}

async function topPlayers(p: Params, kind: 'goals' | 'yellow'): Promise<Out> {
  const league = Number(p.league);
  const season = Number(p.season);
  const sid = await seasonId(league, season);
  if (!sid) return missing('esta liga/época');
  const r = await pages(`football/topscorers/seasons/${sid}`, { include: 'player;participant', filters: `seasontopscorerTypes:${kind === 'goals' ? 208 : 84}` }, 2);
  if (r.error) return { error: r.error };
  const apps = await appearances(league, season);
  const list = r.data!.sort((a, b) => a.position - b.position);
  return ok(
    list.map((x) => {
      const pl = x.player ?? {};
      const team = { id: x.participant?.id ?? x.participant_id, name: String(x.participant?.name ?? ''), logo: String(x.participant?.image_path ?? '') };
      const games = { appearences: apps.get(x.player_id) ?? null };
      return {
        player: { id: x.player_id, name: String(pl.display_name ?? pl.common_name ?? pl.name ?? ''), firstname: pl.firstname ?? null, lastname: pl.lastname ?? null, photo: pl.image_path ?? null },
        statistics: [kind === 'goals' ? { team, games, goals: { total: Number(x.total) } } : { team, games, cards: { yellow: Number(x.total), yellowred: 0, red: 0 } }],
      };
    }),
  );
}

/** Um pedido no formato da API-Football respondido pela Sportmonks. */
export function smData(path: string, p: Params): Promise<Out> {
  switch (path) {
    case 'fixtures':
      return fixtures(p);
    case 'fixtures/headtohead':
      return headToHead(p);
    case 'fixtures/statistics':
      return statistics(p);
    case 'teams':
      return teams(p);
    case 'standings':
      return standings(p);
    case 'players/topscorers':
      return topPlayers(p, 'goals');
    case 'players/topyellowcards':
      return topPlayers(p, 'yellow');
  }
  return Promise.resolve({ error: 'Endpoint não suportado.' });
}
