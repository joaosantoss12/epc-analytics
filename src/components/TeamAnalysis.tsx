import { useMemo, useState } from 'react';
import type { Fixture } from '../lib/football';
import { plainPct } from '../lib/format';
import { BUCKETS, goalDist, type GoalDist } from '../lib/goalTimes';
import type { LeagueModel, TeamForm } from '../lib/poisson';
import type { MatchStat } from '../lib/referees';
import { Icon, type IconName } from './Icon';
import { Crest } from './LogoSelect';
import { EmptyState, Segmented, Skeleton } from './ui';

type Side = 'home' | 'away';
const AXES = ['Domínio de jogo', 'Ataque', 'Eficiência', 'Defesa'] as const;
type Axis = (typeof AXES)[number];
const AXIS_HINT: Record<Axis, string> = {
  'Domínio de jogo': 'Parte dos remates à baliza e cantos do jogo que são da equipa',
  Ataque: 'Golos marcados por jogo face à média da liga',
  Eficiência: 'Golos por remate à baliza face à média da liga',
  Defesa: 'Golos sofridos por jogo face à média da liga (mais alto = sofre menos)',
};

interface Trait {
  title: string;
  text: string;
  icon: IconName;
  kind: 'good' | 'bad' | 'trend';
}
interface Profile {
  team: TeamForm;
  axes: Record<Axis, number>;
  traits: Trait[];
}

const clamp = (x: number) => Math.max(0, Math.min(100, x));
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

/** Remates à baliza e cantos a favor/contra de uma equipa na época (loja de estatísticas do servidor). */
function shotsOf(stats: MatchStat[], id: number) {
  let n = 0, sf = 0, sa = 0, kn = 0, kf = 0, ka = 0;
  for (const g of stats) {
    if (g.h !== id && g.a !== id) continue;
    const side = g.h === id ? 0 : 1;
    const other = 1 - side as 0 | 1;
    if (g.s) {
      n++;
      sf += g.s[side];
      sa += g.s[other];
    }
    if (g.k) {
      kn++;
      kf += g.k[side];
      ka += g.k[other];
    }
  }
  return { n, sf, sa, kn, kf, ka };
}

function profile(t: TeamForm, m: LeagueModel, stats: MatchStat[], leagueConv: number | null): Profile {
  const n = t.played || 1;
  const gfTotal = t.home.for + t.away.for;
  const gf = gfTotal / n;
  const ga = (t.home.against + t.away.against) / n;
  const avg = (m.avgHome + m.avgAway) / 2;
  const sh = shotsOf(stats, t.id);
  const shares = [sh.n >= 3 && sh.sf + sh.sa ? sh.sf / (sh.sf + sh.sa) : null, sh.kn >= 3 && sh.kf + sh.ka ? sh.kf / (sh.kf + sh.ka) : null].filter((x): x is number => x != null);
  // Sem estatísticas de remates: aproxima o domínio pela parte dos golos do jogo.
  const share = shares.length ? sum(shares) / shares.length : gf + ga ? gf / (gf + ga) : 0.5;
  const conv = sh.sf >= 10 ? gfTotal / sh.sf : null;

  const axes: Record<Axis, number> = {
    'Domínio de jogo': clamp(50 + (share - 0.5) * 250),
    Ataque: clamp((50 * gf) / avg),
    Eficiência: conv != null && leagueConv ? clamp((50 * conv) / leagueConv) : clamp(100 - (t.failedToScore / n) * 200),
    Defesa: clamp((50 * avg) / Math.max(ga, 0.3)),
  };

  const traits: Trait[] = [];
  if (t.played >= 4) {
    const r = (x: number) => x / n;
    const pts = t.form.reduce((a, x) => a + (x === 'W' ? 3 : x === 'D' ? 1 : 0), 0);
    const wins = t.form.filter((x) => x === 'W').length;
    if (gf >= avg * 1.25) traits.push({ title: 'Ataque forte', text: `Marca em média ${gf.toFixed(1)} golos por jogo`, icon: 'flame', kind: 'good' });
    if (gf <= avg * 0.75) traits.push({ title: 'Ataque pouco produtivo', text: `Marca só ${gf.toFixed(1)} golos por jogo`, icon: 'alert', kind: 'bad' });
    if (ga <= avg * 0.75) traits.push({ title: 'Defesa sólida', text: `Sofre em média ${ga.toFixed(1)} golos por jogo`, icon: 'lock', kind: 'good' });
    if (ga >= avg * 1.25) traits.push({ title: 'Defesa a sofrer', text: `Sofre em média ${ga.toFixed(1)} golos por jogo`, icon: 'alert', kind: 'bad' });
    if (t.form.length >= 4 && pts >= t.form.length * 2.4) traits.push({ title: 'Em boa forma', text: `${wins} vitórias nos últimos ${t.form.length} jogos`, icon: 'trophy', kind: 'good' });
    if (t.form.length >= 4 && pts <= t.form.length * 0.6) traits.push({ title: 'Má fase', text: `${pts} pontos nos últimos ${t.form.length} jogos`, icon: 'alert', kind: 'bad' });
    if (shares.length && share >= 0.58) traits.push({ title: 'Domina os jogos', text: `Fica com ${plainPct(share * 100)} dos remates à baliza e cantos`, icon: 'target', kind: 'good' });
    if (shares.length && share <= 0.42) traits.push({ title: 'Costuma ser dominada', text: `Só ${plainPct(share * 100)} dos remates à baliza e cantos são seus`, icon: 'alert', kind: 'bad' });
    if (conv != null && leagueConv && conv >= leagueConv * 1.3) traits.push({ title: 'Muito eficaz', text: `Precisa de ${(1 / conv).toFixed(1)} remates à baliza por golo`, icon: 'percent', kind: 'good' });
    if (conv != null && leagueConv && conv <= leagueConv * 0.7) traits.push({ title: 'Pouco eficaz', text: `Precisa de ${(1 / conv).toFixed(1)} remates à baliza por golo`, icon: 'percent', kind: 'bad' });
    if (r(t.cleanSheets) >= 0.4) traits.push({ title: 'Muitos jogos sem sofrer', text: `Baliza a zero em ${plainPct(r(t.cleanSheets) * 100)} dos jogos`, icon: 'lock', kind: 'good' });
    if (r(t.failedToScore) >= 0.35) traits.push({ title: 'Fica em branco com frequência', text: `Não marcou em ${plainPct(r(t.failedToScore) * 100)} dos jogos`, icon: 'alert', kind: 'bad' });
    if (r(t.over25) >= 0.6) traits.push({ title: 'Tendência acima de 2.5 golos', text: `Aconteceu em ${plainPct(r(t.over25) * 100)} dos jogos`, icon: 'chart', kind: 'trend' });
    if (r(t.over25) <= 0.35) traits.push({ title: 'Tendência abaixo de 2.5 golos', text: `Só ${plainPct(r(t.over25) * 100)} dos jogos tiveram 3 ou mais golos`, icon: 'chart', kind: 'trend' });
    if (r(t.btts) >= 0.6) traits.push({ title: 'Ambas marcam com frequência', text: `Aconteceu em ${plainPct(r(t.btts) * 100)} dos jogos`, icon: 'ball', kind: 'trend' });
    // Casa e fora: saldo de golos por jogo em cada lado.
    const hd = t.home.played >= 3 ? (t.home.for - t.home.against) / t.home.played : null;
    const ad = t.away.played >= 3 ? (t.away.for - t.away.against) / t.away.played : null;
    const sign = (x: number) => `${x > 0 ? '+' : ''}${x.toFixed(1)}`;
    if (hd != null && hd >= 0.7) traits.push({ title: 'Forte em casa', text: `Saldo de ${sign(hd)} golos por jogo em casa`, icon: 'trophy', kind: 'good' });
    if (ad != null && ad <= -0.7) traits.push({ title: 'Frágil fora de casa', text: `Saldo de ${sign(ad)} golos por jogo fora`, icon: 'alert', kind: 'bad' });
    if (ad != null && ad >= 0.5) traits.push({ title: 'Forte fora de casa', text: `Saldo de ${sign(ad)} golos por jogo fora`, icon: 'trophy', kind: 'good' });
    if (hd != null && hd <= -0.3) traits.push({ title: 'Frágil em casa', text: `Saldo de ${sign(hd)} golos por jogo em casa`, icon: 'alert', kind: 'bad' });
    // Equipa perto da média em tudo: mostra na mesma o eixo do radar mais alto e o mais baixo, para nunca ficar vazio.
    const ranked = AXES.map((ax) => [ax, axes[ax]] as const).sort((x, y) => y[1] - x[1]);
    const [best, worst] = [ranked[0], ranked[ranked.length - 1]];
    if (!traits.some((x) => x.kind === 'good') && best[1] > 52)
      traits.push({ title: BEST[best[0]][0], text: `${Math.round(best[1])} em 100 no radar · ${BEST[best[0]][1]}`, icon: BEST[best[0]][2], kind: 'good' });
    if (!traits.some((x) => x.kind === 'bad') && worst[1] < 48)
      traits.push({ title: WORST[worst[0]][0], text: `${Math.round(worst[1])} em 100 no radar · ${WORST[worst[0]][1]}`, icon: 'alert', kind: 'bad' });
  }
  // Até 6, com fortes e fracos intercalados para os dois lados aparecerem mesmo quando há muitos de um tipo.
  const good = traits.filter((x) => x.kind === 'good');
  const bad = traits.filter((x) => x.kind === 'bad');
  const trend = traits.filter((x) => x.kind === 'trend');
  const mixed = Array.from({ length: Math.max(good.length, bad.length) }, (_, i) => [good[i], bad[i]]).flat().filter((x): x is Trait => !!x);
  return { team: t, axes, traits: [...mixed.slice(0, 5), ...trend].slice(0, 6) };
}

/** Eixo mais alto do radar quando nada se destaca: título, explicação e ícone. */
const BEST: Record<Axis, [string, string, IconName]> = {
  'Domínio de jogo': ['Controla bem os jogos', 'mais remates e cantos do que os adversários', 'target'],
  Ataque: ['Ataque acima da média', 'marca mais do que a média da liga', 'flame'],
  Eficiência: ['Boa finalização', 'aproveita bem as ocasiões', 'percent'],
  Defesa: ['Defesa acima da média', 'sofre menos do que a média da liga', 'lock'],
};
/** Eixo mais baixo do radar quando nada se destaca. */
const WORST: Record<Axis, [string, string]> = {
  'Domínio de jogo': ['Cede a iniciativa', 'os adversários rematam e ganham mais cantos'],
  Ataque: ['Ataque abaixo da média', 'marca menos do que a média da liga'],
  Eficiência: ['Desperdiça ocasiões', 'precisa de muitos remates para marcar'],
  Defesa: ['Defesa abaixo da média', 'sofre mais do que a média da liga'],
};

const COLOR: Record<Side, { text: string; border: string; fill: string; stroke: string; dot: string }> = {
  home: { text: 'text-wait', border: 'border-l-wait', fill: 'fill-wait/20', stroke: 'stroke-wait', dot: 'bg-wait' },
  away: { text: 'text-amber', border: 'border-l-amber', fill: 'fill-amber/20', stroke: 'stroke-amber', dot: 'bg-amber' },
};
const KIND_TONE: Record<Trait['kind'], string> = { good: 'bg-win-soft text-win', bad: 'bg-loss-soft text-loss', trend: 'bg-white/[0.06] text-sub' };

/** Análise individual: radar com 4 eixos (0–100, 50 = média da liga) e pontos fortes/fracos de cada equipa. Usa o modelo já carregado e a loja de estatísticas do servidor. */
export function TeamAnalysis({ f, model, loading, stats }: { f: Fixture; model: LeagueModel | null; loading: boolean; stats: MatchStat[] }) {
  const res = useMemo(() => {
    if (!model) return null;
    const list = stats;
    const sot = sum(list.map((g) => (g.s ? g.s[0] + g.s[1] : 0)));
    const goals = sum([...model.teams.values()].map((t) => t.home.for + t.away.for));
    const leagueConv = sot >= 50 ? goals / sot : null;
    const h = model.teams.get(f.teams.home.id);
    const a = model.teams.get(f.teams.away.id);
    return h && a ? { home: profile(h, model, list, leagueConv), away: profile(a, model, list, leagueConv) } : null;
  }, [model, stats, f.teams.home.id, f.teams.away.id]);

  if (loading)
    return (
      <div className="space-y-3" role="status" aria-label="A preparar análise">
        <Skeleton className="mx-auto h-64 w-64 rounded-full" />
        <Skeleton className="h-16 rounded-xl" />
        <Skeleton className="h-16 rounded-xl" />
      </div>
    );
  if (!res)
    return (
      <EmptyState icon="chart" title="Sem dados suficientes">
        Ainda não há jogos desta época para analisar as duas equipas nesta competição.
      </EmptyState>
    );

  return (
    <div className="space-y-5">
      <section aria-labelledby="radar-title" className="rounded-2xl border border-line bg-white/[0.02] px-3 py-4">
        <h3 id="radar-title" className="sr-only">
          Comparação das equipas
        </h3>
        <Radar home={res.home.axes} away={res.away.axes} />
        <div className="mt-2 flex justify-center gap-5 text-sm">
          {(['home', 'away'] as const).map((s) => (
            <span key={s} className="inline-flex items-center gap-2">
              <span className={`h-3 w-3 rounded-[3px] ${COLOR[s].dot}`} />
              {res[s].team.name}
            </span>
          ))}
        </div>
        <dl className="mx-auto mt-4 grid max-w-md grid-cols-[1fr_auto_1fr] gap-x-3 gap-y-1.5 text-xs">
          {AXES.map((ax) => (
            <div key={ax} className="contents" title={AXIS_HINT[ax]}>
              <dd className={`nums text-right font-bold ${COLOR.home.text}`}>{Math.round(res.home.axes[ax])}</dd>
              <dt className="text-center text-sub">{ax}</dt>
              <dd className={`nums font-bold ${COLOR.away.text}`}>{Math.round(res.away.axes[ax])}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-3 text-center text-[11px] text-dim">Escala de 0 a 100, em que 50 é a média da liga nesta época.</p>
      </section>

      <GoalTiming f={f} stats={stats} />

      <section aria-labelledby="traits-title">
        <h3 id="traits-title" className="eyebrow">
          Pontos fortes e fracos
        </h3>
        <div className="mt-2 grid gap-4 md:grid-cols-2">
          {(['home', 'away'] as const).map((s) => (
            <div key={s}>
              <p className={`mb-2 flex items-center gap-2 text-xs font-bold uppercase tracking-wider ${COLOR[s].text}`}>
                <Crest src={res[s].team.logo} size="xs" />
                {res[s].team.name}
              </p>
              {res[s].traits.length === 0 ? (
                <p className="rounded-xl border border-dashed border-line px-3 py-3 text-xs text-dim">Sem nada que se destaque da média da liga.</p>
              ) : (
                <ul className="space-y-2">
                  {res[s].traits.map((t) => (
                    <li key={t.title} className={`flex items-center gap-3 rounded-xl border-l-[3px] bg-white/[0.03] px-3 py-2.5 ${COLOR[s].border}`}>
                      <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg ${KIND_TONE[t.kind]}`}>
                        <Icon name={t.icon} className="h-4 w-4" />
                      </span>
                      <span className="min-w-0">
                        <span className="block text-sm font-bold">{t.title}</span>
                        <span className="block text-[11px] text-sub">{t.text}</span>
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

// Intensidade da célula pela contagem face à maior do mesmo tipo (marcados ou sofridos) nas duas equipas; no tom
// mais forte o número passa a escuro para se ler.
const TONE = {
  scored: ['bg-win/15', 'bg-win/30', 'bg-win/50', 'bg-win/80 text-ink'],
  conceded: ['bg-loss/15', 'bg-loss/30', 'bg-loss/50', 'bg-loss/80 text-ink'],
} as const;
type Kind = keyof typeof TONE;
const ROWS: { kind: Kind; label: string }[] = [
  { kind: 'scored', label: 'Marcados' },
  { kind: 'conceded', label: 'Sofridos' },
];

/** O bloco que mais pesa nos golos de uma equipa (marcados ou sofridos), se pesar a sério: ≥ 30% de ≥ 6 golos. */
function highlight(d: GoalDist) {
  let best: { kind: Kind; i: number; share: number } | null = null;
  for (const { kind } of ROWS) {
    const xs = d[kind];
    const n = sum(xs);
    if (n < 6) continue;
    xs.forEach((x, i) => {
      if (x / n >= 0.3 && (!best || x / n > best.share)) best = { kind, i, share: x / n };
    });
  }
  return best as { kind: Kind; i: number; share: number } | null;
}

/**
 * Golos marcados e sofridos de cada equipa por blocos de 15', com todos os jogos da competição na época (minutos dos
 * golos da loja do servidor). Casa / Fora = só esses jogos das duas equipas; "Como neste jogo" = a da casa só em casa
 * e a de fora só fora.
 */
type GoalVenue = 'all' | 'home' | 'away' | 'venue';
const VENUE_NOTE: Record<GoalVenue, (s: 'home' | 'away') => string> = {
  all: () => '',
  home: () => ' em casa',
  away: () => ' fora',
  venue: (s) => (s === 'home' ? ' em casa' : ' fora'),
};

function GoalTiming({ f, stats }: { f: Fixture; stats: MatchStat[] }) {
  const [venue, setVenue] = useState<GoalVenue>('all');
  const sides = useMemo(
    () =>
      (['home', 'away'] as const).map((s) => ({
        s,
        team: f.teams[s],
        d: goalDist(stats, f.teams[s].id, venue === 'venue' ? s : venue),
      })),
    [stats, venue, f.teams],
  );
  const max = { scored: Math.max(1, ...sides.flatMap((x) => x.d.scored)), conceded: Math.max(1, ...sides.flatMap((x) => x.d.conceded)) };
  const tone = (kind: Kind, n: number) => (n ? TONE[kind][Math.min(3, Math.ceil((4 * n) / max[kind]) - 1)] : 'bg-white/[0.03] text-dim');
  const empty = sides.every((x) => !x.d.games);
  const few = !empty && sides.some((x) => x.d.games < 5);

  return (
    <section aria-labelledby="goal-timing-title" className="rounded-2xl border border-line bg-white/[0.02] px-3 py-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id="goal-timing-title" className="eyebrow">
          Distribuição dos golos
        </h3>
        <Segmented
          value={venue}
          onChange={setVenue}
          label="Jogos a contar"
          options={[
            { value: 'all', label: 'Todos' },
            { value: 'home', label: 'Casa' },
            { value: 'away', label: 'Fora' },
            { value: 'venue', label: 'Como neste jogo' },
          ]}
        />
      </div>
      {empty ? (
        <p className="mt-3 rounded-xl border border-dashed border-line px-3 py-3 text-xs text-dim">
          Ainda não há minutos dos golos destas equipas{venue !== 'all' ? ' nestes jogos' : ''}. A app vai buscá-los aos poucos, nas próximas atualizações da liga.
        </p>
      ) : (
        <>
          <table className="mt-3 w-full table-fixed border-separate border-spacing-1 text-center">
            <caption className="sr-only">Golos marcados e sofridos por blocos de 15 minutos</caption>
            <colgroup>
              <col className="w-[78px]" />
            </colgroup>
            <thead>
              <tr>
                <td />
                {BUCKETS.map((b) => (
                  <th key={b} scope="col" className="nums px-0 text-[10px] font-semibold text-dim">
                    {b}
                  </th>
                ))}
              </tr>
            </thead>
            {sides.map(({ s, team, d }) => {
              const hl = highlight(d);
              return (
                <tbody key={s}>
                  <tr>
                    <th colSpan={7} scope="rowgroup" className="pt-3 text-left font-normal">
                      <span className={`flex min-w-0 items-center gap-2 text-xs font-bold uppercase tracking-wider ${COLOR[s].text}`}>
                        <Crest src={team.logo} size="xs" />
                        <span className="truncate">{team.name}</span>
                        <span className="nums shrink-0 font-medium normal-case tracking-normal text-dim">
                          {d.games} {d.games === 1 ? 'jogo' : 'jogos'} da competição
                          {VENUE_NOTE[venue](s)}
                        </span>
                      </span>
                    </th>
                  </tr>
                  {ROWS.map(({ kind, label }) => (
                    <tr key={kind}>
                      <th scope="row" className="pr-1 text-left text-[11px] font-medium text-sub">
                        {label} <span className="nums font-bold text-fg">{sum(d[kind])}</span>
                      </th>
                      {d[kind].map((n, i) => (
                        <td key={i} className="p-0">
                          <span className={`nums grid h-8 place-items-center rounded-md text-xs font-semibold ${tone(kind, n)}`}>{n}</span>
                        </td>
                      ))}
                    </tr>
                  ))}
                  {hl && (
                    <tr>
                      <td colSpan={7} className="pb-1 text-left text-[11px] text-sub">
                        <span className="inline-flex items-center gap-1.5">
                          <Icon name="clock" className={`h-3.5 w-3.5 shrink-0 ${hl.kind === 'scored' ? 'text-win' : 'text-loss'}`} />
                          <span>
                            {hl.kind === 'scored' ? 'Marca' : 'Sofre'} <b className="nums text-fg">{plainPct(Math.round(hl.share * 100))}</b> dos golos entre {BUCKETS[hl.i]}
                          </span>
                        </span>
                      </td>
                    </tr>
                  )}
                </tbody>
              );
            })}
          </table>
          <p className="mt-2 text-[11px] text-dim">
            Contam todos os jogos da competição nesta época (com os minutos dos golos); os descontos entram no último bloco de cada parte.
            {few ? ' Amostra pequena: lê como tendência, não como regra.' : ''}
          </p>
        </>
      )}
    </section>
  );
}

/** Radar em losango: Domínio em cima, Ataque à direita, Eficiência em baixo, Defesa à esquerda. */
function Radar({ home, away }: { home: Record<Axis, number>; away: Record<Axis, number> }) {
  const C = 130;
  const R = 82;
  const dir: Record<Axis, [number, number]> = { 'Domínio de jogo': [0, -1], Ataque: [1, 0], Eficiência: [0, 1], Defesa: [-1, 0] };
  const pts = (v: (ax: Axis) => number) => AXES.map((ax) => `${C + dir[ax][0] * R * v(ax)},${C + dir[ax][1] * R * v(ax)}`).join(' ');
  const label: Record<Axis, { x: number; y: number; anchor: 'middle' | 'start' | 'end' }> = {
    'Domínio de jogo': { x: C, y: C - R - 12, anchor: 'middle' },
    Ataque: { x: C + R + 8, y: C + 4, anchor: 'start' },
    Eficiência: { x: C, y: C + R + 20, anchor: 'middle' },
    Defesa: { x: C - R - 8, y: C + 4, anchor: 'end' },
  };
  return (
    <svg viewBox="-40 0 340 260" className="mx-auto block h-auto w-full max-w-[340px]" role="img" aria-label="Radar de comparação das duas equipas">
      {[0.25, 0.5, 0.75, 1].map((k) => (
        <polygon key={k} points={pts(() => k)} className={`fill-none ${k === 0.5 ? 'stroke-white/20' : 'stroke-white/10'}`} strokeWidth={1} />
      ))}
      {AXES.map((ax) => (
        <line key={ax} x1={C} y1={C} x2={C + dir[ax][0] * R} y2={C + dir[ax][1] * R} className="stroke-white/10" />
      ))}
      <polygon points={pts((ax) => home[ax] / 100)} className={`${COLOR.home.fill} ${COLOR.home.stroke}`} strokeWidth={2} strokeLinejoin="round" />
      <polygon points={pts((ax) => away[ax] / 100)} className={`${COLOR.away.fill} ${COLOR.away.stroke}`} strokeWidth={2} strokeLinejoin="round" />
      {AXES.map((ax) => (
        <text key={ax} x={label[ax].x} y={label[ax].y} textAnchor={label[ax].anchor} className="fill-sub text-[11px] font-semibold">
          {ax}
        </text>
      ))}
    </svg>
  );
}
