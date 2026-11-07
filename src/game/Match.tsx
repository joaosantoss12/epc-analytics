import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Icon, type IconName } from '../components/Icon';
import { Crest } from '../components/LogoSelect';
import { useScrollLock } from '../lib/useScrollLock';
import { outcomeOf, type MatchEvent, type SideStats } from './core';
import type { MatchFull, Side, Snap } from './api';
import { ClubBadge } from './Badge';
import { MiniCard } from './Card';
import { commentary, minute, type Line } from './commentary';
import { useGame } from './store';
import { faceOfSnap, fmt, fmt1, shortName } from './util';

// Jogo ao vivo (ou revisto). O resultado já está decidido no servidor; aqui conta-se o jogo minuto a minuto, com o
// relato, o marcador e a bola no relvado, e no fim o resumo do ponto de vista de quem está a ver.

/** Emblema de um lado: o desenhado (clube de alguém) ou o logo real (clube da IA). */
export function SideBadge({ side, size = 'md' }: { side: Side; size?: 'sm' | 'md' | 'lg' | 'xl' }) {
  if (side.crest !== undefined || !side.logo) return <ClubBadge crest={side.crest} club={side.name} size={size} />;
  return <Crest src={side.logo} size={size} />;
}

export function MatchViewer() {
  const { watching, closeWatch } = useGame();
  if (!watching) return null;
  return <Viewer key={watching.match.id} m={watching.match} replay={watching.replay} onClose={closeWatch} />;
}

type Frame = { m: number; x: number };
function framesOf(ev: MatchEvent[]): Frame[] {
  const x1 = ev.find((e) => e.t === 'ht')?.x ?? 0;
  const x2 = ev.find((e) => e.t === 'ft')?.x ?? 0;
  const fr: Frame[] = [{ m: 0, x: 0 }];
  for (let m = 1; m <= 45; m++) fr.push({ m, x: 0 });
  for (let x = 1; x <= x1; x++) fr.push({ m: 45, x });
  for (let m = 46; m <= 90; m++) fr.push({ m, x: 0 });
  for (let x = 1; x <= x2; x++) fr.push({ m: 90, x });
  return fr;
}

const SPEEDS = [1, 2, 4] as const;
const TICK = 300;

export function Viewer({ m, replay, onClose }: { m: MatchFull; replay: boolean; onClose: () => void }) {
  useScrollLock();
  const d = m.data;
  const res = d.res;
  const names = useMemo(() => [d.h.name, d.a.name] as [string, string], [d]);
  const lines = useMemo(() => commentary(res.events, names, [d.home, d.away]), [res, names, d]);
  const frames = useMemo(() => framesOf(res.events), [res]);
  const frameOf = useMemo(() => {
    const idx = new Map(frames.map((f, i) => [`${f.m}:${f.x}`, i]));
    return (e: Pick<MatchEvent, 'm' | 'x'>) => idx.get(`${e.m}:${e.x ?? 0}`) ?? 0;
  }, [frames]);
  const last = frames.length - 1;
  const htFrame = frameOf(res.events.find((e) => e.t === 'ht') ?? { m: 45 });

  const [f, setF] = useState(replay ? last : 0);
  const [playing, setPlaying] = useState(!replay);
  const [speed, setSpeed] = useState<(typeof SPEEDS)[number]>(1);
  const [showFeed, setShowFeed] = useState(false);
  const done = f >= last;

  const shown = useMemo(() => lines.filter((l) => frameOf(l.ev) <= f), [lines, frameOf, f]);
  const goalNow = shown.some((l) => l.kind === 'goal' && frameOf(l.ev) === f);

  useEffect(() => {
    if (!playing || done) return;
    const extra = f === htFrame ? 1400 : goalNow ? 900 : 0;
    const t = window.setTimeout(() => setF((x) => Math.min(last, x + 1)), (TICK + extra) / speed);
    return () => clearTimeout(t);
  }, [playing, done, f, speed, last, htFrame, goalNow]);

  const score = useMemo(() => {
    const s: [number, number] = [0, 0];
    for (const l of shown) if (l.kind === 'goal' && l.ev.s != null) s[l.ev.s]++;
    return s;
  }, [shown]);

  const ball = useMemo(() => {
    const ev = [...shown].reverse().find((l) => frameOf(l.ev) >= f - 1 && l.ev.s != null);
    if (ev && ev.ev.s != null) {
      const dir = ev.ev.s === 0 ? 1 : -1;
      const reach = ev.kind === 'goal' ? 46 : ev.kind === 'chance' || ev.kind === 'save' ? 34 : 12;
      return { x: 50 + dir * reach, y: ev.kind === 'goal' ? 50 : 32 + ((ev.i * 37) % 36) };
    }
    const lean = (res.stats[0].poss - 50) * 0.5;
    return { x: 50 + lean + 26 * Math.sin(f * 0.83), y: 50 + 30 * Math.sin(f * 1.61 + 1) };
  }, [shown, frameOf, f, res]);

  const skip = () => {
    setF(last);
    setPlaying(false);
  };
  const restart = () => {
    setShowFeed(false);
    setF(0);
    setPlaying(true);
  };

  const keyRef = useRef<(e: KeyboardEvent) => void>(() => {});
  keyRef.current = (e) => {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    if (!done) skip();
    else onClose();
  };
  useEffect(() => {
    const h = (e: KeyboardEvent) => keyRef.current(e);
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, []);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    box.current?.focus();
    return () => prev?.focus?.();
  }, []);

  const clock = done ? 'Final' : f === 0 ? "0'" : minute(frames[f]);
  const half = f === htFrame && !done ? 'Intervalo' : f > htFrame ? '2.ª parte' : '1.ª parte';

  return createPortal(
    <div ref={box} tabIndex={-1} role="dialog" aria-modal="true" aria-label={`${names[0]} contra ${names[1]}`} className="fixed inset-0 z-[70] flex flex-col bg-[#05070d]/[0.97] pb-[env(safe-area-inset-bottom)] pt-[env(safe-area-inset-top)] outline-none backdrop-blur-md">
      <header className="flex items-center gap-3 px-4 py-3 sm:px-6">
        <p className="eyebrow min-w-0 flex-1 truncate">{m.kind === 'pvp' ? 'Jogo online' : m.kind === 'season' || m.kind === 'career' ? (d.comp ?? 'Temporada') : 'Jogo contra a IA'}</p>
        <button onClick={onClose} className="grid h-11 w-11 place-items-center rounded-xl text-sub transition-colors hover:bg-white/[0.06] hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber" aria-label="Fechar">
          <Icon name="x" className="h-5 w-5" />
        </button>
      </header>

      <main className="flex-1 overflow-y-auto overscroll-contain px-4 pb-6 sm:px-6">
        <div className="mx-auto max-w-3xl space-y-4">
          {/* Marcador */}
          <section className="card p-4 sm:p-5">
            <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3">
              <TeamHead side={d.h} snap={d.home} strength={res.strength[0]} you={m.side === 0} />
              <div className="text-center">
                <p className="nums flex items-center justify-center gap-2 text-4xl font-black sm:text-5xl">
                  <span key={`h${score[0]}`} className={score[0] ? 'gc-bump inline-block' : 'inline-block'}>
                    {score[0]}
                  </span>
                  <span className="text-dim">–</span>
                  <span key={`a${score[1]}`} className={score[1] ? 'gc-bump inline-block' : 'inline-block'}>
                    {score[1]}
                  </span>
                </p>
                <p className={`nums mt-1 text-sm font-bold ${done ? 'text-sub' : 'text-win'}`}>
                  {!done && <span className="mr-1.5 inline-block h-1.5 w-1.5 animate-pulse rounded-full bg-win align-middle" aria-hidden />}
                  {clock}
                </p>
                {!done && <p className="text-[11px] text-dim">{half}</p>}
              </div>
              <TeamHead side={d.a} snap={d.away} strength={res.strength[1]} you={m.side === 1} right />
            </div>
            <p className="sr-only" aria-live="polite">
              {`${names[0]} ${score[0]}, ${names[1]} ${score[1]}${done ? ', final' : ''}`}
            </p>
          </section>

          {!done || showFeed ? (
            <>
              <div className="gc-pitch-h h-24 overflow-hidden rounded-2xl ring-1 ring-white/10 sm:h-32" aria-hidden>
                <div className="absolute inset-y-0 left-1/2 w-px bg-white/25" />
                <div className="absolute left-1/2 top-1/2 h-14 w-14 -translate-x-1/2 -translate-y-1/2 rounded-full border border-white/25 sm:h-20 sm:w-20" />
                <div className="absolute inset-y-[22%] left-0 w-[11%] rounded-r-md border border-l-0 border-white/25" />
                <div className="absolute inset-y-[22%] right-0 w-[11%] rounded-l-md border border-r-0 border-white/25" />
                <div className="absolute inset-y-[40%] left-0 w-1 bg-white/60" />
                <div className="absolute inset-y-[40%] right-0 w-1 bg-white/60" />
                <span className="gc-ball" style={{ left: `${Math.max(3, Math.min(97, ball.x))}%`, top: `${Math.max(10, Math.min(90, ball.y))}%` }} />
                {goalNow && <span className="gc-burst" />}
              </div>
              <Feed lines={shown} />
            </>
          ) : (
            <Summary m={m} />
          )}
        </div>
      </main>

      <footer className="border-t border-line bg-panel/80 px-4 py-3 sm:px-6">
        <div className="mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-2">
          {!done ? (
            <>
              <div className="flex items-center gap-2">
                <button className="btn-ghost h-11 w-11 !px-0" onClick={() => setPlaying((p) => !p)} aria-label={playing ? 'Pausa' : 'Continuar'}>
                  <Icon name={playing ? 'pause' : 'play'} className="h-4 w-4" />
                </button>
                <div className="flex rounded-xl border border-line p-0.5" role="group" aria-label="Velocidade">
                  {SPEEDS.map((s) => (
                    <button
                      key={s}
                      onClick={() => setSpeed(s)}
                      aria-pressed={speed === s}
                      className={`nums h-9 min-w-[2.75rem] rounded-lg px-2 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber ${
                        speed === s ? 'bg-amber text-ink' : 'text-sub hover:text-fg'
                      }`}
                    >
                      {s}×
                    </button>
                  ))}
                </div>
              </div>
              <button className="btn-ghost" onClick={skip}>
                <Icon name="skip" className="h-4 w-4" /> Saltar para o fim
              </button>
            </>
          ) : (
            <>
              <div className="flex gap-2">
                <button className="btn-ghost" onClick={restart}>
                  <Icon name="play" className="h-4 w-4" /> {replay ? 'Ver o jogo' : 'Ver outra vez'}
                </button>
                <button className="btn-ghost" onClick={() => setShowFeed((v) => !v)} aria-pressed={showFeed}>
                  <Icon name="list" className="h-4 w-4" /> {showFeed ? 'Resumo' : 'Relato'}
                </button>
              </div>
              <button className="btn-primary" onClick={onClose}>
                Continuar <Icon name="arrowRight" className="h-4 w-4" />
              </button>
            </>
          )}
        </div>
      </footer>
    </div>,
    document.body,
  );
}

function TeamHead({ side, snap, strength, you, right }: { side: Side; snap: Snap; strength: number; you: boolean; right?: boolean }) {
  return (
    <div className={`flex min-w-0 flex-col items-center gap-1.5 text-center sm:flex-row sm:gap-3 ${right ? 'sm:flex-row-reverse sm:text-right' : 'sm:text-left'}`}>
      <SideBadge side={side} size="lg" />
      <div className="min-w-0 max-w-full">
        <p className="line-clamp-2 text-sm font-bold leading-tight sm:text-base">{side.name}</p>
        <p className="nums text-[11px] text-dim">
          {snap.f} · força {Math.round(strength)}
          {you && <span className="ml-1 rounded bg-amber-soft px-1 font-bold text-amber">TU</span>}
        </p>
      </div>
    </div>
  );
}

const LINE_ICON: Record<Exclude<Line['kind'], 'yellow' | 'red'>, { icon: IconName; tone: string }> = {
  goal: { icon: 'ball', tone: 'text-amber' },
  chance: { icon: 'target', tone: 'text-sub' },
  save: { icon: 'shield', tone: 'text-wait' },
  whistle: { icon: 'clock', tone: 'text-dim' },
};

function Feed({ lines }: { lines: Line[] }) {
  const list = [...lines].reverse();
  return (
    <ol className="card divide-y divide-line overflow-hidden">
      {list.length === 0 && <li className="px-4 py-6 text-center text-sm text-sub">As equipas estão a entrar em campo…</li>}
      {list.map((l, k) => (
        <li key={l.i} className={`flex gap-3 px-4 py-3 ${k === 0 ? 'rise' : ''} ${l.kind === 'goal' ? 'bg-amber/[0.07]' : ''}`}>
          <span className="nums w-11 shrink-0 pt-0.5 text-xs font-bold text-dim">{minute(l.ev)}</span>
          <span className="mt-0.5 shrink-0">
            {l.kind === 'yellow' || l.kind === 'red' ? (
              <span className={`block h-4 w-3 rounded-[2px] ${l.kind === 'yellow' ? 'bg-[#FDD835]' : 'bg-loss'}`} aria-label={l.kind === 'yellow' ? 'Amarelo' : 'Vermelho'} />
            ) : (
              <Icon name={LINE_ICON[l.kind].icon} className={`h-4 w-4 ${LINE_ICON[l.kind].tone}`} />
            )}
          </span>
          <p className={`text-sm leading-relaxed ${l.kind === 'goal' ? 'font-bold text-fg' : l.kind === 'whistle' ? 'font-semibold text-sub' : 'text-fg/90'}`}>{l.text}</p>
        </li>
      ))}
    </ol>
  );
}

const STAT_ROWS: { k: keyof SideStats; label: string; f?: (n: number) => string }[] = [
  { k: 'poss', label: 'Posse de bola', f: (n) => `${n}%` },
  { k: 'shots', label: 'Remates' },
  { k: 'on', label: 'Remates à baliza' },
  { k: 'xg', label: 'Golos esperados (xG)', f: fmt1 },
  { k: 'corners', label: 'Cantos' },
  { k: 'fouls', label: 'Faltas' },
  { k: 'yellow', label: 'Amarelos' },
  { k: 'red', label: 'Vermelhos' },
];

function Summary({ m }: { m: MatchFull }) {
  const d = m.data;
  const res = d.res;
  const me = m.side;
  const gf = res.score[me];
  const ga = res.score[1 - me];
  const o = outcomeOf(gf, ga);
  const banner = { W: { t: 'Vitória!', c: 'text-win', bg: 'from-win/20' }, D: { t: 'Empate', c: 'text-wait', bg: 'from-wait/20' }, L: { t: 'Derrota', c: 'text-loss', bg: 'from-loss/20' } }[o];
  const coins = me === 0 ? m.reward : m.away_reward;
  const bonus = me === 0 ? (d.bonus ?? 0) : 0;
  const elo = m.kind === 'pvp' ? (me === 0 ? m.home_elo : m.away_elo) : null;
  const [ms, mslot] = res.mvp;
  const mvp = (ms === 0 ? d.home : d.away).ps[mslot];

  // Golos e assistências de cada jogador, para as notas.
  const marks = useMemo(() => {
    const g = new Map<string, { g: number; a: number }>();
    for (const e of res.events)
      if (e.t === 'goal' && e.s != null) {
        const add = (slot: number | undefined, k: 'g' | 'a') => {
          if (slot == null) return;
          const key = `${e.s}:${slot}`;
          const v = g.get(key) ?? { g: 0, a: 0 };
          v[k]++;
          g.set(key, v);
        };
        add(e.p, 'g');
        add(e.a, 'a');
      }
    return g;
  }, [res]);

  return (
    <div className="space-y-4">
      <section className={`card overflow-hidden bg-gradient-to-b ${banner.bg} to-transparent p-5 text-center`}>
        <p className={`text-3xl font-black ${banner.c}`}>{banner.t}</p>
        <p className="mt-1 text-sm text-sub">
          {m.kind === 'season' || m.kind === 'career'
            ? `${d.comp ?? 'Temporada'} · ${me === 0 ? 'em casa contra' : 'fora, contra'} ${me === 0 ? d.a.name : d.h.name}.`
            : me === 1
              ? `O teu onze defendeu-se de ${d.h.name} enquanto não estavas.`
              : `Contra ${d.a.name}.`}
        </p>
        {d.pens != null && (
          <p className={`mt-1 text-sm font-semibold ${d.pens === me ? 'text-win' : 'text-loss'}`}>
            {d.pens === me ? 'Passaste nos penáltis.' : 'Caíste nos penáltis.'}
          </p>
        )}
        <div className="mt-4 flex flex-wrap items-center justify-center gap-2 empty:hidden">
          {m.kind !== 'career' && (
            <span className="chip gap-1.5 !border-amber/30 !bg-amber-soft !text-amber">
              <Icon name="coins" className="h-4 w-4" />
              <span className="nums font-bold">+{fmt(coins)}</span> fichas
            </span>
          )}
          {elo != null && (
            <span className={`chip nums gap-1.5 font-bold ${elo >= 0 ? '!text-win' : '!text-loss'}`}>
              <Icon name={elo >= 0 ? 'trendUp' : 'trendDown'} className="h-4 w-4" />
              {elo >= 0 ? '+' : '−'}
              {Math.abs(elo)} Elo
            </span>
          )}
        </div>
        {bonus > 0 && (
          <p className="mt-3 flex items-center justify-center gap-1.5 text-sm font-semibold text-amber">
            <Icon name="gift" className="h-4 w-4" /> Inclui {fmt(bonus)} da primeira vitória contra {d.a.name}.
          </p>
        )}
        {me === 0 && m.kind !== 'career' && d.share != null && d.share < 1 && (
          <p className="mt-3 text-xs text-dim">
            {d.share === 0
              ? 'Já passaste os jogos de hoje que dão fichas: este conta para as estatísticas, mas não paga.'
              : d.rep
                ? `Já é o ${d.n}.º jogo de hoje e repetiste o adversário: o prémio fica em ${Math.round(d.share * 100)}%. Varia de clube para ganhar mais.`
                : `Já passaste os jogos de hoje com prémio inteiro: este deu ${Math.round(d.share * 100)}%.`}
          </p>
        )}
      </section>

      {mvp && (
        <section className="card flex items-center gap-4 p-4">
          <MiniCard face={faceOfSnap(mvp)} className="w-20 shrink-0" />
          <div className="min-w-0">
            <p className="eyebrow flex items-center gap-1.5">
              <Icon name="star" className="h-3.5 w-3.5 text-amber" filled /> Homem do jogo
            </p>
            <p className="truncate text-lg font-bold">{mvp.n}</p>
            <p className="text-sm text-sub">
              {(ms === 0 ? d.h : d.a).name} · nota <span className="nums font-bold text-fg">{fmt1(res.ratings[ms][mslot])}</span>
            </p>
          </div>
        </section>
      )}

      <section className="card p-4 sm:p-5">
        <div className="mb-3 flex items-center justify-between gap-3 text-xs font-semibold text-sub">
          <span className="truncate">{d.h.name}</span>
          <span className="eyebrow shrink-0">Estatísticas</span>
          <span className="truncate text-right">{d.a.name}</span>
        </div>
        <div className="space-y-3">
          {STAT_ROWS.map(({ k, label, f }) => {
            const a = res.stats[0][k];
            const b = res.stats[1][k];
            const tot = a + b || 1;
            const show = f ?? ((n: number) => fmt(n));
            return (
              <div key={k}>
                <div className="nums mb-1 flex items-center justify-between text-sm">
                  <span className={a > b ? 'font-bold' : 'text-sub'}>{show(a)}</span>
                  <span className="text-xs text-dim">{label}</span>
                  <span className={b > a ? 'font-bold' : 'text-sub'}>{show(b)}</span>
                </div>
                <div className="flex h-1.5 gap-1 overflow-hidden">
                  <div className="flex flex-1 justify-end overflow-hidden rounded-full bg-white/[0.05]">
                    <div className={`rounded-full ${me === 0 ? 'bg-amber' : 'bg-white/40'}`} style={{ width: `${(a / tot) * 100}%` }} />
                  </div>
                  <div className="flex flex-1 overflow-hidden rounded-full bg-white/[0.05]">
                    <div className={`rounded-full ${me === 1 ? 'bg-amber' : 'bg-white/40'}`} style={{ width: `${(b / tot) * 100}%` }} />
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      <section className="grid gap-4 sm:grid-cols-2">
        {([0, 1] as const).map((s) => (
          <Ratings key={s} name={(s === 0 ? d.h : d.a).name} snap={s === 0 ? d.home : d.away} ratings={res.ratings[s]} marks={marks} s={s} mvp={ms === s ? mslot : -1} />
        ))}
      </section>
    </div>
  );
}

function Ratings({ name, snap, ratings, marks, s, mvp }: { name: string; snap: Snap; ratings: number[]; marks: Map<string, { g: number; a: number }>; s: 0 | 1; mvp: number }) {
  return (
    <div className="card overflow-hidden">
      <p className="border-b border-line px-4 py-3 text-sm font-bold">
        {name} <span className="nums font-normal text-dim">· {snap.f}</span>
      </p>
      <ul className="divide-y divide-line">
        {snap.ps.map((p, i) => {
          if (!p) return null;
          const r = ratings[i] ?? 6;
          const mk = marks.get(`${s}:${i}`);
          return (
            <li key={i} className="flex items-center gap-3 px-4 py-2">
              <span className="nums w-8 shrink-0 text-[11px] font-bold text-dim">{p.pos}</span>
              <span className="min-w-0 flex-1 truncate text-sm">
                {shortName(p.n)}
                {mk?.g ? (
                  <span className="ml-1.5 inline-flex items-center gap-0.5 align-middle text-amber" title={`${mk.g} ${mk.g === 1 ? 'golo' : 'golos'}`}>
                    <Icon name="ball" className="h-3.5 w-3.5" />
                    {mk.g > 1 && <span className="nums text-[11px] font-bold">{mk.g}</span>}
                  </span>
                ) : null}
                {mk?.a ? <span className="nums ml-1.5 text-[11px] font-bold text-sub" title={`${mk.a} ${mk.a === 1 ? 'assistência' : 'assistências'}`}>A{mk.a > 1 ? mk.a : ''}</span> : null}
                {i === mvp && <Icon name="star" className="ml-1.5 inline h-3.5 w-3.5 align-middle text-amber" filled />}
              </span>
              <span className={`nums w-10 shrink-0 rounded-md py-0.5 text-center text-xs font-bold ${r >= 7.5 ? 'bg-win/15 text-win' : r >= 6.5 ? 'bg-white/[0.06] text-fg' : 'bg-loss/15 text-loss'}`}>{fmt1(r)}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
