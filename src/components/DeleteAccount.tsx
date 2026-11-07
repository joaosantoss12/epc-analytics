import { useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { supabase } from '../lib/supabase';
import { Modal } from './Modal';

const WORD = 'APAGAR';

/** Apagar a conta e todos os dados (obrigatório na App Store; também no site). */
export function DeleteAccount() {
  const { signOut } = useAuth();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function remove() {
    setBusy(true);
    setErr(null);
    const { data, error } = await supabase.functions.invoke('account', { body: { action: 'delete' } });
    if (data?.ok) {
      await signOut().catch(() => {});
      return;
    }
    const ctx = (error as { context?: Response } | null)?.context;
    const body = ctx ? await ctx.json().catch(() => null) : null;
    setErr(data?.error ?? body?.error ?? 'Não foi possível apagar a conta. Tenta outra vez.');
    setBusy(false);
  }

  const close = () => {
    if (busy) return;
    setOpen(false);
    setTyped('');
    setErr(null);
  };

  return (
    <section className="card space-y-3 border-loss/25 p-5">
      <h2 className="font-bold">Apagar conta</h2>
      <p className="text-sm text-sub">Apaga a conta e todos os dados: apostas, listas, bots, quadros e progresso do jogo. Se tiveres PRO, a subscrição é cancelada.</p>
      <button className="btn-ghost text-loss" onClick={() => setOpen(true)}>
        Apagar a minha conta
      </button>

      {open && (
        <Modal title="Apagar conta" onClose={close}>
          <div className="space-y-4">
            <p className="text-sm text-sub">
              Isto não se pode desfazer. Para confirmar, escreve <b className="text-fg">{WORD}</b>.
            </p>
            <label className="block text-sm">
              <span className="sr-only">Confirmação</span>
              <input
                className="input"
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
                autoCapitalize="characters"
                autoComplete="off"
                placeholder={WORD}
                aria-describedby={err ? 'delete-err' : undefined}
              />
            </label>
            {err && (
              <p id="delete-err" role="alert" className="text-sm text-loss">
                {err}
              </p>
            )}
            <div className="flex flex-wrap justify-end gap-2">
              <button className="btn-ghost" onClick={close} disabled={busy}>
                Cancelar
              </button>
              <button className="btn-danger" onClick={remove} disabled={busy || typed.trim().toUpperCase() !== WORD}>
                {busy ? 'A apagar…' : 'Apagar definitivamente'}
              </button>
            </div>
          </div>
        </Modal>
      )}
    </section>
  );
}
