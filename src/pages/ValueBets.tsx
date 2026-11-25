import { useEffect, useMemo, useState } from 'react';
import { isDayPeriod, kickoffAt } from '../lib/football';
import { ApiNotice } from '../components/ApiNotice';
import { FavFilter } from '../components/FavStar';
import { FixtureModal } from '../components/FixtureModal';
import { Icon } from '../components/Icon';
import { LeaguePicker } from '../components/LeaguePicker';
import { gridCols, useColumns } from '../components/Columns';
import { FilterCard, InfoPill, MatchHead } from '../components/MatchCard';
import { PeriodPicker } from '../components/PeriodPicker';
import { ClearFilters, EmptyState, PageHeader, Range, Skeleton } from '../components/ui';
import { modelFixtures, modelInput, type Fixture, type Period } from '../lib/football';
import { leagueOdds, marketOdds, useBookmaker } from '../lib/odds';
import { odd as fmtOdd, plainPct } from '../lib/format';
import { betScore, buildModel, expectedGoals, fairOdd, MARKET_LABEL, predict } from '../lib/poisson';
import { assess, capExposure, devig, type Assessment } from '../lib/engine';
import { marketLabel } from '../lib/builder';
import { singleBet, slip } from '../lib/slip';
import { SingleBtn } from '../components/SingleBet';
import { useAsync } from '../lib/useAsync';
import { leagueMeta } from '../lib/competitions';
import { leagueMatchStats } from '../lib/referees';
import { useFavoriteFixture } from '../context/DataContext';
import { settleFromKey, tipLog } from '../lib/tipLog';
import { ledger, type LedgerRow } from '../lib/ledger';
import { useFilter } from '../lib/persist';

const label = (k: string) => MARKET_LABEL[k] ?? marketLabel(k);
/** Por jogo mostra só as melhores (evita 6 mercados do mesmo jogo seguidos). */
const PER_GAME = 2;
/**
 * Regras fixas com que os Value Bets ficam guardados nas "Tips do modelo" (independentes dos filtros do ecrã):
 * uma amostra sem a escolha de quem abre os jogos, para medir o modelo (e o CLV) a sério.
 */
const LOG = { edge: 0.03, minOdd: 1.3, maxOdd: 5 };
/** Fotografia de todos os mercados para o registo global: só nas últimas horas antes do jogo (mercado mais afinado). */
const SNAP_HOURS = 12;

export default function ValueBets() {
  const [leagues, setLeagues] = useFilter<number[]>('value:leagues', [94]);
  const [period, setPeriod] = useFilter<Period>('value:period', 'today', { fix: (p) => (isDayPeriod(p) && p < new Date().toLocaleDateString('sv-SE') ? 'today' : p) });
  const [edge, setEdge] = useFilter('value:edge', 2);
  const [minOdd, setMinOdd] = useFilter('value:minOdd', 1.3);
  const [maxOdd, setMaxOdd] = useFilter('value:maxOdd', 5);
  const [open, setOpen] = useState<Fixture | null>(null);
  const [added, setAdded] = useState<Set<string>>(new Set());
  const [favOnly, setFavOnly] = useFilter('value:favOnly', false);
  const isFav = useFavoriteFixture();
  const book = useBookmaker();
  const [cols, setCols] = useColumns('value');

  const leaguesKey = leagues.join(',');
  const season = useAsync(() => Promise.all(leagues.map(modelFixtures)), [leaguesKey]);
  const odds = useAsync(() => Promise.all(leagues.map((l) => leagueOdds(l, period, book.id))), [leaguesKey, period, book.id]);
  // Remates enquadrados por jogo (loja do servidor): o mesmo modelo que na Previsão.
  const stats = useAsync(() => Promise.all(leagues.map(leagueMatchStats)), [leaguesKey]);

  const computed = useMemo(() => {
    if (!season.data || !odds.data || stats.loading) return { rows: [], toLog: [], snap: [] as LedgerRow[] };
    type Row = { f: Fixture; key: string; q: number; best: number; value: number; a: Assessment; xg: { home: number; away: number } };
    const out: Row[] = [];
    const toLog: Row[] = [];
    const snap: LedgerRow[] = [];
    const now = Date.now() / 1000;
    season.data.forEach((s, i) => {
      const fixtures = s.response;
      if (!fixtures.length) return;
      const model = buildModel(...modelInput(s), stats.data?.[i]?.response);
      const byId = new Map(fixtures.map((f) => [f.fixture.id, f]));
      for (const o of odds.data![i]?.response ?? []) {
        const f = byId.get(o.fixture.id);
        if (!f) continue;
        const shown = !favOnly || isFav(f);
        const xg = expectedGoals(model, f.teams.home.id, f.teams.away.id);
        if (!xg || xg.sample < 4) continue; // amostra curta = previsão pouco fiável
        const pred = predict(xg.home, xg.away, xg.sample, model.rho, model.cal);
        const book = marketOdds(o);
        const fair = devig(book);
        const mine: Row[] = [];
        const keep: Row[] = [];
        const kick = kickoffAt(f);
        const snapIt = f.fixture.status.short === 'NS' && kick - now < SNAP_HOURS * 3600 && kick > now;
        for (const [k, price] of Object.entries(book)) {
          const q = pred.p[k];
          if (q == null) continue;
          // Valor sobre a probabilidade final (modelo + mercado sem margem): o modelo sozinho vê "valor" em todo o lado.
          const a = assess(k, q, price, fair, { bt: model.backtest, n: xg.n, league: f.league.id });
          const value = a.edge ?? 0;
          const row = { f, key: k, q: a.p, best: price, value, a, xg: pred.xg };
          if (!a.blocked && value * 100 >= edge && price >= minOdd && price <= maxOdd) mine.push(row);
          if (!a.blocked && value >= LOG.edge && price >= LOG.minOdd && price <= LOG.maxOdd) keep.push(row);
          if (snapIt && a.market != null)
            snap.push({ fixture: f.fixture.id, source: 'snap', key: k, q: a.p, model: q, market: a.market, odd: price, kickoff: kick, league: f.league.id, settle: settleFromKey(k, null) });
        }
        const rank = (xs: Row[]) => xs.sort((a, b) => betScore(b.q, b.best) - betScore(a.q, a.best)).slice(0, PER_GAME);
        if (shown) out.push(...rank(mine));
        if (f.fixture.status.short === 'NS') toLog.push(...rank(keep));
      }
    });
    // Jogos favoritos primeiro; dentro disso, probabilidade × valor.
    // Stake por jogo limitada (várias apostas do mesmo jogo estão correlacionadas).
    const capped = capExposure(out, (r) => r.f.fixture.id, (r) => r.a.kelly);
    const rows = out.map((r) => ({ ...r, a: { ...r.a, kelly: capped.get(r) ?? r.a.kelly } }));
    return { rows: rows.sort((a, b) => Number(isFav(b.f)) - Number(isFav(a.f)) || betScore(b.q, b.best) - betScore(a.q, a.best)), toLog, snap };
  }, [season.data, odds.data, stats.loading, stats.data, edge, minOdd, maxOdd, favOnly, isFav]);
  const rows = computed.rows;

  // Guarda os Value Bets (regras fixas) dos jogos por começar: a odd fica a da 1ª vez que apareceram, para o CLV.
  // Não faz pedidos: tudo o que é preciso já veio com a página; liquidam-se depois na página das tips.
  const logSig = computed.toLog.map((x) => `${x.f.fixture.id}:${x.key}:${x.best}`).join('|');
  useEffect(() => {
    const byFx = new Map<number, typeof computed.toLog>();
    for (const x of computed.toLog) byFx.set(x.f.fixture.id, [...(byFx.get(x.f.fixture.id) ?? []), x]);
    for (const [id, xs] of byFx) {
      tipLog.meta(id, xs[0].f);
      tipLog.record(id, 'value', xs.map((x) => ({ key: x.key, label: label(x.key), q: x.q, odd: x.best, model: x.a.model, market: x.a.market })), null, xs[0].f);
    }
    ledger.push(computed.snap.filter((r) => r.settle));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [logSig, computed.snap.length]);

  const loading = season.loading || odds.loading;
  const error = season.data?.find((s) => s.error)?.error || odds.data?.find((o) => o.error)?.error;

  const bestValue = rows[0]?.value ?? 0;
  const games = new Set(rows.map((r) => r.f.fixture.id)).size;

  return (
    <div className="mx-auto max-w-[calc(24rem_+_70%)] space-y-5">
      <PageHeader icon="gem" title="Value Bets" plan="elite" actions={<ClearFilters page="value" />} subtitle={`Odds da tua casa acima da odd justa. A probabilidade final junta o modelo Dixon-Coles ao preço do mercado sem margem; valor = probabilidade × odd − 1 e a stake sugerida é ¼ de Kelly. Muda a casa nas Definições.`} />

      <LeaguePicker multi value={leagues} onChange={setLeagues} />

      <FilterCard
        top={
          <>
            <PeriodPicker custom value={period} onChange={setPeriod} />
            <FavFilter on={favOnly} onChange={setFavOnly} />
          </>
        }
        cols={cols}
        onCols={setCols}
      >
        <div className="grid gap-x-8 gap-y-5 p-4 sm:grid-cols-2 sm:p-5">
          <Range label="Valor mínimo" value={edge} display={`≥ ${edge}%`} max={30} onChange={setEdge} />
          <Range label="Odd mínima" value={minOdd} display={`≥ ${minOdd.toFixed(2)}`} min={1.01} max={5} step={0.05} onChange={(v) => setMinOdd(Math.min(v, maxOdd))} />
          <Range label="Odd máxima" value={maxOdd} display={`≤ ${maxOdd.toFixed(1)}`} min={1.5} max={15} step={0.5} onChange={(v) => setMaxOdd(Math.max(v, minOdd))} />
          <p className="text-xs text-dim sm:col-span-2">No máximo {PER_GAME} apostas por jogo, ordenadas por probabilidade × valor.</p>
        </div>
      </FilterCard>

      <ApiNotice error={error} stale={odds.data?.some((o) => o.stale) || season.data?.some((s) => s.stale)} />

      {rows.length > 0 && (
        <div className="flex flex-wrap gap-2 text-xs">
          <InfoPill icon="gem" label="Oportunidades" value={rows.length} />
          <InfoPill icon="ball" label="Jogos" value={games} />
          <InfoPill icon="trendUp" label="Melhor valor" value={`+${plainPct(bestValue * 100)}`} tone="text-win" />
        </div>
      )}

      {loading && (
        <div className={gridCols(cols)} role="status" aria-label="A procurar value bets">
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
      {!loading && !error && rows.length === 0 && (
        <EmptyState
          icon="gem"
          title="Sem value bets para estes filtros"
          action={
            edge > 0 ? (
              <button className="btn-ghost" onClick={() => setEdge(0)}>
                Baixar valor mínimo para 0%
              </button>
            ) : undefined
          }
        >
          {leagues.length ? 'As casas só publicam odds uns dias antes do jogo. Experimenta outro dia ou outra liga.' : 'Escolhe pelo menos uma liga.'}
        </EmptyState>
      )}

      {!loading && rows.length > 0 && (
        <div className={gridCols(cols)}>
          {rows.map((r, i) => {
            const match = `${r.f.teams.home.name} vs ${r.f.teams.away.name}`;
            const key = `${r.f.fixture.id}-${r.key}`;
            return (
              <article key={key} className="card card-hover rise flex flex-col p-4" style={{ animationDelay: `${Math.min(i, 10) * 35}ms` }}>
                <MatchHead
                  f={r.f}
                  onOpen={() => setOpen(r.f)}
                  aside={(s) => <span className="nums rounded-md bg-white/[0.04] px-1.5 py-0.5 text-[11px] font-medium text-sub">xG {r.xg[s].toFixed(2)}</span>}
                />

                <dl className="my-4 grid grid-cols-3 gap-1.5 text-center text-[11px]">
                  <div className="rounded-lg bg-white/[0.02] px-2 py-2">
                    <dt className="font-bold text-dim">Prob.</dt>
                    <dd className="nums mt-0.5 text-sm font-semibold">{plainPct(r.q * 100)}</dd>
                    <dd className="nums text-[10px] text-dim" title="Modelo · mercado sem margem">
                      {plainPct(r.a.model * 100)}
                      {r.a.market != null && <> · {plainPct(r.a.market * 100)}</>}
                    </dd>
                  </div>
                  <div className="rounded-lg bg-white/[0.02] px-2 py-2">
                    <dt className="font-bold text-dim">Justa</dt>
                    <dd className="nums mt-0.5 text-sm font-semibold text-sub">{fmtOdd(fairOdd(r.q))}</dd>
                  </div>
                  <div className="rounded-lg bg-white/[0.06] px-2 py-2 ring-1 ring-inset ring-white/10" title="Odd da casa">
                    <dt className="truncate font-bold text-dim">{book.label}</dt>
                    <dd className="nums mt-0.5 text-sm font-bold">{fmtOdd(r.best)}</dd>
                  </div>
                </dl>

                <div className="mt-auto flex items-center gap-3 rounded-xl border border-win/25 bg-win-soft px-3 py-2.5">
                  <Icon name="gem" className="h-5 w-5 text-win" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-bold text-fg">{label(r.key)}</span>
                    <span className="nums block truncate text-[11px] font-semibold text-win">
                      Valor +{plainPct(r.value * 100)}
                      <span className="font-normal text-sub">
                        {' · '}Stake {(r.a.kelly * 100).toFixed(1)}% · Confiança {r.a.conf}
                      </span>
                    </span>
                  </span>
                  <button
                    className={`inline-flex min-h-[36px] shrink-0 items-center gap-1 rounded-lg px-3 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber ${
                      added.has(key) ? 'bg-win-soft text-win' : 'bg-amber text-ink hover:bg-amber-deep'
                    }`}
                    onClick={() => {
                      slip.add({ match, market: label(r.key), odd: r.best, competition: leagueMeta(r.f.league).label, date: r.f.fixture.date.slice(0, 10) });
                      setAdded((s) => new Set(s).add(key));
                    }}
                    aria-label={`Adicionar ${label(r.key)} de ${match} à múltipla`}
                  >
                    <Icon name={added.has(key) ? 'check' : 'plus'} className="h-3.5 w-3.5" strokeWidth={2.2} />
                    {added.has(key) ? 'Adicionado' : 'Múltipla'}
                  </button>
                  <SingleBtn
                    icon
                    label={`${label(r.key)} de ${match}`}
                    onClick={() => singleBet.open({ match, market: label(r.key), odd: r.best, competition: leagueMeta(r.f.league).label, date: r.f.fixture.date.slice(0, 10) })}
                  />
                </div>
              </article>
            );
          })}
        </div>
      )}
      <p className="flex items-start gap-2 text-xs text-dim">
        <Icon name="info" className="mt-px h-3.5 w-3.5" />
        Ignora jogos com menos de 4 jogos na época por equipa. Prob. mostra a final e, por baixo, modelo · mercado. Stake = ¼ de Kelly em % da banca (máx. 5% por aposta e 8% somando as do mesmo jogo). Confiança = quão fiável é a estimativa (amostra, acordo com o mercado e calibração provada), não a probabilidade. Confirma sempre a odd na casa antes de apostar.
      </p>

      {open && <FixtureModal base={open} onClose={() => setOpen(null)} />}
    </div>
  );
}
