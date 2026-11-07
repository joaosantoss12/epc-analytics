import { useEffect, useState } from 'react';
import { Icon, type IconName } from '../components/Icon';
import { Modal } from '../components/Modal';
import { DAILY, DIVISIONS, divisionOf, initials, validClubName, type Crest } from './core';
import { call, GameError, type MatchFull } from './api';
import { ClubBadge, CrestEditor } from './Badge';
import { PackArt } from './Pack';
import { MatchList } from './Play';
import { savedRating, useTab, type Tab } from './nav';
import { useGame } from './store';
import { countdown, crestOf, fmt, msToLisbonMidnight } from './util';

// Início: o clube, o prémio diário, os packs por abrir e os resultados de quem te desafiou enquanto estavas fora.

export function HomeScreen() {
  const { profile, packs, inbox, cardById } = useGame();
  const [, go] = useTab();
  const [edit, setEdit] = useState(false);
  if (!profile) return null;
  const di = divisionOf(profile.elo);
  const ovr = savedRating(profile.squad, cardById).rating.ovr;

  const stats: [string, string, string?][] = [
    ['Divisão', DIVISIONS[di].name, `${fmt(profile.elo)} Elo`],
    ['V-E-D', `${profile.w}-${profile.d}-${profile.l}`, `${fmt(profile.gf)} golos marcados`],
    ['Fichas', fmt(profile.coins)],
    ['Força do onze', profile.squad_ovr > 0 ? String(Math.round(ovr)) : '—', profile.squad_ovr > 0 ? profile.squad?.formation : 'Onze incompleto'],
  ];

  return (
    <div className="space-y-4">
      <section className="card relative overflow-hidden p-5">
        <div className="pointer-events-none absolute -right-16 -top-16 h-56 w-56 rounded-full bg-amber/10 blur-3xl" aria-hidden />
        <div className="relative flex flex-wrap items-center gap-4">
          <ClubBadge crest={profile.crest} club={profile.club} size="xl" />
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold uppercase tracking-wider text-sub">O teu clube</p>
            <h2 className="truncate text-2xl font-extrabold">{profile.club}</h2>
            <p className="nums text-sm text-sub">
              Fundado a {new Date(profile.created_at).toLocaleDateString('pt-PT', { day: 'numeric', month: 'long', year: 'numeric' })}
            </p>
          </div>
          <button className="btn-ghost btn-sm" onClick={() => setEdit(true)}>
            <Icon name="edit" className="h-3.5 w-3.5" />
            Editar clube
          </button>
        </div>
        <dl className="relative mt-5 grid grid-cols-2 gap-2 sm:grid-cols-4">
          {stats.map(([k, v, sub]) => (
            <div key={k} className="rounded-xl bg-white/[0.03] p-3 ring-1 ring-inset ring-line">
              <dt className="text-[11px] font-semibold uppercase tracking-wider text-sub">{k}</dt>
              <dd className="nums mt-0.5 text-xl font-black">{v}</dd>
              {sub && <dd className="nums truncate text-xs text-dim">{sub}</dd>}
            </div>
          ))}
        </dl>
      </section>

      <DailyCard />

      {inbox.length > 0 && <Inbox />}

      {packs.length > 0 && (
        <section className="card flex flex-wrap items-center gap-4 p-4">
          <div className="flex -space-x-6">
            {packs.slice(0, 3).map((p) => (
              <PackArt key={p.id} kind={p.kind} className="w-16 drop-shadow-xl" />
            ))}
          </div>
          <div className="min-w-0 flex-1">
            <p className="font-bold">
              {packs.length} {packs.length === 1 ? 'pack por abrir' : 'packs por abrir'}
            </p>
            <p className="text-sm text-sub">Estão à tua espera na Loja.</p>
          </div>
          <button className="btn-primary btn-sm" onClick={() => go('loja')}>
            <Icon name="gift" className="h-3.5 w-3.5" />
            Abrir
          </button>
        </section>
      )}

      <section className="grid gap-2 sm:grid-cols-3">
        {(
          [
            ['jogar', 'swords', 'Jogar', 'Contra clubes reais ou outros jogadores'],
            ['plantel', 'shirt', 'Plantel', 'Formação, onze e estilo de jogo'],
            ['loja', 'tag', 'Loja', 'Packs com fichas ganhas a jogar'],
          ] as [Tab, IconName, string, string][]
        ).map(([t, icon, label, hint]) => (
          <button key={t} className="card card-hover flex items-center gap-3 p-4 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber" onClick={() => go(t)}>
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-amber-soft text-amber">
              <Icon name={icon} className="h-5 w-5" />
            </span>
            <span className="min-w-0">
              <span className="block font-bold">{label}</span>
              <span className="block text-xs text-sub">{hint}</span>
            </span>
            <Icon name="chevronRight" className="ml-auto h-4 w-4 text-dim" />
          </button>
        ))}
      </section>

      <HowTo />

      {edit && <EditClub onClose={() => setEdit(false)} />}
    </div>
  );
}

function DailyCard() {
  const { daily, act, busy } = useGame();
  const [left, setLeft] = useState(() => msToLisbonMidnight());
  useEffect(() => {
    const t = setInterval(() => setLeft(msToLisbonMidnight()), 30_000);
    return () => clearInterval(t);
  }, []);
  if (!daily) return null;
  // Dias já recebidos nesta série de 7 (o 7.º traz também um pack Estádio).
  const done = daily.claimed ? ((daily.streak - 1) % 7) + 1 : daily.next - 1;

  return (
    <section className="card p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-base font-bold">
          <Icon name="calendar" className="h-4 w-4 text-amber" />
          Prémio diário
        </h2>
        {daily.claimed ? (
          <span className="nums flex items-center gap-1.5 text-xs text-sub">
            <Icon name="clock" className="h-3.5 w-3.5" />
            Próximo daqui a {countdown(left)}
          </span>
        ) : (
          <button className="btn-primary btn-sm" disabled={!!busy} onClick={() => act('daily', 'daily')}>
            <Icon name="gift" className="h-3.5 w-3.5" />
            {busy === 'daily' ? 'A receber…' : `Receber dia ${daily.next}`}
          </button>
        )}
      </div>
      <ol className="grid grid-cols-7 gap-1.5">
        {DAILY.map((v, i) => {
          const day = i + 1;
          const got = day <= done;
          const now = !daily.claimed && day === daily.next;
          return (
            <li
              key={day}
              className={`flex flex-col items-center gap-0.5 rounded-xl px-1 py-2 text-center ring-1 ring-inset ${
                now ? 'bg-amber-soft ring-amber/50' : got ? 'bg-win-soft ring-win/25' : 'bg-white/[0.02] ring-line'
              }`}
              aria-current={now ? 'step' : undefined}
            >
              <span className={`text-[10px] font-semibold uppercase ${now ? 'text-amber' : 'text-sub'}`}>Dia {day}</span>
              {got ? <Icon name="check" className="h-4 w-4 text-win" /> : <Icon name={day === 7 ? 'gift' : 'coins'} className={`h-4 w-4 ${now ? 'text-amber' : 'text-dim'}`} />}
              <span className="nums text-[11px] font-bold sm:text-xs">{fmt(v)}</span>
              {day === 7 && <span className="hidden text-[9px] text-sub sm:block">+ pack</span>}
            </li>
          );
        })}
      </ol>
      <p className="mt-2 text-xs text-dim">Falhar um dia recomeça a série no dia 1. O dia muda à meia-noite de Lisboa.</p>
    </section>
  );
}

function Inbox() {
  const { inbox, watch, toast, refresh } = useGame();
  const [loading, setLoading] = useState<number | null>(null);
  const [clearing, setClearing] = useState(false);
  const w = inbox.filter((m) => m.ag > m.hg).length;
  const coins = inbox.reduce((s, m) => s + m.away_reward, 0);
  const elo = inbox.reduce((s, m) => s + m.away_elo, 0);

  const open = async (id: number) => {
    if (loading) return;
    setLoading(id);
    try {
      const d = await call<{ match: MatchFull }>('match', { id });
      watch(d.match, true);
    } catch (e) {
      toast(e instanceof GameError ? e.message : 'Algo correu mal. Tenta outra vez.', 'err');
    } finally {
      setLoading(null);
    }
  };
  const clear = async () => {
    setClearing(true);
    try {
      await call('seen');
      await refresh(true);
    } catch (e) {
      toast(e instanceof GameError ? e.message : 'Algo correu mal. Tenta outra vez.', 'err');
    } finally {
      setClearing(false);
    }
  };

  return (
    <section className="card p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="flex items-center gap-2 text-base font-bold">
            <Icon name="shield" className="h-4 w-4 text-wait" />
            Enquanto estiveste fora
          </h2>
          <p className="nums text-xs text-sub">
            Desafiaram-te {inbox.length} {inbox.length === 1 ? 'vez' : 'vezes'}: {w} {w === 1 ? 'vitória' : 'vitórias'} a defender
            {coins > 0 && `, +${fmt(coins)} fichas`}
            {elo !== 0 && `, ${elo > 0 ? '+' : ''}${elo} Elo`}.
          </p>
        </div>
        <button className="btn-ghost btn-sm" disabled={clearing} onClick={clear}>
          <Icon name="check" className="h-3.5 w-3.5" />
          {clearing ? 'A arrumar…' : 'Marcar como visto'}
        </button>
      </div>
      <MatchList list={inbox.slice(0, 5)} loading={loading} onOpen={open} />
    </section>
  );
}

function HowTo() {
  const steps: [IconName, string, string][] = [
    ['gift', 'Abre packs', 'Cartas de jogadores reais das maiores ligas, com OVR tirado da época verdadeira e refeito todas as semanas.'],
    ['shirt', 'Monta o onze', 'Escolhe a formação e o estilo. Jogadores da mesma liga, clube ou país dão entrosamento; fora da posição perdem OVR.'],
    ['swords', 'Joga', 'Contra os onzes reais dos clubes ou contra os clubes de outros jogadores. Os jogos são simulados no servidor.'],
    ['shield', 'Defende', 'O teu onze guardado defende sozinho quando alguém te desafia, e ganhas fichas se segurar o resultado.'],
  ];
  return (
    <details className="card group p-4">
      <summary className="flex cursor-pointer list-none items-center gap-2 text-base font-bold">
        <Icon name="book" className="h-4 w-4 text-sub" />
        Como funciona
        <Icon name="chevronDown" className="ml-auto h-4 w-4 text-sub transition-transform group-open:rotate-180" />
      </summary>
      <ol className="mt-4 grid gap-3 sm:grid-cols-2">
        {steps.map(([icon, t, d], i) => (
          <li key={t} className="flex gap-3">
            <span className="nums grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-white/[0.04] text-sm font-black text-amber ring-1 ring-inset ring-line">{i + 1}</span>
            <span>
              <span className="flex items-center gap-1.5 font-semibold">
                <Icon name={icon} className="h-4 w-4 text-sub" />
                {t}
              </span>
              <span className="text-sm text-sub">{d}</span>
            </span>
          </li>
        ))}
      </ol>
      <p className="mt-4 text-xs text-dim">As fichas não se compram nem valem dinheiro: ganham-se a jogar, no prémio diário e a vender repetidas.</p>
    </details>
  );
}

function EditClub({ onClose }: { onClose: () => void }) {
  const { profile, act, busy } = useGame();
  const [club, setClub] = useState(profile?.club ?? '');
  const [crest, setCrest] = useState<Crest>(() => crestOf(profile?.crest, profile?.club ?? ''));
  const valid = validClubName(club);

  const save = async () => {
    if (!valid) return;
    const d = await act('profile', 'profile', { club: valid, crest: { ...crest, ini: crest.ini || initials(valid) } });
    if (d) onClose();
  };

  return (
    <Modal title="Editar clube" onClose={onClose} wide>
      <form
        className="space-y-5"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <label className="block">
          <span className="label">Nome do clube</span>
          <input className="input" value={club} maxLength={24} onChange={(e) => setClub(e.target.value)} autoComplete="off" />
          <span className={`mt-1 block text-xs ${club && !valid ? 'text-loss' : 'text-dim'}`}>3 a 24 caracteres: letras, números, espaços, pontos, apóstrofos ou hífenes.</span>
        </label>
        <CrestEditor value={crest} club={club} onChange={setCrest} />
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-ghost" onClick={onClose}>
            Cancelar
          </button>
          <button type="submit" className="btn-primary" disabled={!valid || !!busy}>
            <Icon name="save" className="h-4 w-4" />
            {busy === 'profile' ? 'A guardar…' : 'Guardar'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
