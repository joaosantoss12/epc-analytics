import { useEffect, useRef, useState, type ReactNode } from 'react';
import { football, isLive, kickoffAt, type Fixture } from '../lib/football';
import { fotmobMatch, type FmMatch } from '../lib/fotmob';
import { useAsync } from '../lib/useAsync';
import { BlockedGlyph, CardGlyph, CornerGlyph, GoalGlyph, OffGlyph, OnGlyph, PenMissGlyph, PostGlyph } from './Glyphs';
import { Icon } from './Icon';
import { LivePitch } from './LivePitch';

// Momentum: pressão 0–100 por minuto, a barra vai para o lado de quem pressiona.
// Fonte principal: a curva de momentum do FotMob. Sem ela, calcula-se pelos lances da ESPN (remates, cantos, faltas…).
// Os marcadores e o campo usam os lances da ESPN ou, em falta, os remates e eventos do FotMob.
// Tudo pelo nosso servidor, sem gastar a quota da API-Football. Sem dados reais não se desenha nada (nada de estimativas).

const HOME = 'bg-amber';
const AWAY = 'bg-wait';

type Side = 'h' | 'a';
/** Lance como vem do servidor (ESPN). */
interface Play {
  m: number;
  x: number;
  side: Side;
  k: string;
  att?: boolean;
  who?: string;
  who2?: string;
  pos?: [number, number];
  to?: [number, number];
}
export interface EspnData {
  event: string;
  state: string;
  plays: Play[];
}

type Kind = 'goal' | 'pen-miss' | 'on' | 'post' | 'off' | 'blocked' | 'corner' | 'offside' | 'foul-att' | 'foul' | 'yellow' | 'red';

function kindOf(k: string): Kind | null {
  if (/^(goal|own-goal)/.test(k) || (k.startsWith('penalty') && k.includes('scored'))) return 'goal';
  if (k.startsWith('penalty')) return 'pen-miss';
  if (k === 'shot-on-target') return 'on';
  if (k === 'shot-hit-woodwork') return 'post';
  if (k === 'shot-off-target') return 'off';
  if (k === 'shot-blocked') return 'blocked';
  if (k === 'corner-awarded') return 'corner';
  if (k === 'offside') return 'offside';
  if (k === 'foul') return 'foul';
  if (k === 'yellow-card') return 'yellow';
  if (k === 'red-card') return 'red';
  return null;
}

/** Peso de cada lance na pressão (0–1). Os cartões não contam, tal como no CheckMomentum. */
const WEIGHT: Record<Kind, number> = {
  goal: 1, 'pen-miss': 0.8, on: 0.6, post: 0.6, off: 0.35, blocked: 0.3, corner: 0.3, 'foul-att': 0.18, offside: 0.12, foul: 0.05, yellow: 0, red: 0,
};

interface Ev {
  m: number;
  x: number;
  side: Side;
  kind: Kind;
  who?: string;
}

/** Lances da ESPN → eventos. Numa falta, a pressão é de quem a sofre. */
function fromEspn(plays: Play[]): Ev[] {
  const out: Ev[] = [];
  for (const p of plays) {
    const kind = kindOf(p.k);
    if (!kind) continue;
    if (kind === 'foul') out.push({ m: p.m, x: p.x, side: p.side === 'h' ? 'a' : 'h', kind: p.att ? 'foul-att' : 'foul' });
    else out.push({ m: p.m, x: p.x, side: p.side, kind, who: p.who });
  }
  return out;
}

/** Remates do FotMob como lances (já vêm do ponto de vista de quem ataca, como os da ESPN). */
export function fmPlays(fm: FmMatch): Play[] {
  return fm.shots.map((s) => ({
    m: s.m,
    x: s.x,
    side: s.side,
    k: s.t === 'Goal' ? 'goal' : s.t === 'Post' ? 'shot-hit-woodwork' : s.blocked ? 'shot-blocked' : s.on ? 'shot-on-target' : 'shot-off-target',
    who: s.who,
    pos: [(s.pos[0] / 105) * 100, (s.pos[1] / 68) * 100] as [number, number],
  }));
}

/** Marcadores a partir do FotMob: remates do mapa de remates, golos (também autogolos) e cartões dos eventos. */
function fromFotmob(fm: FmMatch): Ev[] {
  const out: Ev[] = fromEspn(fmPlays(fm).filter((p) => p.k !== 'goal'));
  for (const e of fm.events) {
    if (e.type === 'goal') out.push({ m: e.m, x: e.x, side: e.side, kind: 'goal', who: e.who });
    if (e.type === 'card') out.push({ m: e.m, x: e.x, side: e.side, kind: /red/i.test(e.card ?? '') ? 'red' : 'yellow', who: e.who });
  }
  return out;
}

/** Barras a partir da curva do FotMob. Os descontos vêm comprimidos num ponto (45.5, 90.75…) que vale para todos eles. */
function curveBars(curve: [number, number][], slots: Slot[], now: number) {
  const exact = new Map(curve.map(([m, v]) => [m, v]));
  return slots.map((s, i) => {
    if (i > now) return null;
    const v = s.x ? (curve.find(([m]) => m > s.m && m < s.m + 1)?.[1] ?? exact.get(s.m)) : exact.get(s.m);
    if (v == null) return null;
    return { h: Math.max(v, 0), a: Math.max(-v, 0), net: v };
  });
}

/** Pedido dos lances (mesmos parâmetros em todo o lado, para partilhar a cache). */
export const espnMomentum = (f: Fixture) =>
  football<EspnData>('espn/momentum', { fixture: f.fixture.id, ts: kickoffAt(f), home: f.teams.home.name, away: f.teams.away.name, league: f.league.id });

/** Pressão ofensiva somada (pesos do momentum) de cada lado entre os minutos `from` e `to`. */
export function threat(plays: Play[], from: number, to: number) {
  const out = { h: 0, a: 0 };
  for (const e of fromEspn(plays)) if (e.m > from && e.m <= to) out[e.side] += WEIGHT[e.kind];
  return out;
}

// --- Eixo do tempo: um slot por minuto jogado, descontos incluídos -----------------------------------

interface Slot {
  m: number;
  x: number;
  label: string;
}

function buildSlots(evs: Ev[], f: Fixture) {
  const extra = (m: number) => Math.min(15, Math.max(0, ...evs.filter((e) => e.m === m).map((e) => e.x)));
  const status = f.fixture.status.short;
  const et = evs.some((e) => e.m > 90) || ['ET', 'BT', 'P', 'AET', 'PEN'].includes(status);
  const slots: Slot[] = [];
  const half = (from: number, to: number) => {
    for (let m = from; m <= to; m++) slots.push({ m, x: 0, label: `${m}'` });
    for (let x = 1; x <= extra(to); x++) slots.push({ m: to, x, label: `${to}'+${x}` });
  };
  half(1, 45);
  half(46, 90);
  if (et) half(91, 105), half(106, 120);
  const index = new Map(slots.map((s, i) => [`${s.m}+${s.x}`, i]));
  const at = (m: number, x: number) => index.get(`${m}+${Math.min(x, extra(m))}`) ?? index.get(`${Math.min(m, slots[slots.length - 1].m)}+0`) ?? slots.length - 1;
  return { slots, at, extra };
}

function pressure(evs: Ev[], slots: Slot[], at: (m: number, x: number) => number, now: number) {
  const placed = evs.map((e) => ({ ...e, i: at(e.m, e.x) }));
  return slots.map((_, i) => {
    if (i > now) return null;
    // Combina os lances como probabilidades: nunca passa de 100 e um golo chega lá sozinho.
    const side = (s: Side) => {
      let calm = 1;
      for (const e of placed) {
        if (e.side !== s) continue;
        // Só conta o que já aconteceu: a pressão sobe no minuto do lance e vai caindo depois.
        const dt = i - e.i;
        if (dt < 0) continue;
        const k = Math.exp(-dt / 2.5);
        calm *= 1 - WEIGHT[e.kind] * k;
      }
      return (1 - calm) * 100;
    };
    const h = side('h');
    const a = side('a');
    const goal = placed.find((e) => e.i === i && e.kind === 'goal');
    return { h, a, net: goal ? (goal.side === 'h' ? 100 : -100) : h - a };
  });
}

// --- Componente ---------------------------------------------------------------------------------

export function Momentum({ f }: { f: Fixture }) {
  const live = isLive(f);
  const espn = useAsync(() => espnMomentum(f), [f.fixture.id]);
  const fm = useAsync(() => fotmobMatch(f), [f.fixture.id]);
  // Ao vivo, os lances atualizam a cada minuto (o servidor guarda 60 s em cache).
  useEffect(() => {
    if (!live) return;
    const t = setInterval(() => {
      espn.reload();
      fm.reload();
    }, 65_000);
    return () => clearInterval(t);
  }, [live, espn.reload, fm.reload]);

  if ((espn.loading && !espn.data) || (fm.loading && !fm.data)) return <div className="card mb-4 h-64 animate-pulse" aria-label="A carregar momentum" />;

  const data = espn.data?.response[0];
  const fmd = fm.data?.response[0];
  const curve = fmd?.momentum.length ? fmd.momentum : null;
  // Lances para o campo e para os marcadores: ESPN se houver, senão os remates do FotMob.
  const plays = data?.plays.length ? data.plays : fmd ? fmPlays(fmd) : [];
  if (!plays.length && !curve)
    return (
      <section className="card mb-4 p-4" aria-label="Momentum do jogo">
        <p className="flex items-start gap-2 text-sm text-sub">
          <Icon name="info" className="mt-0.5 h-4 w-4 shrink-0 text-dim" />
          <span>
            <b className="font-semibold text-fg">Momentum indisponível.</b>{' '}
            {data || fmd ? 'Ainda não há lances registados neste jogo.' : 'Nem o FotMob nem a ESPN têm lances deste jogo. É comum em taças e ligas secundárias.'}
          </span>
        </p>
        <QuickStats f={f} evs={null} />
      </section>
    );
  const evs = data?.plays.length ? fromEspn(data.plays) : fmd ? fromFotmob(fmd) : [];
  const { slots, at, extra } = buildSlots(evs, f);
  const lastEv = Math.max(0, ...evs.map((e) => at(e.m, e.x)), ...(curve ?? []).map(([m]) => at(Math.floor(m), m % 1 ? 1 : 0)));
  const elapsed = f.fixture.status.elapsed ?? 0;
  const now = live ? Math.max(lastEv, at(elapsed, f.fixture.status.short === 'HT' ? 99 : (f.fixture.status.extra ?? 0))) : slots.length - 1;
  const bars = curve ? curveBars(curve, slots, now) : pressure(evs, slots, at, now);

  const pct = (i: number) => `${(i / slots.length) * 100}%`;
  const ticks = [15, 30, 45, 60, 75, 90, ...(slots.some((s) => s.m > 90) ? [105, 120] : [])];

  // Domínio: soma da pressão de cada minuto, a favor de quem pressiona ou em equilíbrio.
  const dom = { h: 0, e: 0, a: 0 };
  for (const b of bars) {
    if (!b) continue;
    const mag = Math.max(b.h, b.a);
    if (Math.abs(b.net) < 12) dom.e += mag;
    else if (b.net > 0) dom.h += mag;
    else dom.a += mag;
  }
  const domTotal = dom.h + dom.e + dom.a;

  const segments = Array.from({ length: slots.some((s) => s.m > 90) ? 8 : 6 }, (_, k) => {
    const from = k * 15;
    let h = 0;
    let a = 0;
    bars.forEach((b, i) => {
      const m = slots[i].m;
      if (!b || m <= from || m > from + 15) return;
      h += Math.max(b.net, 0);
      a += Math.max(-b.net, 0);
    });
    return { from, h, a };
  });

  const marks = evs.filter((e) => MARK[e.kind]);

  return (
    <>
    <LivePitch f={f} plays={plays} live={live} />
    <section className="card mb-4 p-4" aria-label="Momentum do jogo">
      <div className="mb-3 flex items-center gap-2 text-xs">
        <span className={`h-2 w-2 shrink-0 rounded-full ${HOME}`} />
        <span className="truncate font-semibold text-fg">{f.teams.home.name}</span>
        <span className="mx-auto shrink-0 text-[11px] font-semibold uppercase tracking-wider text-sub">
          Momentum{live && <span className="nums ml-1.5 text-win">· {slots[Math.min(now, slots.length - 1)].label}</span>}
        </span>
        <span className="truncate text-right font-semibold text-fg">{f.teams.away.name}</span>
        <span className={`h-2 w-2 shrink-0 rounded-full ${AWAY}`} />
      </div>

      <Lane evs={marks.filter((e) => e.side === 'h')} pos={(e) => (at(e.m, e.x) + 0.5) / slots.length} up />

      <div className="relative h-32 overflow-hidden rounded-lg bg-white/[0.02]" role="img" aria-label={describe(f, dom, domTotal)}>
        {[45, 90, 105].map((m) => slots.some((s) => s.m > m) && (
          <div key={m} className="absolute inset-y-0 w-px border-l border-dashed border-white/15" style={{ left: pct(at(m, extra(m)) + 1) }} />
        ))}
        {live && now < slots.length - 1 && (
          <div className="absolute inset-y-0 right-0 bg-[repeating-linear-gradient(135deg,transparent_0_6px,rgba(255,255,255,0.025)_6px_12px)]" style={{ left: pct(now + 1) }} />
        )}
        <div className="absolute inset-x-0 top-1/2 h-px bg-line" />
        {marks
          .filter((e) => e.kind === 'goal')
          .map((e, i) => (
            <div key={i} className="absolute inset-y-0 w-px -translate-x-1/2 bg-win/40" style={{ left: `${((at(e.m, e.x) + 0.5) / slots.length) * 100}%` }} />
          ))}
        <div className="absolute inset-0 flex">
          {bars.map((b, i) => {
            const v = b ? Math.abs(b.net) : 0;
            return (
              <div key={i} className="relative flex-1" title={b ? `${slots[i].label} · ${f.teams.home.name} ${Math.round(b.h)} · ${f.teams.away.name} ${Math.round(b.a)}` : undefined}>
                {v >= 2 && (
                  <span
                    className={`absolute inset-x-[12%] ${b!.net > 0 ? `bottom-1/2 rounded-t-[2px] ${HOME}` : `top-1/2 rounded-b-[2px] ${AWAY}`}`}
                    style={{ height: `${(v / 100) * 48}%`, opacity: 0.3 + (v / 100) * 0.7 }}
                  />
                )}
              </div>
            );
          })}
        </div>
        {live && <div className="absolute inset-y-0 w-0.5 bg-win/70" style={{ left: pct(now + 1) }} />}
      </div>

      <Lane evs={marks.filter((e) => e.side === 'a')} pos={(e) => (at(e.m, e.x) + 0.5) / slots.length} />

      <div className="nums relative mt-1 h-4 text-[10px] text-dim">
        {ticks.map((m) => {
          const plus = m % 45 === 0 || m === 105 || m === 120 ? extra(m) : 0;
          return (
            <span key={m} className="absolute -translate-x-1/2 whitespace-nowrap" style={{ left: pct(at(m, 0) + 1) }}>
              {m}'{plus > 0 && <span className="text-sub"> +{plus}</span>}
            </span>
          );
        })}
      </div>

      {domTotal > 0 && (
        <div className="mt-4">
          <div className="mb-1.5 flex justify-between text-[11px] font-semibold">
            <span className="nums text-amber">{Math.round((dom.h / domTotal) * 100)}%</span>
            <span className="text-[10px] font-medium uppercase tracking-wider text-sub">
              Domínio · equilíbrio <span className="nums">{Math.round((dom.e / domTotal) * 100)}%</span>
            </span>
            <span className="nums text-wait">{Math.round((dom.a / domTotal) * 100)}%</span>
          </div>
          <div className="flex h-2 overflow-hidden rounded-full bg-white/[0.06]">
            <span className={HOME} style={{ width: `${(dom.h / domTotal) * 100}%` }} />
            <span className="bg-white/20" style={{ width: `${(dom.e / domTotal) * 100}%` }} />
            <span className={AWAY} style={{ width: `${(dom.a / domTotal) * 100}%` }} />
          </div>
        </div>
      )}

      <div className="mt-3 grid gap-1.5" style={{ gridTemplateColumns: `repeat(${segments.length}, minmax(0, 1fr))` }}>
        {segments.map((s) => {
          const total = s.h + s.a;
          const hp = total ? (s.h / total) * 100 : 50;
          return (
            <div key={s.from} title={total ? `${s.from}–${s.from + 15}': ${Math.round(hp)}% / ${Math.round(100 - hp)}%` : undefined}>
              <div className="flex h-1.5 overflow-hidden rounded-full bg-white/[0.06]">
                {total > 1 && (
                  <>
                    <span className={HOME} style={{ width: `${hp}%` }} />
                    <span className={AWAY} style={{ width: `${100 - hp}%` }} />
                  </>
                )}
              </div>
              <span className="nums mt-1 block text-center text-[10px] text-dim">
                {s.from}–{s.from + 15}
              </span>
            </div>
          );
        })}
      </div>

      <QuickStats f={f} evs={evs} />

      <ul className="mt-3 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-dim" aria-label="Legenda">
        {(Object.keys(MARK) as Kind[])
          .filter((k) => ['goal', 'on', 'off', 'corner'].includes(k) || marks.some((e) => e.kind === k))
          .map((k) => (
          <li key={k} className="flex items-center gap-1.5">
            {MARK[k]!.glyph}
            {MARK[k]!.label}
          </li>
        ))}
      </ul>

      <p className="mt-2 flex items-start gap-1.5 text-[11px] leading-snug text-dim">
        <Icon name="info" className="mt-px h-3 w-3 shrink-0" />
        {curve
          ? `Momentum do FotMob (pressão de cada equipa minuto a minuto). Marcadores: ${data?.plays.length ? 'ESPN' : 'FotMob'}.`
          : 'Pressão calculada a partir dos remates, cantos e faltas no ataque já ocorridos (lances: ESPN). Golo = 100.'}
      </p>
    </section>
    </>
  );
}

// --- Marcadores ---------------------------------------------------------------------------------
/** Glifo, nome, largura em px e prioridade (os mais importantes ficam colados ao gráfico). */
const MARK: Partial<Record<Kind, { glyph: ReactNode; label: string; size: number; rank: number }>> = {
  goal: { glyph: <GoalGlyph />, label: 'Golo', size: 15, rank: 0 },
  red: { glyph: <CardGlyph red />, label: 'Vermelho', size: 9, rank: 1 },
  'pen-miss': { glyph: <PenMissGlyph />, label: 'Penálti falhado', size: 12, rank: 1 },
  yellow: { glyph: <CardGlyph />, label: 'Amarelo', size: 9, rank: 2 },
  on: { glyph: <OnGlyph />, label: 'Remate à baliza', size: 12, rank: 3 },
  post: { glyph: <PostGlyph />, label: 'Bola no poste', size: 12, rank: 3 },
  off: { glyph: <OffGlyph />, label: 'Remate fora', size: 11, rank: 4 },
  blocked: { glyph: <BlockedGlyph />, label: 'Remate bloqueado', size: 11, rank: 4 },
  corner: { glyph: <CornerGlyph />, label: 'Canto', size: 12, rank: 5 },
};

const ROW = 15; // altura de cada fila de marcadores (px)
const MAX_ROWS = 4;

/**
 * Faixa de marcadores por cima (casa) ou por baixo (fora). Cada lance vai para a primeira fila (a contar do
 * gráfico) onde não toca noutro, medido em píxeis reais: nada se sobrepõe, seja qual for a largura do ecrã.
 */
function Lane({ evs, pos, up }: { evs: Ev[]; pos: (e: Ev) => number; up?: boolean }) {
  const [ref, width] = useWidth();
  const rows: { x: number; r: number }[][] = [];
  const placed = [...evs]
    .sort((a, b) => MARK[a.kind]!.rank - MARK[b.kind]!.rank || pos(a) - pos(b))
    .map((e) => {
      const x = pos(e) * width;
      const r = MARK[e.kind]!.size / 2 + 1;
      let row = rows.findIndex((list) => list.every((o) => Math.abs(o.x - x) >= o.r + r));
      if (row === -1) row = Math.min(rows.length, MAX_ROWS - 1);
      (rows[row] ??= []).push({ x, r });
      return { e, row };
    });
  return (
    <div ref={ref} className="relative" style={{ height: Math.max(1, rows.length) * ROW + 4 }} aria-hidden>
      {width > 0 &&
        placed.map(({ e, row }, i) => (
          <span
            key={i}
            className="absolute flex -translate-x-1/2 items-center justify-center drop-shadow-[0_1px_1px_rgba(0,0,0,0.6)]"
            style={{ left: `${pos(e) * 100}%`, height: ROW, [up ? 'bottom' : 'top']: 2 + row * ROW }}
            title={`${e.m}'${e.x ? `+${e.x}` : ''} · ${MARK[e.kind]!.label}${e.who ? ` · ${e.who}` : ''}`}
          >
            {MARK[e.kind]!.glyph}
          </span>
        ))}
    </div>
  );
}

function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, width] as const;
}

// --- Estatísticas rápidas -----------------------------------------------------------------------

const STAT_TYPES: { key: string; label: string; icon: ReactNode; count: Kind[] }[] = [
  { key: 'Shots on Goal', label: 'À baliza', icon: <OnGlyph size={13} />, count: ['on', 'goal'] },
  { key: 'Shots off Goal', label: 'Fora', icon: <OffGlyph size={13} />, count: ['off', 'post'] },
  { key: 'Corner Kicks', label: 'Cantos', icon: <CornerGlyph size={13} />, count: ['corner'] },
  { key: 'Yellow Cards', label: 'Amarelos', icon: <CardGlyph size={13} />, count: ['yellow'] },
  { key: 'Red Cards', label: 'Vermelhos', icon: <CardGlyph red size={13} />, count: ['red'] },
];

function QuickStats({ f, evs }: { f: Fixture; evs: Ev[] | null }) {
  const [hs, as] = f.statistics ?? [];
  const events = f.events ?? [];
  const val = (s: typeof hs | undefined, t: (typeof STAT_TYPES)[number], side: Side) => {
    const v = s?.statistics.find((x) => x.type === t.key)?.value;
    if (v != null) return Number(v) || 0;
    // Sem estatísticas oficiais: conta-se pelos lances da ESPN, ou pelos cartões dos eventos.
    if (evs) return evs.filter((e) => e.side === side && t.count.includes(e.kind)).length;
    const teamId = side === 'h' ? f.teams.home.id : f.teams.away.id;
    if (t.key === 'Yellow Cards' || t.key === 'Red Cards')
      return events.filter((e) => e.type === 'Card' && e.team.id === teamId && e.detail.includes('Red') === (t.key === 'Red Cards')).length;
    return null;
  };
  const rows = [
    { label: 'Golos', icon: <GoalGlyph size={13} />, h: f.goals.home ?? 0, a: f.goals.away ?? 0 },
    ...STAT_TYPES.map((t) => ({ label: t.label, icon: t.icon, h: val(hs, t, 'h'), a: val(as, t, 'a') })),
  ].filter((r): r is { label: string; icon: ReactNode; h: number; a: number } => r.h != null && r.a != null);

  return (
    <dl className="mt-4 grid grid-cols-3 gap-1.5 sm:grid-cols-6">
      {rows.map((r) => (
        <div key={r.label} className="rounded-lg bg-white/[0.03] px-2 py-2 text-center">
          <dt className="flex items-center justify-center gap-1 text-[10px] font-medium uppercase tracking-wide text-sub">
            <span className="flex h-3.5 items-center">{r.icon}</span>
            {r.label}
          </dt>
          <dd className="nums mt-1 text-sm font-semibold">
            <span className={r.h > r.a ? 'text-amber' : 'text-fg'}>{r.h}</span>
            <span className="mx-1 text-dim">–</span>
            <span className={r.a > r.h ? 'text-wait' : 'text-fg'}>{r.a}</span>
          </dd>
        </div>
      ))}
    </dl>
  );
}

function describe(f: Fixture, dom: { h: number; e: number; a: number }, total: number) {
  if (!total) return 'Momentum sem lances registados';
  const p = (v: number) => Math.round((v / total) * 100);
  return `Momentum: ${f.teams.home.name} ${p(dom.h)}%, equilíbrio ${p(dom.e)}%, ${f.teams.away.name} ${p(dom.a)}%`;
}
