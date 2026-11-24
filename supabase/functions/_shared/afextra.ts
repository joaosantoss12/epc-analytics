// Extras da API-Football, a juntar aos da Sportmonks sem repetir: previsão (probabilidades e comparação das equipas)
// e lesões/castigos para todos os jogos; treinadores, transferências e líderes da liga para as competições que só
// existem na API-Football (Champions, Liga Europa, Conference, taças…). Tudo com cache partilhada.
import { AF_TEAM } from './afdata.ts';
import { callApi, type Params } from './apifootball.ts';
import { age, read, similar, write } from './cache.ts';
import type { Raw } from './sportmonks.ts';

const fold = (x: string) => x.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();
const surname = (x: string) => fold(x).split(/[\s.]+/).filter(Boolean).pop() ?? '';

/** Um pedido à API-Football (a cache fica a cargo de quem chama); null se falhar. */
async function af(path: string, p: Params): Promise<Raw[] | null> {
  const r = await callApi(path, p);
  if (r.error) return null;
  return ((r.data?.response as Raw[]) ?? []) as Raw[];
}

async function cached<T>(key: string, life: number, make: () => Promise<T | null>): Promise<T | null> {
  const hit = await read(key);
  if (hit && age(hit) < life) return hit.data as T;
  const data = await make();
  if (data == null) return (hit?.data as T) ?? null;
  await write(key, data);
  return data;
}

// --- Previsão ------------------------------------------------------------------------------------

const pctNum = (v: unknown) => {
  const n = parseFloat(String(v ?? ''));
  return Number.isFinite(n) ? n : null;
};

export interface Prediction {
  percent: { home: number | null; draw: number | null; away: number | null };
  advice: string | null;
  winner: { name: string; comment: string | null } | null;
  underOver: string | null;
  goals: { home: string | null; away: string | null };
  comparison: { key: string; home: number; away: number }[];
}

export async function prediction(afFixture: number): Promise<Prediction | null> {
  return cached(`afx:pred?id=${afFixture}`, 6 * 3600, async () => {
    const list = await af('predictions', { fixture: afFixture });
    const x = list?.[0];
    if (!x?.predictions) return list ? ({ none: true } as unknown as Prediction) : null;
    const p = x.predictions;
    const comparison = Object.entries((x.comparison ?? {}) as Record<string, { home: string; away: string }>)
      .map(([key, v]) => ({ key, home: pctNum(v?.home) ?? 0, away: pctNum(v?.away) ?? 0 }))
      .filter((c) => c.home + c.away > 0);
    return {
      percent: { home: pctNum(p.percent?.home), draw: pctNum(p.percent?.draw), away: pctNum(p.percent?.away) },
      advice: p.advice ? String(p.advice) : null,
      winner: p.winner?.name ? { name: String(p.winner.name), comment: p.winner.comment ? String(p.winner.comment) : null } : null,
      underOver: p.under_over ? String(p.under_over) : null,
      goals: { home: p.goals?.home ?? null, away: p.goals?.away ?? null },
      comparison,
    };
  }).then((v) => (v && !(v as unknown as { none?: boolean }).none ? v : null));
}

// --- Ausências -----------------------------------------------------------------------------------

export interface Out {
  team: number;
  /** Nome da equipa na API-Football (para ligar à da Sportmonks). */
  teamName?: string;
  player: string;
  photo: string | null;
  kind: 'injury' | 'suspension' | 'other';
  reason: string;
  until: string | null;
  missed: number | null;
}

const PT: [RegExp, string][] = [
  [/red card/i, 'Cartão vermelho'],
  [/yellow card/i, 'Acumulação de amarelos'],
  [/suspen/i, 'Castigo'],
  [/knee/i, 'Lesão no joelho'],
  [/ankle/i, 'Lesão no tornozelo'],
  [/hamstring/i, 'Lesão muscular (posterior da coxa)'],
  [/thigh/i, 'Lesão na coxa'],
  [/calf/i, 'Lesão na barriga da perna'],
  [/groin/i, 'Lesão na virilha'],
  [/muscle/i, 'Lesão muscular'],
  [/back/i, 'Lesão nas costas'],
  [/foot/i, 'Lesão no pé'],
  [/shoulder/i, 'Lesão no ombro'],
  [/head|concussion/i, 'Pancada na cabeça'],
  [/illness|virus|sick/i, 'Doença'],
  [/international/i, 'Ao serviço da seleção'],
  [/personal|family/i, 'Motivos pessoais'],
  [/rest/i, 'Poupado'],
  [/coach|decision/i, 'Opção técnica'],
  [/injur/i, 'Lesão'],
];

/** Lesões e castigos de um jogo na API-Football (IDs de equipa já deslocados). */
export async function injuries(afFixture: number, life = 3600): Promise<Out[] | null> {
  const list = await cached(`afx:inj?id=${afFixture}`, life, () => af('injuries', { fixture: afFixture }));
  if (!list) return null;
  return list
    .filter((x) => x.player?.name)
    .map((x) => {
      const why = String(x.player.reason ?? '');
      const susp = /card|suspen/i.test(why);
      const doubt = /questionable/i.test(String(x.player.type ?? ''));
      const reason = (PT.find(([r]) => r.test(why))?.[1] ?? (why || 'Indisponível')) + (doubt ? ' (dúvida)' : '');
      return {
        team: Number(x.team?.id) + AF_TEAM,
        teamName: String(x.team?.name ?? ''),
        player: String(x.player.name),
        photo: typeof x.player.photo === 'string' ? x.player.photo : null,
        kind: susp ? 'suspension' : /injur|knee|ankle|muscle|hamstring|thigh|calf|groin|back|foot|shoulder|head/i.test(why) ? 'injury' : 'other',
        reason,
        until: null,
        missed: null,
      } as Out;
    });
}

/** Junta ausências das duas fontes: as da API-Football passam para a equipa da Sportmonks pelo nome e as repetidas caem. */
export function mergeOut<T extends { team?: number | null; player: string }>(sm: T[], afOut: Out[], teams: { id: number; name: string }[]): T[] {
  const out = [...sm];
  for (const { teamName, ...a } of afOut) {
    const name = teamName ?? '';
    const best = teams.map((t) => ({ t, s: similar(t.name, name) })).sort((x, y) => y.s - x.s)[0];
    if (!best || best.s < 0.5) continue;
    const team = best.t.id;
    const dup = out.some((o) => o.team === team && (fold(o.player) === fold(a.player) || surname(o.player) === surname(a.player)));
    if (!dup) out.push({ ...a, team } as unknown as T);
  }
  return out;
}

// --- Treinadores ---------------------------------------------------------------------------------

/** Treinador atual de uma equipa da API-Football (ID original), com a data de entrada. */
export async function coach(team: number): Promise<{ name: string; photo: string | null; since: string | null } | null> {
  return cached(`afx:coach?team=${team}`, 7 * 86400, async () => {
    const list = await af('coachs', { team });
    if (!list) return null;
    const now = list
      .map((c) => ({ c, job: (c.career ?? []).find((j: Raw) => Number(j.team?.id) === team && !j.end) }))
      .filter((x) => x.job)
      .sort((a, b) => String(b.job.start ?? '').localeCompare(String(a.job.start ?? '')))[0];
    const c = now?.c ?? list[0];
    return c ? { name: String(c.name ?? ''), photo: typeof c.photo === 'string' ? c.photo : null, since: now?.job?.start ?? null } : { name: '', photo: null, since: null };
  }).then((v) => (v?.name ? v : null));
}

// --- Jogo da API-Football ------------------------------------------------------------------------

export async function afFixtureExtra(fixture: Raw) {
  const id = Number(fixture.fixture.id);
  const done = ['FT', 'AET', 'PEN'].includes(fixture.fixture?.status?.short);
  const teams = [fixture.teams.home, fixture.teams.away].map((t: Raw) => Number(t.id) - AF_TEAM);
  const [out, pred, ...coaches] = await Promise.all([injuries(id, done ? 7 * 86400 : 3600), prediction(id), ...teams.map((t) => (t > 0 ? coach(t) : null))]);
  return {
    done,
    tv: [],
    tvTotal: 0,
    out: (out ?? []).map(({ teamName: _n, ...o }) => o),
    weather: null,
    coaches: coaches.flatMap((c, i) => (c ? [{ team: teams[i] + AF_TEAM, name: c.name, photo: c.photo }] : [])),
    facts: [],
    prediction: pred,
  };
}

// --- Clube da API-Football -----------------------------------------------------------------------

const money = (t: string) => {
  const m = /([\d.,]+)\s*([MK])/i.exec(t);
  if (!m) return null;
  const n = parseFloat(m[1].replace(',', '.'));
  return Number.isFinite(n) ? Math.round(n * (m[2].toUpperCase() === 'M' ? 1e6 : 1e3)) : null;
};

export function afTeamExtra(appTeam: number) {
  return cached(`afx:team?id=${appTeam}`, 12 * 3600, () => teamExtra(appTeam));
}

async function teamExtra(appTeam: number) {
  const team = appTeam - AF_TEAM;
  const [boss, tr, next] = await Promise.all([
    coach(team),
    cached(`afx:transfers?team=${team}`, 24 * 3600, () => af('transfers', { team })),
    af('fixtures', { team, next: 1 }),
  ]);
  const since = new Date(Date.now() - 2 * 365 * 86400 * 1000).toISOString().slice(0, 10);
  const transfers = (tr ?? [])
    .flatMap((p: Raw) => (p.transfers ?? []).map((t: Raw) => ({ p, t })))
    .filter(({ t }) => t.date && String(t.date) >= since && t.teams?.in && t.teams?.out)
    .sort((a, b) => String(b.t.date).localeCompare(String(a.t.date)))
    .slice(0, 12)
    .map(({ p, t }) => {
      const type = String(t.type ?? '');
      const side = (x: Raw) => ({ id: Number(x.id) + AF_TEAM, name: String(x.name ?? ''), logo: typeof x.logo === 'string' ? x.logo : null });
      return {
        date: t.date,
        player: String(p.player?.name ?? ''),
        photo: p.player?.id ? `https://media.api-sports.io/football/players/${p.player.id}.png` : null,
        dir: Number(t.teams.in.id) === team ? 'in' : 'out',
        from: side(t.teams.out),
        to: side(t.teams.in),
        type: /loan/i.test(type) ? 'Empréstimo' : /free/i.test(type) ? 'Livre' : 'Transferência',
        fee: money(type),
      };
    });
  const nf = next?.[0]?.fixture?.id;
  const out = nf ? ((await injuries(Number(nf))) ?? []).filter((o) => o.team === appTeam).map(({ team: _t, teamName: _n, ...o }) => o) : [];
  return { out, rivals: [], coach: boss, transfers };
}

// --- Liga da API-Football ------------------------------------------------------------------------

async function leaderOf(path: string, league: number, season: number, pick: (s: Raw) => number) {
  const list = await af(path, { league, season });
  const x = list?.[0];
  if (!x?.player) return null;
  const s = x.statistics?.[0] ?? {};
  return {
    name: String(x.player.name ?? ''),
    n: pick(s),
    photo: typeof x.player.photo === 'string' ? x.player.photo : null,
    team: s.team?.name ? { name: String(s.team.name), logo: s.team.logo ?? null } : null,
  };
}

/** Números da época calculados com os jogos terminados (a API-Football não os dá feitos) e os líderes. */
export async function afLeagueExtra(league: number, season: number, fixtures: Raw[]) {
  return cached(`afx:league?l=${league}&s=${season}`, 6 * 3600, async () => {
    const [scorer, assists, carded] = await Promise.all([
      leaderOf('players/topscorers', league, season, (s) => Number(s.goals?.total ?? 0)),
      leaderOf('players/topassists', league, season, (s) => Number(s.goals?.assists ?? 0)),
      leaderOf('players/topyellowcards', league, season, (s) => Number(s.cards?.yellow ?? 0)),
    ]);
    const done = fixtures.filter((f) => ['FT', 'AET', 'PEN'].includes(f.fixture?.status?.short) && f.score?.fulltime?.home != null);
    const n = done.length;
    const pc = (k: number) => (n ? Math.round((k / n) * 1000) / 10 : null);
    let goals = 0, home = 0, away = 0, draw = 0, btts = 0, over = 0, clean = 0;
    for (const f of done) {
      const h = Number(f.score.fulltime.home);
      const a = Number(f.score.fulltime.away);
      goals += h + a;
      if (h > a) home++;
      else if (a > h) away++;
      else draw++;
      if (h > 0 && a > 0) btts++;
      if (h + a > 2) over++;
      if (h === 0 || a === 0) clean++;
    }
    const years = fixtures.map((f) => String(f.fixture?.date ?? '').slice(0, 4)).filter(Boolean).sort();
    const [a, b] = [years[0], years[years.length - 1]];
    return {
      season: a && b && a !== b ? `${a}/${b.slice(2)}` : a || String(season),
      stats: {
        matches: n || null,
        goals: n ? goals : null,
        goalsAvg: n ? Math.round((goals / n) * 100) / 100 : null,
        homeWin: pc(home),
        awayWin: pc(away),
        draw: pc(draw),
        btts: pc(btts),
        over25: pc(over),
        cleanSheets: pc(clean),
        cards: null,
        reds: null,
        corners: null,
        minutes: null,
        scorer,
        assists,
        carded,
        bestPlayer: null,
        bestTeam: null,
      },
      round: null,
    };
  });
}
