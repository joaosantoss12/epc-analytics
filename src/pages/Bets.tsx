import { TutorialButton } from '../components/PageTutorial';
import { useCallback, useMemo, useState } from 'react';
import { ClearFilters } from '../components/ui';
import { useFilter } from '../lib/persist';
import { Link } from 'react-router-dom';
import { BankrollManager, MovementForm } from '../components/BankrollManager';
import { BankrollSelect } from '../components/BankrollSelect';
import { BetForm } from '../components/BetForm';
import { BetMenu, useLongPress, type BetMenuState } from '../components/BetMenu';
import { FilterPanel } from '../components/FilterPanel';
import { Icon } from '../components/Icon';
import { ThemeMenu } from '../components/ThemeMenu';
import { Stat } from '../components/Stat';
import { useData, useScoped } from '../context/DataContext';
import { exportCsv, printReport } from '../lib/export';
import { EMPTY_FILTERS, applyFilters, countActive, type BetFilters } from '../lib/filters';
import { fmtDate, money, odd, pct, plainPct, signed, toneOf } from '../lib/format';
import { summarize } from '../lib/stats';
import { PERIODS, periodStart } from '../lib/periods';
import { BetMatch, LegsList } from '../components/BetMatch';
import { BET_TYPE_LABEL, MOMENT_LABEL, MOMENT_STYLE, STATUS_LABEL, STATUS_STYLE, type Bet, type BetInput, type BetStatus, type Moment, type Movement } from '../lib/types';

const QUICK: { key: string; label: string; statuses: BetStatus[] }[] = [
  { key: 'all', label: 'Todas', statuses: [] },
  { key: 'won', label: 'Ganhas', statuses: ['green', 'half_green'] },
  { key: 'lost', label: 'Perdidas', statuses: ['red', 'half_red'] },
  { key: 'pending', label: 'Pendentes', statuses: ['pending'] },
];

/** Banca: resumo (estatísticas) e o histórico de apostas, com os mesmos filtros. Meta, evolução, rankings e calendário estão em Evolução Banca. */
export default function Bets() {
  const { profile, loading, deleteBets, setBetStatus } = useData();
  const scoped = useScoped();
  const [filters, setFilters] = useFilter<BetFilters>('bets:filters', EMPTY_FILTERS, { fix: (v) => ({ ...EMPTY_FILTERS, ...v }) });
  const [panel, setPanel] = useState(false);
  const [editing, setEditing] = useState<Bet | 'new' | null>(null);
  const [copy, setCopy] = useState<Bet | null>(null);
  const [menu, setMenu] = useState<BetMenuState | null>(null);
  const closeMenu = useCallback(() => setMenu(null), []);
  const [manage, setManage] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [limit, setLimit] = useState(50);
  const [moving, setMoving] = useState(false);

  const rows = useMemo(() => applyFilters(scoped.bets, filters), [scoped.bets, filters]);
  const s = summarize(rows, [], []);
  // Saldo ignora os filtros: é sempre o valor real da banca.
  const balance = summarize(scoped.bets, scoped.bankrolls, scoped.movements);
  const active = countActive(filters);
  const quick = QUICK.find((q) => q.statuses.join() === filters.statuses.join())?.key;
  const period = filters.to ? undefined : PERIODS.find((p) => periodStart(p.key) === filters.from)?.key;
  const openMenu = (bet: Bet, x: number, y: number) => setMenu({ bet, x, y });
  // Depósitos e levantamentos entram no histórico entre as apostas (só sem filtros além das datas).
  const onlyDates = Object.entries(filters).every(([k, v]) => k === 'from' || k === 'to' || (Array.isArray(v) ? !v.length : v === ''));
  const feed = useMemo(() => {
    const shown = rows.slice(0, limit);
    const moves = onlyDates
      ? scoped.movements
          .filter((m) => (!filters.from || m.happened_on >= filters.from) && (!filters.to || m.happened_on <= filters.to))
          .sort((a, b) => b.happened_on.localeCompare(a.happened_on))
      : [];
    const out: ({ bet: Bet; mov?: never } | { mov: Movement; bet?: never })[] = [];
    let i = 0;
    for (const b of shown) {
      while (i < moves.length && moves[i].happened_on > b.event_date) out.push({ mov: moves[i++] });
      out.push({ bet: b });
    }
    if (rows.length <= limit) while (i < moves.length) out.push({ mov: moves[i++] });
    return out;
  }, [rows, limit, onlyDates, scoped.movements, filters.from, filters.to]);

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
          <h1 className="flex items-center gap-2 text-2xl font-extrabold">
            Gestão de Banca
            <TutorialButton />
          </h1>
          <p className="text-sm text-sub">
            {profile?.nickname ? `${profile.nickname} · ` : ''}
            {scoped.bets.length} apostas registadas
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <BankrollSelect />
          <ClearFilters page="bets" />
          <Link to="/evolucao" className="btn-ghost">
            <Icon name="trendUp" className="h-4 w-4" /> Evolução
          </Link>
          <button className="btn-ghost" onClick={() => setManage(true)}>
            Gerir banca
          </button>
          <button className="btn-ghost" onClick={() => setMoving(true)}>
            <Icon name="wallet" className="h-4 w-4" /> Levantar / Depositar
          </button>
          <button className="btn-primary" onClick={() => setEditing('new')}>
            + Nova aposta
          </button>
          <ThemeMenu className="hidden lg:block" />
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

      <div className="flex items-end justify-between gap-3 pt-2">
        <h2 className="text-lg font-extrabold">Apostas</h2>
        <p className="flex items-center gap-3 text-xs text-sub" aria-label="Legenda das cores">
          <span className="flex items-center gap-1.5">
            <span className="h-3 w-1 rounded-full bg-pre" aria-hidden /> Pré-jogo
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-3 w-1 rounded-full bg-amber" aria-hidden /> Ao vivo
          </span>
          <span className="hidden lg:inline">· Botão direito numa aposta para ações rápidas</span>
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
                  <th className="w-10 px-1 py-3">
                    <span className="sr-only">Ações</span>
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
                {feed.map(({ bet: b, mov }) =>
                  mov ? (
                    <tr key={`m-${mov.id}`} className="border-b border-line/60 bg-white/[0.015]">
                      <td className="p-3" />
                      <td className="px-1 py-3" />
                      <td className="whitespace-nowrap p-3 text-sub">{fmtDate(mov.happened_on)}</td>
                      <td colSpan={6} className="p-3">
                        <span className={`mr-2 rounded-md px-2 py-0.5 text-xs font-semibold ${mov.kind === 'withdraw' ? 'bg-loss-soft text-loss' : 'bg-win-soft text-win'}`}>
                          {mov.kind === 'withdraw' ? 'Levantamento' : 'Depósito'}
                        </span>
                        <span className="text-xs text-dim">{mov.note || 'Mexe no saldo da banca, não no lucro'}</span>
                      </td>
                      <td className={`nums p-3 text-right font-semibold ${mov.kind === 'withdraw' ? 'text-loss' : 'text-win'}`}>
                        {mov.kind === 'withdraw' ? '−' : '+'}
                        {money(mov.amount, profile)}
                      </td>
                    </tr>
                  ) : (
                  <tr
                    key={b.id}
                    onClick={() => setEditing(b)}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      openMenu(b, e.clientX, e.clientY);
                    }}
                    className={`cursor-pointer border-b border-line/60 transition-colors ${MOMENT_STYLE[b.moment].row}`}>
                    <td className={`p-3 ${MOMENT_STYLE[b.moment].stripe}`} onClick={(e) => e.stopPropagation()}>
                      <input type="checkbox" className="accent-amber" checked={selected.has(b.id)} onChange={() => toggle(b.id)} />
                    </td>
                    <td className="px-1 py-1.5">
                      <button
                        type="button"
                        aria-label="Opções da aposta"
                        title="Opções (resultado, cashout, editar, partilhar…)"
                        className="grid h-9 w-9 place-items-center rounded-lg border border-amber/40 bg-amber/10 text-amber shadow-sm shadow-amber/10 transition-colors hover:border-amber/60 hover:bg-amber/20 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber"
                        onClick={(e) => {
                          e.stopPropagation();
                          const r = e.currentTarget.getBoundingClientRect();
                          openMenu(b, r.left, r.bottom + 4);
                        }}
                      >
                        <Icon name="menu" className="h-4 w-4" />
                      </button>
                    </td>
                    <td className="whitespace-nowrap p-3 text-sub">{fmtDate(b.event_date)}</td>
                    <td className="max-w-[260px] p-3">
                      <BetMatch b={b} className="font-medium" />
                      {b.legs?.length ? (
                        <LegsList legs={b.legs} max={3} />
                      ) : (
                        <p className="truncate text-xs text-dim">
                          {[b.competition, b.bet_type !== 'single' && BET_TYPE_LABEL[b.bet_type]].filter(Boolean).join(' · ')}
                        </p>
                      )}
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
                  ),
                )}
              </tbody>
            </table>
          </div>

          {/* Cartões (mobile) */}
          <div className="space-y-2 md:hidden">
            {feed.map(({ bet: b, mov }) =>
              mov ? (
                <div key={`m-${mov.id}`} className="flex items-center gap-3 rounded-xl border border-line bg-white/[0.02] px-4 py-3 text-sm">
                  <Icon name="wallet" className={`h-4 w-4 shrink-0 ${mov.kind === 'withdraw' ? 'text-loss' : 'text-win'}`} />
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold">{mov.kind === 'withdraw' ? 'Levantamento' : 'Depósito'}</p>
                    <p className="truncate text-xs text-dim">
                      {fmtDate(mov.happened_on)}
                      {mov.note ? ` · ${mov.note}` : ''}
                    </p>
                  </div>
                  <span className={`nums font-semibold ${mov.kind === 'withdraw' ? 'text-loss' : 'text-win'}`}>
                    {mov.kind === 'withdraw' ? '−' : '+'}
                    {money(mov.amount, profile)}
                  </span>
                </div>
              ) : (
                <BetCard key={b.id} b={b} onOpen={() => setEditing(b)} onMenu={(x, y) => openMenu(b, x, y)} />
              ),
            )}
          </div>

          {rows.length > limit && (
            <button className="btn-ghost w-full" onClick={() => setLimit((l) => l + 50)}>
              Mostrar mais ({rows.length - limit})
            </button>
          )}
        </>
      )}

      {panel && <FilterPanel value={filters} onApply={setFilters} onClose={() => setPanel(false)} />}
      {editing && <BetForm bet={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} />}
      {copy && <BetForm initial={dupe(copy)} onClose={() => setCopy(null)} />}
      {menu && (
        <BetMenu
          state={menu}
          onClose={closeMenu}
          onEdit={(b, patch) => setEditing(patch ? { ...b, ...patch } : b)}
          onDuplicate={setCopy}
          onSelect={(b) => toggle(b.id)}
        />
      )}
      {manage && <BankrollManager onClose={() => setManage(false)} />}
      {moving && <MovementForm onClose={() => setMoving(false)} />}
    </div>
  );
}

/** Cópia de uma aposta para registar de novo (pendente, sem id nem lucro). */
function dupe(b: Bet): Partial<BetInput> {
  const { id: _id, profit: _p, created_at: _c, ...rest } = b;
  void _id;
  void _p;
  void _c;
  return { ...rest, status: 'pending', cashout_amount: null };
}

/** Cartão de aposta (telemóvel): toque abre a edição; toque longo ou o botão de menu abre as ações rápidas. */
function BetCard({ b, onOpen, onMenu }: { b: Bet; onOpen: () => void; onMenu: (x: number, y: number) => void }) {
  const { profile } = useData();
  const press = useLongPress(onMenu);
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => !press.fired.current && onOpen()}
      onKeyDown={(e) => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        e.preventDefault();
        onOpen();
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        onMenu(e.clientX, e.clientY);
      }}
      {...press.handlers}
      className={`card w-full cursor-pointer select-none p-4 text-left [-webkit-touch-callout:none] ${MOMENT_STYLE[b.moment].row} ${MOMENT_STYLE[b.moment].stripe}`}
    >
      <div className="flex items-center gap-2">
        <button
          type="button"
          aria-label="Ações rápidas"
          className="-ml-1 grid h-9 w-9 shrink-0 place-items-center rounded-lg border border-amber/40 bg-amber/10 text-amber shadow-sm shadow-amber/10 transition-colors hover:border-amber/60 hover:bg-amber/20 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber"
          onClick={(e) => {
            e.stopPropagation();
            const r = e.currentTarget.getBoundingClientRect();
            onMenu(r.left, r.bottom + 4);
          }}
        >
          <Icon name="menu" className="h-4 w-4" />
        </button>
        <span className="min-w-0 flex-1">
          <BetMatch b={b} className="font-semibold" />
        </span>
        <span className="flex shrink-0 items-center gap-1">
          <span className={`rounded-md px-2 py-0.5 text-xs font-semibold ${STATUS_STYLE[b.status]}`}>{STATUS_LABEL[b.status]}</span>
        </span>
      </div>
      {!!b.legs?.length && <LegsList legs={b.legs} />}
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
