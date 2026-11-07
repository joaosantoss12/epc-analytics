import { useState } from 'react';
import { useData } from '../context/DataContext';
import { signed, toneOf } from '../lib/format';
import { rankBy } from '../lib/stats';
import type { Bet } from '../lib/types';

const DIMENSIONS: { key: string; label: string; icon: string; pick: (b: Bet) => (string | null)[] }[] = [
  { key: 'team', label: 'Equipas', icon: '⚽', pick: (b) => [b.home, b.away] },
  { key: 'comp', label: 'Competições', icon: '🏆', pick: (b) => [b.competition] },
  { key: 'market', label: 'Mercados', icon: '🎯', pick: (b) => [b.market] },
  { key: 'book', label: 'Casas', icon: '🏦', pick: (b) => [b.bookmaker] },
  { key: 'strat', label: 'Estratégias', icon: '🏷️', pick: (b) => [b.strategy] },
];

export function Rankings({ bets }: { bets: Bet[] }) {
  const { profile } = useData();
  const [dim, setDim] = useState(DIMENSIONS[0].key);
  const d = DIMENSIONS.find((x) => x.key === dim)!;
  const rows = rankBy(bets, d.pick);
  const top = rows.slice(0, 5);
  const bottom = rows.length > 5 ? rows.slice(-5).reverse() : [];

  return (
    <div className="card p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="font-bold">Rankings de performance</h3>
        <div className="flex flex-wrap gap-1.5">
          {DIMENSIONS.map((x) => (
            <button key={x.key} onClick={() => setDim(x.key)} className={`chip ${dim === x.key ? 'chip-on' : ''}`}>
              {x.icon} {x.label}
            </button>
          ))}
        </div>
      </div>
      {rows.length === 0 ? (
        <p className="mt-6 text-sm text-dim">Sem dados ainda — regista apostas fechadas para veres o ranking.</p>
      ) : (
        <div className="mt-4 grid gap-4 md:grid-cols-2">
          <RankList title="Mais lucrativos" rows={top} profile={profile} />
          {bottom.length > 0 && <RankList title="Menos lucrativos" rows={bottom} profile={profile} />}
        </div>
      )}
    </div>
  );
}

function RankList({ title, rows, profile }: { title: string; rows: ReturnType<typeof rankBy>; profile: ReturnType<typeof useData>['profile'] }) {
  return (
    <div>
      <p className="label">{title}</p>
      <ul className="divide-y divide-line">
        {rows.map((r) => (
          <li key={r.key} className="flex items-center gap-3 py-2 text-sm">
            <span className="min-w-0 flex-1 truncate">{r.key}</span>
            <span className="text-xs text-dim">{r.count}×</span>
            <span className={`nums w-16 text-right text-xs ${toneOf(r.roi)}`}>{r.roi.toFixed(1)}%</span>
            <span className={`nums w-24 text-right font-semibold ${toneOf(r.profit)}`}>{signed(r.profit, profile)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
