import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Icon } from '../components/Icon';
import { Crest } from '../components/LogoSelect';
import { Modal } from '../components/Modal';
import { EmptyState, Segmented, SkeletonList } from '../components/ui';
import { beatenBy, LEAGUES, leagueName, PACKS, STYLES, type Style } from './core';
import { call, GameError, type MatchFull } from './api';
import { ClubBadge } from './Badge';
import { StylePicker } from './Play';
import {
  COMP_NAME,
  cupName,
  cupRoundName,
  EUROS,
  euroRoundName,
  euroZone,
  eventName,
  isEuropean,
  ME,
  myTie,
  peek,
  table,
  topScorers,
  winner,
  type Euro,
  type EuroComp,
  type Row,
  type SeasonData,
  type SeasonEnd,
  type Tie,
} from './seasonRules';
import { useGame } from './store';
import { fmt, when } from './util';

// Temporada: campeonato, taça e (a partir da 2.ª, conforme a classificação) Europa, tudo sorteado no servidor pela
// força dos clubes. O jogador só joga os jogos dele; os outros resolvem-se sozinhos à medida que o calendário anda.

interface SeasonRow {
  id: number;
  num: number;
  league: number;
  status: 'active' | 'done' | 'quit';
  data: SeasonData;
  created_at: string;
  finished_at: string | null;
}
interface PastRow {
  id: number;
  num: number;
  league: number;
  status: 'done' | 'quit';
  created_at: string;
  finished_at: string | null;
  end: SeasonEnd | null;
}
interface SeasonResp {
  season: SeasonRow | null;
  past: PastRow[];
  leagues: { id: number; clubs: number }[];
}

type Sub = 'lg' | 'cup' | 'eu' | 'goals' | 'mine';

const packName = (id: string) => PACKS.find((p) => p.id === id)?.name ?? id;

export function SeasonTab({ ready }: { ready: boolean }) {
  const { version } = useGame();
  const [data, setData] = useState<SeasonResp | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [n, setN] = useState(0);
  useEffect(() => {
    let alive = true;
    setError(null);
    call<SeasonResp>('season', {})
      .then((d) => alive && setData(d))
      .catch((e) => alive && setError(e instanceof GameError ? e.message : 'Algo correu mal. Tenta outra vez.'));
    return () => {
      alive = false;
    };
  }, [version, n]);
  const reload = () => setN((x) => x + 1);

  if (error && !data)
    return (
      <EmptyState
        icon="alert"
        title="Não deu para carregar"
        action={
          <button className="btn-ghost" onClick={reload}>
            <Icon name="refresh" className="h-4 w-4" />
            Tentar outra vez
          </button>
        }
      >
        {error}
      </EmptyState>
    );
  if (!data) return <SkeletonList rows={4} className="h-16" />;
  if (data.season) return <ActiveSeason row={data.season} ready={ready} onChange={(season) => setData({ ...data, season })} onDone={reload} />;
  return <NewSeason data={data} ready={ready} onStarted={(season) => setData({ ...data, season })} />;
}

// ───────────── Começar ─────────────

function NewSeason({ data, ready, onStarted }: { data: SeasonResp; ready: boolean; onStarted: (s: SeasonRow) => void }) {
  const { act, busy } = useGame();
  const leagues = useMemo(() => LEAGUES.filter((l) => data.leagues.some((x) => x.id === l.id)), [data.leagues]);
  const last = data.past[0];
  const [league, setLeague] = useState<number | null>(last && leagues.some((l) => l.id === last.league) ? last.league : (leagues[0]?.id ?? null));
  // A Europa conquistada na temporada anterior só conta se ficares na mesma liga.
  const earned = last?.status === 'done' && last.end?.next && last.league === league ? last.end.next : null;

  const start = async () => {
    if (league == null) return;
    const d = (await act('seasonNew', 'seasonNew', { league })) as { season?: SeasonRow } | null;
    if (d?.season) onStarted(d.season);
  };

  if (!leagues.length)
    return <EmptyState icon="trophy" title="Ainda não há ligas completas">As ligas aparecem quando o mercado tiver clubes que cheguem (pelo menos cinco).</EmptyState>;

  return (
    <div className="space-y-5">
      <section className="card space-y-4 p-4">
        <div>
          <h3 className="text-base font-bold">Uma temporada inteira</h3>
          <p className="mt-1 text-sm leading-relaxed text-sub">
            Entras numa liga a sério: campeonato a duas voltas, a taça a eliminar e, nas ligas europeias, a Liga dos Campeões, a Liga Europa ou a
            Liga Conferência conforme a classificação da temporada anterior, no formato de fase de liga com 36 clubes. Os sorteios e os jogos entre os outros clubes saem pela força de cada um, com as surpresas do costume.
          </p>
        </div>
        <fieldset>
          <legend className="label">Liga</legend>
          <div className="flex flex-wrap gap-1.5">
            {leagues.map((l) => (
              <button key={l.id} className={`chip ${league === l.id ? 'chip-on' : ''}`} aria-pressed={league === l.id} onClick={() => setLeague(l.id)}>
                {l.name}
              </button>
            ))}
          </div>
        </fieldset>
        {league != null && (
          <p className="flex items-start gap-2 text-xs leading-relaxed text-sub">
            <Icon name={earned ? 'star' : 'info'} className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${earned ? 'text-amber' : ''}`} />
            {earned
              ? `Conquistaste lugar na ${COMP_NAME[earned]}: esta temporada jogas também na Europa.`
              : isEuropean(league)
                ? 'Na primeira temporada só há campeonato e taça. Os lugares europeus da tabela levam-te à Liga dos Campeões, à Liga Europa ou à Liga Conferência.'
                : 'Esta liga não dá acesso às provas europeias: campeonato e taça.'}
          </p>
        )}
        <button className="btn-primary w-full sm:w-auto" disabled={!ready || league == null || !!busy} onClick={start}>
          <Icon name="play" className="h-4 w-4" />
          {busy === 'seasonNew' ? 'A sortear…' : 'Começar temporada'}
        </button>
        {!ready && <p className="text-xs text-loss">Completa o teu onze no Plantel primeiro.</p>}
      </section>

      {data.past.length > 0 && (
        <section>
          <h3 className="mb-2 text-sm font-bold text-sub">Temporadas anteriores</h3>
          <ul className="space-y-2">
            {data.past.map((p) => (
              <li key={p.id} className="card flex flex-wrap items-center gap-3 p-3">
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold">
                    Temporada {p.num} · {leagueName(p.league)}
                  </span>
                  <span className="text-xs text-sub">
                    {p.status === 'quit' ? 'Desististe' : p.end ? `${p.end.pos}.º lugar` : 'Terminada'} · {when(p.finished_at ?? p.created_at)}
                  </span>
                </span>
                {p.end && <Trophies end={p.end} league={p.league} />}
                {p.end && (
                  <span className="nums text-right text-xs text-sub">
                    <span className="block font-bold text-amber">+{fmt(p.end.coins)} fichas</span>
                    {p.end.packs.length > 0 && <span>{p.end.packs.map(packName).join(', ')}</span>}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function Trophies({ end, league }: { end: SeasonEnd; league: number }) {
  const won = [
    end.champion === ME && 'Campeão',
    end.cup === ME && cupName(league),
    end.ucl === ME && COMP_NAME.ucl,
    end.uel === ME && COMP_NAME.uel,
    end.uecl === ME && COMP_NAME.uecl,
  ].filter(Boolean) as string[];
  if (!won.length) return null;
  return (
    <span className="flex flex-wrap gap-1">
      {won.map((t) => (
        <span key={t} className="flex items-center gap-1 rounded-full bg-amber-soft px-2 py-0.5 text-[11px] font-semibold text-amber">
          <Icon name="trophy" className="h-3 w-3" />
          {t}
        </span>
      ))}
    </span>
  );
}

// ───────────── A decorrer ─────────────

export interface ClubInfo {
  name: string;
  ovr: number;
  badge: (size: 'sm' | 'md' | 'lg') => ReactNode;
}
export type ClubOf = (id: number) => ClubInfo;

/** Nome e emblema de um clube da temporada: o do jogador vem de quem chama, os outros do sorteio. */
export const clubOf =
  (s: SeasonData, mine: ClubInfo): ClubOf =>
  (id) =>
    id === ME
      ? mine
      : {
          name: s.clubs[id]?.name ?? '?',
          ovr: s.clubs[id]?.ovr ?? 0,
          badge: (size) => <Crest src={s.clubs[id]?.logo} size={size === 'sm' ? 'sm' : size} />,
        };

/** No Craques o clube do jogador é o do perfil. */
function useClub(s: SeasonData) {
  const { profile } = useGame();
  return clubOf(s, {
    name: profile?.club ?? 'O teu clube',
    ovr: profile?.squad_ovr ?? 0,
    badge: (size) => <ClubBadge crest={profile?.crest} club={profile?.club ?? ''} size={size === 'lg' ? 'lg' : 'sm'} />,
  });
}

function ActiveSeason({ row, ready, onChange, onDone }: { row: SeasonRow; ready: boolean; onChange: (s: SeasonRow) => void; onDone: () => void }) {
  const { profile, act, busy, toast } = useGame();
  const s = row.data;
  const club = useClub(s);
  // Todas as provas europeias da temporada se veem, mesmo aquelas onde o jogador não está.
  const euros = EUROS.filter((c) => s[c]);
  const [sub, setSub] = useState<Sub>('lg');
  const [quitting, setQuitting] = useState(false);

  const next = s.day < s.cal.length ? s.cal[s.day] : null;
  const t = next ? myTie(peek(s, next)) : null;
  const oppId = t ? (t.tie.h === ME ? t.tie.a : t.tie.h) : null;
  const opp = oppId != null ? s.clubs[oppId] : null;
  const hint = opp ? beatenBy(opp.s) : 'posse';
  const [style, setStyle] = useState<Style>(profile?.squad?.style ?? hint);

  const play = async () => {
    const d = (await act('season', 'seasonPlay', { style })) as { season?: SeasonRow } | null;
    if (!d?.season) return;
    if (d.season.status === 'done') {
      const e = d.season.data.end;
      if (e) toast(`Temporada terminada em ${e.pos}.º lugar: +${fmt(e.coins)} fichas${e.packs.length ? ` e ${e.packs.length} ${e.packs.length === 1 ? 'pack' : 'packs'}` : ''}.`, 'ok');
      onDone();
    } else onChange(d.season);
  };
  const quit = async () => {
    setQuitting(false);
    if (await act('seasonQuit', 'seasonQuit')) onDone();
  };

  const subs: { value: Sub; label: string; icon: 'list' | 'trophy' | 'globe' | 'ball' | 'calendar' }[] = [
    { value: 'lg', label: 'Liga', icon: 'list' },
    { value: 'cup', label: 'Taça', icon: 'trophy' },
    ...(euros.length ? [{ value: 'eu' as const, label: 'Europa', icon: 'globe' as const }] : []),
    { value: 'goals', label: 'Marcadores', icon: 'ball' },
    { value: 'mine', label: 'Os teus jogos', icon: 'calendar' },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <p className="eyebrow">Temporada {row.num}</p>
          <h3 className="text-lg font-bold">
            {leagueName(row.league)}
            {s.myEuro && <span className="text-sm font-semibold text-amber"> · {COMP_NAME[s.myEuro]}</span>}
          </h3>
        </div>
        <div className="min-w-[10rem] flex-1 sm:max-w-xs">
          <div className="nums mb-1 flex justify-between text-xs text-sub">
            <span>Calendário</span>
            <span>
              {s.day} de {s.cal.length}
            </span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-white/[0.06]" role="progressbar" aria-valuemin={0} aria-valuemax={s.cal.length} aria-valuenow={s.day} aria-label="Progresso da temporada">
            <div className="h-full rounded-full bg-amber transition-[width] duration-300" style={{ width: `${(s.day / s.cal.length) * 100}%` }} />
          </div>
        </div>
      </div>

      <LastRound s={s} club={club} />

      {next && t && opp && (
        <section className="card space-y-4 p-4">
          <p className="eyebrow">Próximo jogo · {eventName(s, next, t.comp)}</p>
          <div className="flex items-center justify-between gap-3">
            <TeamBlock id={t.tie.h} club={club} />
            <span className="text-xs font-bold text-dim">VS</span>
            <TeamBlock id={t.tie.a} club={club} />
          </div>
          <p className="text-center text-xs text-sub">
            {t.tie.h === ME ? 'Jogas em casa' : 'Jogas fora'} · {opp.f} · {STYLES[opp.s].name}
          </p>
          <StylePicker value={style} onChange={setStyle} hint={hint} />
          <button className="btn-primary w-full" disabled={!ready || !!busy} onClick={play}>
            <Icon name="play" className="h-4 w-4" />
            {busy === 'season' ? 'A jogar…' : 'Jogar'}
          </button>
          {!ready && <p className="text-xs text-loss">Completa o teu onze no Plantel primeiro.</p>}
        </section>
      )}

      <Segmented label="Provas da temporada" value={sub} onChange={setSub} options={subs} />
      {sub === 'lg' && <LeagueTable s={s} club={club} />}
      {sub === 'cup' && <CupView s={s} club={club} />}
      {sub === 'eu' && euros.length > 0 && <EuroTabs s={s} comps={euros} club={club} />}
      {sub === 'goals' && <Scorers s={s} club={club} />}
      {sub === 'mine' && <MyMatches s={s} club={club} />}

      <div className="flex justify-end">
        <button className="btn-ghost text-loss" disabled={!!busy} onClick={() => setQuitting(true)}>
          <Icon name="x" className="h-4 w-4" />
          Desistir da temporada
        </button>
      </div>
      {quitting && (
        <Modal title="Desistir da temporada?" onClose={() => setQuitting(false)}>
          <p className="text-sm leading-relaxed text-sub">
            Perdes os prémios do fim da temporada (as fichas dos jogos que já fizeste ficam). A Europa conquistada também não passa para a próxima.
          </p>
          <div className="mt-4 flex justify-end gap-2">
            <button className="btn-ghost" onClick={() => setQuitting(false)}>
              Continuar
            </button>
            <button className="btn-danger" onClick={quit}>
              Desistir
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}

export function TeamBlock({ id, club }: { id: number; club: ClubOf }) {
  const c = club(id);
  return (
    <span className="flex min-w-0 flex-1 flex-col items-center gap-1 text-center">
      {c.badge('lg')}
      <span className={`block max-w-full truncate text-sm font-semibold ${id === ME ? 'text-amber' : ''}`}>{c.name}</span>
      <span className="nums text-xl font-black">{Math.round(c.ovr)}</span>
    </span>
  );
}

type Zone = EuroComp | 'out' | null;
/** Cor do número do lugar: verde (Liga dos Campeões, ou direto aos oitavos), âmbar (Liga Europa, ou play-off), azul (Liga Conferência). */
const ZONE_TONE: Record<string, string> = { ucl: 'bg-win/20 text-win', uel: 'bg-amber/20 text-amber', uecl: 'bg-wait/20 text-wait', out: 'text-loss' };

function Standings({ rows, club, zone }: { rows: Row[]; club: ClubOf; zone?: (pos: number) => Zone }) {
  return (
    <div className="overflow-x-auto">
      <table className="nums w-full text-sm">
        <thead>
          <tr className="text-[11px] uppercase tracking-wider text-sub">
            <th className="w-7 py-1.5 text-left font-semibold">#</th>
            <th className="py-1.5 text-left font-semibold">Clube</th>
            <th className="w-8 font-semibold">J</th>
            <th className="w-8 font-semibold">V</th>
            <th className="w-8 font-semibold">E</th>
            <th className="w-8 font-semibold">D</th>
            <th className="w-10 font-semibold">DG</th>
            <th className="w-10 font-semibold">Pts</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => {
            const c = club(r.id);
            const z = zone?.(i + 1);
            return (
              <tr key={r.id} className={`border-t border-line ${r.id === ME ? 'bg-amber-soft' : ''}`}>
                <td className="py-1.5">
                  <span
                    className={`inline-block w-5 rounded text-center text-xs font-bold ${(z && ZONE_TONE[z]) || 'text-sub'}`}
                  >
                    {i + 1}
                  </span>
                </td>
                <td className="py-1.5">
                  <span className="flex min-w-0 items-center gap-2">
                    {c.badge('sm')}
                    <span className={`truncate ${r.id === ME ? 'font-bold text-amber' : ''}`}>{c.name}</span>
                  </span>
                </td>
                <td className="text-center">{r.p}</td>
                <td className="text-center">{r.w}</td>
                <td className="text-center">{r.d}</td>
                <td className="text-center">{r.l}</td>
                <td className="text-center">{r.gf - r.ga > 0 ? `+${r.gf - r.ga}` : r.gf - r.ga}</td>
                <td className="text-center font-bold">{r.pts}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function LeagueTable({ s, club }: { s: SeasonData; club: ClubOf }) {
  const rows = useMemo(() => table(s.lg.teams, s.lg.fx), [s]);
  const eu = isEuropean(s.league);
  return (
    <section className="card p-4">
      <Standings rows={rows} club={club} zone={eu ? (p) => euroZone(s.league, p) : undefined} />
      {eu && <Legend items={[['bg-win', COMP_NAME.ucl], ['bg-amber', COMP_NAME.uel], ['bg-wait', COMP_NAME.uecl]]} />}
    </section>
  );
}

/**
 * Resultados da última jornada (ou ronda) em que o clube do jogador jogou: o jogo dele primeiro, depois os outros da
 * mesma prova. Fica à vista ao voltar do jogo, até se jogar o seguinte.
 */
export function LastRound({ s, club }: { s: SeasonData; club: ClubOf }) {
  const last = useMemo(() => {
    for (let i = s.day - 1; i >= 0; i--) {
      const e = s.cal[i];
      const fx = peek(s, e);
      const mine = myTie(fx);
      if (!mine?.tie.r) continue;
      const ties = fx.find((x) => x.comp === mine.comp)?.ties ?? [];
      return { name: eventName(s, e, mine.comp), ties: [mine.tie, ...ties.filter((x) => x !== mine.tie && x.r)] };
    }
    return null;
  }, [s]);
  if (!last) return null;
  return (
    <section className="card p-4">
      <p className="eyebrow mb-2">Resultados · {last.name}</p>
      <ul className="divide-y divide-white/[0.04]">
        {last.ties.map((t, i) => (
          <TieLine key={`${t.h}-${t.a}-${i}`} t={t} club={club} />
        ))}
      </ul>
    </section>
  );
}

function TieLine({ t, club }: { t: Tie; club: ClubOf }) {
  const w = winner(t);
  const side = (id: number, right?: boolean) => {
    const c = club(id);
    return (
      <span className={`flex min-w-0 flex-1 items-center gap-2 ${right ? 'flex-row-reverse text-right' : ''}`}>
        {c.badge('sm')}
        <span className={`truncate ${id === ME ? 'font-bold text-amber' : ''} ${t.r && w !== null && w !== id ? 'text-sub' : ''}`}>{c.name}</span>
      </span>
    );
  };
  return (
    <li className={`flex items-center gap-2 py-1.5 text-sm ${t.h === ME || t.a === ME ? 'rounded-lg bg-amber-soft px-2' : ''}`}>
      {side(t.h)}
      <span className="nums w-16 shrink-0 text-center font-bold">
        {t.r ? `${t.r[0]} - ${t.r[1]}` : <span className="text-xs font-normal text-dim">por jogar</span>}
        {t.r?.[2] != null && <span className="block text-[10px] font-normal text-sub">g.p. {t.r[2] === 0 ? 'casa' : 'fora'}</span>}
      </span>
      {side(t.a, true)}
    </li>
  );
}

export function CupView({ s, club }: { s: SeasonData; club: ClubOf }) {
  const rounds = s.cup.ko.map((ties, r) => ({ r, ties })).filter((x) => x.ties?.length);
  if (!rounds.length) return <EmptyState icon="trophy" title={cupName(s.league)}>A primeira eliminatória ainda não foi sorteada.</EmptyState>;
  return (
    <div className="space-y-3">
      {[...rounds].reverse().map(({ r, ties }) => (
        <section key={r} className="card p-4">
          <h4 className="mb-1 text-sm font-bold">
            {cupName(s.league)} · {cupRoundName(s, r)}
          </h4>
          {r === 0 && s.cup.byes.length > 0 && <p className="mb-1 text-xs text-sub">{s.cup.byes.length} clubes isentos passam direto à ronda seguinte.</p>}
          <ul className="divide-y divide-line">
            {ties.map((t, i) => (
              <TieLine key={i} t={t} club={club} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

function Legend({ items }: { items: [string, string][] }) {
  return (
    <p className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-sub">
      {items.map(([tone, label]) => (
        <span key={label} className="flex items-center gap-1.5">
          <span className={`h-2 w-2 rounded-sm ${tone}`} aria-hidden /> {label}
        </span>
      ))}
    </p>
  );
}

/** As provas europeias da temporada, a do jogador primeiro. */
export function EuroTabs({ s, comps, club }: { s: SeasonData; comps: EuroComp[]; club: ClubOf }) {
  const [comp, setComp] = useState<EuroComp>(s.myEuro && comps.includes(s.myEuro) ? s.myEuro : comps[0]);
  const eu = s[comp];
  return (
    <div className="space-y-3">
      {comps.length > 1 && (
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Prova europeia">
          {comps.map((c) => (
            <button key={c} className={`chip ${comp === c ? 'chip-on' : ''}`} aria-pressed={comp === c} onClick={() => setComp(c)}>
              {COMP_NAME[c]}
              {c === s.myEuro && <Icon name="star" className="h-3 w-3 text-amber" />}
            </button>
          ))}
        </div>
      )}
      {eu && <EuroView eu={eu} name={COMP_NAME[comp]} club={club} />}
    </div>
  );
}

function EuroView({ eu, name, club }: { eu: Euro; name: string; club: ClubOf }) {
  const lp = useMemo(() => (eu.lp ? table(eu.lp.teams, eu.lp.fx) : null), [eu]);
  const ko = [...eu.ko.map((ties, k) => ({ k, ties }))]
    .filter((x) => x.ties?.length)
    .reverse()
    .map(({ k, ties }) => (
      <section key={k} className="card p-4">
        <h4 className="mb-1 text-sm font-bold">
          {name} · {euroRoundName(eu, k)}
        </h4>
        <ul className="divide-y divide-line">
          {ties.map((t, i) => (
            <TieLine key={i} t={t} club={club} />
          ))}
        </ul>
      </section>
    ));
  if (lp) {
    // Fase de liga: os primeiros q direto aos oitavos, os 2q seguintes ao play-off, os outros saem.
    const q = eu.q ?? 8;
    const played = lp.reduce((n, r) => n + r.p, 0);
    return (
      <div className="space-y-3">
        {ko}
        <section className="card p-4">
          <h4 className="mb-1 text-sm font-bold">
            {name} · Fase de liga
            <span className="ml-2 text-xs font-normal text-sub">{eu.lp!.fx.length} jornadas</span>
          </h4>
          <Standings rows={lp} club={club} zone={played ? (p) => (p <= q ? 'ucl' : p <= 3 * q ? 'uel' : 'out') : undefined} />
          <Legend items={[['bg-win', `1.º–${q}.º: oitavos de final`], ['bg-amber', `${q + 1}.º–${3 * q}.º: play-off`]]} />
        </section>
      </div>
    );
  }
  const mine = eu.groups.findIndex((g) => g.teams.includes(ME));
  const order = mine < 0 ? eu.groups.map((_, i) => i) : [mine, ...eu.groups.map((_, i) => i).filter((i) => i !== mine)];
  return (
    <div className="space-y-3">
      {ko}
      <div className="grid gap-3 md:grid-cols-2">
        {order.map((i) => (
          <section key={i} className="card p-4">
            <h4 className="mb-1 text-sm font-bold">Grupo {String.fromCharCode(65 + i)}</h4>
            <Standings rows={table(eu.groups[i].teams, eu.groups[i].fx)} club={club} zone={(p) => (p <= 2 ? 'ucl' : null)} />
          </section>
        ))}
      </div>
    </div>
  );
}

export function Scorers({ s, club }: { s: SeasonData; club: ClubOf }) {
  const list = topScorers(s, 15);
  if (!list.length) return <EmptyState icon="ball" title="Ainda sem golos">Os marcadores do campeonato aparecem depois da primeira jornada.</EmptyState>;
  return (
    <section className="card p-4">
      <ol className="divide-y divide-line">
        {list.map((p, i) => {
          const c = club(p.club);
          return (
            <li key={p.id} className="flex items-center gap-3 py-1.5 text-sm">
              <span className="nums w-5 text-xs font-bold text-sub">{i + 1}</span>
              {c.badge('sm')}
              <span className="min-w-0 flex-1">
                <span className={`block truncate font-semibold ${p.club === ME ? 'text-amber' : ''}`}>{p.name}</span>
                <span className="block truncate text-xs text-sub">{c.name}</span>
              </span>
              <span className="nums text-lg font-black">{p.g}</span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

function MyMatches({ s, club }: { s: SeasonData; club: ClubOf }) {
  const { watch, toast } = useGame();
  const open = async (id: number) => {
    try {
      const d = await call<{ match: MatchFull }>('match', { id });
      watch(d.match, true);
    } catch (e) {
      toast(e instanceof GameError ? e.message : 'Não deu para abrir o jogo.', 'err');
    }
  };
  return <MatchList s={s} club={club} open={open} />;
}

/** Todos os jogos do jogador no calendário, pela ordem, com o resultado se já se jogaram (e o botão de rever). */
export function MatchList({ s, club, open: show }: { s: SeasonData; club: ClubOf; open: (id: number) => Promise<void> }) {
  const [loading, setLoading] = useState<number | null>(null);
  const list = s.cal.flatMap((e, i) => {
    const t = myTie(peek(s, e));
    return t ? [{ i, e, t }] : [];
  });
  const open = async (id: number) => {
    setLoading(id);
    try {
      await show(id);
    } finally {
      setLoading(null);
    }
  };
  if (!list.length) return <EmptyState icon="calendar" title="Ainda sem jogos">Os teus jogos aparecem à medida que são sorteados.</EmptyState>;
  return (
    <section className="card p-4">
      <ul className="divide-y divide-line">
        {list.map(({ i, e, t }) => {
          const opp = t.tie.h === ME ? t.tie.a : t.tie.h;
          const c = club(opp);
          const r = t.tie.r;
          const [gf, ga] = r ? (t.tie.h === ME ? [r[0], r[1]] : [r[1], r[0]]) : [0, 0];
          const res = !r ? null : gf > ga || (gf === ga && r[2] != null && winner(t.tie) === ME) ? 'V' : gf < ga || (r[2] != null && winner(t.tie) !== ME) ? 'D' : 'E';
          return (
            <li key={i} className="flex items-center gap-3 py-2 text-sm">
              {c.badge('sm')}
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold">
                  {t.tie.h === ME ? '' : '@ '}
                  {c.name}
                </span>
                <span className="block truncate text-xs text-sub">{eventName(s, e, t.comp)}</span>
              </span>
              {r ? (
                <span className="flex items-center gap-2">
                  <span className={`nums w-6 rounded text-center text-xs font-bold ${res === 'V' ? 'bg-win/20 text-win' : res === 'D' ? 'bg-loss/20 text-loss' : 'bg-white/10 text-sub'}`}>{res}</span>
                  <span className="nums font-bold">
                    {gf} - {ga}
                  </span>
                  {t.tie.m != null && (
                    <button className="btn-ghost px-2 py-1" aria-label="Rever o jogo" disabled={loading != null} onClick={() => open(t.tie.m!)}>
                      <Icon name={loading === t.tie.m ? 'clock' : 'eye'} className="h-4 w-4" />
                    </button>
                  )}
                </span>
              ) : (
                <span className="text-xs text-dim">{i === s.day ? 'Próximo' : 'Por jogar'}</span>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
