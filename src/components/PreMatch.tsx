import { useMemo, useState } from 'react';
import { headToHead, isFinished, teamLast, type Fixture } from '../lib/football';
import { plainPct } from '../lib/format';
import { useAsync } from '../lib/useAsync';
import { ApiNotice } from './ApiNotice';
import { Icon } from './Icon';
import { Crest } from './LogoSelect';
import { EmptyState, Segmented, Skeleton } from './ui';

type Team = Fixture['teams']['home'];
type Res = 'W' | 'D' | 'L';
type Venue = 'all' | 'venue';

const done = (xs: Fixture[] = []) => xs.filter(isFinished).sort((a, b) => b.fixture.timestamp - a.fixture.timestamp);
/** Quantos jogos mostrar por equipa (com "Ver mais" para o resto). */
/** Quantos jogos entram na lista e nas contas (o "Ver mais" mostra os restantes). */
const COUNTS = [5, 10, 15, 20] as const;
type Count = (typeof COUNTS)[number];
const COUNT_OPTS = COUNTS.map((n) => ({ value: n, label: String(n) }));

/** Nome da competição em português para os casos mais comuns da API. */
const compName = (n: string) => ({ 'Friendlies Clubs': 'Amigáveis', Friendlies: 'Amigáveis (seleções)' } as Record<string, string>)[n] ?? n;

const day = (f: Fixture) => new Date(f.fixture.date).toLocaleDateString('pt-PT', { day: '2-digit', month: '2-digit', year: '2-digit' });

/** Resultado ao intervalo [casa, fora] (null se a API não o tiver). */
const halftime = (f: Fixture): [number, number] | null => {
  const ht = f.score?.halftime;
  return ht && ht.home != null && ht.away != null ? [ht.home, ht.away] : null;
};

/** Resultado e golos de um jogo do ponto de vista de `team`. */
function side(f: Fixture, team: number) {
  const home = f.teams.home.id === team;
  const us = (home ? f.goals.home : f.goals.away) ?? 0;
  const them = (home ? f.goals.away : f.goals.home) ?? 0;
  const res: Res = us > them ? 'W' : us === them ? 'D' : 'L';
  const h = halftime(f);
  return { home, us, them, res, opp: home ? f.teams.away : f.teams.home, ht: h ? (home ? h : ([h[1], h[0]] as [number, number])) : null };
}

/** Golos médios, +2.5 e ambas marcam de uma lista de jogos. */
function summary(xs: Fixture[], team?: number) {
  const n = xs.length || 1;
  const goals = xs.map((f) => [(f.goals.home ?? 0), (f.goals.away ?? 0)]);
  const s = team ? xs.map((f) => side(f, team)) : [];
  return {
    total: goals.reduce((a, [h, g]) => a + h + g, 0) / n,
    over: (goals.filter(([h, g]) => h + g > 2.5).length / n) * 100,
    btts: (goals.filter(([h, g]) => h > 0 && g > 0).length / n) * 100,
    scored: s.reduce((a, x) => a + x.us, 0) / n,
    conceded: s.reduce((a, x) => a + x.them, 0) / n,
    clean: (s.filter((x) => x.them === 0).length / n) * 100,
  };
}

const RES_TONE: Record<Res, string> = { W: 'bg-win/90 text-ink', D: 'bg-white/15 text-fg', L: 'bg-loss/90 text-white' };
const RES_LABEL: Record<Res, [string, string]> = { W: ['V', 'Vitória'], D: ['E', 'Empate'], L: ['D', 'Derrota'] };

function ResBadge({ r }: { r: Res }) {
  return (
    <span title={RES_LABEL[r][1]} aria-label={RES_LABEL[r][1]} className={`grid h-5 w-5 shrink-0 place-items-center rounded-[5px] text-[10px] font-bold ${RES_TONE[r]}`}>
      {RES_LABEL[r][0]}
    </span>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg bg-white/[0.03] px-2 py-1.5 text-center">
      <p className="nums text-sm font-bold">{value}</p>
      <p className="text-[10px] font-semibold uppercase tracking-wider text-dim">{label}</p>
    </div>
  );
}

/** Pré-jogo: confrontos diretos (todas as competições) e últimos jogos de cada equipa, filtráveis por competição. 3 pedidos, com cache no servidor. */
export function PreMatch({ f }: { f: Fixture }) {
  const home = f.teams.home;
  const away = f.teams.away;
  const h2h = useAsync(() => headToHead(home.id, away.id), [home.id, away.id]);
  const lastH = useAsync(() => teamLast(home.id), [home.id]);
  const lastA = useAsync(() => teamLast(away.id), [away.id]);
  const [venue, setVenue] = useState<Venue>('all');
  const [picked, setPicked] = useState<number[]>([]);
  const [h2hMore, setH2hMore] = useState(false);
  const [h2hN, setH2hN] = useState<Count>(5);
  const [h2hVenue, setH2hVenue] = useState<Venue>('all');
  const [lastN, setLastN] = useState<Count>(10);

  // Competições presentes nos últimos jogos das duas equipas (as com mais jogos primeiro).
  const comps = useMemo(() => {
    const m = new Map<number, { id: number; name: string; logo: string; n: number }>();
    for (const x of [...done(lastH.data?.response), ...done(lastA.data?.response)]) {
      if (x.fixture.id === f.fixture.id) continue;
      const c = m.get(x.league.id) ?? { id: x.league.id, name: compName(x.league.name), logo: x.league.logo, n: 0 };
      c.n++;
      m.set(x.league.id, c);
    }
    return [...m.values()].sort((a, b) => b.n - a.n || a.name.localeCompare(b.name, 'pt'));
  }, [lastH.data, lastA.data, f.fixture.id]);
  const only = picked.length ? new Set(picked) : null;
  const toggle = (id: number) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));

  const h2hList = done(h2h.data?.response).filter((x) => x.fixture.id !== f.fixture.id);
  // "Casa / Fora": só os confrontos com a equipa da casa deste jogo a jogar em casa.
  const meetAll = h2hVenue === 'venue' ? h2hList.filter((x) => x.teams.home.id === home.id) : h2hList;
  const meet = h2hMore ? meetAll : meetAll.slice(0, h2hN);
  const wins = (id: number) => meet.filter((x) => side(x, id).res === 'W').length;
  const draws = meet.filter((x) => side(x, home.id).res === 'D').length;
  const sm = summary(meet);

  return (
    <div className="space-y-5">
      <ApiNotice error={h2h.data?.error || lastH.data?.error || lastA.data?.error} stale={h2h.data?.stale || lastH.data?.stale || lastA.data?.stale} />

      {/* ───── Confrontos diretos ───── */}
      <section aria-labelledby="h2h-title">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 id="h2h-title" className="eyebrow">
            Confrontos diretos
          </h3>
          {h2hList.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <Segmented
                label="Número de confrontos diretos"
                value={h2hN}
                onChange={(n) => (setH2hN(n), setH2hMore(false))}
                options={COUNT_OPTS}
              />
              <Segmented
                label="Filtrar confrontos diretos"
                value={h2hVenue}
                onChange={(v) => (setH2hVenue(v), setH2hMore(false))}
                options={[
                  { value: 'all', label: 'Todos' },
                  { value: 'venue', label: 'Casa / Fora' },
                ]}
              />
            </div>
          )}
        </div>
        {h2h.loading ? (
          <Skeleton className="mt-2 h-40 rounded-2xl" />
        ) : meet.length === 0 ? (
          <p className="mt-2 rounded-xl border border-dashed border-line px-4 py-5 text-center text-sm text-dim">
            {h2hList.length ? `Sem confrontos com o ${home.name} a jogar em casa.` : 'Sem confrontos anteriores entre as duas equipas.'}
          </p>
        ) : (
          <div className="mt-2 overflow-hidden rounded-2xl border border-line">
            <div className="grid grid-cols-3 items-center gap-2 border-b border-line bg-white/[0.02] px-4 py-3 text-center">
              {[
                { team: home, n: wins(home.id) },
                { team: null, n: draws },
                { team: away, n: wins(away.id) },
              ].map(({ team, n }, i) => (
                <div key={i} className="min-w-0">
                  <p className="nums text-2xl font-extrabold">{n}</p>
                  <p className="flex items-center justify-center gap-1.5 truncate text-[11px] text-sub">
                    {team ? (
                      <>
                        <Crest src={team.logo} size="xs" />
                        <span className="truncate">Vitórias {team.name}</span>
                      </>
                    ) : (
                      'Empates'
                    )}
                  </p>
                </div>
              ))}
            </div>
            <div className="grid grid-cols-3 gap-2 border-b border-line px-4 py-2.5">
              <Stat label="Golos/jogo" value={sm.total.toFixed(1)} />
              <Stat label="+2.5" value={plainPct(sm.over)} />
              <Stat label="Ambas marcam" value={plainPct(sm.btts)} />
            </div>
            <ul className="divide-y divide-line">
              {meet.map((x) => {
                const hw = (x.goals.home ?? 0) > (x.goals.away ?? 0);
                const aw = (x.goals.away ?? 0) > (x.goals.home ?? 0);
                return (
                  <li key={x.fixture.id} className="grid grid-cols-[52px_1fr_auto_1fr] items-center gap-2 px-4 py-2 text-sm">
                    <span className="nums text-[11px] leading-tight text-dim">
                      {day(x)}
                      <span className="mt-0.5 flex items-center gap-1" title={x.league.name}>
                        <Crest src={x.league.logo} size="xs" />
                      </span>
                    </span>
                    <span className={`flex min-w-0 items-center justify-end gap-1.5 text-right ${hw ? 'font-bold' : 'text-sub'}`}>
                      <span className="truncate">{x.teams.home.name}</span>
                      <Crest src={x.teams.home.logo} size="xs" />
                    </span>
                    <span className="nums min-w-[52px] rounded-md bg-white/[0.05] px-2 py-0.5 text-center leading-tight">
                      <span className="block font-bold">
                        {x.goals.home ?? 0}–{x.goals.away ?? 0}
                      </span>
                      {halftime(x) && (
                        <span className="block text-[10px] font-medium text-dim" title="Resultado ao intervalo">
                          int. {halftime(x)![0]}–{halftime(x)![1]}
                        </span>
                      )}
                    </span>
                    <span className={`flex min-w-0 items-center gap-1.5 ${aw ? 'font-bold' : 'text-sub'}`}>
                      <Crest src={x.teams.away.logo} size="xs" />
                      <span className="truncate">{x.teams.away.name}</span>
                    </span>
                  </li>
                );
              })}
            </ul>
            {meetAll.length > h2hN && (
              <button type="button" onClick={() => setH2hMore(!h2hMore)} className="w-full border-t border-line py-2.5 text-xs font-semibold text-sub hover:bg-white/[0.03] hover:text-fg">
                {h2hMore ? 'Ver menos' : `Ver mais ${meetAll.length - h2hN}`}
              </button>
            )}
          </div>
        )}
      </section>

      {/* ───── Últimos jogos ───── */}
      <section aria-labelledby="last-title">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 id="last-title" className="eyebrow">
            Últimos jogos
          </h3>
          <div className="flex flex-wrap items-center gap-2">
            <Segmented label="Número de últimos jogos" value={lastN} onChange={setLastN} options={COUNT_OPTS} />
            <Segmented
              label="Filtrar últimos jogos"
              value={venue}
              onChange={setVenue}
              options={[
                { value: 'all', label: 'Todos' },
                { value: 'venue', label: 'Casa / Fora' },
              ]}
            />
          </div>
        </div>
        {comps.length > 1 && (
          <div className="mt-2 flex flex-wrap items-center gap-1.5" role="group" aria-label="Filtrar por competição (podes escolher várias)">
            <button type="button" className={`chip min-h-[36px] ${only ? '' : 'chip-on'}`} aria-pressed={!only} onClick={() => setPicked([])}>
              Todas
            </button>
            {comps.map((c) => {
              const on = picked.includes(c.id);
              return (
                <button key={c.id} type="button" className={`chip flex min-h-[36px] items-center gap-1.5 ${on ? 'chip-on' : ''}`} aria-pressed={on} onClick={() => toggle(c.id)}>
                  {on ? <Icon name="check" className="h-3.5 w-3.5" /> : <Crest src={c.logo} size="xs" />}
                  {c.name}
                </button>
              );
            })}
          </div>
        )}
        <div className="mt-2 grid gap-3 md:grid-cols-2">
          <TeamLast key={`h${picked.join()}${venue}${lastN}`} n={lastN} team={home} res={lastH} atHome venue={venue} only={only} current={f.fixture.id} />
          <TeamLast key={`a${picked.join()}${venue}${lastN}`} n={lastN} team={away} res={lastA} atHome={false} venue={venue} only={only} current={f.fixture.id} />
        </div>
      </section>
    </div>
  );
}

function TeamLast({
  team,
  res,
  atHome,
  venue,
  only,
  current,
  n,
}: {
  n: Count;
  team: Team;
  res: { loading: boolean; data: { response: Fixture[] } | null | undefined };
  atHome: boolean;
  venue: Venue;
  /** Competições escolhidas (null = todas). */
  only: Set<number> | null;
  current: number;
}) {
  const [more, setMore] = useState(false);
  if (res.loading) return <Skeleton className="h-72 rounded-2xl" />;
  const all = done(res.data?.response).filter((x) => x.fixture.id !== current && (!only || only.has(x.league.id)));
  // "Casa / Fora": a equipa da casa só nos jogos em casa, a de fora só fora.
  const matching = venue === 'venue' ? all.filter((x) => side(x, team.id).home === atHome) : all;
  const games = more ? matching : matching.slice(0, n);
  const sm = summary(games, team.id);
  return (
    <div className="overflow-hidden rounded-2xl border border-line">
      <div className="flex items-center gap-2 border-b border-line bg-white/[0.02] px-4 py-2.5">
        <Crest src={team.logo} size="sm" />
        <p className="min-w-0 flex-1 truncate text-sm font-bold">{team.name}</p>
        {venue === 'venue' && <span className="shrink-0 text-[11px] text-dim">{atHome ? 'em casa' : 'fora'}</span>}
        <span className="flex gap-1">
          {games.slice(0, 5).map((x) => (
            <ResBadge key={x.fixture.id} r={side(x, team.id).res} />
          ))}
        </span>
      </div>
      {games.length === 0 ? (
        <EmptyState icon="calendar" title="Sem jogos">
          Não há jogos terminados recentes{only ? ' nestas competições' : ''}{venue === 'venue' ? (atHome ? ' em casa' : ' fora') : ''}.
        </EmptyState>
      ) : (
        <>
          <div className="grid grid-cols-4 gap-1.5 border-b border-line px-3 py-2.5">
            <Stat label="Marca" value={sm.scored.toFixed(1)} />
            <Stat label="Sofre" value={sm.conceded.toFixed(1)} />
            <Stat label="+2.5" value={plainPct(sm.over)} />
            <Stat label="BTTS" value={plainPct(sm.btts)} />
          </div>
          <ul className="divide-y divide-line">
            {games.map((x) => {
              const s = side(x, team.id);
              return (
                <li key={x.fixture.id} className="flex items-center gap-2 px-4 py-2 text-sm">
                  <span className="nums w-[52px] shrink-0 text-[11px] text-dim">{day(x)}</span>
                  <span className="w-5 shrink-0 text-center text-[10px] font-bold text-dim" title={s.home ? 'Em casa' : 'Fora'}>
                    {s.home ? 'C' : 'F'}
                  </span>
                  <span className="flex min-w-0 flex-1 items-center gap-1.5">
                    <Crest src={s.opp.logo} size="xs" />
                    <span className="truncate">{s.opp.name}</span>
                    <span className="hidden shrink-0 sm:inline" title={compName(x.league.name)}>
                      <Crest src={x.league.logo} size="xs" />
                    </span>
                  </span>
                  <span className="nums shrink-0 text-right leading-tight">
                    <span className="block font-bold">
                      {s.us}–{s.them}
                    </span>
                    {s.ht && (
                      <span className="block text-[10px] font-medium text-dim" title="Resultado ao intervalo">
                        int. {s.ht[0]}–{s.ht[1]}
                      </span>
                    )}
                  </span>
                  <ResBadge r={s.res} />
                </li>
              );
            })}
          </ul>
          {matching.length > n && (
            <button type="button" onClick={() => setMore(!more)} className="w-full border-t border-line py-2.5 text-xs font-semibold text-sub hover:bg-white/[0.03] hover:text-fg">
              {more ? 'Ver menos' : `Ver mais ${matching.length - n}`}
            </button>
          )}
        </>
      )}
    </div>
  );
}
