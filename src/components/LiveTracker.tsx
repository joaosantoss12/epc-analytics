// Jogo ao vivo (Sportmonks): a bola a mexer no campo, com rasto e zona de perigo, mapa de território, replay do jogo
// todo e ataques perigosos minuto a minuto. Mais o relato em português. Só nas 30 ligas do plano; fora delas não
// aparece nada (o momentum da ESPN/FotMob continua por baixo).
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { isLive, type Fixture } from '../lib/football';
import { clockLabel, perMinute, predictedLineups, ptComment, smMatch, trendAt, type CommentKind, type SmMatch } from '../lib/sportmonks';
import { useAsync } from '../lib/useAsync';
import { CardGlyph, CornerGlyph, GoalGlyph, OnGlyph, SubGlyph } from './Glyphs';
import { Icon } from './Icon';
import { Markings, Pitch } from './Pitch';

const POLL_MS = 15_000;
/** Replay: cada ponto (5 s de jogo) dura isto no ecrã (12× mais rápido). */
const REPLAY_MS = 420;
const HOME_HEX = '#F5B300';
const AWAY_HEX = '#7C8CFF';

type Pt = SmMatch['ball'][number];

const reduced = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** Onde está a bola, do ponto de vista de quem ataca (a casa ataca para a direita). */
function zone(p: Pt, d: SmMatch) {
  const [, , x, y] = p;
  const box = y >= 0.2 && y <= 0.8;
  if (x >= 0.843 && box) return { text: `Perigo! ${d.home.name} na área`, side: 'h' as const, hot: true };
  if (x <= 0.157 && box) return { text: `Perigo! ${d.away.name} na área`, side: 'a' as const, hot: true };
  if (x >= 2 / 3) return { text: `${d.home.name} no último terço`, side: 'h' as const, hot: false };
  if (x <= 1 / 3) return { text: `${d.away.name} no último terço`, side: 'a' as const, hot: false };
  return { text: 'Bola no meio-campo', side: null, hot: false };
}

/** Saltos (intervalo, falhas no registo): a bola aparece logo no sítio novo em vez de atravessar o campo. */
const jump = (a: Pt | undefined, b: Pt) => !a || a[0] !== b[0] || Math.abs(b[1] - a[1]) > 20;

export function LiveTracker({ f }: { f: Fixture }) {
  const live = isLive(f);
  const [tick, setTick] = useState(0);
  const sm = useAsync(() => smMatch(f, tick > 0), [f.fixture.id, tick]);
  const d = sm.data?.response[0];
  const following = live && d?.phase === 'live';
  useEffect(() => {
    if (!following) return;
    const t = setInterval(() => setTick((n) => n + 1), POLL_MS);
    return () => clearInterval(t);
  }, [following]);

  if (sm.loading && !d) return <div className="card mb-4 h-72 animate-pulse" aria-label="A carregar o jogo ao vivo" />;
  if (!d || d.phase === 'pre' || (!d.ball.length && !Object.keys(d.trends).length)) return null;
  return (
    <>
      <Tracker d={d} following={following} />
      <Commentary d={d} />
    </>
  );
}

export function Tracker({ d, following }: { d: SmMatch; following: boolean }) {
  const pts = d.ball;
  const last = pts.length - 1;
  // Posição mostrada. Ao vivo segue os pontos novos um a um, espalhados até ao próximo pedido (a bola anda sempre).
  const [shown, setShown] = useState(() => (following ? Math.max(0, last - 3) : last));
  // null = segue o último ponto; número = o utilizador escolheu um momento (replay).
  const [picked, setPicked] = useState<number | null>(following ? null : last);
  const [playing, setPlaying] = useState(false);
  const [view, setView] = useState<'ball' | 'heat'>('ball');
  const [step, setStep] = useState(REPLAY_MS);

  // Ao vivo: avança até ao último ponto conhecido.
  useEffect(() => {
    if (picked != null || shown >= last) return;
    const gap = last - shown;
    const ms = Math.min(5000, Math.max(250, POLL_MS / gap));
    setStep(ms);
    const t = setTimeout(() => setShown((s) => Math.min(last, s + 1)), ms);
    return () => clearTimeout(t);
  }, [picked, shown, last]);

  // Replay: play/pausa.
  useEffect(() => {
    if (!playing || picked == null) return;
    if (picked >= last) {
      setPlaying(false);
      if (following) setPicked(null);
      return;
    }
    setStep(REPLAY_MS);
    const t = setTimeout(() => setPicked((i) => (i == null ? i : Math.min(last, i + 1))), REPLAY_MS);
    return () => clearTimeout(t);
  }, [playing, picked, last, following]);

  const i = Math.max(0, Math.min(last, picked ?? shown));
  const cur = pts[i];
  const prev = pts[i - 1];
  const trail = useMemo(() => {
    if (!cur) return [];
    const out: Pt[] = [];
    for (let k = i; k >= 0 && out.length < 13; k--) {
      const p = pts[k];
      if (p[0] !== cur[0] || cur[1] - p[1] > 65) break;
      if (out.length && jump(p, out[out.length - 1])) break;
      out.push(p);
    }
    return out.reverse();
  }, [pts, i, cur]);

  const z = cur ? zone(cur, d) : null;
  const dur = picked != null && !playing ? 0 : reduced() || jump(prev, cur!) ? 0 : step;
  const atLive = following && picked == null;
  const clock = cur ? clockLabel(cur[0], cur[1]) : '';

  return (
    <section className="card mb-4 overflow-hidden" aria-label="Jogo ao vivo: posição da bola">
      <header className="flex items-center gap-2 border-b border-line px-4 py-2.5 text-xs">
        <span className="h-2 w-2 shrink-0 rounded-full bg-amber" />
        <span className="min-w-0 truncate font-semibold">{d.home.name}</span>
        <span className="mx-auto flex shrink-0 items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-sub">
          {atLive ? (
            <>
              <span className="relative flex h-2 w-2">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-win opacity-60 motion-reduce:hidden" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-win" />
              </span>
              <span className="text-win">Ao vivo</span>
            </>
          ) : (
            <span>Replay</span>
          )}
          {cur && <span className="nums text-fg">· {d.state === 'HT' && atLive ? 'Intervalo' : clock}</span>}
        </span>
        <span className="min-w-0 truncate text-right font-semibold">{d.away.name}</span>
        <span className="h-2 w-2 shrink-0 rounded-full bg-wait" />
      </header>

      <div className="p-3 sm:p-4">
        <div className="mb-2 flex items-center gap-2">
          <p
            className={`flex min-h-[28px] flex-1 items-center gap-1.5 truncate rounded-lg px-2.5 text-xs font-semibold transition-colors ${
              z?.hot ? (z.side === 'h' ? 'bg-amber/15 text-amber' : 'bg-wait/15 text-wait') : 'text-sub'
            }`}
            aria-live={atLive ? 'polite' : 'off'}
          >
            {z?.hot && <Icon name="zap" className="h-3.5 w-3.5 shrink-0" />}
            <span className="truncate">{view === 'heat' ? 'Onde a bola passou mais tempo' : (z?.text ?? '')}</span>
          </p>
          <div className="flex shrink-0 rounded-lg bg-white/[0.04] p-0.5 text-[11px] font-semibold" role="group" aria-label="Vista do campo">
            {(['ball', 'heat'] as const).map((v) => (
              <button
                key={v}
                type="button"
                onClick={() => setView(v)}
                aria-pressed={view === v}
                className={`min-h-[28px] rounded-md px-2.5 transition-colors ${view === v ? 'bg-white/10 text-fg' : 'text-sub hover:text-fg'}`}
              >
                {v === 'ball' ? 'Bola' : 'Território'}
              </button>
            ))}
          </div>
        </div>

        <div className="relative aspect-[105/68] w-full overflow-hidden rounded-xl border border-white/10 bg-[#1d6b3a]">
          <Markings className="block" />
          <svg
            viewBox="0 0 105 68"
            className="absolute inset-0 h-full w-full"
            role="img"
            aria-label={view === 'heat' ? 'Mapa de território da bola' : `Bola aos ${clock}: ${z?.text ?? ''}`}
          >
            {view === 'heat' ? (
              <Heat pts={pts.slice(0, i + 1)} />
            ) : (
              <>
                {/* Terço de ataque de quem tem a bola lá (a casa ataca para a direita). */}
                {z?.side && (
                  <rect
                    x={z.side === 'h' ? 70 : 0}
                    y={0}
                    width={35}
                    height={68}
                    fill={z.side === 'h' ? HOME_HEX : AWAY_HEX}
                    opacity={z.hot ? 0.2 : 0.09}
                    style={{ transition: 'opacity 300ms' }}
                  />
                )}
                {trail.length > 1 &&
                  trail.slice(1).map((p, k) => (
                    <line
                      key={`${p[0]}-${p[1]}`}
                      x1={trail[k][2] * 105}
                      y1={trail[k][3] * 68}
                      x2={p[2] * 105}
                      y2={p[3] * 68}
                      stroke="#fff"
                      strokeWidth={0.7}
                      strokeLinecap="round"
                      opacity={0.08 + (k / trail.length) * 0.45}
                    />
                  ))}
                {cur && (
                  <g style={{ transform: `translate(${cur[2] * 105}px, ${cur[3] * 68}px)`, transition: dur ? `transform ${dur}ms linear` : 'none' }}>
                    <circle r={3.2} fill="#fff" opacity={0.18}>
                      {!reduced() && <animate attributeName="r" values="2.2;4;2.2" dur="1.6s" repeatCount="indefinite" />}
                    </circle>
                    <circle r={1.45} fill="#fff" stroke="#0B0F1A" strokeWidth={0.35} />
                  </g>
                )}
              </>
            )}
          </svg>
          <span className="pointer-events-none absolute bottom-1.5 right-2 flex items-center gap-1 rounded bg-black/45 px-1.5 py-0.5 text-[10px] font-semibold text-white">
            {d.home.name} →
          </span>
          <span className="pointer-events-none absolute bottom-1.5 left-2 rounded bg-black/45 px-1.5 py-0.5 text-[10px] font-semibold text-white">← {d.away.name}</span>
        </div>

        {view === 'heat' && <Territory pts={pts.slice(0, i + 1)} d={d} />}

        {/* Replay: arrastar para qualquer momento; play anda 12× mais depressa. */}
        <div className="mt-3 flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              if (playing) return setPlaying(false);
              setPicked(picked == null || picked >= last ? 0 : picked);
              setPlaying(true);
            }}
            className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-white/[0.06] text-fg transition-colors hover:bg-white/10"
            aria-label={playing ? 'Pausar replay' : 'Ver replay'}
          >
            <Icon name={playing ? 'pause' : 'play'} className="h-4 w-4" />
          </button>
          <input
            type="range"
            min={0}
            max={Math.max(0, last)}
            value={i}
            onChange={(e) => {
              const v = Number(e.target.value);
              setPicked(following && v >= last ? null : v);
              if (following && v >= last) setShown(last);
            }}
            aria-label="Momento do jogo"
            aria-valuetext={clock}
            className="h-9 min-w-0 flex-1 cursor-pointer accent-amber"
          />
          {following && picked != null ? (
            <button
              type="button"
              onClick={() => {
                setPlaying(false);
                setPicked(null);
                setShown(last);
              }}
              className="min-h-[36px] shrink-0 rounded-lg bg-win/15 px-2.5 text-[11px] font-bold uppercase tracking-wide text-win"
            >
              Ao vivo
            </button>
          ) : (
            <span className="nums w-12 shrink-0 text-right text-xs font-semibold text-sub">{clock}</span>
          )}
        </div>

        <TrendStats d={d} cur={cur} />
        <DangerChart d={d} cur={cur} />

        <p className="mt-2 flex items-start gap-1.5 text-[11px] leading-snug text-dim">
          <Icon name="info" className="mt-px h-3 w-3 shrink-0" />
          Posição da bola a cada ~5 segundos (Sportmonks). {following ? 'Atualiza sozinho a cada 15 s.' : 'Usa o play para rever o jogo.'}
        </p>
      </div>
    </section>
  );
}

// --- Território -----------------------------------------------------------------------------------

const COLS = 12;
const ROWS = 8;

function Heat({ pts }: { pts: Pt[] }) {
  const grid = new Array(COLS * ROWS).fill(0);
  for (const [, , x, y] of pts) grid[Math.min(ROWS - 1, Math.floor(y * ROWS)) * COLS + Math.min(COLS - 1, Math.floor(x * COLS))]++;
  const max = Math.max(1, ...grid);
  const w = 105 / COLS;
  const h = 68 / ROWS;
  return (
    <>
      {grid.map((n, k) =>
        n ? (
          <rect key={k} x={(k % COLS) * w} y={Math.floor(k / COLS) * h} width={w} height={h} fill="#fff" opacity={Math.pow(n / max, 0.75) * 0.6}>
            <title>{`${Math.round((n / pts.length) * 100)}% do tempo`}</title>
          </rect>
        ) : null,
      )}
    </>
  );
}

function Territory({ pts, d }: { pts: Pt[]; d: SmMatch }) {
  if (!pts.length) return null;
  const n = pts.length;
  const pct = (fn: (x: number) => boolean) => Math.round((pts.filter((p) => fn(p[2])).length / n) * 100);
  // Bola no meio-campo do adversário = território de quem ataca para lá.
  const h = pct((x) => x > 0.5);
  const thirdH = pct((x) => x >= 2 / 3);
  const thirdA = pct((x) => x <= 1 / 3);
  return (
    <div className="mt-3 space-y-2.5">
      <Split label="Território (bola no meio-campo adversário)" h={h} a={100 - h} />
      <Split label="Bola no último terço" h={thirdH} a={thirdA} mid={100 - thirdH - thirdA} names={[d.home.name, d.away.name]} />
    </div>
  );
}

function Split({ label, h, a, mid = 0, names }: { label: string; h: number; a: number; mid?: number; names?: [string, string] }) {
  return (
    <div>
      <div className="mb-1 flex justify-between text-[11px] font-semibold">
        <span className="nums text-amber">{h}%</span>
        <span className="truncate px-2 text-[10px] font-medium uppercase tracking-wider text-sub" title={names?.join(' / ')}>
          {label}
          {mid > 0 && <span className="nums"> · meio {mid}%</span>}
        </span>
        <span className="nums text-wait">{a}%</span>
      </div>
      <div className="flex h-2 overflow-hidden rounded-full bg-white/[0.06]">
        <span className="bg-amber" style={{ width: `${h}%` }} />
        {mid > 0 && <span className="bg-white/15" style={{ width: `${mid}%` }} />}
        <span className="bg-wait" style={{ width: `${a}%` }} />
      </div>
    </div>
  );
}

// --- Números até ao momento -----------------------------------------------------------------------

const STATS: { key: string; label: string; icon?: ReactNode }[] = [
  { key: 'da', label: 'Ataq. perigosos', icon: <Icon name="flame" className="h-3 w-3" /> },
  { key: 'att', label: 'Ataques', icon: <Icon name="zap" className="h-3 w-3" /> },
  { key: 'sh', label: 'Remates', icon: <Icon name="target" className="h-3 w-3" /> },
  { key: 'on', label: 'À baliza', icon: <OnGlyph size={12} /> },
  { key: 'cor', label: 'Cantos', icon: <CornerGlyph size={12} /> },
  { key: 'pos', label: 'Posse %', icon: <Icon name="activity" className="h-3 w-3" /> },
];

function TrendStats({ d, cur }: { d: SmMatch; cur?: Pt }) {
  const p = cur?.[0] ?? 99;
  const m = cur ? Math.floor(cur[1] / 60) + 1 : 999;
  const rows = STATS.map((s) => ({ ...s, h: trendAt(d, s.key, 'h', p, m), a: trendAt(d, s.key, 'a', p, m) })).filter((r) => r.h != null || r.a != null);
  if (!rows.length) return null;
  return (
    <dl className="mt-3 grid grid-cols-3 gap-1.5 sm:grid-cols-6">
      {rows.map((r) => {
        const h = r.h ?? 0;
        const a = r.a ?? 0;
        return (
          <div key={r.key} className="rounded-lg bg-white/[0.03] px-1.5 py-2 text-center">
            <dt className="flex items-center justify-center gap-1 truncate text-[10px] font-medium uppercase tracking-wide text-sub">
              <span className="flex h-3.5 shrink-0 items-center">{r.icon}</span>
              <span className="truncate">{r.label}</span>
            </dt>
            <dd className="nums mt-1 text-sm font-semibold">
              <span className={h > a ? 'text-amber' : 'text-fg'}>{h}</span>
              <span className="mx-1 text-dim">–</span>
              <span className={a > h ? 'text-wait' : 'text-fg'}>{a}</span>
            </dd>
          </div>
        );
      })}
    </dl>
  );
}

// --- Ataques perigosos por minuto -----------------------------------------------------------------

function DangerChart({ d, cur }: { d: SmMatch; cur?: Pt }) {
  const bars = useMemo(() => perMinute(d, 'da'), [d]);
  if (bars.length < 3) return null;
  const max = Math.max(2, ...bars.map((b) => Math.max(b.h, b.a)));
  const at = cur ? bars.findIndex((b) => b.part === cur[0] && b.m === Math.floor(cur[1] / 60) + 1) : -1;
  const goals = d.events.filter((e) => e.t === 14 || e.t === 15 || e.t === 16);
  // Minuto do evento (45+2 = descontos da 1ª parte) → barra.
  const idxOf = (m: number, x: number) => {
    const part = m > 105 ? 4 : m > 90 ? 3 : m > 45 ? 2 : 1;
    return bars.findIndex((b) => b.part === part && b.m === m + (x || 0));
  };
  const W = 100 / bars.length;
  // Pressão: soma dos últimos 10 minutos de cada lado (onde está o domínio agora).
  const upTo = at >= 0 ? at : bars.length - 1;
  const recent = bars.slice(Math.max(0, upTo - 9), upTo + 1);
  const rh = recent.reduce((s, b) => s + b.h, 0);
  const ra = recent.reduce((s, b) => s + b.a, 0);
  return (
    <div className="mt-4">
      <div className="mb-1.5 flex items-center justify-between gap-2 text-[11px]">
        <span className="font-semibold uppercase tracking-wider text-sub">Ataques perigosos por minuto</span>
        {rh + ra > 0 && (
          <span className="nums text-dim" title="Ataques perigosos nos últimos 10 minutos">
            10 min: <b className="text-amber">{rh}</b> – <b className="text-wait">{ra}</b>
          </span>
        )}
      </div>
      <div className="relative h-24 overflow-hidden rounded-lg bg-white/[0.02]" role="img" aria-label={`Ataques perigosos por minuto. Últimos 10 minutos: ${d.home.name} ${rh}, ${d.away.name} ${ra}.`}>
        <span className="absolute inset-x-0 top-1/2 h-px bg-white/10" />
        {bars.map((b, k) => (
          <div key={k} className="absolute inset-y-0" style={{ left: `${k * W}%`, width: `${W}%` }} title={`${b.label} · ${b.h} – ${b.a}`}>
            {b.h > 0 && <span className="absolute bottom-1/2 left-[15%] right-[15%] rounded-t-sm bg-amber" style={{ height: `${(b.h / max) * 48}%`, opacity: at >= 0 && k > at ? 0.25 : 1 }} />}
            {b.a > 0 && <span className="absolute left-[15%] right-[15%] top-1/2 rounded-b-sm bg-wait" style={{ height: `${(b.a / max) * 48}%`, opacity: at >= 0 && k > at ? 0.25 : 1 }} />}
          </div>
        ))}
        {goals.map((g, k) => {
          const idx = idxOf(g.m, g.x);
          if (idx < 0) return null;
          return (
            <span key={k} className="absolute -translate-x-1/2" style={{ left: `${(idx + 0.5) * W}%`, [g.s === 'h' ? 'top' : 'bottom']: 2 }} title={`${g.m}'${g.x ? `+${g.x}` : ''} · Golo${g.who ? ` · ${g.who}` : ''}`}>
              <GoalGlyph size={11} />
            </span>
          );
        })}
        {at >= 0 && <span className="absolute inset-y-0 w-px bg-white/60" style={{ left: `${(at + 0.5) * W}%` }} />}
      </div>
      <div className="nums mt-1 flex justify-between text-[10px] text-dim">
        <span>{bars[0].label}</span>
        <span>{bars[Math.floor(bars.length / 2)].label}</span>
        <span>{bars[bars.length - 1].label}</span>
      </div>
    </div>
  );
}

// --- Relato ---------------------------------------------------------------------------------------

const KIND_ICON: Partial<Record<CommentKind, ReactNode>> = {
  goal: <GoalGlyph size={14} />,
  yellow: <CardGlyph size={12} />,
  red: <CardGlyph red size={12} />,
  corner: <CornerGlyph size={12} />,
  sub: <SubGlyph size={14} />,
  shot: <OnGlyph size={12} />,
  var: <Icon name="tv" className="h-3.5 w-3.5 text-sub" />,
  offside: <Icon name="flag" className="h-3.5 w-3.5 text-sub" />,
};

export function Commentary({ d }: { d: SmMatch }) {
  const [all, setAll] = useState(false);
  const [onlyKey, setOnlyKey] = useState(false);
  const list = useMemo(() => d.comments.map((c) => ({ ...c, ...ptComment(c.text), en: c.text })), [d.comments]);
  const shownList = (onlyKey ? list.filter((c) => c.goal || c.imp || ['goal', 'red', 'yellow', 'sub', 'var'].includes(c.kind)) : list).slice(0, all ? undefined : 8);
  const top = useRef<HTMLDivElement>(null);
  if (!list.length) return null;
  return (
    <section className="card mb-4 overflow-hidden" aria-label="Relato do jogo">
      <header className="flex items-center gap-2 border-b border-line px-4 py-2.5" ref={top}>
        <Icon name="list" className="h-4 w-4 text-sub" />
        <h3 className="flex-1 text-sm font-bold">Relato</h3>
        <button
          type="button"
          onClick={() => setOnlyKey((v) => !v)}
          aria-pressed={onlyKey}
          className={`min-h-[30px] rounded-lg px-2.5 text-[11px] font-semibold transition-colors ${onlyKey ? 'bg-amber/15 text-amber' : 'bg-white/[0.04] text-sub hover:text-fg'}`}
        >
          Só o essencial
        </button>
      </header>
      <ol className="divide-y divide-line" aria-live="polite">
        {shownList.map((c, k) => (
          <li key={`${c.m}-${c.x}-${k}-${c.en.slice(0, 20)}`} className={`flex items-start gap-3 px-4 py-2.5 text-sm ${c.kind === 'goal' ? 'bg-amber/[0.07]' : ''}`}>
            <span className="nums mt-0.5 w-10 shrink-0 text-right text-xs font-semibold text-sub">{c.m != null ? `${c.m}'${c.x ? `+${c.x}` : ''}` : ''}</span>
            <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center">{KIND_ICON[c.kind] ?? <span className="h-1.5 w-1.5 rounded-full bg-white/20" />}</span>
            <span className={`min-w-0 flex-1 leading-snug ${c.kind === 'goal' ? 'font-semibold text-fg' : c.imp ? 'text-fg' : 'text-sub'}`} title={c.pt ? c.en : undefined} lang={c.pt ? undefined : 'en'}>
              {c.text}
            </span>
          </li>
        ))}
      </ol>
      {(onlyKey ? list.filter((c) => c.goal || c.imp).length : list.length) > 8 && (
        <button
          type="button"
          onClick={() => {
            setAll((v) => !v);
            if (all) top.current?.scrollIntoView({ block: 'nearest' });
          }}
          className="flex min-h-[44px] w-full items-center justify-center gap-1.5 border-t border-line text-xs font-semibold text-sub transition-colors hover:text-fg"
        >
          {all ? 'Mostrar menos' : `Ver relato completo (${list.length})`}
        </button>
      )}
    </section>
  );
}

// --- Onze provável --------------------------------------------------------------------------------

/** Onze provável da Sportmonks (antes de saírem os oficiais). `fallback` aparece quando não há nada. */
export function PredictedXI({ f, fallback }: { f: Fixture; fallback: ReactNode }) {
  const sm = useAsync(() => smMatch(f), [f.fixture.id]);
  const d = sm.data?.response[0];
  const xi = useMemo(() => (d ? predictedLineups(d, f) : null), [d, f]);
  if (sm.loading) return <div className="card h-64 animate-pulse" aria-label="A carregar o onze provável" />;
  if (!xi) return <>{fallback}</>;
  return (
    <>
      <p className="mb-3 flex items-start gap-2 rounded-lg border border-amber/25 bg-amber/[0.06] px-3 py-2 text-xs text-sub">
        <Icon name="info" className="mt-px h-3.5 w-3.5 shrink-0 text-amber" />
        <span>
          <b className="text-fg">Onze provável</b> (Sportmonks). Os onzes oficiais saem cerca de uma hora antes do jogo e substituem estes.
        </span>
      </p>
      <Pitch home={xi[0]} away={xi[1]} events={[]} />
    </>
  );
}
