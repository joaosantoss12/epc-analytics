import { useMemo, useState } from 'react';
import { isDayPeriod } from '../lib/football';
import { ApiNotice } from '../components/ApiNotice';
import { gridCols, useColumns } from '../components/Columns';
import { FavFilter } from '../components/FavStar';
import { FixtureModal } from '../components/FixtureModal';
import { Icon, type IconName } from '../components/Icon';
import { LeaguePicker } from '../components/LeaguePicker';
import { FilterCard, InfoPill, MatchHead } from '../components/MatchCard';
import { PeriodPicker } from '../components/PeriodPicker';
import { ClearFilters, EmptyState, Meter, PageHeader, Range, Segmented, Skeleton } from '../components/ui';
import { useFavoriteFixture } from '../context/DataContext';
import { inPeriod, isFinished, modelFixtures, modelInput, relatedLeagues, type Fixture, type Period } from '../lib/football';
import { plainPct } from '../lib/format';
import { useFilter } from '../lib/persist';
import { leagueMatchStats, type MatchStat } from '../lib/referees';
import { useAsync } from '../lib/useAsync';

// Planeamento Live: os jogos com melhor perfil para entrar ao vivo em golos, amarelos e cantos, a partir do que as
// equipas fizeram esta época. Golos por parte vêm da lista da época (resultado ao intervalo); os minutos dos golos e dos
// cartões e os cantos vêm do resumo por jogo do servidor (o mesmo do Construtor), por isso não há pedidos novos à API.

type Tab = 'goals' | 'cards' | 'corners';
type MarketKey = 'g2h' | 'g1h05' | 'g1h15' | 'glate' | 'y2h' | 'y1h05' | 'y1h15' | 'ylate' | 'c2h' | 'c1h35' | 'c1h45' | 'ctot';

/** Um jogo terminado, com o que interessa a cada mercado (ausente = sem esse dado). */
interface Game {
  id: number;
  h: number;
  a: number;
  h1?: number;
  h2?: number;
  /** Golos dos 71' ao fim dos 90 (descontos incluídos). */
  late?: number;
  y1?: number;
  y2?: number;
  ylate?: number;
  corners?: number;
  /** Cantos por parte (só nos jogos com os cantos da 1ª parte já recolhidos). */
  c1?: number;
  c2?: number;
}

interface Market {
  key: MarketKey;
  tab: Tab;
  label: string;
  /** O que se mede (média por jogo). */
  metric: string;
  short: string;
  def: number;
  max: number;
  step: number;
  value: (g: Game) => number | undefined;
  hitLabel: string;
  hit: (v: number) => boolean;
}

const LATE_FROM = 71;
const MARKETS: Market[] = [
  { key: 'g2h', tab: 'goals', label: '+2 golos no jogo', metric: 'Média de golos na 2ª parte', short: 'Golos 2ªP', def: 1.8, max: 3.5, step: 0.05, value: (g) => g.h2, hitLabel: '2+ golos na 2ª parte', hit: (v) => v >= 2 },
  { key: 'g1h05', tab: 'goals', label: '+0.5 golos na 1ª parte', metric: 'Média de golos na 1ª parte', short: 'Golos 1ªP', def: 0.7, max: 2.5, step: 0.05, value: (g) => g.h1, hitLabel: 'Golo na 1ª parte', hit: (v) => v >= 1 },
  { key: 'g1h15', tab: 'goals', label: '+1.5 golos na 1ª parte', metric: 'Média de golos na 1ª parte', short: 'Golos 1ªP', def: 1.5, max: 2.5, step: 0.05, value: (g) => g.h1, hitLabel: '2+ golos na 1ª parte', hit: (v) => v >= 2 },
  { key: 'glate', tab: 'goals', label: '+1 golo limite', metric: 'Média de golos nos últimos 20 min', short: 'Golos 71′+', def: 0.9, max: 2, step: 0.05, value: (g) => g.late, hitLabel: 'Golo depois dos 70′', hit: (v) => v >= 1 },
  { key: 'y2h', tab: 'cards', label: 'Mais amarelos no jogo', metric: 'Média de amarelos na 2ª parte', short: 'Amarelos 2ªP', def: 2.5, max: 5, step: 0.1, value: (g) => g.y2, hitLabel: '2+ amarelos na 2ª parte', hit: (v) => v >= 2 },
  { key: 'y1h05', tab: 'cards', label: '+0.5 amarelos na 1ª parte', metric: 'Média de amarelos na 1ª parte', short: 'Amarelos 1ªP', def: 1.2, max: 4, step: 0.1, value: (g) => g.y1, hitLabel: 'Amarelo na 1ª parte', hit: (v) => v >= 1 },
  { key: 'y1h15', tab: 'cards', label: '+1.5 amarelos na 1ª parte', metric: 'Média de amarelos na 1ª parte', short: 'Amarelos 1ªP', def: 2, max: 4, step: 0.1, value: (g) => g.y1, hitLabel: '2+ amarelos na 1ª parte', hit: (v) => v >= 2 },
  { key: 'ylate', tab: 'cards', label: '+1 amarelo limite', metric: 'Média de amarelos nos últimos 20 min', short: 'Amarelos 71′+', def: 1.3, max: 3, step: 0.1, value: (g) => g.ylate, hitLabel: 'Amarelo depois dos 70′', hit: (v) => v >= 1 },
  { key: 'c2h', tab: 'corners', label: 'Mais cantos na 2ª parte', metric: 'Média de cantos na 2ª parte', short: 'Cantos 2ªP', def: 6, max: 10, step: 0.1, value: (g) => g.c2, hitLabel: '5+ cantos na 2ª parte', hit: (v) => v >= 5 },
  { key: 'c1h35', tab: 'corners', label: '+3.5 cantos na 1ª parte', metric: 'Média de cantos na 1ª parte', short: 'Cantos 1ªP', def: 4.8, max: 9, step: 0.1, value: (g) => g.c1, hitLabel: '4+ cantos na 1ª parte', hit: (v) => v >= 4 },
  { key: 'c1h45', tab: 'corners', label: '+4.5 cantos na 1ª parte', metric: 'Média de cantos na 1ª parte', short: 'Cantos 1ªP', def: 5.5, max: 9, step: 0.1, value: (g) => g.c1, hitLabel: '5+ cantos na 1ª parte', hit: (v) => v >= 5 },
  { key: 'ctot', tab: 'corners', label: 'Cantos no jogo', metric: 'Média de cantos por jogo', short: 'Cantos', def: 10, max: 16, step: 0.25, value: (g) => g.corners, hitLabel: '10+ cantos', hit: (v) => v >= 10 },
];
const byKey = new Map(MARKETS.map((m) => [m.key, m]));
const TABS: { value: Tab; label: string; icon: IconName; first: MarketKey }[] = [
  { value: 'goals', label: 'Golos', icon: 'ball', first: 'g2h' },
  { value: 'cards', label: 'Amarelos', icon: 'cards', first: 'y2h' },
  { value: 'corners', label: 'Cantos', icon: 'flag', first: 'c2h' },
];
const DEFAULT_MIN = Object.fromEntries(MARKETS.map((m) => [m.key, m.def])) as Record<MarketKey, number>;

interface Filters {
  leagues: number[];
  period: Period;
  market: MarketKey;
  min: Record<MarketKey, number>;
  /** 'venue': a equipa da casa só com os jogos em casa e a de fora só com os de fora. */
  scope: 'all' | 'venue';
  minPlayed: number;
}
const DEFAULTS: Filters = { leagues: [94, 39], period: 'today', market: 'g2h', min: DEFAULT_MIN, scope: 'all', minPlayed: 4 };

/** Junta a lista da época (golos por parte) com o resumo por jogo do servidor (minutos dos golos e cartões, cantos). */
function collect(fixtures: Fixture[], stats: MatchStat[]): Map<number, Game> {
  const games = new Map<number, Game>();
  for (const f of fixtures) {
    if (!isFinished(f)) continue;
    const ht = f.score.halftime;
    const ft = f.score.fulltime.home != null && f.score.fulltime.away != null ? f.score.fulltime : f.goals;
    const g: Game = { id: f.fixture.id, h: f.teams.home.id, a: f.teams.away.id };
    if (ht.home != null && ht.away != null && ft.home != null && ft.away != null) {
      g.h1 = ht.home + ht.away;
      g.h2 = Math.max(0, ft.home + ft.away - g.h1);
    }
    games.set(g.id, g);
  }
  for (const s of stats) {
    const g = games.get(s.id) ?? { id: s.id, h: s.h, a: s.a };
    if (s.g) g.late = s.g.filter(([m]) => m >= LATE_FROM && m <= 90).length;
    if (s.y) {
      const yellow = s.y.filter(([m, , t]) => t < 2 && m <= 90);
      g.y1 = yellow.filter(([m]) => m <= 45).length;
      g.y2 = yellow.length - g.y1;
      g.ylate = yellow.filter(([m]) => m >= LATE_FROM).length;
    }
    if (s.k) {
      g.corners = s.k[0] + s.k[1];
      if (s.kh) {
        g.c1 = s.kh[0] + s.kh[1];
        g.c2 = Math.max(0, g.corners - g.c1);
      }
    }
    games.set(g.id, g);
  }
  return games;
}

interface Side {
  n: number;
  avg: number;
  hit: number;
}
function sideStats(games: Game[], m: Market): Side | null {
  const vals = games.map(m.value).filter((v): v is number => v != null);
  if (!vals.length) return null;
  return { n: vals.length, avg: vals.reduce((a, v) => a + v, 0) / vals.length, hit: (vals.filter(m.hit).length / vals.length) * 100 };
}

export default function LiveEntry() {
  const [f, setF] = useFilter<Filters>('livePlan:filters', DEFAULTS, { fix: (v) => ({ ...DEFAULTS, ...v, min: { ...DEFAULTS.min, ...v.min }, period: isDayPeriod(v.period) && v.period < new Date().toLocaleDateString('sv-SE') ? DEFAULTS.period : v.period }) });
  const [favOnly, setFavOnly] = useFilter('livePlan:favOnly', false);
  const [sort, setSort] = useFilter<'best' | 'time'>('livePlan:sort', 'best');
  const [open, setOpen] = useState<Fixture | null>(null);
  const [cols, setCols] = useColumns('livePlan');
  const isFav = useFavoriteFixture();
  const set = <K extends keyof Filters>(k: K, v: Filters[K]) => setF((p) => ({ ...p, [k]: v }));
  const market = byKey.get(f.market) ?? MARKETS[0];
  const min = { ...DEFAULT_MIN, ...f.min };
  const tab = market.tab;

  const leaguesKey = f.leagues.join(',');
  const res = useAsync(() => Promise.all(f.leagues.map(modelFixtures)), [leaguesKey]);
  // Taças e provas europeias: as equipas jogam lá pouco, por isso contam também os campeonatos (como no Planeamento).
  const statLeagues = useMemo(() => [...new Set(f.leagues.flatMap((id) => [id, ...relatedLeagues(id)]))], [leaguesKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const stats = useAsync(() => Promise.all(statLeagues.map(leagueMatchStats)), [statLeagues.join(',')]);

  const { byTeam, cardCov, cornerCov } = useMemo(() => {
    const all = new Map<number, Game>();
    for (const r of res.data ?? []) for (const [id, g] of collect(modelInput(r)[0], [])) all.set(id, g);
    for (const [id, g] of collect([], (stats.data ?? []).flatMap((s) => s.response))) all.set(id, { ...all.get(id), ...g });
    const teams = new Map<number, { home: Game[]; away: Game[] }>();
    for (const g of all.values()) {
      for (const [t, side] of [
        [g.h, 'home'],
        [g.a, 'away'],
      ] as const) {
        const x = teams.get(t) ?? { home: [], away: [] };
        x[side].push(g);
        teams.set(t, x);
      }
    }
    // Minutos dos cartões: chegaram depois ao resumo do servidor e vão sendo recolhidos aos poucos.
    const withStats = [...all.values()].filter((g) => g.corners != null || g.late != null || g.y1 != null);
    const cardCov = withStats.length ? withStats.filter((g) => g.y1 != null).length / withStats.length : 1;
    // Cantos por parte: um pedido por jogo, recolhidos aos poucos no servidor.
    const withCorners = [...all.values()].filter((g) => g.corners != null);
    const cornerCov = withCorners.length ? withCorners.filter((g) => g.c1 != null).length / withCorners.length : 1;
    return { byTeam: teams, cardCov, cornerCov };
  }, [res.data, stats.data]);

  const rows = useMemo(() => {
    const out: { fx: Fixture; home: Side; away: Side; avg: number; hit: number; n: number; tabVals: { m: Market; avg: number; hit: number }[] }[] = [];
    const seen = new Set<number>();
    const gamesOf = (team: number, side: 'home' | 'away') => {
      const t = byTeam.get(team);
      if (!t) return [];
      return f.scope === 'venue' ? t[side] : [...t.home, ...t.away];
    };
    for (const r of res.data ?? []) {
      for (const fx of inPeriod(r.response, f.period)) {
        if (seen.has(fx.fixture.id) || (favOnly && !isFav(fx))) continue;
        seen.add(fx.fixture.id);
        const hg = gamesOf(fx.teams.home.id, 'home');
        const ag = gamesOf(fx.teams.away.id, 'away');
        const home = sideStats(hg, market);
        const away = sideStats(ag, market);
        if (!home || !away || home.n < f.minPlayed || away.n < f.minPlayed) continue;
        const avg = (home.avg + away.avg) / 2;
        if (avg < min[market.key]) continue;
        // Os outros números do mesmo tipo (um por medida: a 1ª parte aparece uma vez só).
        const others = MARKETS.filter((m, i, all) => m.tab === tab && m.short !== market.short && all.findIndex((x) => x.short === m.short) === i);
        const tabVals = others.flatMap((m) => {
          const a = sideStats(hg, m);
          const b = sideStats(ag, m);
          return a && b ? [{ m, avg: (a.avg + b.avg) / 2, hit: (a.hit + b.hit) / 2 }] : [];
        });
        out.push({ fx, home, away, avg, hit: (home.hit + away.hit) / 2, n: Math.min(home.n, away.n), tabVals });
      }
    }
    return sort === 'best'
      ? out.sort((x, y) => y.avg - x.avg || y.hit - x.hit || x.fx.fixture.timestamp - y.fx.fixture.timestamp)
      : out.sort((x, y) => x.fx.fixture.timestamp - y.fx.fixture.timestamp);
  }, [res.data, byTeam, f, favOnly, isFav, market, min, sort, tab]); // eslint-disable-line react-hooks/exhaustive-deps

  const loading = res.loading || stats.loading;
  const error = res.data?.find((r) => r.error)?.error ?? stats.data?.find((r) => r.error)?.error;
  const fmt = (v: number) => (market.step < 0.1 ? v.toFixed(2) : v.toFixed(1));

  return (
    <div className="mx-auto max-w-[calc(21.6rem_+_70%)] space-y-5">
      <PageHeader
        icon="zap"
        title="Planeamento Live"
        plan="elite"
        actions={<ClearFilters page="livePlan" />}
        subtitle="Os jogos com melhor perfil para entrar ao vivo em golos, amarelos e cantos, a partir do que as equipas fizeram esta época."
      />

      <div>
        <LeaguePicker multi value={f.leagues} onChange={(ids) => set('leagues', ids)} />
        <p className="mt-2 text-xs text-dim">
          {f.leagues.length} {f.leagues.length === 1 ? 'liga escolhida' : 'ligas escolhidas'} · mais em «Outras»
        </p>
      </div>

      <FilterCard
        top={
          <>
            <PeriodPicker value={f.period} onChange={(p) => set('period', p)} />
            <FavFilter on={favOnly} onChange={setFavOnly} />
          </>
        }
        cols={cols}
        onCols={setCols}
      >
        <div className="space-y-5 p-4 sm:p-5">
          <Segmented<Tab> label="Tipo de mercado" value={tab} onChange={(t) => set('market', TABS.find((x) => x.value === t)!.first)} options={TABS} />

          <div role="radiogroup" aria-label="Mercado" className="grid gap-2 sm:grid-cols-2">
            {MARKETS.filter((m) => m.tab === tab).map((m) => {
              const on = m.key === market.key;
              return (
                <button
                  key={m.key}
                  role="radio"
                  aria-checked={on}
                  onClick={() => set('market', m.key)}
                  className={`flex min-h-[56px] items-center gap-3 rounded-xl border px-3.5 py-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber ${
                    on ? 'border-amber/60 bg-amber-soft' : 'border-line bg-white/[0.02] hover:border-white/15'
                  }`}
                >
                  <span className={`grid h-5 w-5 shrink-0 place-items-center rounded-full border-2 ${on ? 'border-amber' : 'border-white/20'}`}>
                    {on && <span className="h-2 w-2 rounded-full bg-amber" />}
                  </span>
                  <span className="min-w-0">
                    <span className={`block text-sm font-semibold ${on ? 'text-amber' : ''}`}>{m.label}</span>
                    <span className="block text-xs text-sub">
                      {m.metric} ≥ <span className="nums">{m.step < 0.1 ? min[m.key].toFixed(2) : min[m.key].toFixed(1)}</span>
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
          {tab === 'cards' && !stats.loading && cardCov < 0.9 && (
            <p className="flex gap-2 rounded-xl border border-amber/30 bg-amber-soft px-3 py-2.5 text-xs text-sub">
              <Icon name="clock" className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber" />
              A recolher o minuto dos cartões dos jogos desta época ({plainPct(cardCov * 100)} já feito). Fica completo em 1–2 dias; até lá entram menos jogos.
            </p>
          )}
          {tab === 'corners' && !stats.loading && cornerCov < 0.9 && market.key !== 'ctot' && (
            <p className="flex gap-2 rounded-xl border border-amber/30 bg-amber-soft px-3 py-2.5 text-xs text-sub">
              <Icon name="clock" className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber" />
              A recolher os cantos por parte dos jogos desta época ({plainPct(cornerCov * 100)} já feito), dos mais recentes para trás. Até estar completo entram menos jogos.
            </p>
          )}
          {tab === 'corners' && (
            <p className="flex gap-2 rounded-xl border border-line bg-white/[0.02] px-3 py-2.5 text-xs text-sub">
              <Icon name="info" className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              A API não dá o minuto de cada canto: há 1ª parte, 2ª parte e total, mas não os últimos 20 minutos.
            </p>
          )}

          <div className="grid gap-x-8 gap-y-5 sm:grid-cols-2">
            <Range
              label={market.metric}
              value={min[market.key]}
              display={`≥ ${fmt(min[market.key])}`}
              max={market.max}
              step={market.step}
              onChange={(n) => set('min', { ...min, [market.key]: n })}
            />
            <div className="flex flex-wrap items-end justify-between gap-3">
              <Segmented
                label="Jogos que contam"
                value={f.scope}
                onChange={(v) => set('scope', v)}
                options={[
                  { value: 'all', label: 'Todos' },
                  { value: 'venue', label: 'Casa / Fora' },
                ]}
              />
              <label className="flex items-center gap-2">
                <span className="eyebrow">Mín. jogos</span>
                <input type="number" min={1} max={20} className="input nums min-h-[40px] w-16 text-center" value={f.minPlayed} onChange={(e) => set('minPlayed', Math.max(1, Number(e.target.value)))} />
              </label>
            </div>
          </div>
          <p className="text-xs text-dim">
            Média das duas equipas nos jogos desta época{f.scope === 'venue' ? ' (a da casa só em casa, a de fora só fora)' : ''}. Últimos 20 min = do 71′ ao fim, com os descontos.
          </p>
        </div>
      </FilterCard>

      <ApiNotice error={error} />
      {loading && (
        <div className={gridCols(cols)} role="status" aria-label="A procurar jogos">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="card space-y-3 p-4">
              <Skeleton className="h-3 w-24" />
              <Skeleton className="h-4 w-3/4" />
              <Skeleton className="h-14 rounded-xl" />
            </div>
          ))}
        </div>
      )}
      {!loading && !error && rows.length === 0 && (
        <EmptyState
          icon="filter"
          title="Nenhum jogo bate neste mercado"
          action={
            <button className="btn-ghost" onClick={() => setF((p) => ({ ...p, period: '7', min: { ...min, [market.key]: market.def } }))}>
              <Icon name="undo" className="h-4 w-4" /> Mínimo por omissão (7 dias)
            </button>
          }
        >
          Baixa o mínimo, alarga o período ou junta mais ligas.
        </EmptyState>
      )}

      {!loading && rows.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <InfoPill icon="ball" label="Jogos encontrados" value={rows.length} />
          <InfoPill icon="layers" label="Ligas" value={new Set(rows.map((r) => r.fx.league.id)).size} />
          <div className="ml-auto">
            <Segmented
              label="Ordenar"
              value={sort}
              onChange={setSort}
              options={[
                { value: 'best', label: 'Melhor média', icon: 'trendUp' },
                { value: 'time', label: 'Hora', icon: 'clock' },
              ]}
            />
          </div>
        </div>
      )}

      <div className={gridCols(cols)}>
        {!loading &&
          rows.map(({ fx, home, away, avg, hit, n, tabVals }, i) => (
            <article key={fx.fixture.id} className="card card-hover rise flex flex-col p-4" style={{ animationDelay: `${Math.min(i, 10) * 35}ms` }}>
              <MatchHead f={fx} league onOpen={() => setOpen(fx)} aside={(s) => <span className="nums text-xs text-sub">{fmt((s === 'home' ? home : away).avg)}</span>} />
              <div className="mt-4 rounded-xl bg-amber-soft px-3.5 py-3">
                <p className="flex items-baseline gap-2">
                  <span className="text-xs font-semibold text-amber/80">{market.label}</span>
                  <span className="nums ml-auto text-xl font-bold text-amber">{fmt(avg)}</span>
                </p>
                <p className="mt-0.5 text-[11px] text-sub">
                  {market.metric.replace('Média de ', '')} · casa {fmt(home.avg)} · fora {fmt(away.avg)}
                </p>
                <p className="nums mt-2 flex items-center gap-2 text-[11px]">
                  <span className="text-sub">{market.hitLabel}</span>
                  <span className={`ml-auto font-bold ${hit >= 65 ? 'text-win' : 'text-fg'}`}>{plainPct(hit)}</span>
                </p>
                <div className="mt-1">
                  <Meter value={hit} tone={hit >= 65 ? 'bg-win' : 'bg-amber/60'} />
                </div>
              </div>
              {tabVals.length > 0 && (
                <dl className="mt-2 grid grid-cols-3 gap-1.5 text-center text-[11px]">
                  {tabVals.map(({ m, avg: v, hit: h }) => (
                    <div key={m.key} className="rounded-lg bg-white/[0.02] px-2 py-2" title={`${m.metric} · ${m.hitLabel}: ${plainPct(h)}`}>
                      <dt className="truncate font-bold text-dim">{m.short}</dt>
                      <dd className="nums mt-0.5 text-sm font-semibold">{m.step < 0.1 ? v.toFixed(2) : v.toFixed(1)}</dd>
                      <dd className="nums text-[10px] text-sub">{plainPct(h)}</dd>
                    </div>
                  ))}
                </dl>
              )}
              <p className="mt-auto pt-3 text-[11px] text-dim">
                Com base em {n}+ jogos por equipa{f.scope === 'venue' ? ' (casa / fora)' : ''}
              </p>
            </article>
          ))}
      </div>

      {open && <FixtureModal base={open} onClose={() => setOpen(null)} />}
    </div>
  );
}
