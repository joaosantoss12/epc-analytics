import { useMemo, useState } from 'react';
import { BankrollManager } from '../components/BankrollManager';
import { BankrollSelect } from '../components/BankrollSelect';
import { BetForm } from '../components/BetForm';
import { Calendar } from '../components/Calendar';
import { EvolutionChart } from '../components/EvolutionChart';
import { Rankings } from '../components/Rankings';
import { Stat } from '../components/Stat';
import { useData, useScoped } from '../context/DataContext';
import { money, odd, pct, plainPct, signed, toneOf } from '../lib/format';
import { evolution, summarize } from '../lib/stats';

const RANGES = [
  { key: 'all', label: 'Sempre' },
  { key: '7', label: '7 dias' },
  { key: '30', label: '30 dias' },
  { key: 'month', label: 'Este mês' },
  { key: 'year', label: 'Este ano' },
] as const;

function rangeStart(key: (typeof RANGES)[number]['key']) {
  const now = new Date();
  if (key === 'all') return '';
  if (key === 'month') return new Date(now.getFullYear(), now.getMonth(), 1).toLocaleDateString('sv-SE');
  if (key === 'year') return `${now.getFullYear()}-01-01`;
  return new Date(now.getTime() - Number(key) * 86400000).toLocaleDateString('sv-SE');
}

export default function Dashboard() {
  const { profile, loading } = useData();
  const scoped = useScoped();
  const [range, setRange] = useState<(typeof RANGES)[number]['key']>('all');
  const [newBet, setNewBet] = useState(false);
  const [manage, setManage] = useState(false);

  const start = rangeStart(range);
  const bets = useMemo(() => (start ? scoped.bets.filter((b) => b.event_date >= start) : scoped.bets), [scoped.bets, start]);
  const all = summarize(scoped.bets, scoped.bankrolls, scoped.movements);
  const s = summarize(bets, scoped.bankrolls, scoped.movements);
  const evo = useMemo(
    () => evolution(scoped.bets, all.initial, scoped.movements).filter((p) => !start || p.date >= start),
    [scoped.bets, scoped.movements, all.initial, start],
  );
  const goal = scoped.bankrolls.length === 1 ? scoped.bankrolls[0].goal : null;

  if (loading) return <p className="text-sub">A carregar…</p>;

  return (
    <div className="mx-auto max-w-[calc(24rem_+_70%)] space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold">Olá{profile?.nickname ? `, ${profile.nickname}` : ''} 👋</h1>
          <p className="text-sm text-sub">Resumo da tua banca</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <BankrollSelect />
          <button className="btn-ghost" onClick={() => setManage(true)}>
            Gerir banca
          </button>
          <button className="btn-primary" onClick={() => setNewBet(true)}>
            + Nova aposta
          </button>
        </div>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {RANGES.map((r) => (
          <button key={r.key} onClick={() => setRange(r.key)} className={`chip ${range === r.key ? 'chip-on' : ''}`}>
            {r.label}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Banca atual" value={money(all.current, profile)} sub={`Início ${money(all.initial, profile)}`} />
        <Stat label="Lucro" value={signed(s.profit, profile)} tone={toneOf(s.profit)} sub={`${s.settled} apostas fechadas`} />
        <Stat label="ROI" value={pct(s.roi)} tone={toneOf(s.roi)} sub={`Volume ${money(s.staked, profile)}`} />
        <Stat label="Taxa de acerto" value={plainPct(s.hitRate)} sub={`${s.wins} ganhas · ${s.losses} perdidas`} />
        <Stat label="Odd média" value={s.avgOdd ? odd(s.avgOdd) : '—'} />
        <Stat label="Stake média" value={s.avgStake ? money(s.avgStake, profile) : '—'} />
        <Stat label="Dias" value={<><span className="text-win">{s.greenDays}</span> <span className="text-dim">/</span> <span className="text-loss">{s.redDays}</span></>} sub="green / red" />
        <Stat label="Pendentes" value={s.pending} tone="text-wait" />
      </div>

      {goal ? (
        <div className="card p-4">
          <div className="flex justify-between text-sm">
            <span className="font-semibold">🎯 Meta da banca</span>
            <span className="nums text-sub">
              {money(all.current, profile)} / {money(goal, profile)}
            </span>
          </div>
          <div className="mt-2 h-2 overflow-hidden rounded-full bg-white/[0.06]">
            <div className="h-full rounded-full bg-amber" style={{ width: `${Math.max(0, Math.min(100, (all.current / goal) * 100))}%` }} />
          </div>
        </div>
      ) : null}

      <div className="card p-5">
        <h3 className="mb-3 font-bold">Evolução da banca</h3>
        <EvolutionChart data={evo} />
      </div>

      <div className="grid gap-5 xl:grid-cols-2">
        <Rankings bets={bets} />
        <Calendar bets={scoped.bets} />
      </div>

      {newBet && <BetForm onClose={() => setNewBet(false)} />}
      {manage && <BankrollManager onClose={() => setManage(false)} />}
    </div>
  );
}
