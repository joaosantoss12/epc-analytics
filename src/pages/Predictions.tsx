import { useMemo, useState } from 'react';
import { isDayPeriod } from '../lib/football';
import { ApiNotice } from '../components/ApiNotice';
import { FavFilter, FavStar } from '../components/FavStar';
import { FixtureModal } from '../components/FixtureModal';
import { Icon } from '../components/Icon';
import { LeaguePicker } from '../components/LeaguePicker';
import { Crest } from '../components/LogoSelect';
import { gridCols, useColumns } from '../components/Columns';
import { FilterCard, InfoPill, MatchHead } from '../components/MatchCard';
import { PeriodPicker } from '../components/PeriodPicker';
import { ClearFilters, EmptyState, Meter, PageHeader, Segmented, Skeleton } from '../components/ui';
import { inPeriod, modelFixtures, modelInput, type Fixture, type Period } from '../lib/football';
import { odd as fmtOdd, plainPct } from '../lib/format';
import { bestPick, buildModel, expectedGoals, fairOdd, MARKET_LABEL, predict, prob, type Prediction } from '../lib/poisson';
import { assess, blendAll, devig, type Assessment } from '../lib/engine';
import { leagueOdds, marketOdds, useBookmaker } from '../lib/odds';
import { singleBet, slip } from '../lib/slip';
import { SingleBtn } from '../components/SingleBet';
import { useAsync } from '../lib/useAsync';
import { cardsPerGame, leagueMatchStats, leagueReferees, refereeKey } from '../lib/referees';
import { leagueMeta } from '../lib/competitions';
import { useData, useFavoriteFixture } from '../context/DataContext';
import { useFilter } from '../lib/persist';
import { buildContext, fixtureExpected, lineMarket, lineProbability, marketLabel, type BuilderContext } from '../lib/builder';

/** Cantos, cartões e remates: a linha mais interessante de cada um (entre 60% e 85%, a de odd mais alta). */
const EXTRA_GROUPS = [
  { metric: 'corners', prefix: 'corners', title: 'Cantos', icon: 'flag', lines: [7.5, 8.5, 9.5, 10.5, 11.5] },
  { metric: 'cards', prefix: 'cards', title: 'Cartões', icon: 'alert', lines: [2.5, 3.5, 4.5, 5.5, 6.5] },
  { metric: 'sot', prefix: 'sot', title: 'Remates à baliza', icon: 'target', lines: [5.5, 6.5, 7.5, 8.5, 9.5, 10.5] },
] as const;

function extraMarkets(ctx: BuilderContext, f: Fixture, xg: [number, number]) {
  const exp = fixtureExpected(ctx, f, xg);
  return EXTRA_GROUPS.flatMap((g) => {
    const e = exp[g.metric];
    if (!e) return [];
    const opts = g.lines
      .flatMap((l) => [true, false].map((over) => ({ key: lineMarket(g.prefix, over, l), q: lineProbability(lineMarket(g.prefix, over, l), exp, ctx.disp) })))
      .filter((o): o is { key: string; q: number } => o.q != null);
    const best = opts.filter((o) => o.q >= 0.6 && o.q <= 0.85).sort((a, b) => a.q - b.q)[0] ?? opts.sort((a, b) => b.q - a.q)[0];
    return best ? [{ ...g, mean: e[0] + e[1], key: best.key, q: best.q }] : [];
  });
}

/** Mercados de resultado: o vencedor tem caixa própria, por isso a outra dica sai dos golos. */
const RESULT_KEYS = ['home', 'draw', 'away', '1X', 'X2', '12'];

const SORTS = ['best', 'home', 'draw', 'away', 'over_2_5', 'under_2_5', 'btts_yes', 'btts_no'] as const;

export default function Predictions() {
  const [leagues, setLeagues] = useFilter<number[]>('pred:leagues', [94]);
  // Equipas e árbitros são por liga: com várias escolhidas, mostra uma de cada vez.
  const [pick, setPick] = useFilter<number | null>('pred:pick', null, { keep: true });
  const league = pick != null && leagues.includes(pick) ? pick : (leagues[0] ?? 94);
  const leaguesKey = leagues.join(',');
  const [period, setPeriod] = useFilter<Period>('pred:period', '7', { fix: (p) => (isDayPeriod(p) && p < new Date().toLocaleDateString('sv-SE') ? '7' : p) });
  const [sort, setSort] = useFilter<(typeof SORTS)[number]>('pred:sort', 'best');
  const [view, setView] = useFilter<'games' | 'teams' | 'refs'>('pred:view', 'games', { keep: true });
  const [open, setOpen] = useState<Fixture | null>(null);
  const [added, setAdded] = useState<string | null>(null);
  const [favOnly, setFavOnly] = useFilter('pred:favOnly', false);
  const [cols, setCols] = useColumns('predictions');
  const { isFavorite, isFavoriteTeam } = useData();
  const isFav = useFavoriteFixture();
  const res = useAsync(() => Promise.all(leagues.map(modelFixtures)), [leaguesKey]);
  const book = useBookmaker();
  // Árbitros só nessa vista (resumo guardado no servidor, partilhado por todos).
  const refs = useAsync(() => (view === 'refs' ? leagueReferees(league) : Promise.resolve(null)), [league, view === 'refs']);
  // Odds da casa só na vista de jogos (1 pedido por dia do período; cache de 1h).
  const odds = useAsync(
    () => (view === 'games' ? Promise.all(leagues.map((l) => leagueOdds(l, period, book.id))) : Promise.resolve(null)),
    [leaguesKey, period, book.id, view],
  );
  // Cartões por jogo (árbitro e equipas): mesma loja do servidor que a vista de árbitros, sem pedidos extra à API.
  // Estatísticas por jogo (loja do servidor, sem pedidos à API): cantos/cartões e os remates enquadrados que podem entrar no modelo.
  const stats = useAsync(() => Promise.all(leagues.map(leagueMatchStats)), [leaguesKey]);
  const cards = useMemo(() => {
    const refs = new Map<string, { n: number; c: number }>();
    const teams = new Map<number, { n: number; c: number }>();
    const add = <K,>(m: Map<K, { n: number; c: number }>, k: K, c: number) => {
      const r = m.get(k) ?? { n: 0, c: 0 };
      r.n++;
      r.c += c;
      m.set(k, r);
    };
    for (const g of (stats.data ?? []).flatMap((s) => s.response)) {
      if (!g.c) continue;
      if (g.r) add(refs, refereeKey(g.r), g.c[0] + g.c[1] + g.c[2] + g.c[3]);
      add(teams, g.h, g.c[0] + g.c[1]);
      add(teams, g.a, g.c[2] + g.c[3]);
    }
    return { refs, teams };
  }, [stats.data]);
  const bookOdds = useMemo(() => new Map((odds.data ?? []).flatMap((r) => r.response).map((o) => [o.fixture.id, marketOdds(o)])), [odds.data]);

  const models = useMemo(
    () => (stats.loading ? [] : (res.data ?? []).map((r, i) => (r.response.length ? buildModel(...modelInput(r), stats.data?.[i]?.response) : null))),
    [res.data, stats.loading, stats.data],
  );
  // Modelo de cantos/cartões/remates de cada liga (o do Construtor), com o árbitro e o confronto direto.
  const ctxs = useMemo(
    () => (res.data ?? []).map((r, i) => (models[i] && stats.data?.[i] ? buildContext(models[i]!, ...modelInput(r), stats.data[i].response) : null)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [res.data, stats.data],
  );
  const model = models[Math.max(0, leagues.indexOf(league))] ?? null;
  const analysed = models.reduce((n, m) => n + (m?.matches ?? 0), 0);
  const rows = useMemo(() => {
    if (!res.data) return [];
    return res.data
      .flatMap((r, i) => {
        const m = models[i];
        if (!m) return [];
        return inPeriod(r.response, period).map((f) => {
          const xg = expectedGoals(m, f.teams.home.id, f.teams.away.id);
          if (!xg) return null;
          const raw = predict(xg.home, xg.away, xg.sample, m.rho, m.cal);
          // Probabilidade final = modelo misturado com o mercado sem margem (onde a casa cota).
          const ctx = { bt: m.backtest, n: xg.n, stat: ctxs[i]?.statSkill, league: f.league.id };
          const book = bookOdds.get(f.fixture.id);
          const fair = devig(book);
          const conf = (k: string) => assess(k, raw.p[k] ?? 0, book?.[k], fair, ctx);
          return { f, pred: { ...raw, p: blendAll(raw.p, book, ctx) }, conf };
        });
      })
      .filter((r): r is { f: Fixture; pred: Prediction; conf: (k: string) => Assessment } => Boolean(r))
      .filter((r) => !favOnly || isFav(r.f))
      .sort(
        (a, b) =>
          Number(isFav(b.f)) - Number(isFav(a.f)) ||
          (sort === 'best' ? a.f.fixture.timestamp - b.f.fixture.timestamp : prob(b.pred, sort) - prob(a.pred, sort)),
      );
  }, [models, ctxs, res.data, period, sort, favOnly, isFav, bookOdds]);
  const resError = res.data?.find((r) => r.error)?.error;

  const teams = useMemo(
    () =>
      model
        ? [...model.teams.values()]
            .filter((t) => !favOnly || isFavorite('league', league) || isFavoriteTeam(t.id, t.name))
            .sort((a, b) => b.played - a.played || a.name.localeCompare(b.name))
        : [],
    [model, favOnly, isFavorite, isFavoriteTeam, league],
  );

  return (
    <div className="mx-auto max-w-[calc(24rem_+_70%)] space-y-5">
      <PageHeader
        icon="sparkles"
        title="Previsões"
        plan="elite"
        actions={<ClearFilters page="pred" />}
        subtitle="Modelo Dixon-Coles: força de ataque e defesa de cada equipa ajustada aos adversários, fator casa e correção dos resultados baixos. Onde a casa cota, a probabilidade final mistura o modelo com o mercado sem margem. Cantos, cartões (com o árbitro) e remates vêm das médias da época. Probabilidades, não certezas."
      />

      <LeaguePicker multi value={leagues} onChange={setLeagues} />

      <FilterCard
        top={
          <>
            {view === 'games' && <PeriodPicker custom value={period} onChange={setPeriod} />}
            <FavFilter on={favOnly} onChange={setFavOnly} />
          </>
        }
        cols={view === 'games' ? cols : undefined}
        onCols={setCols}
      >
        <div className="flex flex-wrap items-center gap-2 px-4 py-3 sm:px-5">
          <Segmented
            label="Vista"
            value={view}
            onChange={setView}
            options={[
              { value: 'games', label: 'Próximos jogos', icon: 'calendar' },
              { value: 'teams', label: 'Equipas', icon: 'users' },
              { value: 'refs', label: 'Árbitros', icon: 'flag' },
            ]}
          />
          {view !== 'games' && leagues.length > 1 && (
            <select className="input ml-auto min-h-[44px] w-auto" value={league} onChange={(e) => setPick(Number(e.target.value))} aria-label="Liga">
              {leagues.map((id, i) => (
                <option key={id} value={id}>
                  {leagueMeta(res.data?.[i]?.response[0]?.league ?? { id, name: `Liga ${id}`, country: '' }).label}
                </option>
              ))}
            </select>
          )}
          {view === 'games' && (
            <select className="input ml-auto min-h-[44px] w-auto" value={sort} onChange={(e) => setSort(e.target.value as typeof sort)} aria-label="Ordenar">
              <option value="best">Ordenar por data</option>
              {SORTS.slice(1).map((k) => (
                <option key={k} value={k}>
                  Mais provável: {MARKET_LABEL[k]}
                </option>
              ))}
            </select>
          )}
        </div>
      </FilterCard>

      <ApiNotice error={resError} stale={res.data?.some((r) => r.stale)} />

      {model && (
        <div className="flex flex-wrap gap-2 text-xs">
          {view === 'games' && <InfoPill icon="ball" label="Jogos no período" value={rows.length} />}
          <InfoPill icon="chart" label="Jogos analisados" value={view === 'games' ? analysed : model.matches} />
          {(view !== 'games' || leagues.length === 1) && (
            <>
              <InfoPill icon="home" label="Média casa" value={model.avgHome.toFixed(2)} />
              <InfoPill icon="compass" label="Média fora" value={model.avgAway.toFixed(2)} />
              {model.backtest && (
                <>
                  <InfoPill icon="target" label={`Acerto 1X2 (teste às cegas, ${model.backtest.games} j.)`} value={plainPct(model.backtest.acc1x2 * 100)} />
                  <InfoPill icon="target" label="Acerto +/− 2.5" value={plainPct(model.backtest.accOU * 100)} />
                  {model.backtest.bands
                    .filter((b) => b.n >= 20)
                    .map((b) => (
                      <InfoPill key={b.min} icon="check" label={`Acerto das previsões ${b.min < 0.8 ? `${b.min * 100}–${b.min * 100 + 10}%` : '80%+'} (${b.n})`} value={plainPct((b.hits / b.n) * 100)} />
                    ))}
                </>
              )}
            </>
          )}
        </div>
      )}

      {res.loading && (
        <div className={gridCols(cols)} role="status" aria-label="A analisar a época">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="card space-y-3 p-4">
              <Skeleton className="h-3 w-24" />
              <Skeleton className="h-4 w-3/4" />
              <Skeleton className="h-4 w-2/3" />
              <Skeleton className="h-14 rounded-xl" />
            </div>
          ))}
        </div>
      )}

      {!res.loading && leagues.length === 0 && (
        <EmptyState icon="trophy" title="Escolhe uma liga">
          Podes escolher várias ao mesmo tempo.
        </EmptyState>
      )}

      {view === 'games' && !res.loading && model && rows.length === 0 && (
        <EmptyState
          icon="calendar"
          title="Sem jogos marcados neste período"
          action={
            period !== '14' ? (
              <button className="btn-ghost" onClick={() => setPeriod('14')}>
                Ver próximos 14 dias
              </button>
            ) : undefined
          }
        >
          Experimenta alargar o período ou escolher outra liga.
        </EmptyState>
      )}

      {view === 'games' && (
        <div className={gridCols(cols)}>
          {rows.map(({ f, pred, conf }, idx) => {
            const pick = bestPick(pred, RESULT_KEYS, bookOdds.get(f.fixture.id), models[leagues.indexOf(f.league.id)]?.backtest);
            const focus = sort === 'best' ? pick : { key: sort, q: prob(pred, sort) };
            const winner = (['home', 'draw', 'away'] as const).reduce((a, b) => (pred.p[b] > pred.p[a] ? b : a));
            const winnerLabel = winner === 'home' ? `Vence ${f.teams.home.name}` : winner === 'away' ? `Vence ${f.teams.away.name}` : 'Empate';
            const ref = f.fixture.referee ? cards.refs.get(refereeKey(f.fixture.referee)) : undefined;
            const th = cards.teams.get(f.teams.home.id);
            const ta = cards.teams.get(f.teams.away.id);
            const tip = (key: string, label: string, q: number, primary: boolean) => {
              const o = bo[key];
              const id = `${f.fixture.id}:${key}`;
              const a = conf(key);
              return (
                <div className={`flex items-center gap-3 rounded-xl border px-3 py-2.5 ${primary ? 'border-amber/25 bg-amber-soft' : 'border-line bg-white/[0.02]'}`}>
                  <Icon name={primary ? 'trophy' : 'target'} className={`h-5 w-5 shrink-0 ${primary ? 'text-amber' : 'text-sub'}`} />
                  <span className="min-w-0 flex-1">
                    <span className={`block truncate text-sm font-bold ${primary ? 'text-amber' : 'text-fg'}`}>{label}</span>
                    <span className="nums block truncate text-[11px] text-sub">
                      {plainPct(q * 100)} · Justa @{fmtOdd(fairOdd(q))}
                      {o ? (
                        <>
                          {' · '}
                          <b className={q * o > 1 ? 'text-win' : 'text-fg'}>
                            {book.label} @{fmtOdd(o)}
                          </b>
                        </>
                      ) : null}
                      {primary && <>{' · '}resultado {pred.scores[0].score}</>}
                    </span>
                    <span className="nums block truncate text-[10px] text-dim">
                      Confiança <b className={a.tier === 'alta' ? 'text-win' : a.tier === 'média' ? 'text-amber' : 'text-sub'}>{a.conf}</b>
                      {a.market != null && (
                        <>
                          {' · '}Modelo {plainPct(a.model * 100)} · Mercado {plainPct(a.market * 100)}
                        </>
                      )}
                      {a.kelly > 0 && <>{' · '}Stake {(a.kelly * 100).toFixed(1)}%</>}
                    </span>
                  </span>
                  <button
                    className={`btn-sm inline-flex min-h-[36px] shrink-0 items-center gap-1 rounded-lg px-3 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber ${
                      added === id ? 'bg-win-soft text-win' : primary ? 'bg-amber text-ink hover:bg-amber-deep' : 'bg-white/[0.08] text-fg hover:bg-white/[0.12]'
                    }`}
                    onClick={() => {
                      slip.add({ match, market: MARKET_LABEL[key], odd: o ?? +fairOdd(q).toFixed(2), competition: leagueMeta(f.league).label, date: f.fixture.date.slice(0, 10) });
                      setAdded(id);
                    }}
                    aria-label={`Adicionar ${MARKET_LABEL[key]} de ${match} à múltipla`}
                  >
                    <Icon name={added === id ? 'check' : 'plus'} className="h-3.5 w-3.5" strokeWidth={2.2} />
                    {added === id ? 'Adicionado' : 'Múltipla'}
                  </button>
                  <SingleBtn
                    icon
                    label={`${MARKET_LABEL[key]} de ${match}`}
                    onClick={() => singleBet.open({ match, market: MARKET_LABEL[key], odd: o ?? +fairOdd(q).toFixed(2), competition: leagueMeta(f.league).label, date: f.fixture.date.slice(0, 10) })}
                  />
                </div>
              );
            };
            const match = `${f.teams.home.name} vs ${f.teams.away.name}`;
            const top = Math.max(pred.p.home, pred.p.draw, pred.p.away);
            const bo = bookOdds.get(f.fixture.id) ?? {};
            return (
              <article key={f.fixture.id} className="card card-hover rise flex flex-col p-4" style={{ animationDelay: `${Math.min(idx, 10) * 35}ms` }}>
                <MatchHead
                  f={f}
                  onOpen={() => setOpen(f)}
                  aside={(s) => <span className="nums rounded-md bg-white/[0.04] px-1.5 py-0.5 text-[11px] font-medium text-sub">xG {pred.xg[s].toFixed(2)}</span>}
                />

                <div className="my-4 grid grid-cols-3 gap-1.5 text-center">
                  {(['home', 'draw', 'away'] as const).map((k) => {
                    const best = pred.p[k] === top;
                    return (
                      <div key={k} className={`rounded-lg px-2 py-2 ${best ? 'bg-white/[0.06] ring-1 ring-inset ring-white/10' : 'bg-white/[0.02]'}`}>
                        <p className="flex items-center justify-between text-[11px]">
                          <span className="font-bold text-dim">{k === 'home' ? '1' : k === 'draw' ? 'X' : '2'}</span>
                          <span className={`nums font-bold ${best ? 'text-fg' : 'text-sub'}`}>{plainPct(pred.p[k] * 100)}</span>
                        </p>
                        {bo[k] && (
                          <p className="nums mt-0.5 text-right text-[10px] text-dim" title="Odd da casa">
                            {book.label} @{fmtOdd(bo[k])}
                          </p>
                        )}
                        <div className="mt-1.5">
                          <Meter value={pred.p[k] * 100} tone={best ? 'bg-amber' : 'bg-white/25'} />
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg bg-white/[0.02] px-2.5 py-2 text-[11px] text-sub">
                  <span className="inline-flex min-w-0 items-center gap-1.5">
                    <Icon name="flag" className="h-3.5 w-3.5 shrink-0 text-dim" />
                    {f.fixture.referee ? (
                      <span className="truncate">
                        <span className="font-semibold text-fg">{f.fixture.referee.split(',')[0]}</span>
                        {ref && ref.n >= 3 ? (
                          <>
                            {' · '}
                            <b className={`nums ${ref.c / ref.n >= 5 ? 'text-amber' : 'text-fg'}`}>{(ref.c / ref.n).toFixed(1)}</b> cartões/jogo <span className="text-dim">({ref.n} j.)</span>
                          </>
                        ) : (
                          <span className="text-dim"> · poucos jogos nesta época</span>
                        )}
                      </span>
                    ) : (
                      <span className="text-dim">Árbitro ainda não anunciado</span>
                    )}
                  </span>
                  {th && ta && th.n >= 3 && ta.n >= 3 && (
                    <span className="nums ml-auto shrink-0" title="Cartões por jogo de cada equipa nesta época">
                      Cartões: {(th.c / th.n).toFixed(1)} <span className="text-dim">·</span> {(ta.c / ta.n).toFixed(1)}
                    </span>
                  )}
                </div>

                {(() => {
                  const ctx = ctxs[leagues.indexOf(f.league.id)];
                  const extra = ctx ? extraMarkets(ctx, f, [pred.xg.home, pred.xg.away]) : [];
                  if (!extra.length) return null;
                  return (
                    <ul className="mb-3 divide-y divide-line rounded-lg border border-line bg-white/[0.02]" aria-label="Cantos, cartões e remates">
                      {extra.map((x) => {
                        const id = `${f.fixture.id}:${x.key}`;
                        const o = bo[x.key];
                        const label = marketLabel(x.key);
                        const item = { match, market: label, odd: o ?? +fairOdd(x.q).toFixed(2), competition: leagueMeta(f.league).label, date: f.fixture.date.slice(0, 10) };
                        return (
                          <li key={x.metric} className="flex items-center gap-2.5 px-2.5 py-2">
                            <Icon name={x.icon} className="h-4 w-4 shrink-0 text-dim" />
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-xs font-semibold text-fg">{label}</span>
                              <span className="nums block truncate text-[11px] text-sub">
                                {x.title}: {x.mean.toFixed(1)} esperados · <b className={x.q >= 0.7 ? 'text-win' : 'text-fg'}>{plainPct(x.q * 100)}</b> · @{fmtOdd(o ?? fairOdd(x.q))}
                                {o ? ` ${book.label}` : ' justa'}
                              </span>
                            </span>
                            <button
                              onClick={() => {
                                slip.add(item);
                                setAdded(id);
                              }}
                              aria-label={`Adicionar ${label} de ${match} à múltipla`}
                              className={`grid h-9 w-9 shrink-0 place-items-center rounded-lg border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber ${
                                added === id ? 'border-win/40 bg-win-soft text-win' : 'border-line text-amber hover:border-amber/40 hover:bg-amber-soft'
                              }`}
                            >
                              <Icon name={added === id ? 'check' : 'plus'} className="h-4 w-4" />
                            </button>
                            <SingleBtn icon label={`${label} de ${match}`} onClick={() => singleBet.open(item)} />
                          </li>
                        );
                      })}
                    </ul>
                  );
                })()}

                <div className="mt-auto space-y-2">
                  {tip(winner, winnerLabel, pred.p[winner], true)}
                  {focus && focus.key !== winner && tip(focus.key, MARKET_LABEL[focus.key], focus.q, false)}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {view === 'teams' && model && (
        <div className="card overflow-x-auto">
          <table className="w-full min-w-[680px] text-sm">
            <thead className="text-left text-[11px] uppercase tracking-wider text-sub">
              <tr className="border-b border-line bg-white/[0.015]">
                <th className="px-4 py-3 font-semibold">Equipa</th>
                <th className="px-2 text-right font-semibold">J</th>
                <th className="px-2 text-right font-semibold">Golos</th>
                <th className="px-2 text-right font-semibold">+2.5</th>
                <th className="px-2 text-right font-semibold">BTTS</th>
                <th className="px-2 text-right font-semibold">Golo 1ªP</th>
                <th className="px-2 text-right font-semibold">Sem sofrer</th>
                <th className="px-4 font-semibold">Forma</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {teams.map((t, i) => {
                const rate = (n: number) => (t.played ? (n / t.played) * 100 : 0);
                const cell = (n: number) => {
                  const v = rate(n);
                  return <td className={`nums px-2 text-right ${v >= 60 ? 'font-semibold text-win' : v <= 30 ? 'text-sub' : ''}`}>{plainPct(v)}</td>;
                };
                return (
                  <tr key={t.id} className="transition-colors hover:bg-white/[0.02]">
                    <td className="px-4 py-2.5">
                      <span className="flex items-center gap-2.5">
                        <span className="nums w-5 text-right text-[11px] text-dim">{i + 1}</span>
                        <Crest src={t.logo} size="sm" />
                        <span className="font-medium">{t.name}</span>
                        <FavStar kind="team" id={t.id} name={t.name} logo={t.logo} size="xs" />
                      </span>
                    </td>
                    <td className="nums px-2 text-right text-sub">{t.played}</td>
                    <td className="nums px-2 text-right">
                      {t.home.for + t.away.for}
                      <span className="text-dim">:</span>
                      {t.home.against + t.away.against}
                    </td>
                    {cell(t.over25)}
                    {cell(t.btts)}
                    {cell(t.goal1H)}
                    {cell(t.cleanSheets)}
                    <td className="px-4">
                      <Form form={t.form} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {view === 'refs' && (
        <>
          <ApiNotice error={refs.data?.error} stale={refs.data?.stale} />
          {refs.loading && <Skeleton className="h-64 rounded-2xl" />}
          {!refs.loading && refs.data && refs.data.response.length === 0 && (
            <EmptyState icon="flag" title="Sem árbitros ainda">
              Ainda não há jogos terminados desta época com árbitro registado.
            </EmptyState>
          )}
          {!refs.loading && !!refs.data?.response.length && (
            <div className="card overflow-x-auto">
              <table className="w-full min-w-[560px] text-sm">
                <thead className="text-left text-[11px] uppercase tracking-wider text-sub">
                  <tr className="border-b border-line bg-white/[0.015]">
                    <th className="px-4 py-3 font-semibold">Árbitro</th>
                    <th className="px-2 text-right font-semibold">J</th>
                    <th className="px-2 text-right font-semibold">Cartões/jogo</th>
                    <th className="px-2 text-right font-semibold">Amarelos/jogo</th>
                    <th className="px-4 text-right font-semibold">Vermelhos</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {[...refs.data.response]
                    .sort((a, b) => cardsPerGame(b) - cardsPerGame(a) || b.games - a.games)
                    .map((r, i) => (
                      <tr key={r.key} className={`transition-colors hover:bg-white/[0.02] ${r.games < 3 ? 'text-sub' : ''}`}>
                        <td className="px-4 py-2.5">
                          <span className="flex items-center gap-2.5">
                            <span className="nums w-5 text-right text-[11px] text-dim">{i + 1}</span>
                            <span className="font-medium">{r.name}</span>
                          </span>
                        </td>
                        <td className="nums px-2 text-right text-sub">{r.games}</td>
                        <td className={`nums px-2 text-right font-semibold ${cardsPerGame(r) >= 5 ? 'text-amber' : ''}`}>{cardsPerGame(r).toFixed(1)}</td>
                        <td className="nums px-2 text-right">{(r.yellow / r.games).toFixed(1)}</td>
                        <td className="nums px-4 text-right">{r.red}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
              <p className="border-t border-line px-4 py-2.5 text-[11px] text-dim">Época atual, só nesta competição. Árbitros com menos de 3 jogos aparecem a cinzento (amostra pequena).</p>
            </div>
          )}
        </>
      )}

      {open && <FixtureModal base={open} onClose={() => setOpen(null)} />}
    </div>
  );
}

export function Form({ form }: { form: ('W' | 'D' | 'L')[] }) {
  const tone = { W: 'bg-win/90 text-ink', D: 'bg-white/15 text-fg', L: 'bg-loss/90 text-white' };
  const label = { W: 'V', D: 'E', L: 'D' };
  const title = { W: 'Vitória', D: 'Empate', L: 'Derrota' };
  return (
    <span className="flex gap-1">
      {form.map((r, i) => (
        <span key={i} title={title[r]} aria-label={title[r]} className={`grid h-5 w-5 place-items-center rounded-[5px] text-[10px] font-bold ${tone[r]}`}>
          {label[r]}
        </span>
      ))}
    </span>
  );
}
