import { useMemo, useState } from 'react';
import { isFinished, isLive, seasonFixtures, standings, type Fixture, type StandingRow, type StandingSplit } from '../lib/football';
import { useAsync } from '../lib/useAsync';
import { ApiNotice } from './ApiNotice';
import { Crest } from './LogoSelect';
import { EmptyState, Segmented, Skeleton } from './ui';
import { LeagueExtras } from './SmExtras';

type Venue = 'all' | 'home' | 'away';
type Res = 'W' | 'D' | 'L';
interface Row {
  rank: number;
  team: StandingRow['team'];
  s: StandingSplit;
  points: number;
  gd: number;
  zone: Zone | null;
  form: Res[];
}
interface Zone {
  key: string;
  label: string;
  /** Classes da caixa do lugar. */
  tone: string;
  /** Cor da barra à esquerda da linha. */
  bar: string;
}

/**
 * Zona a partir da descrição da fonte ("Champions League", "CONMEBOL Libertadores Qualifiers", "Relegation", …), com o
 * nome em PT. A cor dá-se depois, pela ordem na tabela (ver `withTones`), para zonas diferentes nunca ficarem iguais.
 */
function zoneOf(desc: string | null): Zone | null {
  if (!desc) return null;
  const d = desc.toLowerCase();
  const pre = /qualif|play-?off|preliminar/.test(d);
  const z = (key: string, label: string): Zone => ({ key, label, tone: '', bar: '' });
  if (d.includes('relegation')) return d.includes('play') ? z('rel-po', 'Play-off de descida') : z('rel', 'Descida');
  if (d.includes('champions')) return pre ? z('ucl-q', 'Pré-Champions') : z('ucl', 'Champions');
  if (d.includes('europa league')) return pre ? z('uel-q', 'Pré-Liga Europa') : z('uel', 'Liga Europa');
  if (d.includes('conference')) return pre ? z('uecl-q', 'Pré-Conference') : z('uecl', 'Conference');
  if (d.includes('libertadores')) return pre ? z('lib-q', 'Pré-Libertadores') : z('lib', 'Libertadores');
  if (d.includes('sudamericana')) return z('sud', 'Sul-Americana');
  if (d.includes('promotion')) return d.includes('play') ? z('up-po', 'Play-off de subida') : z('up', 'Subida');
  if (d.includes('championship')) return z('title', 'Fase de campeão');
  if (d.includes('play')) return z('po', 'Play-off');
  return z(d, desc);
}

/** Cores das zonas de cima, pela ordem em que aparecem (do 1.º lugar para baixo). */
const TOP_TONES: [string, string][] = [
  ['border-wait/60 bg-wait/20 text-wait', 'bg-wait'],
  ['border-sky-400/60 bg-sky-400/15 text-sky-300', 'bg-sky-400'],
  ['border-win/60 bg-win/15 text-win', 'bg-win'],
  ['border-amber/60 bg-amber/15 text-amber', 'bg-amber'],
  ['border-fuchsia-400/60 bg-fuchsia-400/15 text-fuchsia-300', 'bg-fuchsia-400'],
  ['border-teal-400/60 bg-teal-400/15 text-teal-300', 'bg-teal-400'],
];
const REL_TONE: [string, string] = ['border-loss/60 bg-loss/15 text-loss', 'bg-loss'];
const REL_PO_TONE: [string, string] = ['border-orange-400/60 bg-orange-400/15 text-orange-300', 'bg-orange-400'];

/** Dá a cada zona uma cor própria: descida a vermelho (play-off de descida a laranja), as outras pela ordem. */
function withTones<T extends { rank: number; zone: Zone | null }>(rows: T[]): T[] {
  const tone = new Map<string, [string, string]>();
  for (const r of [...rows].sort((a, b) => a.rank - b.rank)) {
    const k = r.zone?.key;
    if (!k || tone.has(k)) continue;
    tone.set(k, k === 'rel' ? REL_TONE : k === 'rel-po' ? REL_PO_TONE : TOP_TONES[[...tone.keys()].filter((x) => x !== 'rel' && x !== 'rel-po').length % TOP_TONES.length]);
  }
  return rows.map((r) => (r.zone ? { ...r, zone: { ...r.zone, tone: tone.get(r.zone.key)![0], bar: tone.get(r.zone.key)![1] } } : r));
}

const RES_TONE: Record<Res, string> = { W: 'bg-win-soft text-win', D: 'bg-amber-soft text-amber', L: 'bg-loss-soft text-loss' };
const RES_LABEL: Record<Res, [string, string]> = { W: ['V', 'Vitória'], D: ['E', 'Empate'], L: ['D', 'Derrota'] };

function Form({ form }: { form: Res[] }) {
  return (
    <span className="flex gap-0.5">
      {form.map((r, i) => (
        <span key={i} title={RES_LABEL[r][1]} aria-label={RES_LABEL[r][1]} className={`grid h-4 w-4 place-items-center rounded-[4px] text-[9px] font-bold ${RES_TONE[r]}`}>
          {RES_LABEL[r][0]}
        </span>
      ))}
    </span>
  );
}

/** Últimos 5 resultados de cada equipa (do mais antigo para o mais recente), opcionalmente só em casa ou só fora. */
function formOf(fixtures: Fixture[], venue: Venue) {
  const out = new Map<number, Res[]>();
  const done = fixtures.filter(isFinished).sort((a, b) => a.fixture.timestamp - b.fixture.timestamp);
  for (const f of done) {
    const h = f.goals.home ?? 0;
    const a = f.goals.away ?? 0;
    for (const [id, gf, ga, side] of [
      [f.teams.home.id, h, a, 'home'],
      [f.teams.away.id, a, h, 'away'],
    ] as const) {
      if (venue !== 'all' && venue !== side) continue;
      const xs = out.get(id) ?? [];
      xs.push(gf > ga ? 'W' : gf < ga ? 'L' : 'D');
      out.set(id, xs);
    }
  }
  for (const [id, xs] of out) out.set(id, xs.slice(-5));
  return out;
}

/** Tabela da liga com as duas equipas do jogo em destaque. Geral usa a classificação oficial; Casa/Fora reordena pelos jogos nesse campo. */
export function LeagueTable({ f }: { f: Fixture }) {
  const home = f.teams.home.id;
  const away = f.teams.away.id;
  // Com o jogo a decorrer, a tabela ao vivo (conta os resultados do momento).
  const live = isLive(f);
  const table = useAsync(() => standings(f.league.id, live), [f.league.id, live]);
  // Mesmo pedido que o modelo da Previsão (já em memória quando se vem de lá).
  const games = useAsync(() => seasonFixtures(f.league.id), [f.league.id]);
  const [venue, setVenue] = useState<Venue>('all');

  const groups = table.data?.response[0]?.league.standings ?? [];
  const group = groups.find((g) => g.some((r) => r.team.id === home || r.team.id === away)) ?? groups[0] ?? [];

  const rows = useMemo<Row[]>(() => {
    const form = formOf(games.data?.response ?? [], venue);
    if (venue === 'all')
      return withTones(group.map((r) => ({ rank: r.rank, team: r.team, s: r.all, points: r.points, gd: r.goalsDiff, zone: zoneOf(r.description), form: form.get(r.team.id) ?? [] })));
    return group
      .map((r) => {
        const s = r[venue];
        return { rank: 0, team: r.team, s, points: s.win * 3 + s.draw, gd: s.goals.for - s.goals.against, zone: null, form: form.get(r.team.id) ?? [] };
      })
      .sort((a, b) => b.points - a.points || b.gd - a.gd || b.s.goals.for - a.s.goals.for)
      .map((r, i) => ({ ...r, rank: i + 1 }));
  }, [group, games.data, venue]);

  if (table.loading)
    return (
      <div className="space-y-3" role="status" aria-label="A carregar tabela">
        <div className="grid grid-cols-2 gap-3">
          <Skeleton className="h-36 rounded-2xl" />
          <Skeleton className="h-36 rounded-2xl" />
        </div>
        <Skeleton className="h-96 rounded-2xl" />
      </div>
    );

  const h = rows.find((r) => r.team.id === home);
  const a = rows.find((r) => r.team.id === away);
  const zones = venue === 'all' ? [...new Map(rows.filter((r) => r.zone).map((r) => [r.zone!.key, r.zone!])).values()] : [];

  return (
    <div className="space-y-4">
      <ApiNotice error={table.data?.error} stale={table.data?.stale} />
      {live && rows.length > 0 && (
        <p className="flex items-center gap-1.5 text-xs font-semibold text-win">
          <span className="h-2 w-2 animate-pulse rounded-full bg-win" /> Tabela ao vivo, com os resultados deste momento
        </p>
      )}
      {rows.length === 0 ? (
        <EmptyState icon="list" title="Sem tabela">
          Esta competição não tem classificação (ex.: eliminatórias) ou ainda não começou.
        </EmptyState>
      ) : (
        <>
          <Segmented
            label="Tabela"
            value={venue}
            onChange={setVenue}
            options={[
              { value: 'all', label: 'Geral', icon: 'list' },
              { value: 'home', label: 'Casa', icon: 'home' },
              { value: 'away', label: 'Fora', icon: 'send' },
            ]}
          />

          {h && a && (
            <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 sm:gap-3">
              <TeamCard r={h} side="home" />
              <div className="text-center">
                <span className="nums mx-auto grid h-9 w-9 place-items-center rounded-full border border-line bg-white/[0.05] text-sm font-extrabold">{Math.abs(h.points - a.points)}</span>
                <p className="mt-1 text-[9px] font-bold uppercase tracking-wider text-dim">{Math.abs(h.points - a.points) === 1 ? 'Ponto' : 'Pontos'}</p>
              </div>
              <TeamCard r={a} side="away" />
            </div>
          )}

          <div className="overflow-x-auto rounded-2xl border border-line">
            <table className="w-full min-w-[520px] text-sm">
              <thead>
                <tr className="border-b border-line text-[10px] font-bold uppercase tracking-wider text-dim">
                  <th className="w-10 py-2.5 pl-3 text-left">#</th>
                  <th className="py-2.5 text-left">Equipa</th>
                  <th className="hidden py-2.5 text-center sm:table-cell">Forma</th>
                  <th className="w-8 py-2.5 text-center">J</th>
                  <th className="w-8 py-2.5 text-center">V</th>
                  <th className="w-8 py-2.5 text-center">E</th>
                  <th className="w-8 py-2.5 text-center">D</th>
                  <th className="w-14 py-2.5 text-center">Golos</th>
                  <th className="w-10 py-2.5 text-center">DG</th>
                  <th className="w-12 py-2.5 pr-3 text-right">Pts</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => {
                  const mine = r.team.id === home ? 'home' : r.team.id === away ? 'away' : null;
                  // Linha tracejada quando muda de zona (Champions → Liga Europa → … → Descida).
                  const edge = i > 0 && (rows[i - 1].zone?.key ?? '') !== (r.zone?.key ?? '');
                  return (

                      <tr
                        key={r.team.id}
                        className={`${edge ? 'border-t border-dashed border-white/15' : i > 0 ? 'border-t border-line' : ''} ${
                          mine === 'home' ? 'bg-wait-soft' : mine === 'away' ? 'bg-amber-soft' : ''
                        }`}
                      >
                        <td className="relative py-2 pl-3">
                          {r.zone && <span aria-hidden className={`absolute inset-y-1 left-0 w-[3px] rounded-r ${r.zone.bar}`} />}
                          <span className={`nums grid h-6 w-6 place-items-center rounded-md border text-[11px] font-bold ${r.zone ? r.zone.tone : 'border-transparent text-sub'}`} title={r.zone?.label}>
                            {r.rank}
                          </span>
                        </td>
                        <td className="py-2">
                          <span className="flex min-w-0 items-center gap-2">
                            <Crest src={r.team.logo} size="xs" />
                            <span className={`truncate ${mine ? 'font-bold text-fg' : 'font-medium'}`}>{r.team.name}</span>
                          </span>
                        </td>
                        <td className="hidden py-2 sm:table-cell">
                          <span className="flex justify-center">
                            <Form form={r.form} />
                          </span>
                        </td>
                        <td className="nums py-2 text-center text-sub">{r.s.played}</td>
                        <td className="nums py-2 text-center">{r.s.win}</td>
                        <td className="nums py-2 text-center">{r.s.draw}</td>
                        <td className="nums py-2 text-center">{r.s.lose}</td>
                        <td className="nums py-2 text-center text-sub">
                          {r.s.goals.for}:{r.s.goals.against}
                        </td>
                        <td className={`nums py-2 text-center font-semibold ${r.gd > 0 ? 'text-win' : r.gd < 0 ? 'text-loss' : 'text-sub'}`}>
                          {r.gd > 0 ? '+' : ''}
                          {r.gd}
                        </td>
                        <td className="nums py-2 pr-3 text-right font-extrabold">{r.points}</td>
                      </tr>

                  );
                })}
              </tbody>
            </table>
          </div>

          {zones.length > 0 && (
            <ul className="flex flex-wrap gap-x-4 gap-y-1.5 text-[11px] text-sub">
              {zones.map((z) => (
                <li key={z.key} className="inline-flex items-center gap-1.5">
                  <span className={`h-3 w-3 rounded-[3px] border ${z.tone}`} />
                  {z.label}
                </li>
              ))}
            </ul>
          )}
          {venue !== 'all' && <p className="text-[11px] text-dim">Ordenada pelos pontos só nos jogos {venue === 'home' ? 'em casa' : 'fora'}; a forma também conta só esses jogos.</p>}
        </>
      )}
      <LeagueExtras f={f} />
    </div>
  );
}

function TeamCard({ r, side }: { r: Row; side: 'home' | 'away' }) {
  const home = side === 'home';
  return (
    <div className={`min-w-0 rounded-2xl border border-line border-t-2 bg-white/[0.03] px-3 py-3 sm:px-4 ${home ? 'border-t-wait' : 'border-t-amber'}`}>
      <p className="flex min-w-0 items-center gap-2">
        <Crest src={r.team.logo} size="sm" />
        <span className="truncate text-sm font-bold">{r.team.name}</span>
      </p>
      <div className="mt-2 flex items-end justify-between gap-2">
        <p className={`nums text-3xl font-extrabold leading-none ${home ? 'text-wait' : 'text-amber'}`}>
          {r.rank}
          <span className="text-base">º</span>
        </p>
        <p className="nums text-right text-lg font-bold leading-none">
          {r.points} <span className="text-xs font-medium text-dim">pts</span>
        </p>
      </div>
      <div className="nums mt-1.5 flex items-center justify-between gap-2 text-[11px] text-dim">
        <span>
          {r.s.win}V {r.s.draw}E {r.s.lose}D
        </span>
        <span className={`font-semibold ${r.gd > 0 ? 'text-win' : r.gd < 0 ? 'text-loss' : 'text-sub'}`}>
          DG {r.gd > 0 ? '+' : ''}
          {r.gd}
        </span>
      </div>
      {r.form.length > 0 && (
        <div className="mt-2.5">
          <Form form={r.form} />
        </div>
      )}
      {r.zone && <span className={`mt-2 inline-block rounded-md border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${r.zone.tone}`}>{r.zone.label}</span>}
    </div>
  );
}
