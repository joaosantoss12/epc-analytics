import { createPortal } from 'react-dom';
import { useState, type FormEvent } from 'react';
import { useData } from '../context/DataContext';
import { LeagueTeamSelect } from './LeagueTeamSelect';
import { Logo } from './Logo';

export function Onboarding() {
  const { profile, bankrolls, saveProfile, saveBankroll } = useData();
  const [f, setF] = useState({ nickname: '', team: '', league: '', bankroll: '' });
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (!profile || profile.onboarded) return null;

  async function finish(e?: FormEvent, skip = false) {
    e?.preventDefault();
    setBusy(true);
    const error = await saveProfile(
      skip
        ? { onboarded: true }
        : {
            nickname: f.nickname.trim() || null,
            favorite_team: f.team || null,
            favorite_league: f.league || null,
            onboarded: true,
          },
    );
    if (!error && !skip && f.bankroll && bankrolls[0]) {
      await saveBankroll({ id: bankrolls[0].id, name: bankrolls[0].name, initial_amount: Number(f.bankroll.replace(',', '.')) || 0, goal: null });
    }
    setBusy(false);
    setErr(error);
  }

  return createPortal(
    <div className="fixed inset-0 z-50 grid place-items-center overflow-y-auto overscroll-contain bg-ink/35 p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-[calc(1rem+env(safe-area-inset-top))] backdrop-blur-md">
      <form
        onSubmit={finish}
        aria-labelledby="onb-title"
        className="w-full max-w-md rounded-2xl border border-line bg-panel shadow-[0_24px_64px_rgba(0,0,0,0.5)]"
      >
        <div className="rounded-t-2xl border-b border-line bg-[radial-gradient(400px_160px_at_0%_0%,rgba(245,179,0,0.14),transparent)] px-6 pb-5 pt-6">
          <Logo />
          <h2 id="onb-title" className="mt-5 text-xl font-extrabold tracking-tight">
            Bem-vindo à EPC Analytics
          </h2>
          <p className="mt-1 text-sm text-sub">Configura o teu perfil em 10 segundos. Podes mudar tudo depois nas Definições.</p>
        </div>

        <div className="space-y-4 px-6 py-5">
          <label className="block">
            <span className="label">Nickname</span>
            <input
              className="input"
              autoFocus
              autoComplete="nickname"
              maxLength={24}
              placeholder="Como apareces na Comunidade"
              value={f.nickname}
              onChange={(e) => setF({ ...f, nickname: e.target.value })}
            />
          </label>

          <LeagueTeamSelect league={f.league} team={f.team} onChange={(league, team) => setF({ ...f, league, team })} optional stacked />

          <label className="block">
            <span className="label">
              Banca inicial
              <span className="ml-1 font-medium normal-case tracking-normal text-dim">(opcional)</span>
            </span>
            <div className="relative">
              <input
                className="input nums pr-10"
                inputMode="decimal"
                placeholder="500"
                value={f.bankroll}
                onChange={(e) => setF({ ...f, bankroll: e.target.value.replace(/[^\d.,]/g, '') })}
              />
              <span className="pointer-events-none absolute inset-y-0 right-3.5 grid place-items-center text-sm text-dim">€</span>
            </div>
            <span className="mt-1.5 block text-xs text-dim">Com quanto começas. Serve de base para o lucro e o ROI.</span>
          </label>

          {err && (
            <p role="alert" className="rounded-xl bg-loss-soft px-3 py-2 text-sm text-loss">
              {err}
            </p>
          )}
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-line px-6 py-4">
          <button type="button" onClick={() => finish(undefined, true)} disabled={busy} className="rounded-lg px-2 py-2 text-sm font-medium text-sub hover:text-fg">
            Saltar
          </button>
          <button className="btn-primary min-w-[140px]" disabled={busy}>
            {busy ? 'A guardar…' : 'Começar'}
          </button>
        </div>
      </form>
    </div>,
    document.body,
  );
}
