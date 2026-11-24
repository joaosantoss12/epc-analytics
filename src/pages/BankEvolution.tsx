import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { BankrollSelect } from '../components/BankrollSelect';
import { Calendar } from '../components/Calendar';
import { EvolutionChart } from '../components/EvolutionChart';
import { Icon } from '../components/Icon';
import { Rankings } from '../components/Rankings';
import { Stat } from '../components/Stat';
import { ClearFilters, PageHeader } from '../components/ui';
import { useFilter } from '../lib/persist';
import { useData, useScoped } from '../context/DataContext';
import { money, pct, signed, toneOf } from '../lib/format';
import { PERIODS, periodStart, type PeriodKey } from '../lib/periods';
import { evolution, summarize } from '../lib/stats';

/** Evolução Banca: meta, gráfico da banca, rankings (mercado, casa, competição…) e calendário de resultados. */
export default function BankEvolution() {
  const { profile, loading } = useData();
  const scoped = useScoped();
  const [period, setPeriod] = useFilter<PeriodKey>('bank:period', 'all');
  const from = periodStart(period);

  const rows = useMemo(() => scoped.bets.filter((b) => !from || b.event_date >= from), [scoped.bets, from]);
  const s = summarize(rows, [], []);
  const balance = summarize(scoped.bets, scoped.bankrolls, scoped.movements);
  const evo = useMemo(
    () => evolution(scoped.bets, balance.initial, scoped.movements).filter((p) => !from || p.date >= from),
    [scoped.bets, scoped.movements, balance.initial, from],
  );
  const goal = scoped.bankrolls.length === 1 ? scoped.bankrolls[0].goal : null;
  const start = evo[0]?.value;
  const end = evo[evo.length - 1]?.value;
  const peak = evo.length ? Math.max(...evo.map((p) => p.value)) : null;
  // Maior queda desde um máximo anterior (drawdown), em % do máximo.
  const drawdown = useMemo(() => {
    let top = -Infinity;
    let worst = 0;
    for (const p of evo) {
      top = Math.max(top, p.value);
      if (top > 0) worst = Math.min(worst, (p.value - top) / top);
    }
    return worst * 100;
  }, [evo]);

  if (loading) return <p className="text-sub">A carregar…</p>;

  return (
    <div className="mx-auto max-w-[calc(24rem_+_70%)] space-y-5">
      <PageHeader
        icon="trendUp"
        title="Evolução Banca"
        subtitle="Como a tua banca evoluiu, onde ganhas e perdes e o calendário de resultados."
        actions={
          <div className="flex flex-wrap gap-2">
            <BankrollSelect />
            <ClearFilters page="bank" />
            <Link to="/banca" className="btn-ghost">
              <Icon name="wallet" className="h-4 w-4" /> Apostas
            </Link>
          </div>
        }
      />

      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Período">
        {PERIODS.map((p) => (
          <button key={p.key} aria-pressed={period === p.key} onClick={() => setPeriod(p.key)} className={`chip ${period === p.key ? 'chip-on' : ''}`}>
            {p.label}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Banca atual" value={money(balance.current, profile)} sub={`Início ${money(balance.initial, profile)}`} />
        <Stat
          label="Variação no período"
          value={start != null && end != null ? signed(end - start, profile) : '—'}
          tone={start != null && end != null ? toneOf(end - start) : 'text-fg'}
          sub={start ? pct(((end! - start) / start) * 100) : undefined}
        />
        <Stat label="Máximo da banca" value={peak != null ? money(peak, profile) : '—'} />
        <Stat label="Maior queda" value={drawdown < 0 ? `${drawdown.toFixed(1).replace('.', ',')}%` : '0%'} tone={drawdown < -20 ? 'text-loss' : 'text-fg'} sub={`ROI ${pct(s.roi)}`} />
      </div>

      {goal ? (
        <div className="card p-4">
          <div className="flex justify-between text-sm">
            <span className="flex items-center gap-2 font-semibold">
              <Icon name="target" className="h-4 w-4 text-amber" /> Meta da banca
            </span>
            <span className="nums text-sub">
              {money(balance.current, profile)} / {money(goal, profile)}
            </span>
          </div>
          <div className="mt-2 h-2 overflow-hidden rounded-full bg-white/[0.06]">
            <div className="h-full rounded-full bg-amber" style={{ width: `${Math.max(0, Math.min(100, (balance.current / goal) * 100))}%` }} />
          </div>
        </div>
      ) : null}

      <div className="card p-5">
        <h2 className="mb-3 font-bold">Evolução da banca</h2>
        <EvolutionChart data={evo} />
      </div>

      <div className="grid gap-5 xl:grid-cols-2">
        <Rankings bets={rows} />
        <Calendar bets={scoped.bets} />
      </div>
    </div>
  );
}
