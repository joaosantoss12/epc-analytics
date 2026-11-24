// Jogo ao vivo (Sportmonks): só o momento atual, com a bola a mexer no campo, rasto e zona de perigo, mapa de
// território e os números do jogo. Mais o onze provável.
import { forwardRef, memo, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { isLive, type Fixture } from '../lib/football';
import { clockLabel, predictedLineups, smMatch, trendAt, type SmMatch } from '../lib/sportmonks';
import { useAsync } from '../lib/useAsync';
import { CornerGlyph, OnGlyph } from './Glyphs';
import { Icon } from './Icon';
import { Crest } from './LogoSelect';
import { Markings, Pitch } from './Pitch';

const POLL_MS = 10_000;
/**
 * Ao vivo a bola anda este tempo (s de jogo) atrás do último registo: com pedidos a cada 10 s há sempre posições à
 * frente e a bola nunca pára à espera de dados.
 */
const LIVE_LAG = 25;
/** Sem registos durante mais do que isto (ou mudança de parte): a bola salta em vez de atravessar o campo. */
const GAP = 20;
/** Enquanto a posição se repete, a bola já vai deslizando esta fração do caminho até à próxima. */
const DRIFT = 0.2;
/** Rasto: segundos de jogo e número de segmentos. */
const TRAIL_S = 14;
const TRAIL_N = 14;
const HOME_HEX = '#F5B300';
const AWAY_HEX = '#7C8CFF';

type Pt = SmMatch['ball'][number];

const reduced = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** Onde está a bola, do ponto de vista de quem ataca (a casa ataca para a direita). */
function zone(x: number, y: number, d: SmMatch) {
  const box = y >= 0.2 && y <= 0.8;
  if (x >= 0.843 && box) return { text: `Perigo! ${d.home.name} na área`, side: 'h' as const, hot: true };
  if (x <= 0.157 && box) return { text: `Perigo! ${d.away.name} na área`, side: 'a' as const, hot: true };
  if (x >= 2 / 3) return { text: `${d.home.name} no último terço`, side: 'h' as const, hot: false };
  if (x <= 1 / 3) return { text: `${d.away.name} no último terço`, side: 'a' as const, hot: false };
  return { text: 'Bola no meio-campo', side: null, hot: false };
}

// --- Trajetória -----------------------------------------------------------------------------------
// A Sportmonks dá uma posição a cada ~5 s e muitas vezes repete a mesma durante 10–30 s. Juntamos as repetições num
// só ponto (com início e fim) e desenhamos a bola a deslizar entre pontos, em "tempo virtual": as partes ficam
// seguidas umas às outras (s de jogo), para o modo ao vivo ser só um número a avançar.

interface Key {
  /** Tempo virtual em que a bola chega a esta posição e até quando lá fica (posição repetida). */
  v: number;
  to: number;
  x: number;
  y: number;
  /** Chega aqui por salto (início, intervalo, falha nos registos). */
  brk: boolean;
}
interface Part {
  part: number;
  off: number;
  s0: number;
  s1: number;
}
interface Track {
  keys: Key[];
  parts: Part[];
  /** Tempo virtual de cada ponto de `d.ball`. */
  vs: number[];
  v0: number;
  v1: number;
}

function buildTrack(pts: Pt[]): Track {
  const parts: Part[] = [];
  const keys: Key[] = [];
  const vs: number[] = [];
  for (const [p, sec, x, y] of pts) {
    let cur = parts[parts.length - 1];
    const fresh = !cur || cur.part !== p;
    if (fresh) {
      const end = cur ? cur.off + cur.s1 : 0;
      cur = { part: p, s0: sec, s1: sec, off: end + (cur ? 3 : 0) - sec };
      parts.push(cur);
    }
    cur.s1 = Math.max(cur.s1, sec);
    const v = cur.off + sec;
    vs.push(v);
    const last = keys[keys.length - 1];
    const brk = !last || fresh || v - last.to > GAP;
    if (last && !brk && last.x === x && last.y === y) last.to = v;
    else keys.push({ v, to: v, x, y, brk });
  }
  return { keys, parts, vs, v0: keys[0]?.v ?? 0, v1: keys[keys.length - 1]?.to ?? 0 };
}

/** Parte e segundos do relógio de um tempo virtual. */
function clockOf(tr: Track, v: number): [number, number] {
  let p = tr.parts[0];
  for (const q of tr.parts) if (q.off + q.s0 <= v) p = q;
  return p ? [p.part, Math.max(p.s0, Math.min(p.s1, v - p.off))] : [1, 0];
}

const ease = (u: number) => (u < 0.5 ? 2 * u * u : 1 - (-2 * u + 2) ** 2 / 2);

/** Posição (0–1) no tempo virtual `v`; `still` = 1 parada à espera, 0 em movimento. */
function posAt(tr: Track, v: number, motion: boolean) {
  const ks = tr.keys;
  if (!ks.length) return null;
  if (v <= ks[0].v) return { x: ks[0].x, y: ks[0].y, still: 1 };
  let lo = 0;
  let hi = ks.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (ks[mid].v <= v) lo = mid;
    else hi = mid - 1;
  }
  const k = ks[lo];
  const n = ks[lo + 1];
  if (!n || n.brk || !motion) return { x: k.x, y: k.y, still: 1 };
  const span = n.v - k.v;
  // Pelo menos 2 s para a viagem; antes disso a bola vai-se encaminhando devagar.
  const hold = Math.max(0, Math.min(span - 2, k.to - k.v));
  const u = v - k.v;
  const lead = hold ? DRIFT : 0;
  let g: number;
  let w = 0;
  if (u < hold) g = lead * ease(u / hold);
  else {
    w = (u - hold) / (span - hold);
    g = lead + (1 - lead) * ease(w);
  }
  // Curva ligeira (passes e conduções não são linhas retas), sempre para o mesmo lado em cada troço.
  const dx = n.x - k.x;
  const dy = n.y - k.y;
  const bend = (((lo * 7919) % 7) - 3) / 3;
  const arc = Math.sin(Math.PI * g) * 0.1 * bend;
  return { x: k.x + dx * g - dy * arc * (68 / 105), y: k.y + dy * g + dx * arc * (105 / 68), still: u < hold ? 1 : Math.max(0, 1 - w * 3) };
}

/** Pequeno vaivém (em m) enquanto a jogada está numa zona, em tempo real. */
function wander(t: number, amp: number) {
  return [((Math.sin(t * 1.7) + 0.5 * Math.sin(t * 3.1 + 1.3)) / 1.5) * amp, ((Math.sin(t * 1.3 + 0.7) + 0.5 * Math.sin(t * 2.6 + 2.1)) / 1.5) * amp * 0.8];
}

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
  return <Tracker d={d} f={f} following={following} />;
}

/** Zona da bola, para o ecrã só voltar a ser desenhado quando ela muda. */
const zoneKey = (x: number, y: number) => {
  const box = y >= 0.2 && y <= 0.8;
  return x >= 0.843 && box ? 'H' : x <= 0.157 && box ? 'A' : x >= 2 / 3 ? 'h' : x <= 1 / 3 ? 'a' : 'm';
};

/** Emblema e nome de uma equipa, do lado do campo que defende. */
function Side({ team, align }: { team: Fixture['teams']['home']; align: 'left' | 'right' }) {
  return (
    <span className={`flex min-w-0 flex-1 items-center gap-2 ${align === 'right' ? 'flex-row-reverse text-right' : ''}`}>
      <Crest src={team.logo} size="sm" />
      <span className="min-w-0 truncate text-xs font-semibold">{team.name}</span>
    </span>
  );
}

/** Só o momento atual: ao vivo a bola anda sozinha; com o jogo terminado fica o mapa de território. */
export function Tracker({ d, f, following }: { d: SmMatch; f: Fixture; following: boolean }) {
  const pts = d.ball;
  const track = useMemo(() => buildTrack(pts), [pts]);
  const trackRef = useRef(track);
  trackRef.current = track;
  const motion = !reduced();
  // Tempo virtual da bola: avança a cada frame direto no SVG; o React só volta a desenhar quando muda o minuto ou a zona.
  const pos = useRef(following ? Math.max(track.v0, track.v1 - LIVE_LAG) : track.v1);
  if (!following) pos.current = track.v1;
  const [, setUi] = useState('');
  const [pick, setView] = useState<'ball' | 'heat'>('ball');
  const view = following ? pick : 'heat';
  const viewRef = useRef(view);
  viewRef.current = view;
  const box = useRef<HTMLElement>(null);
  const ball = useRef<SVGGElement>(null);
  const trail = useRef<(SVGLineElement | null)[]>([]);

  useEffect(() => {
    if (!following) return;
    // Fora do ecrã (ou noutra aba) não se desenha nada; o relógio continua a contar.
    let visible = true;
    const io = new IntersectionObserver(([e]) => (visible = e.isIntersecting));
    if (box.current) io.observe(box.current);
    let raf = 0;
    let prev = performance.now();
    let last = '';
    const frame = (t: number) => {
      raf = requestAnimationFrame(frame);
      const dt = Math.min(0.25, (t - prev) / 1000);
      prev = t;
      const tr = trackRef.current;
      let v = pos.current;
      const behind = tr.v1 - LIVE_LAG - v;
      // Tempo real; apanha o atraso aos poucos (ou de vez, se o separador esteve escondido) e abranda se se adiantar.
      if (behind > 120) v = tr.v1 - LIVE_LAG;
      else v += dt * (behind > 30 ? 2.5 : behind > 8 ? 1.3 : behind < -8 ? 0.6 : 1);
      pos.current = v = Math.max(tr.v0, Math.min(v, tr.v1));
      if (!visible) return;
      const p = posAt(tr, v, motion);
      if (!p) return;
      const [part, sec] = clockOf(tr, v);
      const key = `${part}|${Math.floor(sec / 60)}|${zoneKey(p.x, p.y)}`;
      if (key !== last) {
        last = key;
        setUi(key);
      }
      if (viewRef.current !== 'ball' || !ball.current) return;
      const [wx, wy] = motion ? wander(t / 1000, 0.25 + p.still * 0.75) : [0, 0];
      const bx = Math.max(0.6, Math.min(104.4, p.x * 105 + wx));
      const by = Math.max(0.6, Math.min(67.4, p.y * 68 + wy));
      ball.current.setAttribute('transform', `translate(${bx.toFixed(2)} ${by.toFixed(2)})`);
      let ax = bx;
      let ay = by;
      let gone = false;
      for (let k = 0; k < TRAIL_N; k++) {
        const el = trail.current[k];
        if (!el) continue;
        const at = v - ((k + 1) * TRAIL_S) / TRAIL_N;
        const q: ReturnType<typeof posAt> = gone ? null : posAt(tr, at, motion);
        const qx: number = (q?.x ?? 0) * 105;
        const qy: number = (q?.y ?? 0) * 68;
        gone = gone || !q || at < tr.v0 || Math.hypot(qx - ax, qy - ay) > 30;
        if (gone) {
          el.setAttribute('opacity', '0');
          continue;
        }
        el.setAttribute('x1', ax.toFixed(2));
        el.setAttribute('y1', ay.toFixed(2));
        el.setAttribute('x2', qx.toFixed(2));
        el.setAttribute('y2', qy.toFixed(2));
        el.setAttribute('opacity', (0.5 * (1 - k / TRAIL_N)).toFixed(2));
        ax = qx;
        ay = qy;
      }
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      io.disconnect();
    };
  }, [following, motion]);

  const now = pos.current;
  const [part, sec] = clockOf(track, now);
  const minute = Math.floor(sec / 60);
  const here = posAt(track, now, motion);
  const z = following && here ? zone(here.x, here.y, d) : null;
  const clock = here ? clockLabel(part, Math.floor(sec)) : '';
  const status = following ? (d.state === 'HT' ? 'Intervalo' : clock) : d.phase === 'post' ? 'Final' : clock;

  return (
    <section ref={box} className="card mb-4 overflow-hidden" aria-label="Jogo ao vivo: posição da bola">
      {/* Cada equipa do lado que defende: a casa ataca para a direita. */}
      <header className="flex items-center gap-3 border-b border-line px-4 py-2.5">
        <Side team={f.teams.home} align="left" />
        <span className="flex shrink-0 items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-sub">
          {following && (
            <span className="relative flex h-2 w-2">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-win opacity-60 motion-reduce:hidden" />
              <span className="relative inline-flex h-2 w-2 rounded-full bg-win" />
            </span>
          )}
          <span className={`nums ${following ? 'text-win' : ''}`}>{status}</span>
        </span>
        <Side team={f.teams.away} align="right" />
      </header>

      <div className="p-3 sm:p-4">
        <div className="mb-2 flex items-center gap-2">
          <p
            className={`flex min-h-[28px] flex-1 items-center gap-1.5 truncate rounded-lg px-2.5 text-xs font-semibold transition-colors ${
              view === 'ball' && z?.hot ? (z.side === 'h' ? 'bg-amber/15 text-amber' : 'bg-wait/15 text-wait') : 'text-sub'
            }`}
            aria-live={following ? 'polite' : 'off'}
          >
            {view === 'ball' && z?.hot && <Icon name="zap" className="h-3.5 w-3.5 shrink-0" />}
            <span className="truncate">{view === 'heat' ? 'Onde a bola passou mais tempo' : (z?.text ?? '')}</span>
          </p>
          {following && (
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
          )}
        </div>

        <div className="relative aspect-[105/68] w-full overflow-hidden rounded-xl border border-white/10 bg-[#1d6b3a]">
          {/* Emblemas em marca de água, cada um no meio-campo que a equipa defende. */}
          {[f.teams.home, f.teams.away].map((t, i) =>
            t.logo ? (
              <img
                key={i}
                src={t.logo}
                alt=""
                aria-hidden
                loading="lazy"
                className={`pointer-events-none absolute top-1/2 h-[30%] w-auto -translate-y-1/2 object-contain opacity-[0.12] ${i ? 'right-[13%]' : 'left-[13%]'}`}
              />
            ) : null,
          )}
          <Markings className="relative block" />
          <svg
            viewBox="0 0 105 68"
            className="absolute inset-0 h-full w-full"
            role="img"
            aria-label={view === 'heat' ? 'Mapa de território da bola' : `Bola aos ${clock}: ${z?.text ?? ''}`}
          >
            {view === 'heat' && <Heat pts={pts} />}
            {view === 'ball' && (
              <g>
                {/* Terço de ataque de quem tem a bola lá. */}
                <rect
                  x={z?.side === 'a' ? 0 : 70}
                  y={0}
                  width={35}
                  height={68}
                  fill={z?.side === 'a' ? AWAY_HEX : HOME_HEX}
                  opacity={!z?.side ? 0 : z.hot ? 0.2 : 0.09}
                  style={{ transition: 'opacity 400ms, fill 400ms' }}
                />
                {Array.from({ length: TRAIL_N }, (_, k) => (
                  <line
                    key={k}
                    ref={(el) => {
                      trail.current[k] = el;
                    }}
                    stroke="#fff"
                    strokeWidth={0.8 - (k / TRAIL_N) * 0.4}
                    strokeLinecap="round"
                    opacity={0}
                  />
                ))}
                {here && (
                  <BallMark
                    ref={ball}
                    x={here.x * 105}
                    y={here.y * 68}
                  />
                )}
              </g>
            )}
          </svg>
        </div>

        {view === 'heat' && <Territory pts={pts} d={d} />}

        <LiveStats d={d} part={following ? part : 99} minute={following ? minute : 998} />

        {following && (
          <p className="mt-2 flex items-start gap-1.5 text-[11px] leading-snug text-dim">
            <Icon name="info" className="mt-px h-3 w-3 shrink-0" />
            Posição da bola registada a cada ~5 s pela Sportmonks, com o movimento suavizado entre registos.
          </p>
        )}
      </div>
    </section>
  );
}

/** A bola: a posição inicial só se aplica ao montar; depois quem a move é o loop de animação. */
const BallMark = memo(
  forwardRef<SVGGElement, { x: number; y: number }>(function BallMark({ x, y }, ref) {
    const [start] = useState(`translate(${x.toFixed(2)} ${y.toFixed(2)})`);
    return (
      <g ref={ref} transform={start}>
        <circle r={3} fill="#fff" opacity={0.16} />
        <circle r={1.45} fill="#fff" stroke="#0B0F1A" strokeWidth={0.35} />
      </g>
    );
  }),
  () => true,
);

/** Números do jogo até ao minuto atual; só se recalculam quando o minuto muda ou chegam dados novos. */
const LiveStats = memo(function LiveStats({ d, part, minute }: { d: SmMatch; part: number; minute: number }) {
  return <TrendStats d={d} cur={[part, minute * 60, 0, 0]} />;
});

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
