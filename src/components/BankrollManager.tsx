import { useState } from 'react';
import { useData } from '../context/DataContext';
import { fmtDate, money, todayIso } from '../lib/format';
import { Modal } from './Modal';

export function BankrollManager({ onClose }: { onClose: () => void }) {
  const { bankrolls, movements, activeBankroll, saveBankroll, deleteBankroll, addMovement, deleteMovement, profile } = useData();
  const [selected, setSelected] = useState(activeBankroll ?? bankrolls[0]?.id ?? '');
  const current = bankrolls.find((b) => b.id === selected);
  const [form, setForm] = useState({ name: current?.name ?? '', initial: String(current?.initial_amount ?? ''), goal: String(current?.goal ?? '') });
  const [mov, setMov] = useState({ kind: 'deposit' as 'deposit' | 'withdraw', amount: '', date: todayIso() });
  const [creating, setCreating] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const pick = (id: string) => {
    const b = bankrolls.find((x) => x.id === id);
    setSelected(id);
    setCreating(false);
    setForm({ name: b?.name ?? '', initial: String(b?.initial_amount ?? ''), goal: String(b?.goal ?? '') });
  };

  async function save() {
    const name = form.name.trim();
    if (!name) return setMsg('Dá um nome à banca.');
    const err = await saveBankroll({
      id: creating ? undefined : selected,
      name,
      initial_amount: Number(form.initial.replace(',', '.')) || 0,
      goal: form.goal ? Number(form.goal.replace(',', '.')) : null,
    });
    setMsg(err ?? 'Guardado ✓');
    if (!err && creating) setCreating(false);
  }

  async function remove() {
    if (!current || !confirm(`Apagar a banca "${current.name}" e TODAS as apostas dela?`)) return;
    await deleteBankroll(current.id);
    pick(bankrolls.find((b) => b.id !== current.id)?.id ?? '');
  }

  const list = movements.filter((m) => m.bankroll_id === selected).slice().reverse();

  return (
    <Modal title="Gerir banca" onClose={onClose}>
      <div className="flex flex-wrap gap-1.5">
        {bankrolls.map((b) => (
          <button key={b.id} onClick={() => pick(b.id)} className={`chip ${!creating && b.id === selected ? 'chip-on' : ''}`}>
            {b.name}
          </button>
        ))}
        <button onClick={() => (setCreating(true), setForm({ name: '', initial: '', goal: '' }))} className={`chip ${creating ? 'chip-on' : ''}`}>
          + Nova
        </button>
      </div>

      <div className="mt-5 grid gap-3 sm:grid-cols-3">
        <label className="sm:col-span-3">
          <span className="label">Nome</span>
          <input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        </label>
        <label>
          <span className="label">Banca inicial (€)</span>
          <input className="input nums" inputMode="decimal" value={form.initial} onChange={(e) => setForm({ ...form, initial: e.target.value })} />
        </label>
        <label>
          <span className="label">Meta (€)</span>
          <input className="input nums" inputMode="decimal" value={form.goal} onChange={(e) => setForm({ ...form, goal: e.target.value })} placeholder="Opcional" />
        </label>
        <div className="flex items-end gap-2">
          <button className="btn-primary flex-1" onClick={save}>
            {creating ? 'Criar' : 'Guardar'}
          </button>
          {!creating && bankrolls.length > 1 && (
            <button className="btn-ghost text-loss" onClick={remove} title="Apagar banca">
              🗑
            </button>
          )}
        </div>
      </div>
      {msg && <p className="mt-2 text-sm text-sub">{msg}</p>}

      {!creating && current && (
        <div className="mt-6 border-t border-line pt-5">
          <h3 className="font-semibold">Depósitos e levantamentos</h3>
          <p className="text-xs text-dim">Mexem no valor da banca mas não contam como lucro.</p>
          <form
            className="mt-3 grid grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,1.2fr)_auto] gap-2"
            onSubmit={async (e) => {
              e.preventDefault();
              const amount = Number(mov.amount.replace(',', '.'));
              if (!(amount > 0)) return;
              await addMovement({ bankroll_id: selected, kind: mov.kind, amount, happened_on: mov.date, note: null });
              setMov({ ...mov, amount: '' });
            }}
          >
            <select
              className="input"
              aria-label="Tipo de movimento"
              value={mov.kind}
              onChange={(e) => setMov({ ...mov, kind: e.target.value as 'deposit' | 'withdraw' })}
            >
              <option value="deposit">Depósito</option>
              <option value="withdraw">Levantamento</option>
            </select>
            <input
              className="input nums"
              aria-label="Valor (€)"
              placeholder="€"
              inputMode="decimal"
              value={mov.amount}
              onChange={(e) => setMov({ ...mov, amount: e.target.value })}
            />
            <input type="date" className="input" aria-label="Data" value={mov.date} onChange={(e) => setMov({ ...mov, date: e.target.value })} />
            <button
              type="submit"
              aria-label="Adicionar movimento"
              title="Adicionar"
              disabled={!(Number(mov.amount.replace(',', '.')) > 0)}
              className="grid h-full min-h-[42px] w-11 place-items-center rounded-xl bg-win text-ink transition-colors hover:bg-win/85 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-win/60 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <svg viewBox="0 0 20 20" aria-hidden className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round">
                <path d="M5 10.5l3.2 3L15 7" />
              </svg>
            </button>
          </form>
          <ul className="mt-3 divide-y divide-line text-sm">
            {list.map((m) => (
              <li key={m.id} className="flex items-center gap-3 py-2">
                <span className="text-dim">{fmtDate(m.happened_on)}</span>
                <span className="flex-1">{m.kind === 'deposit' ? 'Depósito' : 'Levantamento'}</span>
                <span className={`nums font-semibold ${m.kind === 'deposit' ? 'text-win' : 'text-loss'}`}>
                  {m.kind === 'deposit' ? '+' : '−'}
                  {money(m.amount, profile)}
                </span>
                <button onClick={() => deleteMovement(m.id)} className="text-dim hover:text-loss" aria-label="Apagar">
                  ✕
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Modal>
  );
}

/** Depósito ou levantamento rápido (a partir da Banca). Muda o saldo, não o lucro, e fica no histórico. */
export function MovementForm({ onClose, kind: start = 'withdraw' }: { onClose: () => void; kind?: 'deposit' | 'withdraw' }) {
  const { bankrolls, activeBankroll, addMovement, profile } = useData();
  const [bankroll, setBankroll] = useState(activeBankroll ?? bankrolls[0]?.id ?? '');
  const [kind, setKind] = useState(start);
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(todayIso());
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const value = Number(amount.replace(',', '.'));
  return (
    <Modal title="Depósito ou levantamento" onClose={onClose}>
      <form
        className="space-y-4"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!(value > 0) || !bankroll) return;
          setBusy(true);
          await addMovement({ bankroll_id: bankroll, kind, amount: value, happened_on: date, note: note.trim() || null });
          setBusy(false);
          onClose();
        }}
      >
        <div className="grid grid-cols-2 gap-1 rounded-xl bg-ink p-1 text-sm font-bold" role="radiogroup" aria-label="Tipo de movimento">
          {(['withdraw', 'deposit'] as const).map((k) => (
            <button
              key={k}
              type="button"
              role="radio"
              aria-checked={kind === k}
              onClick={() => setKind(k)}
              className={`min-h-[40px] rounded-lg transition-colors ${kind === k ? (k === 'deposit' ? 'bg-win-soft text-win' : 'bg-loss-soft text-loss') : 'text-dim hover:text-sub'}`}
            >
              {k === 'deposit' ? 'Depósito' : 'Levantamento'}
            </button>
          ))}
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="label">Valor (€)</span>
            <input className="input nums" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0,00" autoFocus required />
          </label>
          <label className="block">
            <span className="label">Data</span>
            <input type="date" className="input" value={date} onChange={(e) => setDate(e.target.value)} required />
          </label>
        </div>
        {bankrolls.length > 1 && (
          <label className="block">
            <span className="label">Banca</span>
            <select className="input" value={bankroll} onChange={(e) => setBankroll(e.target.value)}>
              {bankrolls.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="block">
          <span className="label">Nota (opcional)</span>
          <input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Ex.: levantamento para a conta" />
        </label>
        <p className="text-xs text-dim">
          {kind === 'withdraw' ? 'O levantamento baixa o saldo da banca' : 'O depósito sobe o saldo da banca'} mas não mexe no lucro nem no ROI: o lucro é só o que ganhaste nas apostas. Fica no histórico da Banca.
          {value > 0 && <b className="nums ml-1 text-sub">{kind === 'withdraw' ? '−' : '+'}{money(value, profile)}</b>}
        </p>
        <div className="flex justify-end gap-2 border-t border-line pt-4">
          <button type="button" onClick={onClose} className="btn-ghost">
            Cancelar
          </button>
          <button className="btn-primary" disabled={busy || !(value > 0) || !bankroll}>
            {busy ? 'A guardar…' : 'Guardar'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
