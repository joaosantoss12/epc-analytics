import { useState } from 'react';
import { Icon } from '../components/Icon';
import { Meter } from '../components/ui';
import { defaultCrest, initials, leagueName, START_COINS, validClubName, type Crest } from './core';
import { CrestEditor } from './Badge';
import { useGame } from './store';
import { fmt } from './util';

// Primeira visita: enquanto o mercado (o pool de jogadores) não abre, mostra o progresso; depois pede o nome e o
// emblema do clube. O pack de boas-vindas abre logo a seguir, pela própria resposta do `create`.

export function Onboard() {
  const { pool, act, busy } = useGame();
  const [club, setClub] = useState('');
  const [crest, setCrest] = useState<Crest>(() => defaultCrest(''));
  // As iniciais seguem o nome até a pessoa mexer nelas.
  const [ownIni, setOwnIni] = useState(false);
  const valid = validClubName(club);

  if (pool && !pool.ready) {
    const pct = pool.total ? (pool.done / pool.total) * 100 : 0;
    return (
      <section className="card mx-auto max-w-lg p-6 text-center">
        <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-amber-soft text-amber ring-1 ring-inset ring-amber/30">
          <Icon name="refresh" className="h-7 w-7 animate-spin [animation-duration:3s]" />
        </span>
        <h2 className="mt-4 text-xl font-extrabold">O mercado está a abrir</h2>
        <p className="mt-1 text-sm text-sub">Estamos a juntar os jogadores reais das ligas, com as fotos e a forma desta época. Só acontece uma vez.</p>
        <div className="mt-5 text-left">
          <p className="nums mb-1.5 flex justify-between text-xs text-sub">
            <span>{pool.building ? `${leagueName(pool.building.league)} · página ${pool.building.page} de ${pool.building.pages}` : 'A preparar'}</span>
            <span>
              {pool.done} de {pool.total}
            </span>
          </p>
          <Meter value={pct} />
          {pool.players > 0 && <p className="nums mt-2 text-xs text-dim">{fmt(pool.players)} jogadores prontos</p>}
        </div>
        <p className="mt-5 text-xs text-dim">Esta página atualiza sozinha.</p>
      </section>
    );
  }

  const setName = (v: string) => {
    setClub(v);
    if (!ownIni) setCrest((c) => ({ ...c, ini: initials(v || 'FC') }));
  };
  const submit = () => {
    if (!valid) return;
    void act('create', 'create', { club: valid, crest: { ...crest, ini: crest.ini || initials(valid) } });
  };

  return (
    <section className="card mx-auto max-w-2xl p-5 sm:p-6">
      <p className="text-xs font-bold uppercase tracking-wider text-amber">Bem-vindo ao Craques</p>
      <h2 className="mt-1 text-2xl font-extrabold">Funda o teu clube</h2>
      <p className="mt-1 text-sm text-sub">
        Recebes um plantel de 15 jogadores reais (dá para um 4-4-2 completo), um pack Treino e {fmt(START_COINS)} fichas para começar.
      </p>
      <form
        className="mt-6 space-y-6"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <label className="block">
          <span className="label">Nome do clube</span>
          <input className="input" value={club} maxLength={24} placeholder="Ex.: Atlético da Esquina" onChange={(e) => setName(e.target.value)} autoComplete="off" autoFocus />
          <span className={`mt-1 block text-xs ${club.trim().length >= 3 && !valid ? 'text-loss' : 'text-dim'}`}>
            3 a 24 caracteres: letras, números, espaços, pontos, apóstrofos ou hífenes. Os outros jogadores veem-no.
          </span>
        </label>
        <div>
          <p className="label">Emblema</p>
          <CrestEditor
            value={crest}
            club={club}
            onChange={(c) => {
              if (c.ini !== crest.ini) setOwnIni(true);
              setCrest(c);
            }}
          />
        </div>
        <button type="submit" className="btn-primary w-full sm:w-auto" disabled={!valid || !!busy}>
          <Icon name="flag" className="h-4 w-4" />
          {busy === 'create' ? 'A fundar…' : 'Fundar clube e abrir o plantel'}
        </button>
      </form>
    </section>
  );
}
