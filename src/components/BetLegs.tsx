import { useEffect, useMemo, useState } from 'react';
import { leagueMeta } from '../lib/competitions';
import { fixturesOn, kickoff, type Fixture } from '../lib/football';
import { ALL_TEAMS } from '../lib/leagues';
import { odd as fmtOdd } from '../lib/format';
import { legsOdd, MOMENT_LABEL, MOMENT_STYLE, teamMarkets, type BetLeg } from '../lib/types';
import { Icon } from './Icon';
import { Crest } from './LogoSelect';
import { Suggest, type SuggestOption } from './Suggest';

export const emptyLeg = (): BetLeg => ({ home: '', away: '', market: '', odd: 0, moment: 'pre' });

const TEAM_OPTIONS: SuggestOption[] = ALL_TEAMS.map((t) => ({ value: t.name, label: t.name, logo: `/logos/teams/${t.id}.png`, keywords: t.league }));
const norm = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();

/** Leg vinda de um jogo da lista do dia: competição, equipas e logos já preenchidos. */
const fromFixture = (f: Fixture): BetLeg => ({
  competition: leagueMeta(f.league).label,
  home: f.teams.home.name,
  away: f.teams.away.name,
  home_logo: f.teams.home.logo,
  away_logo: f.teams.away.logo,
  market: '',
  odd: 0,
  moment: 'pre',
  date: f.fixture.date.slice(0, 10),
});

/** Procura de um jogo pelo nome de uma equipa ou da liga, nos jogos do dia escolhido. */
export function GameSearch({ date, onPick, label = 'Procurar jogo' }: { date: string; onPick: (leg: BetLeg) => void; label?: string }) {
  const [day, setDay] = useState(date);
  const [q, setQ] = useState('');
  const [list, setList] = useState<{ day: string; games: Fixture[] } | null>(null);
  const [loading, setLoading] = useState(false);
  useEffect(() => setDay(date), [date]);

  // Só pede os jogos quando a pessoa começa a escrever (a lista do dia vem da cache partilhada).
  useEffect(() => {
    if (q.trim().length < 2 || list?.day === day || !day) return;
    let live = true;
    setLoading(true);
    fixturesOn(day)
      .then((r) => live && setList({ day, games: r.response ?? [] }))
      .catch(() => live && setList({ day, games: [] }))
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
  }, [q, day, list?.day]);

  const hits = useMemo(() => {
    const t = norm(q.trim());
    if (t.length < 2 || list?.day !== day) return [];
    return list.games.filter((f) => norm(`${f.teams.home.name} ${f.teams.away.name} ${f.league.name} ${f.league.country}`).includes(t)).slice(0, 12);
  }, [q, list, day]);

  return (
    <div className="rounded-xl border border-line bg-white/[0.02] p-2.5">
      <div className="flex flex-wrap gap-2">
        <label className="relative min-w-[180px] flex-1">
          <span className="sr-only">{label}</span>
          <Icon name="search" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-dim" />
          <input className="input pl-9" value={q} onChange={(e) => setQ(e.target.value)} placeholder={`${label}: equipa ou liga`} />
        </label>
        <input type="date" className="input w-auto" aria-label="Dia do jogo" value={day} onChange={(e) => e.target.value && setDay(e.target.value)} />
      </div>
      {q.trim().length >= 2 && (
        <ul className="mt-2 max-h-64 space-y-1 overflow-y-auto">
          {loading && <li className="px-2 py-1.5 text-sm text-dim">A procurar jogos…</li>}
          {!loading && !hits.length && <li className="px-2 py-1.5 text-sm text-dim">Nenhum jogo neste dia com “{q.trim()}”. Muda o dia ou escreve as equipas à mão.</li>}
          {hits.map((f) => (
            <li key={f.fixture.id}>
              <button
                type="button"
                onClick={() => {
                  onPick(fromFixture(f));
                  setQ('');
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-sm transition-colors hover:bg-white/[0.05] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber"
              >
                <span className="nums w-11 shrink-0 text-xs text-dim">{kickoff(f)}</span>
                <span className="min-w-0 flex-1">
                  <span className="flex min-w-0 items-center gap-1.5 font-semibold">
                    <Crest src={f.teams.home.logo} size="xs" />
                    <span className="truncate">{f.teams.home.name}</span>
                    <span className="shrink-0 text-xs font-normal text-dim">vs</span>
                    <Crest src={f.teams.away.logo} size="xs" />
                    <span className="truncate">{f.teams.away.name}</span>
                  </span>
                  <span className="flex min-w-0 items-center gap-1.5 text-xs text-dim">
                    <Crest src={f.league.logo} size="xs" />
                    <span className="truncate">{leagueMeta(f.league).label}</span>
                  </span>
                </span>
                <Icon name="plus" className="h-4 w-4 shrink-0 text-amber" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Jogos de uma múltipla: cada um com equipas, mercado (PRE/LIVE) e odd. A odd total é o produto das odds. */
export function BetLegs({ legs, onChange, date, markets }: { legs: BetLeg[]; onChange: (legs: BetLeg[]) => void; date: string; markets: SuggestOption[] }) {
  const put = (i: number, patch: Partial<BetLeg>) => onChange(legs.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  const add = (leg: BetLeg) => {
    // O jogo escolhido entra no primeiro jogo ainda vazio; senão, junta-se no fim.
    const empty = legs.findIndex((l) => !l.home && !l.away && !l.market && !l.odd);
    onChange(empty >= 0 ? legs.map((l, j) => (j === empty ? leg : l)) : [...legs, leg]);
  };
  const total = legsOdd(legs);

  return (
    <div className="space-y-3">
      <GameSearch date={date} onPick={add} label="Adicionar jogo" />
      <ol className="space-y-2">
        {legs.map((l, i) => (
          <LegRow key={i} n={i + 1} leg={l} markets={markets} onChange={(p) => put(i, p)} onRemove={legs.length > 1 ? () => onChange(legs.filter((_, j) => j !== i)) : undefined} />
        ))}
      </ol>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button type="button" className="btn-ghost btn-sm min-h-[40px]" onClick={() => onChange([...legs, emptyLeg()])}>
          <Icon name="plus" className="h-4 w-4" /> Jogo escrito à mão
        </button>
        <p className="text-sm text-sub" title="As odds de uma múltipla multiplicam-se: 1.28 × 1.36 = 1.74">
          {legs.length} {legs.length === 1 ? 'jogo' : 'jogos'} · odd total{' '}
          <b className="nums text-fg">{total ? fmtOdd(total) : '—'}</b>
          {total > 0 && legs.length > 1 && <span className="nums ml-1 text-xs text-dim">({legs.map((x) => fmtOdd(x.odd)).join(' × ')})</span>}
        </p>
      </div>
    </div>
  );
}

function LegRow({ n, leg, markets, onChange, onRemove }: { n: number; leg: BetLeg; markets: SuggestOption[]; onChange: (p: Partial<BetLeg>) => void; onRemove?: () => void }) {
  const moment = leg.moment ?? 'pre';
  const options = useMemo(() => {
    const extra = teamMarkets(leg.home, leg.away).map((m) => ({ value: m, label: m }));
    return [...markets, ...extra];
  }, [markets, leg.home, leg.away]);
  const team = (k: 'home' | 'away', v: string) => onChange({ [k]: v, [`${k}_logo`]: TEAM_OPTIONS.find((o) => o.value === v)?.logo ?? (v === leg[k] ? leg[`${k}_logo`] : null) });

  return (
    <li className="rounded-xl border border-line bg-white/[0.02] p-3">
      <div className="mb-2 flex items-center justify-between gap-2 text-xs">
        <span className="font-bold text-sub">
          Jogo {n}
          {leg.competition && <span className="font-normal text-dim"> · {leg.competition}</span>}
        </span>
        {onRemove && (
          <button type="button" onClick={onRemove} className="grid h-8 w-8 place-items-center rounded-lg text-dim hover:bg-white/[0.06] hover:text-loss" aria-label={`Remover jogo ${n}`}>
            <Icon name="trash" className="h-4 w-4" />
          </button>
        )}
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        <Suggest value={leg.home} onChange={(v) => team('home', v)} options={TEAM_OPTIONS} placeholder="Equipa da casa" />
        <Suggest value={leg.away} onChange={(v) => team('away', v)} options={TEAM_OPTIONS} placeholder="Equipa visitante" />
      </div>
      <div className="mt-2 flex gap-2">
        <div role="radiogroup" aria-label={`Momento do jogo ${n}`} className="flex shrink-0 rounded-xl bg-ink p-1 text-xs font-bold">
          {(['pre', 'live'] as const).map((m) => (
            <button
              type="button"
              role="radio"
              aria-checked={moment === m}
              key={m}
              onClick={() => onChange({ moment: m })}
              title={m === 'pre' ? 'Pré-jogo' : 'Ao vivo'}
              className={`min-w-[3rem] rounded-lg px-2 transition-colors ${moment === m ? MOMENT_STYLE[m].tag : 'text-dim hover:text-sub'}`}
            >
              {MOMENT_LABEL[m]}
            </button>
          ))}
        </div>
        <div className="min-w-0 flex-1">
          <Suggest value={leg.market} onChange={(v) => onChange({ market: v })} options={options} placeholder="Mercado (ex.: Over 1.5 golos Benfica)" />
        </div>
        <OddInput value={leg.odd} onChange={(v) => onChange({ odd: v })} label={`Odd do jogo ${n}`} />
      </div>
    </li>
  );
}

/** Odd com texto próprio (aceita vírgula) que acompanha mudanças vindas de fora (boletim colado). */
export function OddInput({ value, onChange, label, className = 'w-20' }: { value: number; onChange: (v: number) => void; label: string; className?: string }) {
  const [text, setText] = useState(value ? String(value) : '');
  useEffect(() => {
    if ((Number(text.replace(',', '.')) || 0) !== value) setText(value ? String(value) : '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  return (
    <input
      className={`input nums shrink-0 ${className}`}
      inputMode="decimal"
      aria-label={label}
      placeholder="Odd"
      value={text}
      onChange={(e) => {
        setText(e.target.value);
        onChange(Number(e.target.value.replace(',', '.')) || 0);
      }}
    />
  );
}
