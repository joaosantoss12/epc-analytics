// Extras das duas fontes que não cabem no formato dos jogos: onde ver o jogo, previsão da API-Football, ausências
// (Sportmonks + API-Football, sem repetir), meteorologia, treinadores, rivais, transferências, números da época e da
// última jornada e a equipa da semana. Cada bloco só aparece quando há dados.
import { useState, type ReactNode } from 'react';
import { seasonFor, type Fixture } from '../lib/football';
import { supabase } from '../lib/supabase';
import { useAsync } from '../lib/useAsync';
import { Icon, type IconName } from './Icon';
import { Crest } from './LogoSelect';
import { Markings } from './Pitch';
import { Segmented, Skeleton } from './ui';

interface Side {
  id: number;
  name: string;
  logo: string | null;
}
interface Absence {
  team?: number;
  player: string;
  photo: string | null;
  kind: 'injury' | 'suspension' | 'other';
  reason: string;
  until: string | null;
  missed: number | null;
}
interface FixtureX {
  tv: { name: string; logo: string | null; url: string | null; pt: boolean }[];
  tvTotal?: number;
  out: Absence[];
  weather: { temp: number | null; feels: number | null; desc: string; icon: string | null; wind: number | null; humidity: string | null } | null;
  coaches: { team: number | null; name: string; photo: string | null }[];
  facts: string[];
  prediction?: Prediction | null;
}
interface Prediction {
  percent: { home: number | null; draw: number | null; away: number | null };
  advice: string | null;
  winner: { name: string; comment: string | null } | null;
  underOver: string | null;
  goals: { home: string | null; away: string | null };
  comparison: { key: string; home: number; away: number }[];
}
interface TeamX {
  out: Absence[];
  rivals: Side[];
  coach: { name: string; photo: string | null; since: string | null } | null;
  transfers: { date: string; player: string; photo: string | null; dir: 'in' | 'out'; from: Side | null; to: Side | null; type: string; fee: number | null }[];
}
type Club = { name: string; logo: string | null } | null;
interface Leader {
  name: string;
  n: number;
  photo?: string | null;
  team?: Club;
}
interface Summary {
  matches: number | null;
  goals: number | null;
  goalsAvg: number | null;
  homeWin: number | null;
  awayWin: number | null;
  draw: number | null;
  btts: number | null;
  over25: number | null;
  cleanSheets: number | null;
  cards: number | null;
  reds: number | null;
  corners: number | null;
  minutes: [string, number][] | null;
  scorer: Leader | null;
  assists: Leader | null;
  carded: Leader | null;
  bestPlayer: { name: string; rating: number; photo?: string | null; team?: Club } | null;
  bestTeam: { name: string; rating: number; logo?: string | null } | null;
}
interface LeagueX {
  season: string;
  stats: Summary;
  round: {
    name: string;
    stats: Summary | null;
    formation: string | null;
    totw: { id: number; name: string; photo: string | null; slot: number; team: Side | null; rating: number | null }[];
  } | null;
}

/** O servidor devolve um objeto em `data` (não a lista `response` do resto); guardado 5 min no separador. */
const memo = new Map<string, { at: number; value: Promise<{ data: unknown; error?: string }> }>();
function extra<T>(params: Record<string, string | number>): Promise<{ data: T | null; error?: string }> {
  const key = JSON.stringify(params);
  const hit = memo.get(key);
  if (hit && Date.now() - hit.at < 300_000) return hit.value as Promise<{ data: T | null; error?: string }>;
  const value = supabase.functions.invoke('football', { body: { path: 'sm/extra', params } }).then(({ data, error }) => {
    if (error || !data) {
      memo.delete(key);
      return { data: null, error: 'Não foi possível contactar o servidor de jogos.' };
    }
    return { data: (data.data ?? null) as unknown, error: data.error as string | undefined };
  });
  memo.set(key, { at: Date.now(), value });
  return value as Promise<{ data: T | null; error?: string }>;
}

/** A Sportmonks dá o estado do tempo em inglês (do OpenWeather). */
const SKY: [RegExp, string][] = [
  [/thunder/i, 'Trovoada'],
  [/snow|sleet/i, 'Neve'],
  [/heavy.*rain|very heavy|extreme rain/i, 'Chuva forte'],
  [/shower/i, 'Aguaceiros'],
  [/light rain/i, 'Chuva fraca'],
  [/drizzle/i, 'Chuvisco'],
  [/rain/i, 'Chuva'],
  [/fog/i, 'Nevoeiro'],
  [/mist|haze|smoke|dust/i, 'Neblina'],
  [/clear/i, 'Céu limpo'],
  [/few clouds/i, 'Poucas nuvens'],
  [/scattered/i, 'Nuvens dispersas'],
  [/broken/i, 'Muito nublado'],
  [/overcast/i, 'Encoberto'],
  [/cloud/i, 'Nublado'],
];
const sky = (d: string) => SKY.find(([re]) => re.test(d))?.[1] ?? d;

const day = (d: string | null) => (d ? new Date(`${d.slice(0, 10)}T12:00:00`).toLocaleDateString('pt-PT', { day: 'numeric', month: 'short' }) : null);
const pct = (v: number | null | undefined) => (v == null ? '—' : `${Math.round(v)}%`);
const num = (v: number | null | undefined, d = 1) => (v == null ? '—' : v.toFixed(d).replace('.', ','));

/** Conselho da API-Football em português ("Double chance : Benfica or draw", "Winner : Porto", "-2.5 goals"…). */
function advicePt(a: string) {
  return a
    .replace(/Combo\s*/i, '')
    .replace(/Double chance\s*:?\s*/i, 'Dupla hipótese: ')
    .replace(/Winner\s*:?\s*/i, 'Vitória: ')
    .replace(/\s+or draw/i, ' ou empate')
    .replace(/\s+and target\s*/i, ' e ')
    .replace(/\s+or\s+/i, ' ou ')
    .replace(/([+-])(\d+(?:\.\d+)?)\s*goals?/gi, (_m, s: string, n: string) => `${s === '+' ? 'Mais' : 'Menos'} de ${n.replace('.', ',')} golos`);
}

const COMPARE: Record<string, string> = {
  form: 'Forma',
  att: 'Ataque',
  def: 'Defesa',
  poisson_distribution: 'Poisson',
  h2h: 'Confrontos',
  goals: 'Golos',
  total: 'Total',
};

/** Previsão da API-Football: probabilidades 1X2, conselho e comparação das equipas (barras lado a lado). */
function PredictionCard({ p, home, away }: { p: Prediction; home: Side; away: Side }) {
  const parts = [
    { k: '1', label: home.name, v: p.percent.home ?? 0, cls: 'bg-amber' },
    { k: 'X', label: 'Empate', v: p.percent.draw ?? 0, cls: 'bg-white/30' },
    { k: '2', label: away.name, v: p.percent.away ?? 0, cls: 'bg-sky-400' },
  ];
  const total = parts.reduce((t, x) => t + x.v, 0);
  const rows = p.comparison.filter((c) => COMPARE[c.key]);
  return (
    <Card icon="target" title="Previsão" right={<span className="text-[11px] text-dim">API-Football</span>}>
      {total > 0 && (
        <>
          <div className="flex h-2.5 gap-0.5 overflow-hidden rounded-full" role="img" aria-label={parts.map((x) => `${x.label} ${Math.round(x.v)}%`).join(', ')}>
            {parts.map((x) => (x.v > 0 ? <span key={x.k} className={x.cls} style={{ width: `${(x.v / total) * 100}%` }} /> : null))}
          </div>
          <ul className="mt-2 grid grid-cols-3 gap-2 text-xs">
            {parts.map((x, i) => (
              <li key={x.k} className={`min-w-0 ${i === 1 ? 'text-center' : i === 2 ? 'text-right' : ''}`}>
                <p className="nums text-base font-bold">{Math.round(x.v)}%</p>
                <p className="truncate text-dim" title={x.label}>
                  {x.label}
                </p>
              </li>
            ))}
          </ul>
        </>
      )}
      {p.advice && (
        <p className="mt-3 rounded-lg bg-white/[0.04] px-3 py-2 text-sm">
          <span className="text-dim">Conselho: </span>
          <span className="font-semibold">{advicePt(p.advice)}</span>
        </p>
      )}
      {rows.length > 0 && (
        <ul className="mt-3 space-y-2">
          {rows.map((c) => {
            const sum = c.home + c.away || 1;
            return (
              <li key={c.key} className="grid grid-cols-[2.5rem_1fr_2.5rem] items-center gap-2 text-xs">
                <span className="nums font-semibold">{Math.round(c.home)}%</span>
                <div>
                  <p className="mb-0.5 text-center text-[11px] text-dim">{COMPARE[c.key]}</p>
                  <div className="flex h-1.5 gap-0.5 overflow-hidden rounded-full">
                    <span className="bg-amber" style={{ width: `${(c.home / sum) * 100}%` }} />
                    <span className="bg-sky-400" style={{ width: `${(c.away / sum) * 100}%` }} />
                  </div>
                </div>
                <span className="nums text-right font-semibold">{Math.round(c.away)}%</span>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

function Card({ icon, title, right, children }: { icon: IconName; title: ReactNode; right?: ReactNode; children: ReactNode }) {
  return (
    <section className="mt-5 rounded-xl border border-line bg-white/[0.02] p-4">
      <div className="mb-3 flex items-center justify-between gap-2">
        <p className="eyebrow flex items-center gap-1.5">
          <Icon name={icon} className="h-3.5 w-3.5" /> {title}
        </p>
        {right}
      </div>
      {children}
    </section>
  );
}

function Face({ src, alt }: { src: string | null; alt: string }) {
  return src ? (
    <img src={src} alt="" title={alt} loading="lazy" className="h-8 w-8 shrink-0 rounded-full bg-white/[0.06] object-cover" />
  ) : (
    <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-white/[0.06] text-dim" aria-hidden>
      <Icon name="user" className="h-4 w-4" />
    </span>
  );
}

function AbsenceRow({ a }: { a: Absence }) {
  const until = day(a.until);
  return (
    <li className="flex items-center gap-2.5 py-1.5">
      <Face src={a.photo} alt={a.player} />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold">{a.player}</p>
        <p className="truncate text-xs text-dim">
          {a.reason}
          {until ? ` · até ${until}` : ''}
          {a.missed ? ` · ${a.missed} ${a.missed === 1 ? 'jogo falhado' : 'jogos falhados'}` : ''}
        </p>
      </div>
      <span
        className={`shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-bold uppercase ${a.kind === 'suspension' ? 'bg-amber-soft text-amber' : 'bg-loss-soft text-loss'}`}
      >
        {a.kind === 'suspension' ? 'Castigo' : a.kind === 'injury' ? 'Lesão' : 'Fora'}
      </span>
    </li>
  );
}

// --- Pré-jogo ------------------------------------------------------------------------------------

/** Treinadores, meteorologia, ausências, factos do jogo e, no fim, onde ver. */
export function FixtureExtras({ f }: { f: Fixture }) {
  const res = useAsync(() => extra<FixtureX>({ kind: 'fixture', fixture: f.fixture.id }), [f.fixture.id]);
  const [allTv, setAllTv] = useState(false);
  if (res.loading) return <Skeleton className="mt-5 h-28 rounded-xl" />;
  const x = res.data?.data;
  if (!x) return null;
  const teams = [f.teams.home, f.teams.away];
  const pt = x.tv.filter((t) => t.pt);
  const tv = allTv || !pt.length ? x.tv : pt;
  const coach = (id: number) => x.coaches.find((c) => c.team === id);
  const w = x.weather;
  return (
    <>
      {(x.coaches.length > 0 || w) && (
        <div className="mt-5 grid gap-3 sm:grid-cols-2">
          {x.coaches.length > 0 && (
            <div className="rounded-xl border border-line bg-white/[0.02] p-4">
              <p className="eyebrow mb-3 flex items-center gap-1.5">
                <Icon name="users" className="h-3.5 w-3.5" /> Treinadores
              </p>
              <ul className="space-y-2">
                {teams.map((t) => {
                  const c = coach(t.id);
                  return (
                    <li key={t.id} className="flex items-center gap-2.5">
                      <Face src={c?.photo ?? null} alt={c?.name ?? ''} />
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold">{c?.name ?? '—'}</p>
                        <p className="flex items-center gap-1 truncate text-xs text-dim">
                          <Crest src={t.logo} size="xs" /> {t.name}
                        </p>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
          {w && (
            <div className="rounded-xl border border-line bg-white/[0.02] p-4">
              <p className="eyebrow mb-3 flex items-center gap-1.5">
                <Icon name="globe" className="h-3.5 w-3.5" /> Meteorologia
              </p>
              <div className="flex items-center gap-3">
                {w.icon?.startsWith('http') && <img src={w.icon} alt="" className="h-10 w-10" />}
                <div>
                  <p className="nums text-2xl font-bold">{w.temp != null ? `${Math.round(w.temp)}°C` : '—'}</p>
                  <p className="text-xs text-sub">{sky(w.desc)}</p>
                </div>
              </div>
              <p className="nums mt-2 text-xs text-dim">
                {[w.feels != null ? `Sensação ${Math.round(w.feels)}°C` : null, w.wind != null ? `Vento ${num(w.wind)} m/s` : null, w.humidity ? `Humidade ${w.humidity}` : null]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            </div>
          )}
        </div>
      )}

      {x.prediction && <PredictionCard p={x.prediction} home={f.teams.home} away={f.teams.away} />}

      <Card icon="stethoscope" title="Ausências">
        {x.out.length === 0 ? (
          <p className="text-xs text-dim">Sem lesionados nem castigados conhecidos para este jogo.</p>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2">
            {teams.map((t) => {
              const list = x.out.filter((a) => a.team === t.id);
              return (
                <div key={t.id}>
                  <p className="mb-1 flex items-center gap-1.5 text-xs font-bold text-sub">
                    <Crest src={t.logo} size="xs" /> {t.name} · {list.length}
                  </p>
                  {list.length ? (
                    <ul className="divide-y divide-line">
                      {list.map((a, i) => (
                        <AbsenceRow key={i} a={a} />
                      ))}
                    </ul>
                  ) : (
                    <p className="py-1.5 text-xs text-dim">Plantel completo.</p>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {x.facts.length > 0 && (
        <Card icon="info" title="Factos do jogo">
          <ul className="list-disc space-y-1 pl-4 text-sm text-sub">
            {x.facts.map((t, i) => (
              <li key={i}>{t}</li>
            ))}
          </ul>
        </Card>
      )}

      {/* Onde ver fica sempre no fim. */}
      {x.tv.length > 0 && (
        <Card
          icon="tv"
          title="Onde ver"
          right={
            pt.length > 0 && x.tv.length > pt.length ? (
              <button type="button" onClick={() => setAllTv((v) => !v)} className="text-xs font-bold text-dim hover:text-fg">
                {allTv ? 'Só Portugal' : `Outros países (${(x.tvTotal ?? x.tv.length) - pt.length})`}
              </button>
            ) : null
          }
        >
          {!pt.length && <p className="mb-2 text-xs text-dim">Sem canal português conhecido. Transmissões noutros países:</p>}
          <ul className="flex flex-wrap gap-2">
            {tv.map((t) => (
              <li key={t.name}>
                <a
                  href={t.url ?? undefined}
                  target="_blank"
                  rel="noreferrer noopener"
                  className={`flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs font-semibold ${t.pt ? 'border-amber/40 bg-amber-soft' : 'border-line bg-white/[0.03]'} ${t.url ? 'hover:border-amber/60' : 'pointer-events-none'}`}
                >
                  {t.logo && <img src={t.logo} alt="" loading="lazy" className="h-4 w-auto max-w-[48px] object-contain" />}
                  {t.name}
                </a>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </>
  );
}

// --- Análise -------------------------------------------------------------------------------------

function TeamBlock({ team }: { team: { id: number; name: string; logo: string } }) {
  const res = useAsync(() => extra<TeamX>({ kind: 'team', team: team.id }), [team.id]);
  if (res.loading) return <Skeleton className="h-40 rounded-xl" />;
  const x = res.data?.data;
  if (!x) return null;
  return (
    <div className="rounded-xl border border-line bg-white/[0.02] p-4">
      <p className="mb-3 flex items-center gap-2 text-sm font-bold">
        <Crest src={team.logo} size="sm" /> {team.name}
      </p>
      {x.coach && (
        <div className="mb-3 flex items-center gap-2.5">
          <Face src={x.coach.photo} alt={x.coach.name} />
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold">{x.coach.name}</p>
            <p className="text-xs text-dim">Treinador{x.coach.since ? ` desde ${new Date(x.coach.since).toLocaleDateString('pt-PT', { month: 'short', year: 'numeric' })}` : ''}</p>
          </div>
        </div>
      )}
      {x.rivals.length > 0 && (
        <div className="mb-3">
          <p className="eyebrow mb-1.5">Rivais</p>
          <ul className="flex flex-wrap gap-1.5">
            {x.rivals.map((r) => (
              <li key={r.id} className="flex items-center gap-1.5 rounded-lg bg-white/[0.04] px-2 py-1 text-xs font-semibold">
                <Crest src={r.logo} size="xs" /> {r.name}
              </li>
            ))}
          </ul>
        </div>
      )}
      <p className="eyebrow mb-1">Ausências</p>
      {x.out.length ? (
        <ul className="mb-3 divide-y divide-line">
          {x.out.map((a, i) => (
            <AbsenceRow key={i} a={a} />
          ))}
        </ul>
      ) : (
        <p className="mb-3 text-xs text-dim">Sem lesões nem castigos conhecidos.</p>
      )}
      {x.transfers.length > 0 && (
        <>
          <p className="eyebrow mb-1">Transferências recentes</p>
          <ul className="divide-y divide-line">
            {x.transfers.slice(0, 8).map((t, i) => {
              const other = t.dir === 'in' ? t.from : t.to;
              return (
                <li key={i} className="flex items-center gap-2.5 py-1.5">
                  <span
                    className={`grid h-6 w-6 shrink-0 place-items-center rounded-full ${t.dir === 'in' ? 'bg-win-soft text-win' : 'bg-loss-soft text-loss'}`}
                    title={t.dir === 'in' ? 'Entrada' : 'Saída'}
                  >
                    <Icon name={t.dir === 'in' ? 'chevronLeft' : 'chevronRight'} className="h-3.5 w-3.5" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold">{t.player}</p>
                    <p className="flex items-center gap-1 truncate text-xs text-dim">
                      {t.dir === 'in' ? 'de' : 'para'} <Crest src={other?.logo} size="xs" /> {other?.name ?? '—'}
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="text-xs font-semibold">{t.fee ? `${(t.fee / 1e6).toFixed(1).replace('.', ',')} M€` : t.type}</p>
                    <p className="text-[11px] text-dim">{day(t.date)}</p>
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </div>
  );
}

/** Treinador, rivais, ausências e transferências das duas equipas. */
export function TeamExtras({ f }: { f: Fixture }) {
  return (
    <section className="mt-5">
      <p className="eyebrow mb-3 flex items-center gap-1.5">
        <Icon name="shirt" className="h-3.5 w-3.5" /> Os clubes
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        <TeamBlock team={f.teams.home} />
        <TeamBlock team={f.teams.away} />
      </div>
    </section>
  );
}

// --- Tabela --------------------------------------------------------------------------------------

function Tile({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-lg bg-white/[0.03] px-2 py-2 text-center" title={hint}>
      <p className="text-[11px] font-bold text-dim">{label}</p>
      <p className="nums mt-0.5 text-lg font-bold">{value}</p>
    </div>
  );
}

interface LeaderCardProps {
  label: string;
  name: string;
  value: string;
  unit: string;
  photo?: string | null;
  team?: Club;
  /** Só para a melhor equipa: mostra o emblema em vez da cara. */
  logo?: string | null;
}

/** Card de um líder: estatística, cara (ou emblema), nome, equipa e o número em grande. */
function LeaderCard({ label, name, value, unit, photo, team, logo }: LeaderCardProps) {
  const isTeam = logo !== undefined;
  return (
    <li className="flex min-w-0 flex-col rounded-xl border border-line bg-white/[0.03] p-3">
      <p className="truncate text-[11px] font-bold uppercase tracking-wide text-dim">{label}</p>
      <div className="mt-2.5 flex items-center gap-2.5">
        {isTeam ? (
          <Crest src={logo} size="lg" />
        ) : photo ? (
          <img src={photo} alt="" loading="lazy" className="h-12 w-12 shrink-0 rounded-full bg-white/[0.06] object-cover ring-1 ring-white/10" />
        ) : (
          <span className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-white/[0.06] text-dim" aria-hidden>
            <Icon name="user" className="h-5 w-5" />
          </span>
        )}
        <div className="min-w-0">
          <p className="truncate text-sm font-bold" title={name}>
            {name}
          </p>
          {team && (
            <p className="mt-0.5 flex min-w-0 items-center gap-1 text-xs text-dim" title={team.name}>
              <Crest src={team.logo} size="xs" />
              <span className="truncate">{team.name}</span>
            </p>
          )}
        </div>
      </div>
      <p className="mt-2.5 flex items-baseline gap-1">
        <span className="nums text-2xl font-extrabold leading-none text-amber">{value}</span>
        <span className="text-[11px] font-semibold text-dim">{unit}</span>
      </p>
    </li>
  );
}

function SummaryView({ s }: { s: Summary }) {
  const minutes = s.minutes ?? [];
  const top = Math.max(1, ...minutes.map(([, v]) => v));
  const leaders = [
    s.scorer && { label: 'Melhor marcador', name: s.scorer.name, photo: s.scorer.photo, team: s.scorer.team, value: String(s.scorer.n), unit: 'golos' },
    s.assists && { label: 'Mais assistências', name: s.assists.name, photo: s.assists.photo, team: s.assists.team, value: String(s.assists.n), unit: 'assist.' },
    s.carded && { label: 'Mais cartões', name: s.carded.name, photo: s.carded.photo, team: s.carded.team, value: String(s.carded.n), unit: 'amarelos' },
    s.bestPlayer && { label: 'Melhor nota', name: s.bestPlayer.name, photo: s.bestPlayer.photo, team: s.bestPlayer.team, value: s.bestPlayer.rating.toFixed(2), unit: 'média' },
    s.bestTeam && { label: 'Melhor equipa', name: s.bestTeam.name, logo: s.bestTeam.logo ?? null, value: s.bestTeam.rating.toFixed(2), unit: 'nota média' },
  ].filter(Boolean) as LeaderCardProps[];
  return (
    <>
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
        <Tile label="Jogos" value={s.matches != null ? String(s.matches) : '—'} />
        <Tile label="Golos / jogo" value={num(s.goalsAvg, 2)} hint={s.goals != null ? `${s.goals} golos` : undefined} />
        <Tile label="Vitória casa" value={pct(s.homeWin)} />
        <Tile label="Empate" value={pct(s.draw)} />
        <Tile label="Vitória fora" value={pct(s.awayWin)} />
        <Tile label="Ambas marcam" value={pct(s.btts)} />
        <Tile label="Mais de 2,5" value={pct(s.over25)} />
        <Tile label="Baliza a zeros" value={pct(s.cleanSheets)} />
        <Tile label="Amarelos / jogo" value={num(s.cards)} />
        <Tile label="Vermelhos / jogo" value={num(s.reds, 2)} />
        <Tile label="Cantos / jogo" value={num(s.corners)} />
      </div>
      {minutes.length > 0 && (
        <div className="mt-4">
          <p className="eyebrow mb-2">Quando saem os golos</p>
          <div className="flex h-24 items-end gap-1.5" role="img" aria-label={minutes.map(([k, v]) => `${k}': ${Math.round(v)}%`).join(', ')}>
            {minutes.map(([k, v]) => (
              <div key={k} className="flex h-full flex-1 flex-col items-center justify-end gap-1" title={`${k}': ${Math.round(v)}% dos golos`}>
                <span className="nums text-[11px] font-semibold text-sub">{Math.round(v)}%</span>
                <span className="w-full rounded-t-[4px] bg-amber/70" style={{ height: `${Math.max(4, (v / top) * 60)}%` }} />
              </div>
            ))}
          </div>
          <div className="mt-1 flex gap-1.5">
            {minutes.map(([k]) => (
              <span key={k} className="flex-1 text-center text-[10px] text-dim">
                {k}'
              </span>
            ))}
          </div>
        </div>
      )}
      {leaders.length > 0 && (
        <ul className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3">
          {leaders.map((l) => (
            <LeaderCard key={l.label} {...l} />
          ))}
        </ul>
      )}
    </>
  );
}

/** Linhas da formação, da frente para trás (o guarda-redes é sempre o slot 1). */
function lines(formation: string | null, players: NonNullable<LeagueX['round']>['totw']) {
  const sizes = [1, ...(formation ?? '4-4-2').split('-').map(Number).filter((n) => n > 0)];
  const out: (typeof players)[] = [];
  let i = 0;
  for (const n of sizes) {
    out.push(players.slice(i, i + n));
    i += n;
  }
  if (i < players.length) out[out.length - 1].push(...players.slice(i));
  return out.reverse();
}

/** Cor da nota: verde a partir de 8, âmbar a partir de 7. */
const ratingTone = (r: number) => (r >= 8 ? 'bg-win text-black' : r >= 7 ? 'bg-amber text-black' : 'bg-white/85 text-black');

function TeamOfWeek({ r }: { r: NonNullable<LeagueX['round']> }) {
  return (
    <Card icon="star" title={`Equipa da semana · ${r.name}`} right={r.formation ? <span className="nums text-xs font-bold text-dim">{r.formation}</span> : null}>
      <div
        role="img"
        aria-label={`Equipa da semana: ${r.totw.map((p) => p.name).join(', ')}`}
        className="relative mx-auto aspect-[68/105] w-full max-w-[400px] overflow-hidden rounded-2xl border border-white/10 bg-[#1d6b3a]"
      >
        <Markings vertical className="" />
        <div className="absolute inset-0 flex flex-col justify-around px-1 py-3">
          {lines(r.formation, r.totw).map((row, i) => (
            <ul key={i} className="flex justify-around">
              {row.map((p) => (
                <li key={p.id} className="flex w-1/5 max-w-[84px] flex-col items-center text-center">
                  <span className="relative">
                    {p.photo ? (
                      <img src={p.photo} alt="" loading="lazy" className="h-11 w-11 rounded-full bg-[#14532d] object-cover ring-2 ring-white/80 sm:h-12 sm:w-12" />
                    ) : (
                      <span className="grid h-11 w-11 place-items-center rounded-full bg-[#14532d] text-white/70 ring-2 ring-white/80 sm:h-12 sm:w-12" aria-hidden>
                        <Icon name="user" className="h-5 w-5" />
                      </span>
                    )}
                    {p.team && (
                      <span className="absolute -left-3 -top-1.5 drop-shadow-[0_1px_2px_rgba(0,0,0,0.6)]" title={p.team.name}>
                        <Crest src={p.team.logo} size="md" />
                      </span>
                    )}
                    {p.rating != null && (
                      <span className={`nums absolute -bottom-1 -right-3 rounded-md px-1 py-px text-[11px] font-extrabold shadow ${ratingTone(p.rating)}`}>
                        {Number(p.rating).toFixed(1)}
                      </span>
                    )}
                  </span>
                  <span className="mt-1.5 max-w-full truncate rounded bg-black/55 px-1.5 py-0.5 text-[11px] font-semibold leading-tight text-white" title={p.name}>
                    {p.name.split(' ').slice(-1)[0]}
                  </span>
                </li>
              ))}
            </ul>
          ))}
        </div>
      </div>
    </Card>
  );
}

/** Números da época e da última jornada da liga, e a equipa da semana. */
export function LeagueExtras({ f }: { f: Fixture }) {
  const season = seasonFor(f.league.id);
  const res = useAsync(() => extra<LeagueX>({ kind: 'league', league: f.league.id, season }), [f.league.id, season]);
  const [view, setView] = useState<'season' | 'round'>('season');
  if (res.loading) return <Skeleton className="mt-5 h-40 rounded-xl" />;
  const x = res.data?.data;
  if (!x) return null;
  const round = x.round?.stats ? x.round : null;
  const s = view === 'round' && round ? round.stats! : x.stats;
  return (
    <>
      <Card icon="chart" title={`Números da liga · ${x.season}`}>
        {round && (
          <div className="mb-3">
            <Segmented
              label="Período"
              value={view}
              onChange={setView}
              options={[
                { value: 'season', label: 'Época' },
                { value: 'round', label: round.name },
              ]}
            />
          </div>
        )}
        <SummaryView s={s} />
      </Card>
      {x.round && x.round.totw.length > 0 && <TeamOfWeek r={x.round} />}
    </>
  );
}
