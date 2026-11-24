import { useEffect, useMemo, useState } from 'react';
import { ApiNotice } from '../components/ApiNotice';
import { FavStar } from '../components/FavStar';
import { FixtureModal, StatusPill } from '../components/FixtureModal';
import { Icon } from '../components/Icon';
import { Crest } from '../components/LogoSelect';
import { ClearFilters, EmptyState, PageHeader, Segmented, Skeleton } from '../components/ui';
import { useFilter } from '../lib/persist';
import { COMPETITION_IDS, football, fixturesOn, isFinished, isLive, type Fixture } from '../lib/football';
import { todayIso } from '../lib/format';
import { useAsync } from '../lib/useAsync';
import { useData, useFavoriteFixture } from '../context/DataContext';

type Status = 'all' | 'live' | 'next' | 'done';

function days() {
  return Array.from({ length: 8 }, (_, i) => {
    const d = new Date();
    d.setDate(d.getDate() + i - 1);
    return d;
  });
}

export default function Games() {
  // Dia fora da faixa de datas (ontem a +6) volta a hoje ao abrir.
  const [date, setDate] = useFilter('games:date', todayIso, { fix: (d) => (days().some((x) => x.toLocaleDateString('sv-SE') === d) ? d : todayIso()) });
  const [scope, setScope] = useFilter<'main' | 'all' | 'fav'>('games:scope', 'main');
  const [status, setStatus] = useFilter<Status>('games:status', 'all');
  const [q, setQ] = useFilter('games:q', '');
  const [open, setOpen] = useState<Fixture | null>(null);
  const isToday = date === todayIso();
  const { isFavorite } = useData();
  const isFav = useFavoriteFixture();
  const inScope = (f: Fixture) => (scope === 'all' ? true : scope === 'fav' ? isFav(f) : COMPETITION_IDS.includes(f.league.id));

  const day = useAsync(() => fixturesOn(date), [date]);
  // Ao vivo: pedido partilhado (cache 60s no servidor), só enquanto o separador "Ao vivo" de hoje está aberto.
  const live = useAsync(() => (isToday && status === 'live' ? football<Fixture>('fixtures', { live: 'all' }) : Promise.resolve(null)), [isToday, status]);
  useEffect(() => {
    if (!(isToday && status === 'live')) return;
    const t = setInterval(live.reload, 60_000);
    return () => clearInterval(t);
  }, [isToday, status, live.reload]);
  useEffect(() => {
    if (!isToday && status === 'live') setStatus('all');
  }, [isToday, status]);

  const source = status === 'live' && live.data ? live.data : day.data;

  const groups = useMemo(() => {
    const list = (source?.response ?? [])
      .filter(inScope)
      .filter((f) => (status === 'live' ? isLive(f) : status === 'done' ? isFinished(f) : status === 'next' ? f.fixture.status.short === 'NS' || f.fixture.status.short === 'TBD' : true))
      .filter((f) => !q || `${f.teams.home.name} ${f.teams.away.name} ${f.league.name}`.toLowerCase().includes(q.toLowerCase()));
    const map = new Map<number, Fixture[]>();
    for (const f of list) map.set(f.league.id, [...(map.get(f.league.id) ?? []), f]);
    // Ligas com jogos favoritos primeiro, depois ligas favoritas, depois as principais pela ordem da app.
    const favGame = (f: Fixture) => isFavorite('fixture', f.fixture.id);
    const order = (g: Fixture[]) =>
      g.some(favGame) ? -2 : isFavorite('league', g[0].league.id) ? -1 : COMPETITION_IDS.includes(g[0].league.id) ? COMPETITION_IDS.indexOf(g[0].league.id) : 999;
    return [...map.values()]
      .map((g) => g.sort((a, b) => Number(favGame(b)) - Number(favGame(a)) || a.fixture.timestamp - b.fixture.timestamp))
      .sort((a, b) => order(a) - order(b) || a[0].league.name.localeCompare(b[0].league.name));
  }, [source, scope, status, q, isFavorite]);

  const loading = status === 'live' ? live.loading : day.loading;
  const total = groups.reduce((n, g) => n + g.length, 0);
  const liveCount = (day.data?.response ?? []).filter((f) => isLive(f) && inScope(f)).length;

  return (
    <div className="mx-auto max-w-[calc(19.2rem_+_70%)] space-y-5">
      <PageHeader
        icon="ball"
        title="Jogos"
        subtitle="Resultados, eventos e previsões. Toca num jogo para ver o detalhe."
        actions={
          <>
          <ClearFilters page="games" />
          {isToday && liveCount > 0 ? (
            <button onClick={() => setStatus('live')} className="inline-flex min-h-[36px] items-center gap-2 rounded-full border border-win/30 bg-win-soft px-3 text-xs font-semibold text-win">
              <span className="relative flex h-2 w-2">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-win opacity-60" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-win" />
              </span>
              {liveCount} ao vivo
            </button>
          ) : null}
          </>
        }
      />

      {/* Datas */}
      <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:px-0">
        {days().map((d) => {
          const iso = d.toLocaleDateString('sv-SE');
          const on = iso === date;
          const today = iso === todayIso();
          return (
            <button
              key={iso}
              onClick={() => setDate(iso)}
              aria-pressed={on}
              className={`flex min-h-[56px] min-w-[64px] shrink-0 flex-col items-center justify-center rounded-xl border px-3 text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber ${
                on ? 'border-amber bg-amber font-semibold text-ink shadow-[0_6px_20px_-8px_rgba(245,179,0,0.6)]' : 'border-line bg-card text-sub hover:border-white/15 hover:text-fg'
              }`}
            >
              <span className={`text-[10px] font-bold uppercase tracking-wider ${on ? 'text-ink/70' : today ? 'text-amber' : ''}`}>
                {today ? 'Hoje' : d.toLocaleDateString('pt-PT', { weekday: 'short' }).replace('.', '')}
              </span>
              <span className="nums mt-0.5 text-base font-bold">{d.getDate()}</span>
            </button>
          );
        })}
        <label className="relative flex min-h-[56px] shrink-0 items-center">
          <span className="sr-only">Escolher data</span>
          <Icon name="calendar" className="pointer-events-none absolute left-3 h-4 w-4 text-sub" />
          <input type="date" className="input h-full w-auto pl-9" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} />
        </label>
      </div>

      {/* Filtros */}
      <div className="flex flex-wrap items-center gap-2">
        <Segmented<Status>
          label="Estado"
          value={status}
          onChange={setStatus}
          options={[
            { value: 'all', label: 'Todos' },
            ...(isToday ? [{ value: 'live' as const, label: 'Ao vivo', icon: 'activity' as const }] : []),
            { value: 'next', label: 'Por jogar' },
            { value: 'done', label: 'Terminados' },
          ]}
        />
        <Segmented
          label="Ligas"
          value={scope}
          onChange={setScope}
          options={[
            { value: 'main', label: 'Principais', icon: 'trophy' },
            { value: 'fav', label: 'Favoritos', icon: 'star' },
            { value: 'all', label: 'Todas', icon: 'globe' },
          ]}
        />
        <label className="relative ml-auto w-full sm:w-64">
          <span className="sr-only">Pesquisar</span>
          <Icon name="search" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-dim" />
          <input className="input min-h-[44px] pl-9" placeholder="Equipa ou liga" value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
      </div>

      <ApiNotice error={source?.error} stale={source?.stale} />

      {loading && !source && <GamesSkeleton />}
      {!loading && !source?.error && total === 0 && (
        <EmptyState
          icon="ball"
          title="Sem jogos para estes filtros"
          action={
            scope !== 'all' ? (
              <button className="btn-ghost" onClick={() => setScope('all')}>
                <Icon name="globe" className="h-4 w-4" /> Ver todas as ligas
              </button>
            ) : undefined
          }
        >
          {q
            ? `Nada encontrado para "${q}".`
            : scope === 'fav'
              ? 'Nenhum jogo das tuas ligas ou equipas favoritas neste dia. Marca favoritos com a estrela.'
              : 'Experimenta outro dia ou outro estado.'}
        </EmptyState>
      )}

      <div className="space-y-4">
        {groups.map((g, gi) => (
          <section key={g[0].league.id} className="card rise overflow-hidden" style={{ animationDelay: `${Math.min(gi, 8) * 40}ms` }}>
            <header className="flex items-center gap-3 border-b border-line bg-white/[0.015] px-4 py-3">
              <Crest src={g[0].league.logo} size="md" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-bold">{g[0].league.name}</p>
                <p className="flex items-center gap-1.5 text-[11px] text-dim">
                  {g[0].league.flag && <img src={g[0].league.flag} alt="" className="h-2.5 w-3.5 rounded-[2px] object-cover" />}
                  {g[0].league.country}
                </p>
              </div>
              <FavStar kind="league" id={g[0].league.id} name={g[0].league.name} logo={g[0].league.logo} />
              <span className="nums rounded-full bg-white/[0.05] px-2 py-0.5 text-[11px] font-semibold text-sub">{g.length}</span>
            </header>
            <ul className="divide-y divide-line">
              {g.map((f) => (
                <li key={f.fixture.id}>
                  <div
                    role="button"
                    tabIndex={0}
                    onClick={() => setOpen(f)}
                    onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), setOpen(f))}
                    className="group grid min-h-[64px] w-full cursor-pointer grid-cols-[72px_1fr_auto_24px_16px] items-center gap-3 px-4 py-2.5 text-left transition-colors hover:bg-white/[0.03] focus-visible:bg-white/[0.04] focus-visible:outline-none"
                  >
                    <StatusPill f={f} />
                    <span className="min-w-0 space-y-1.5 text-sm">
                      <TeamRow team={f.teams.home} />
                      <TeamRow team={f.teams.away} />
                    </span>
                    <span className={`nums space-y-1.5 text-right text-sm font-bold ${isLive(f) ? 'text-win' : ''}`}>
                      <Score v={f.goals.home} win={f.teams.home.winner} />
                      <Score v={f.goals.away} win={f.teams.away.winner} />
                    </span>
                    <FavStar kind="fixture" id={f.fixture.id} name={`${f.teams.home.name} vs ${f.teams.away.name}`} logo={f.league.logo} size="xs" />
                    <Icon name="chevronRight" className="h-4 w-4 text-dim opacity-0 transition-opacity group-hover:opacity-100" />
                  </div>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>

      {source?.usage && <p className="text-center text-[11px] text-dim">Pedidos à API hoje: {source.usage.calls}</p>}
      {open && <FixtureModal base={open} onClose={() => setOpen(null)} />}
    </div>
  );
}

function TeamRow({ team }: { team: Fixture['teams']['home'] }) {
  const win = team.winner;
  return (
    <span className={`flex h-5 items-center gap-2.5 ${win === false ? 'text-sub' : ''} ${win ? 'font-semibold' : ''}`}>
      <Crest src={team.logo} size="sm" />
      <span className="truncate">{team.name}</span>
      <FavStar kind="team" id={team.id} name={team.name} logo={team.logo} size="xs" className="-my-1" />
    </span>
  );
}

function Score({ v, win }: { v: number | null; win?: boolean | null }) {
  return <span className={`block leading-5 ${win === false ? 'text-sub' : ''}`}>{v ?? ''}</span>;
}

function GamesSkeleton() {
  return (
    <div className="space-y-4" role="status" aria-label="A carregar jogos">
      {[4, 3].map((n, i) => (
        <div key={i} className="card overflow-hidden">
          <div className="flex items-center gap-3 border-b border-line px-4 py-3">
            <Skeleton className="h-7 w-7 rounded-full" />
            <Skeleton className="h-3 w-32" />
          </div>
          {Array.from({ length: n }, (_, j) => (
            <div key={j} className="grid grid-cols-[72px_1fr_24px] items-center gap-3 border-b border-line px-4 py-3 last:border-0">
              <Skeleton className="h-5 w-12 rounded-full" />
              <div className="space-y-2">
                <Skeleton className="h-3 w-40" />
                <Skeleton className="h-3 w-32" />
              </div>
              <Skeleton className="h-8 w-4" />
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}
