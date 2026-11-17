import { useMemo, useState } from 'react';
import { BankrollManager } from '../components/BankrollManager';
import { BankrollSelect } from '../components/BankrollSelect';
import { BetForm } from '../components/BetForm';
import { Calendar } from '../components/Calendar';
import { EvolutionChart } from '../components/EvolutionChart';
import { FilterPanel } from '../components/FilterPanel';
import { Rankings } from '../components/Rankings';
import { Stat } from '../components/Stat';
import { useData, useScoped } from '../context/DataContext';
import { exportCsv, printReport } from '../lib/export';
import { EMPTY_FILTERS, applyFilters, countActive, type BetFilters } from '../lib/filters';
import { fmtDate, money, odd, pct, plainPct, signed, toneOf } from '../lib/format';
import { evolution, summarize } from '../lib/stats';
import { BetMatch } from '../components/BetMatch';
import { BET_TYPE_LABEL, MOMENT_LABEL, MOMENT_STYLE, STATUS_LABEL, STATUS_STYLE, type Bet, type BetStatus, type Moment } from '../lib/types';

const QUICK: { key: string; label: string; statuses: BetStatus[] }[] = [
  { key: 'all', label: 'Todas', statuses: [] },
  { key: 'won', label: 'Ganhas', statuses: ['green', 'half_green'] },
  { key: 'lost', label: 'Perdidas', statuses: ['red', 'half_red'] },
  { key: 'pending', label: 'Pendentes', statuses: ['pending'] },
];

const PERIODS = [
  { key: 'all', label: 'Sempre' },
  { key: '7', label: '7 dias' },
  { key: '30', label: '30 dias' },
  { key: 'month', label: 'Este mês' },
  { key: 'year', label: 'Este ano' },
] as const;

function periodStart(key: (typeof PERIODS)[number]['key']) {
  const now = new Date();
  if (key === 'all') return '';
  if (key === 'month') return new Date(now.getFullYear(), now.getMonth(), 1).toLocaleDateString('sv-SE');
  if (key === 'year') return `${now.getFullYear()}-01-01`;
  return new Date(now.getTime() - Number(key) * 86400000).toLocaleDateString('sv-SE');
}

/** Banca: resumo (estatísticas, meta, evolução, rankings, calendário) e a lista de apostas, com os mesmos filtros. */
export default function Bets() {
  const { profile, loading, deleteBets, setBetStatus } = useData();
  const scoped = useScoped();
  const [filters, setFilters] = useState<BetFilters>(EMPTY_FILTERS);
  const [panel, setPanel] = useState(false);
  const [editing, setEditing] = useState<Bet | 'new' | null>(null);
  const [manage, setManage] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [limit, setLimit] = useState(50);

  const rows = useMemo(() => applyFilters(scoped.bets, filters), [scoped.bets, filters]);
  const s = summarize(rows, [], []);
  // Saldo ignora os filtros: é sempre o valor real da banca.
  const balance = summarize(scoped.bets, scoped.bankrolls, scoped.movements);
  const active = countActive(filters);
  const quick = QUICK.find((q) => q.statuses.join() === filters.statuses.join())?.key;
  const period = filters.to ? undefined : PERIODS.find((p) => periodStart(p.key) === filters.from)?.key;
  const evo = useMemo(
    () => evolution(scoped.bets, balance.initial, scoped.movements).filter((p) => (!filters.from || p.date >= filters.from) && (!filters.to || p.date <= filters.to)),
    [scoped.bets, scoped.movements, balance.initial, filters.from, filters.to],
  );
  const goal = scoped.bankrolls.length === 1 ? scoped.bankrolls[0].goal : null;

  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const ids = [...selected];

  if (loading) return <p className="text-sub">A carregar…</p>;

  return (
    <div className="mx-auto max-w-[calc(24rem_+_70%)] space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold">Gestão de Banca</h1>
          <p className="text-sm text-sub">
            {profile?.nickname ? `${profile.nickname} · ` : ''}
            {scoped.bets.length} apostas registadas
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <BankrollSelect />
          <button className="btn-ghost" onClick={() => setManage(true)}>
            Gerir banca
          </button>
          <button className="btn-primary" onClick={() => setEditing('new')}>
            + Nova aposta
          </button>
        </div>
      </div>

      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Período">
        {PERIODS.map((p) => (
          <button
            key={p.key}
            aria-pressed={period === p.key}
            onClick={() => setFilters({ ...filters, from: periodStart(p.key), to: '' })}
            className={`chip ${period === p.key ? 'chip-on' : ''}`}
          >
            {p.label}
          </button>
        ))}
        {!period && <span className="chip chip-on">Datas nos filtros</span>}
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat
          label="Banca atual"
          value={money(balance.current, profile)}
          sub={`Início ${money(balance.initial, profile)}${
            balance.deposits || balance.withdrawals ? ` · mov. ${signed(balance.deposits - balance.withdrawals, profile)}` : ''
          }`}
        />
        <Stat label={active ? 'Lucro (filtro)' : 'Lucro'} value={signed(s.profit, profile)} tone={toneOf(s.profit)} sub={`${s.settled} apostas fechadas`} />
        <Stat label="ROI" value={pct(s.roi)} tone={toneOf(s.roi)} sub={`Volume ${money(s.staked, profile)}`} />
        <Stat label="Taxa de acerto" value={plainPct(s.hitRate)} sub={`${s.wins} ganhas · ${s.losses} perdidas`} />
        <Stat label="Odd média" value={s.avgOdd ? odd(s.avgOdd) : '—'} />
        <Stat label="Stake média" value={s.avgStake ? money(s.avgStake, profile) : '—'} />
        <Stat
          label="Dias"
          value={
            <>
              <span className="text-win">{s.greenDays}</span> <span className="text-dim">/</span> <span className="text-loss">{s.redDays}</span>
            </>
          }
          sub="green / red"
        />
        <Stat label="Pendentes" value={s.pending} tone="text-wait" />
      </div>

      {goal ? (
        <div className="card p-4">
          <div className="flex justify-between text-sm">
            <span className="font-semibold">🎯 Meta da banca</span>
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

      <div className="flex items-end justify-between gap-3 pt-2">
        <h2 className="text-lg font-extrabold">Apostas</h2>
        <p className="flex items-center gap-3 text-xs text-sub" aria-label="Legenda das cores">
          <span className="flex items-center gap-1.5">
            <span className="h-3 w-1 rounded-full bg-pre" aria-hidden /> Pré-jogo
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-3 w-1 rounded-full bg-amber" aria-hidden /> Ao vivo
          </span>
        </p>
      </div>
      <div className="!mt-3 flex flex-wrap items-center gap-2">
        {QUICK.map((q) => (
          <button key={q.key} onClick={() => setFilters({ ...filters, statuses: q.statuses })} className={`chip ${quick === q.key ? 'chip-on' : ''}`}>
            {q.label}
          </button>
        ))}
        <input
          className="input ml-auto w-full sm:w-56"
          placeholder="Pesquisar jogo, mercado…"
          value={filters.search}
          onChange={(e) => setFilters({ ...filters, search: e.target.value })}
        />
        <button className="btn-ghost" onClick={() => setPanel(true)}>
          Filtros{active ? <span className="rounded-full bg-amber px-1.5 text-[11px] text-ink">{active}</span> : null}
        </button>
        {active > 0 && (
          <button className="text-xs text-sub hover:text-fg" onClick={() => setFilters({ ...EMPTY_FILTERS, search: filters.search })}>
            Limpar
          </button>
        )}
        <button className="btn-ghost" onClick={() => exportCsv(rows)}>
          CSV
        </button>
        <button className="btn-ghost" onClick={() => printReport(rows, s, profile)}>
          PDF
        </button>
      </div>

      {ids.length > 0 && (
        <div className="card flex flex-wrap items-center gap-2 p-3 text-sm">
          <span className="font-semibold">{ids.length} selecionadas</span>
          {(['green', 'red', 'void', 'pending'] as BetStatus[]).map((st) => (
            <button key={st} className="btn-ghost btn-sm" onClick={async () => (await setBetStatus(ids, st), setSelected(new Set()))}>
              {STATUS_LABEL[st]}
            </button>
          ))}
          <button
            className="btn-danger btn-sm ml-auto"
            onClick={async () => {
              if (!confirm(`Apagar ${ids.length} aposta(s)?`)) return;
              await deleteBets(ids);
              setSelected(new Set());
            }}
          >
            Apagar
          </button>
        </div>
      )}

      {rows.length === 0 ? (
        <div className="card grid place-items-center p-12 text-center">
          <p className="text-3xl">📒</p>
          <p className="mt-2 font-semibold">{scoped.bets.length ? 'Nenhuma aposta com estes filtros' : 'Ainda não registaste apostas'}</p>
          <p className="text-sm text-sub">Clica em “Nova aposta” para começar.</p>
        </div>
      ) : (
        <>
          {/* Tabela (desktop) */}
          <div className="card hidden overflow-x-auto md:block">
            <table className="w-full text-sm">
              <thead className="text-left text-[11px] uppercase tracking-wider text-dim">
                <tr className="border-b border-line">
                  <th className="w-8 p-3">
                    <input
                      type="checkbox"
                      className="accent-amber"
                      checked={selected.size > 0 && selected.size === Math.min(rows.length, limit)}
                      onChange={(e) => setSelected(e.target.checked ? new Set(rows.slice(0, limit).map((b) => b.id)) : new Set())}
                    />
                  </th>
                  <th className="p-3">Data</th>
                  <th className="p-3">Jogo</th>
                  <th className="p-3">Mercado</th>
                  <th className="p-3 text-right">Odd</th>
                  <th className="p-3 text-right">Stake</th>
                  <th className="p-3">Casa</th>
                  <th className="p-3">Resultado</th>
                  <th className="p-3 text-right">Lucro</th>
                </tr>
              </thead>
              <tbody>
                {rows.slice(0, limit).map((b) => (
                  <tr key={b.id} onClick={() => setEditing(b)} className={`cursor-pointer border-b border-line/60 transition-colors ${MOMENT_STYLE[b.moment].row}`}>
                    <td className={`p-3 ${MOMENT_STYLE[b.moment].stripe}`} onClick={(e) => e.stopPropagation()}>
                      <input type="checkbox" className="accent-amber" checked={selected.has(b.id)} onChange={() => toggle(b.id)} />
                    </td>
                    <td className="whitespace-nowrap p-3 text-sub">{fmtDate(b.event_date)}</td>
                    <td className="max-w-[260px] p-3">
                      <BetMatch b={b} className="font-medium" />
                      <p className="truncate text-xs text-dim">
                        {[b.competition, b.bet_type !== 'single' && BET_TYPE_LABEL[b.bet_type]].filter(Boolean).join(' · ')}
                      </p>
                    </td>
                    <td className="max-w-[220px] p-3">
                      <MarketCell b={b} />
                    </td>
                    <td className="nums p-3 text-right">{odd(b.odd)}</td>
                    <td className="nums p-3 text-right">{money(b.stake, profile)}</td>
                    <td className="p-3 text-sub">{b.bookmaker ?? '—'}</td>
                    <td className="p-3">
                      <span className={`rounded-md px-2 py-0.5 text-xs font-semibold ${STATUS_STYLE[b.status]}`}>{STATUS_LABEL[b.status]}</span>
                    </td>
                    <td className={`nums p-3 text-right font-semibold ${toneOf(b.profit)}`}>{b.status === 'pending' ? '—' : signed(b.profit, profile)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Cartões (mobile) */}
          <div className="space-y-2 md:hidden">
            {rows.slice(0, limit).map((b) => (
              <button key={b.id} onClick={() => setEditing(b)} className={`card w-full p-4 text-left ${MOMENT_STYLE[b.moment].row} ${MOMENT_STYLE[b.moment].stripe}`}>
                <div className="flex items-center justify-between gap-2">
                  <BetMatch b={b} className="font-semibold" />
                  <span className={`shrink-0 rounded-md px-2 py-0.5 text-xs font-semibold ${STATUS_STYLE[b.status]}`}>{STATUS_LABEL[b.status]}</span>
                </div>
                <div className="mt-1 flex items-center gap-1.5 text-xs text-dim">
                  <MomentTag m={b.moment} />
                  <span className="truncate">
                    {fmtDate(b.event_date)} · {b.market || '—'} · {b.bookmaker ?? '—'}
                  </span>
                </div>
                <div className="nums mt-2 flex justify-between text-sm">
                  <span>
                    @{odd(b.odd)} · {money(b.stake, profile)}
                  </span>
                  <span className={`font-semibold ${toneOf(b.profit)}`}>{b.status === 'pending' ? '—' : signed(b.profit, profile)}</span>
                </div>
              </button>
            ))}
          </div>

          {rows.length > limit && (
            <button className="btn-ghost w-full" onClick={() => setLimit((l) => l + 50)}>
              Mostrar mais ({rows.length - limit})
            </button>
          )}
        </>
      )}

      <div className="grid gap-5 pt-2 xl:grid-cols-2">
        <Rankings bets={rows} />
        <Calendar bets={scoped.bets} />
      </div>

      {panel && <FilterPanel value={filters} onApply={setFilters} onClose={() => setPanel(false)} />}
      {editing && <BetForm bet={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} />}
      {manage && <BankrollManager onClose={() => setManage(false)} />}
    </div>
  );
}

/** PRE a azul, LIVE a amarelo: a mesma cor do risco da linha. */
function MomentTag({ m }: { m: Moment }) {
  return (
    <span title={m === 'pre' ? 'Pré-jogo' : 'Ao vivo'} className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-bold tracking-wide ${MOMENT_STYLE[m].tag}`}>
      {MOMENT_LABEL[m]}
    </span>
  );
}

function MarketCell({ b }: { b: Bet }) {
  return (
    <span className="flex min-w-0 items-center gap-2">
      <MomentTag m={b.moment} />
      <span className="truncate">{b.market || '—'}</span>
    </span>
  );
}
