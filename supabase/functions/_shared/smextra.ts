// Extras da Sportmonks (plano Growth) que não existem no formato da API-Football: onde dar o jogo na TV, ausências
// (lesões e castigos), meteorologia, treinadores, rivais, transferências, números da época e da última
// jornada e a equipa da semana. Tudo com cache partilhada, para não gastar pedidos por utilizador.
import { afLeague, isAfTeam } from './afdata.ts';
import { afFixtureExtra, afLeagueExtra, afTeamExtra, injuries, mergeOut, prediction } from './afextra.ts';
import { age, read, write } from './cache.ts';
import { footballData, games } from './data.ts';
import { afFixtureId } from './odds.ts';
import { seasonId } from './smdata.ts';
import { sm, SM_MIN_ID, type Raw } from './sportmonks.ts';

export interface Extra {
  data?: unknown;
  error?: string;
}

/** Portugal na Sportmonks (para pôr os canais portugueses primeiro). */
const PORTUGAL = 20;

async function cached(key: string, life: number, make: () => Promise<unknown | null>): Promise<Extra> {
  const hit = await read(key);
  if (hit && age(hit) < life) return { data: hit.data };
  const data = await make();
  if (data == null) return hit ? { data: hit.data } : { error: 'A Sportmonks não respondeu.' };
  await write(key, data);
  return { data };
}

const photo = (p: unknown) => (typeof p === 'string' && p && !p.includes('placeholder') ? p : null);
const nameOf = (p: Raw) => String(p?.display_name || p?.common_name || p?.name || '').trim();

const fold = (x: string) => x.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/**
 * Foto de um treinador na Wikipedia, para quando a Sportmonks só tem a imagem genérica (acontece com muitos
 * treinadores do Brasil). Só conta se o título da página tiver parte do nome, para não pôr a cara de outra pessoa.
 */
async function wikiPhoto(name: string): Promise<string | null> {
  if (!name) return null;
  const r = await cached(`wiki:coach:${fold(name)}`, 30 * 86400, async () => {
    try {
      const qs = new URLSearchParams({
        action: 'query',
        generator: 'search',
        gsrsearch: `${name} football manager`,
        gsrlimit: '1',
        prop: 'pageimages',
        piprop: 'thumbnail',
        pithumbsize: '200',
        format: 'json',
      });
      const res = await fetch(`https://en.wikipedia.org/w/api.php?${qs}`, { headers: { 'User-Agent': 'Stakely/1.0' } });
      if (!res.ok) return null;
      const d = await res.json();
      const page = Object.values(d?.query?.pages ?? {})[0] as Raw | undefined;
      const title = fold(String(page?.title ?? ''));
      const ok = fold(name).split(/\s+/).some((w) => w.length >= 4 && title.includes(w));
      const src = page?.thumbnail?.source;
      return { u: ok && typeof src === 'string' && src.startsWith('https://') ? src : null };
    } catch {
      return null;
    }
  });
  return (r.data as { u?: string | null } | undefined)?.u ?? null;
}

/**
 * Rivais nos dois sentidos. Na Sportmonks a rivalidade só está guardada de um lado (o Internacional tem o Grêmio,
 * o Grêmio não tem o Internacional), por isso lê-se a lista toda (~30 páginas) e guarda-se uma semana.
 */
async function rivalMap(): Promise<Record<string, number[]>> {
  const r = await cached('smx:rivals', 7 * 86400, async () => {
    const map: Record<string, number[]> = {};
    const add = (a: number, b: number) => {
      const l = (map[a] ??= []);
      if (!l.includes(b)) l.push(b);
    };
    for (let from = 1; from <= 100; from += 10) {
      const pages = await Promise.all(Array.from({ length: 10 }, (_, i) => sm<Raw[]>('football/rivals', { per_page: 50, page: from + i })));
      if (pages.some((p) => p.error)) return null;
      for (const p of pages) for (const x of p.data ?? []) if (x.team_id && x.rival_id) (add(x.team_id, x.rival_id), add(x.rival_id, x.team_id));
      if (pages.some((p) => !p.pagination?.has_more)) return map;
    }
    return map;
  });
  return (r.data as Record<string, number[]> | undefined) ?? {};
}

// --- Ausências -----------------------------------------------------------------------------------

const HURT: [RegExp, string][] = [
  [/red card|sending off/i, 'Castigo (vermelho)'],
  [/yellow card/i, 'Castigo (amarelos)'],
  [/suspen/i, 'Castigo'],
  [/hamstring/i, 'Lesão nos isquiotibiais'],
  [/cruciate|acl/i, 'Rotura de ligamentos'],
  [/knee/i, 'Lesão no joelho'],
  [/ankle/i, 'Lesão no tornozelo'],
  [/foot|toe/i, 'Lesão no pé'],
  [/calf/i, 'Lesão na barriga da perna'],
  [/thigh|quadriceps/i, 'Lesão na coxa'],
  [/groin|adductor/i, 'Lesão na virilha'],
  [/hip/i, 'Lesão na anca'],
  [/back|spine/i, 'Lesão nas costas'],
  [/shoulder/i, 'Lesão no ombro'],
  [/achilles/i, 'Lesão no tendão de Aquiles'],
  [/muscle|muscular|strain/i, 'Lesão muscular'],
  [/head|concussion/i, 'Pancada na cabeça'],
  [/illness|virus|sick|flu/i, 'Doença'],
  [/surgery/i, 'Operado'],
  [/personal|family/i, 'Motivos pessoais'],
  [/fitness|knock/i, 'Problema físico'],
];
function reason(category: unknown, type: unknown) {
  const t = String(type ?? '');
  const hit = HURT.find(([re]) => re.test(t));
  if (hit) return hit[1];
  return category === 'suspension' ? 'Castigo' : category === 'injury' ? 'Lesão' : 'Indisponível';
}
function absence(s: Raw, player: Raw) {
  return {
    player: nameOf(player) || 'Jogador',
    photo: photo(player?.image_path),
    kind: s?.category === 'suspension' ? 'suspension' : s?.category === 'injury' ? 'injury' : 'other',
    reason: reason(s?.category, s?.type?.name),
    until: s?.end_date ?? null,
    missed: s?.games_missed ?? null,
  };
}

// --- Jogo ----------------------------------------------------------------------------------------

async function fixtureExtra(id: number): Promise<Extra> {
  const make = async () => {
    const r = await sm<Raw>(`football/fixtures/${id}`, {
      include: 'tvStations.tvStation;sidelined.sideline.player;sidelined.sideline.type;weatherReport;coaches;matchfacts',
    });
    if (r.error || !r.data) return null;
    const f = r.data;
    const tv = new Map<string, { name: string; logo: string | null; url: string | null; pt: boolean }>();
    for (const t of f.tvstations ?? []) {
      const s = t.tvstation;
      if (!s?.name) continue;
      const pt = t.country_id === PORTUGAL;
      const o = tv.get(s.name);
      if (!o || (pt && !o.pt)) tv.set(s.name, { name: String(s.name), logo: photo(s.image_path), url: s.url ?? null, pt });
    }
    const out = (f.sidelined ?? [])
      .filter((x: Raw) => x.sideline)
      .map((x: Raw) => ({ team: x.participant_id, ...absence(x.sideline, x.sideline.player) }));
    const w = f.weatherreport;
    return {
      done: [5, 7, 8].includes(Number(f.state_id)),
      // Os canais portugueses e, de resto, só os que têm logótipo (vêm ~190 de todo o mundo).
      tv: [...tv.values()]
        .sort((a, b) => Number(b.pt) - Number(a.pt) || Number(!!b.logo) - Number(!!a.logo) || a.name.localeCompare(b.name))
        .slice(0, 16),
      tvTotal: tv.size,
      out,
      weather: w
        ? {
            temp: w.temperature?.current ?? w.temperature?.day ?? null,
            feels: w.feels_like?.current ?? w.feels_like?.day ?? null,
            desc: String(w.description ?? ''),
            icon: w.icon ?? null,
            wind: w.wind?.speed ?? null,
            humidity: w.humidity ?? null,
          }
        : null,
      coaches: await Promise.all(
        (f.coaches ?? []).map(async (c: Raw) => ({ team: c.meta?.participant_id ?? null, name: nameOf(c), photo: photo(c.image_path) ?? (await wikiPhoto(nameOf(c))) })),
      ),
      facts: (f.matchfacts ?? []).map((m: Raw) => String(m?.fact ?? m?.description ?? m?.value ?? '')).filter(Boolean),
    };
  };
  // Antes do jogo as ausências e os canais mudam: 1 hora. Terminado, uma semana.
  const key = `smx2:fixture?id=${id}`;
  const hit = await read(key);
  const life = (hit?.data as { done?: boolean } | null)?.done ? 7 * 86400 : 3600;
  return cached(key, life, make);
}

// --- Clube ---------------------------------------------------------------------------------------

/** Equipas B, sub-23, sub-19… (as transferências internas não interessam). */
const YOUTH = /\b(u\d{2}|ii|b|sub-?\d{2}|reserves?|youth|juniors?)\b/i;

async function teamExtra(team: number): Promise<Extra> {
  return cached(`smx3:team?id=${team}`, 12 * 3600, async () => {
    const [t, tr, rv] = await Promise.all([
      sm<Raw>(`football/teams/${team}`, { include: 'sidelined.player;sidelined.type;rivals;coaches.coach' }),
      sm<Raw[]>(`football/transfers/teams/${team}`, { include: 'player;fromTeam;toTeam;type', order: 'desc', per_page: 50 }),
      rivalMap(),
    ]);
    if (t.error || !t.data) return null;
    const x = t.data;
    const coach = (x.coaches ?? []).find((c: Raw) => c.active && c.coach);
    const side = (m: Raw) => (m ? { id: m.id, name: String(m.name ?? ''), logo: photo(m.image_path) } : null);
    const transfers = (tr.data ?? [])
      .filter((m: Raw) => m.completed !== false && m.player && m.date)
      .filter((m: Raw) => !(YOUTH.test(String(m.fromteam?.name ?? '')) && m.to_team_id === team) && !(YOUTH.test(String(m.toteam?.name ?? '')) && m.from_team_id === team))
      .sort((a: Raw, b: Raw) => String(b.date).localeCompare(String(a.date)))
      .slice(0, 12)
      .map((m: Raw) => ({
        date: m.date,
        player: nameOf(m.player),
        photo: photo(m.player?.image_path),
        dir: m.to_team_id === team ? 'in' : 'out',
        from: side(m.fromteam),
        to: side(m.toteam),
        type: /loan/i.test(String(m.type?.name ?? '')) ? 'Empréstimo' : /free/i.test(String(m.type?.name ?? '')) ? 'Livre' : 'Transferência',
        fee: m.amount ?? null,
      }));
    // Os rivais guardados do outro lado vêm à parte (nome e emblema), no máximo 4.
    const rivals = (x.rivals ?? []).map(side).filter(Boolean) as { id: number }[];
    const missing = (rv[team] ?? []).filter((id) => !rivals.some((o) => o.id === id)).slice(0, 4);
    const more = await Promise.all(missing.map((id) => sm<Raw>(`football/teams/${id}`, { select: 'name,image_path' }).then((r) => side(r.data as Raw))));
    rivals.push(...(more.filter(Boolean) as { id: number }[]));
    const boss = coach?.coach;
    return {
      out: (x.sidelined ?? []).filter((s: Raw) => !s.completed).map((s: Raw) => absence(s, s.player)),
      rivals,
      coach: boss ? { name: nameOf(boss), photo: photo(boss.image_path) ?? (await wikiPhoto(nameOf(boss))), since: coach.start ?? null } : null,
      transfers,
    };
  });
}

// --- Liga: números da época, da última jornada e equipa da semana -----------------------------------

type Stat = { type_id: number; value?: Raw };
type Club = { name: string; logo: string | null } | null;
/** Cara e equipa dos líderes da época (a estatística da época só traz o nome). */
type Faces = Partial<Record<'scorer' | 'assists' | 'carded' | 'best', { photo: string | null; team: Club; n?: number }>> & { teamLogo?: string | null };

const club = (t: Raw): Club => (t?.name ? { name: String(t.name), logo: photo(t.image_path) } : null);

/** Líder de uma tabela de melhores (208 golos, 209 assistências, 84 amarelos), com foto e equipa. */
async function leader(sid: number, type: number) {
  const r = await sm<Raw[]>(`football/topscorers/seasons/${sid}`, {
    filters: `seasonTopscorerTypes:${type}`,
    include: 'player:display_name,image_path;participant:name,image_path',
    per_page: 1,
  });
  const x = r.data?.[0];
  return x?.player ? { photo: photo(x.player.image_path), team: club(x.participant), n: Number(x.total ?? 0) } : undefined;
}

/** Foto do jogador e a equipa em que jogou nessa época (pode já ter mudado de clube). */
async function playerFace(sid: number, id: unknown) {
  if (!Number(id)) return undefined;
  const r = await sm<Raw>(`football/players/${Number(id)}`, {
    select: 'display_name,image_path',
    include: 'statistics.team:name,image_path',
    filters: `playerStatisticSeasons:${sid}`,
  });
  if (!r.data) return undefined;
  const st = (r.data.statistics ?? []).find((x: Raw) => x.team) ?? null;
  return { photo: photo(r.data.image_path), team: club(st?.team) };
}

async function seasonFaces(sid: number, list: Stat[]): Promise<Faces> {
  const v = (t: number) => list.find((x) => x.type_id === t)?.value ?? null;
  const [scorer, assists, carded, best, team] = await Promise.all([
    leader(sid, 208),
    leader(sid, 209),
    leader(sid, 84),
    playerFace(sid, v(211)?.player_id),
    Number(v(212)?.team_id) ? sm<Raw>(`football/teams/${Number(v(212).team_id)}`, { select: 'name,image_path' }) : null,
  ]);
  return { scorer, assists, carded, best, teamLogo: photo(team?.data?.image_path) };
}

function summary(list: Stat[], faces: Faces = {}) {
  const v = (t: number) => list.find((s) => s.type_id === t)?.value ?? null;
  const matches = v(188);
  const goals = v(191);
  const wins = v(201);
  const played = Number(matches?.played ?? matches?.total ?? 0) || null;
  const top = (t: number, k: 'scorer' | 'assists' | 'carded') => {
    const x = v(t);
    const f = faces[k];
    return x?.player_name ? { name: String(x.player_name), n: Number(x.count ?? f?.n ?? 0), photo: f?.photo ?? null, team: f?.team ?? null } : null;
  };
  return {
    matches: played,
    goals: goals?.total ?? null,
    goalsAvg: played && goals?.total != null ? Math.round((goals.total / played) * 100) / 100 : null,
    homeWin: wins?.home ?? null,
    awayWin: wins?.away ?? null,
    draw: v(190)?.percentage ?? null,
    btts: v(192)?.percentage ?? null,
    over25: v(197)?.over?.['2_5']?.percentage ?? null,
    cleanSheets: v(194)?.percentage ?? null,
    cards: v(193)?.average_yellowcards ?? null,
    reds: v(193)?.average_redcards ?? null,
    corners: v(34)?.avg_per_match ?? null,
    minutes: v(196) ? Object.entries(v(196) as Record<string, { percentage?: number }>).map(([k, x]) => [k, x?.percentage ?? 0]) : null,
    scorer: top(208, 'scorer'),
    assists: top(209, 'assists'),
    carded: top(210, 'carded'),
    bestPlayer: v(211)?.player_name
      ? { name: String(v(211).player_name), rating: Number(v(211).rating), photo: faces.best?.photo ?? null, team: faces.best?.team ?? null }
      : null,
    bestTeam: v(212)?.team_name ? { name: String(v(212).team_name), rating: Number(v(212).rating), logo: faces.teamLogo ?? null } : null,
  };
}

async function leagueExtra(league: number, year: number): Promise<Extra> {
  const sid = await seasonId(league, year);
  if (!sid) return { data: null };
  return cached(`smx3:league?sid=${sid}`, 6 * 3600, async () => {
    const [s, rounds] = await Promise.all([sm<Raw>(`football/seasons/${sid}`, { include: 'statistics' }), sm<Raw[]>(`football/rounds/seasons/${sid}`)]);
    if (s.error || !s.data) return null;
    const last = (rounds.data ?? []).filter((r: Raw) => r.finished).sort((a: Raw, b: Raw) => String(a.ending_at ?? '').localeCompare(String(b.ending_at ?? ''))).pop();
    let round = null;
    if (last) {
      const [rs, tw] = await Promise.all([sm<Stat[]>(`football/statistics/rounds/${last.id}`), sm<Raw[]>(`football/team-of-the-week/rounds/${last.id}`, { include: 'player;team' })]);
      round = {
        name: /^\d+$/.test(String(last.name)) ? `Jornada ${last.name}` : String(last.name ?? ''),
        stats: rs.data?.length ? summary(rs.data) : null,
        totw: (tw.data ?? [])
          .map((p: Raw) => ({
            id: p.player_id,
            name: nameOf(p.player),
            photo: photo(p.player?.image_path),
            pos: p.player?.position_id ?? null,
            slot: Number(p.formation_position ?? 0),
            team: p.team ? { id: p.team.id, name: String(p.team.name ?? ''), logo: photo(p.team.image_path) } : null,
            rating: p.rating ?? null,
          }))
          .sort((a: { slot: number }, b: { slot: number }) => a.slot - b.slot),
        formation: (tw.data ?? [])[0]?.formation ?? null,
      };
    }
    const faces = await seasonFaces(sid, s.data.statistics ?? []);
    return { season: String(s.data.name ?? ''), stats: summary(s.data.statistics ?? [], faces), round };
  });
}

// --- As duas fontes juntas --------------------------------------------------------------------------

type Fx = { response?: Raw[] };

/** Jogo: os extras da Sportmonks mais a previsão e as ausências da API-Football (sem repetir jogadores). */
async function bothFixture(id: number): Promise<Extra> {
  if (id < SM_MIN_ID) {
    const r = await footballData('fixtures', { id });
    const f = (r.data as Fx)?.response?.[0];
    return f ? { data: await afFixtureExtra(f) } : { data: null };
  }
  const [base, afId, f] = await Promise.all([fixtureExtra(id), afFixtureId(id, games).catch(() => null), games.one(id)]);
  if (!afId || !f) return base.data ? { data: { ...(base.data as object), prediction: null } } : base;
  const done = ['FT', 'AET', 'PEN'].includes(f.fixture?.status?.short);
  const [pred, inj] = await Promise.all([prediction(afId), injuries(afId, done ? 7 * 86400 : 3600)]);
  const x = (base.data ?? { done, tv: [], tvTotal: 0, out: [], weather: null, coaches: [], facts: [] }) as { out: { team?: number | null; player: string }[] };
  const teams = [f.teams.home, f.teams.away].map((t: Raw) => ({ id: Number(t.id), name: String(t.name) }));
  return { data: { ...x, out: mergeOut(x.out ?? [], inj ?? [], teams), prediction: pred } };
}

async function bothLeague(league: number, season: number): Promise<Extra> {
  if (!afLeague(league)) return leagueExtra(league, season);
  const r = await footballData('fixtures', { league, season });
  const data = await afLeagueExtra(league, season, ((r.data as Fx)?.response ?? []) as Raw[]);
  return data ? { data } : { error: 'A API-Football não respondeu.' };
}

/** `sm/extra`: { kind: 'fixture', fixture } | { kind: 'team', team } | { kind: 'league', league, season }. */
export async function smExtra(p: Record<string, unknown>): Promise<Extra> {
  const int = (v: unknown) => {
    const n = Number(v);
    return Number.isInteger(n) && n > 0 ? n : 0;
  };
  if (p.kind === 'fixture' && int(p.fixture)) return bothFixture(int(p.fixture));
  if (p.kind === 'team' && int(p.team)) {
    if (!isAfTeam(p.team)) return teamExtra(int(p.team));
    const data = await afTeamExtra(int(p.team));
    return data ? { data } : { error: 'A API-Football não respondeu.' };
  }
  if (p.kind === 'league' && int(p.league) && int(p.season) > 2000 && int(p.season) < 2100) return bothLeague(int(p.league), int(p.season));
  return { error: 'Pedido inválido.' };
}
