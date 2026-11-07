import { useMemo, useState } from 'react';
import { useData } from '../context/DataContext';
import { fmtDate, matchLabel, money, odd, signed, toneOf } from '../lib/format';
import { profitByDay } from '../lib/stats';
import { BET_TYPE_LABEL, STATUS_LABEL, STATUS_STYLE, type Bet } from '../lib/types';
import { BetForm } from './BetForm';
import { Modal } from './Modal';

const MONTHS = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];

function cellTone(v: number | undefined) {
  if (v == null) return 'bg-white/[0.02] text-dim';
  if (v > 0) return 'bg-win-soft text-win';
  if (v < 0) return 'bg-loss-soft text-loss';
  return 'bg-white/[0.05] text-sub';
}

export function Calendar({ bets }: { bets: Bet[] }) {
  const { profile } = useData();
  const [mode, setMode] = useState<'month' | 'year'>('month');
  const [cursor, setCursor] = useState(() => new Date());
  const days = useMemo(() => profitByDay(bets), [bets]);
  // Quantas apostas há em cada dia (pendentes incluídas), para saber que dias se podem abrir.
  const counts = useMemo(() => {
    const map = new Map<string, number>();
    for (const b of bets) map.set(b.event_date, (map.get(b.event_date) ?? 0) + 1);
    return map;
  }, [bets]);
  const [day, setDay] = useState<string | null>(null);
  const y = cursor.getFullYear();
  const m = cursor.getMonth();

  const shift = (n: number) => setCursor(mode === 'month' ? new Date(y, m + n, 1) : new Date(y + n, 0, 1));

  return (
    <div className="card p-5">
      <div className="flex items-center justify-between gap-3">
        <div className="flex gap-1.5">
          {(['month', 'year'] as const).map((x) => (
            <button key={x} onClick={() => setMode(x)} className={`chip ${mode === x ? 'chip-on' : ''}`}>
              {x === 'month' ? 'Mensal' : 'Anual'}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-3 text-sm font-semibold">
          <button onClick={() => shift(-1)} className="px-2 text-sub hover:text-fg" aria-label="Anterior">
            ‹
          </button>
          <span className="w-24 text-center">{mode === 'month' ? `${MONTHS[m]} ${y}` : y}</span>
          <button onClick={() => shift(1)} className="px-2 text-sub hover:text-fg" aria-label="Seguinte">
            ›
          </button>
        </div>
      </div>

      {mode === 'month' ? (
        <MonthGrid y={y} m={m} days={days} counts={counts} fmt={(v) => money(v, profile)} onPick={setDay} />
      ) : (
        <div className="mt-4 grid grid-cols-3 gap-2 sm:grid-cols-4">
          {MONTHS.map((name, i) => {
            const prefix = `${y}-${String(i + 1).padStart(2, '0')}`;
            const vals = [...days.entries()].filter(([d]) => d.startsWith(prefix)).map(([, v]) => v);
            const total = vals.length ? vals.reduce((a, b) => a + b, 0) : undefined;
            return (
              <button key={name} onClick={() => (setCursor(new Date(y, i, 1)), setMode('month'))} className={`rounded-xl p-3 text-left ${cellTone(total)}`}>
                <p className="text-xs font-semibold text-sub">{name}</p>
                <p className="nums mt-1 text-sm font-bold">{total == null ? '—' : money(total, profile)}</p>
              </button>
            );
          })}
        </div>
      )}

      {day && <DayBets day={day} bets={bets.filter((b) => b.event_date === day)} onClose={() => setDay(null)} />}
    </div>
  );
}

/** Apostas de um dia do calendário; tocar numa abre-a para editar. */
function DayBets({ day, bets, onClose }: { day: string; bets: Bet[]; onClose: () => void }) {
  const { profile } = useData();
  const [editing, setEditing] = useState<Bet | null>(null);
  if (editing) return <BetForm bet={editing} onClose={() => setEditing(null)} />;

  const settled = bets.filter((b) => b.status !== 'pending');
  const profit = settled.reduce((a, b) => a + Number(b.profit), 0);
  const staked = bets.reduce((a, b) => a + Number(b.stake), 0);
  return (
    <Modal title={`Apostas de ${fmtDate(day)}`} onClose={onClose}>
      <div className="mb-4 grid grid-cols-3 gap-2 text-center">
        <div className="rounded-xl bg-white/[0.03] p-2.5">
          <p className="text-[11px] font-medium uppercase tracking-wide text-sub">Apostas</p>
          <p className="nums mt-0.5 font-bold">{bets.length}</p>
        </div>
        <div className="rounded-xl bg-white/[0.03] p-2.5">
          <p className="text-[11px] font-medium uppercase tracking-wide text-sub">Apostado</p>
          <p className="nums mt-0.5 font-bold">{money(staked, profile)}</p>
        </div>
        <div className="rounded-xl bg-white/[0.03] p-2.5">
          <p className="text-[11px] font-medium uppercase tracking-wide text-sub">Lucro</p>
          <p className={`nums mt-0.5 font-bold ${settled.length ? toneOf(profit) : 'text-dim'}`}>{settled.length ? signed(profit, profile) : '—'}</p>
        </div>
      </div>
      <ul className="space-y-2">
        {bets.map((b) => (
          <li key={b.id}>
            <button
              onClick={() => setEditing(b)}
              className="w-full rounded-xl border border-line bg-white/[0.02] p-3 text-left transition-colors hover:bg-white/[0.04] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="truncate text-sm font-semibold">{matchLabel(b)}</span>
                <span className={`shrink-0 rounded-md px-2 py-0.5 text-xs font-semibold ${STATUS_STYLE[b.status]}`}>{STATUS_LABEL[b.status]}</span>
              </div>
              <p className="mt-1 truncate text-xs text-dim">
                {BET_TYPE_LABEL[b.bet_type]} · {b.competition ?? '—'} · {[b.market, b.selection !== matchLabel(b) && b.selection].filter(Boolean).join(': ') || '—'}
              </p>
              <div className="nums mt-1.5 flex justify-between text-sm">
                <span className="text-sub">
                  @{odd(b.odd)} · {money(b.stake, profile)}
                  {b.bookmaker && <span className="text-dim"> · {b.bookmaker}</span>}
                </span>
                <span className={`font-semibold ${toneOf(b.profit)}`}>{b.status === 'pending' ? '—' : signed(b.profit, profile)}</span>
              </div>
            </button>
          </li>
        ))}
      </ul>
    </Modal>
  );
}

function MonthGrid({
  y,
  m,
  days,
  counts,
  fmt,
  onPick,
}: {
  y: number;
  m: number;
  days: Map<string, number>;
  counts: Map<string, number>;
  fmt: (v: number) => string;
  onPick: (day: string) => void;
}) {
  const first = (new Date(y, m, 1).getDay() + 6) % 7; // semana começa à segunda
  const count = new Date(y, m + 1, 0).getDate();
  const cells = [...Array(first).fill(null), ...Array.from({ length: count }, (_, i) => i + 1)];
  return (
    <div className="mt-4 grid grid-cols-7 gap-1.5">
      {['S', 'T', 'Q', 'Q', 'S', 'S', 'D'].map((d, i) => (
        <span key={i} className="text-center text-[11px] font-semibold text-dim">
          {d}
        </span>
      ))}
      {cells.map((d, i) => {
        if (d == null) return <span key={i} />;
        const iso = `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
        const v = days.get(iso);
        const n = counts.get(iso) ?? 0;
        const tone = v == null && n ? 'bg-wait-soft text-wait' : cellTone(v);
        if (!n)
          return (
            <div key={i} className={`min-h-[52px] rounded-lg p-1.5 ${tone}`}>
              <p className="text-[11px] font-semibold opacity-70">{d}</p>
            </div>
          );
        return (
          <button
            key={i}
            onClick={() => onPick(iso)}
            title={`${n} aposta${n > 1 ? 's' : ''}${v == null ? ' pendente' + (n > 1 ? 's' : '') : ` · ${fmt(v)}`}`}
            aria-label={`${d}: ${n} aposta${n > 1 ? 's' : ''}${v == null ? '' : `, ${fmt(v)}`}`}
            className={`min-h-[52px] cursor-pointer rounded-lg p-1.5 text-left transition-[filter,transform] hover:brightness-125 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber active:scale-95 ${tone}`}
          >
            <p className="flex items-center justify-between text-[11px] font-semibold">
              <span className="opacity-70">{d}</span>
              <span className="nums hidden rounded bg-black/20 px-1 text-[9px] opacity-80 sm:inline">{n}</span>
            </p>
            {v != null && <p className="nums hidden truncate text-[11px] font-bold sm:block">{fmt(v)}</p>}
          </button>
        );
      })}
    </div>
  );
}
