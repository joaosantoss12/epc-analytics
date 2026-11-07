import { useState, type FormEvent } from 'react';
import { useAuth } from '../context/AuthContext';
import { supabase } from '../lib/supabase';
import { Modal } from './Modal';

/** Depois do link "repor palavra-passe": escolher a nova. */
export function NewPassword() {
  const { endRecovery } = useAuth();
  const [pw, setPw] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    const { error } = await supabase.auth.updateUser({ password: pw });
    setBusy(false);
    if (error) return setErr(error.message);
    endRecovery();
  }

  return (
    <Modal title="Nova palavra-passe" onClose={endRecovery}>
      <form onSubmit={save} className="space-y-3">
        <label className="block text-sm">
          <span className="mb-1.5 block text-sub">Escolhe a nova palavra-passe (6 caracteres ou mais).</span>
          <input
            className="input"
            type="password"
            required
            minLength={6}
            autoComplete="new-password"
            value={pw}
            onChange={(e) => setPw(e.target.value)}
            autoFocus
          />
        </label>
        {err && (
          <p role="alert" className="text-sm text-loss">
            {err}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-ghost" onClick={endRecovery} disabled={busy}>
            Agora não
          </button>
          <button className="btn-primary" disabled={busy}>
            {busy ? 'A guardar…' : 'Guardar'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
