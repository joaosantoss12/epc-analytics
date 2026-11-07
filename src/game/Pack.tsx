import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from '../components/Icon';
import { useScrollLock } from '../lib/useScrollLock';
import { packById, POS_NAME, RARITIES, sellValue } from './core';
import { CardBack, cardLabel, Mark, PlayerCard } from './Card';
import { useGame, type OpenedCard, type Opening } from './store';
import { faceOf, flagOf, fmt, leagueLogo, prefersReduced, RARITY_TONE } from './util';

// Packs: a arte (loja, packs por abrir) e a abertura. A abertura é o momento do jogo: o pack rasga-se, as cartas
// caem viradas para baixo e o jogador vira-as uma a uma (das piores para as melhores). As Épicas e as Lendárias têm
// entrada própria: primeiro a bandeira, depois o clube, a posição e só então a carta.

function zigzag(n = 14, d = 1.6) {
  const w = 100 / n;
  const pts: string[] = [];
  for (let k = 0; k < n; k++) pts.push(`${k * w}% ${d}%`, `${k * w + w / 2}% 0%`);
  pts.push(`100% ${d}%`, `100% ${100 - d}%`);
  for (let k = 0; k < n; k++) pts.push(`${100 - k * w}% ${100 - d}%`, `${100 - k * w - w / 2}% 100%`);
  pts.push(`0% ${100 - d}%`);
  return `polygon(${pts.join(',')})`;
}
const ZIG = zigzag();
/** Corte por onde o pack rasga (um pouco torto, como à mão). */
const TEAR = [0, 17, 6, 15.5, 12, 17.5, 19, 16, 26, 18, 33, 15.8, 41, 17.2, 48, 16, 56, 18.2, 63, 16.4, 71, 17.8, 78, 15.6, 86, 17.4, 93, 16.2, 100, 17.6];
const tearPoly = (top: boolean) => {
  const line: string[] = [];
  for (let i = 0; i < TEAR.length; i += 2) line.push(`${TEAR[i]}% ${TEAR[i + 1]}%`);
  return top ? `polygon(0 0, 100% 0, ${[...line].reverse().join(',')})` : `polygon(${line.join(',')}, 100% 100%, 0 100%)`;
};

const toneOf = (kind: string) => (kind.startsWith('liga-') ? 'liga' : kind);

/** Arte de um pack. As medidas são relativas à largura (quem usa só lhe dá a largura). */
export function PackArt({ kind, className = '' }: { kind: string; className?: string }) {
  const def = packById(kind);
  const g = def?.guarantee;
  return (
    <div className={`gc-pack gc-pk-${toneOf(kind)} ${className}`} role="img" aria-label={`Pack ${def?.name ?? kind}`}>
      <div className="gc-pack-art" style={{ clipPath: ZIG }}>
        <div className="absolute inset-x-0 top-[9cqw] h-[0.9cqw] bg-[repeating-linear-gradient(90deg,rgba(255,255,255,.4)_0_2cqw,transparent_2cqw_3.6cqw)]" />
        <div className="absolute inset-x-0 bottom-[9cqw] h-[0.9cqw] bg-[repeating-linear-gradient(90deg,rgba(255,255,255,.4)_0_2cqw,transparent_2cqw_3.6cqw)]" />
        <p className="absolute inset-x-0 top-[14cqw] text-center text-[5cqw] font-extrabold uppercase tracking-[0.42em] text-[color:var(--gc-pa)] opacity-90">Craques</p>
        <div className="absolute left-1/2 top-[27cqw] grid h-[50cqw] w-[50cqw] -translate-x-1/2 place-items-center rounded-full bg-black/20 shadow-[inset_0_0_0_0.8cqw_rgba(255,255,255,.18)]">
          {def?.league ? (
            <span className="grid h-[36cqw] w-[36cqw] place-items-center rounded-full bg-white shadow-[0_1cqw_4cqw_rgba(0,0,0,.35)]">
              <img src={leagueLogo(def.league)} alt="" loading="lazy" draggable={false} className="h-[26cqw] w-[26cqw] object-contain" />
            </span>
          ) : (
            <svg viewBox="0 0 100 100" className="h-[38cqw] w-[38cqw] text-[color:var(--gc-pa)] drop-shadow-[0_0_3cqw_rgba(255,255,255,.35)]" aria-hidden>
              <Mark />
            </svg>
          )}
        </div>
        <p className="absolute inset-x-[5cqw] top-[84cqw] truncate text-center text-[11cqw] font-black uppercase leading-none tracking-tight text-white drop-shadow-[0_0.8cqw_1.6cqw_rgba(0,0,0,.45)]">
          {def?.name ?? 'Pack'}
        </p>
        <p className="absolute inset-x-0 top-[99cqw] text-center text-[5.6cqw] font-bold text-white/80">{def?.size ?? '?'} cartas</p>
        {g != null && g > 0 && (
          <p className="absolute inset-x-0 top-[112cqw] text-center">
            <span className="rounded-full bg-black/30 px-[3cqw] py-[1cqw] text-[4.2cqw] font-extrabold uppercase tracking-wider text-[color:var(--gc-pa)]">
              {g === 3 ? 'Lendária garantida' : `${RARITIES[g].name}+ garantida`}
            </span>
          </p>
        )}
      </div>
    </div>
  );
}

/** Abertura do pack que está em `opening` na store (packs comprados, abertos ou o de boas-vindas). */
export function PackOpening() {
  const { opening, closeOpening } = useGame();
  if (!opening) return null;
  return <OpeningView key={opening.cards[0]?.id ?? 0} opening={opening} onClose={closeOpening} />;
}

type Phase = 'sealed' | 'shake' | 'tear' | 'cards';

function OpeningView({ opening, onClose }: { opening: Opening; onClose: () => void }) {
  useScrollLock();
  const { act, busy } = useGame();
  const reduced = useMemo(prefersReduced, []);
  const def = packById(opening.kind);
  // Das piores para as melhores: a melhor carta é sempre a última a ser vista.
  const order = useMemo(() => [...opening.cards].sort((a, b) => a.p.rarity - b.p.rarity || a.p.ovr - b.p.ovr), [opening]);
  const [phase, setPhase] = useState<Phase>('sealed');
  const [up, setUp] = useState<Set<number>>(() => new Set());
  const [walk, setWalk] = useState<{ i: number; step: number } | null>(null);
  const [sold, setSold] = useState<Set<number>>(() => new Set());
  const queue = useRef<number[]>([]);
  const timers = useRef<number[]>([]);
  const later = useCallback((fn: () => void, ms: number) => {
    timers.current.push(window.setTimeout(fn, ms));
  }, []);
  useEffect(() => () => timers.current.forEach(clearTimeout), []);

  // Foco dentro da abertura e de volta onde estava ao fechar.
  const packBtn = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    packBtn.current?.focus();
    return () => prev?.focus?.();
  }, []);

  const open = () => {
    if (phase !== 'sealed') return;
    if (reduced) return setPhase('cards');
    setPhase('shake');
    later(() => setPhase('tear'), 420);
    later(() => setPhase('cards'), 1050);
  };

  const reveal = useCallback((i: number) => setUp((s) => new Set(s).add(i)), []);
  const startWalk = useCallback((i: number) => setWalk({ i, step: reduced ? 3 : 0 }), [reduced]);
  const flip = (i: number) => {
    if (up.has(i) || walk) return;
    if (order[i].p.rarity >= 2) startWalk(i);
    else reveal(i);
  };

  // Entrada das Épicas/Lendárias: bandeira → clube → posição → carta (cada passo sozinho; um toque salta).
  useEffect(() => {
    if (!walk || walk.step >= 3) return;
    const t = window.setTimeout(() => setWalk((w) => (w && w.i === walk.i ? { ...w, step: w.step + 1 } : w)), [950, 950, 750][walk.step]);
    return () => clearTimeout(t);
  }, [walk]);

  const advance = useCallback(() => {
    if (!walk) return;
    if (walk.step < 3) return setWalk({ ...walk, step: 3 });
    reveal(walk.i);
    setWalk(null);
    const next = queue.current.shift();
    if (next != null) later(() => startWalk(next), reduced ? 0 : 280);
  }, [walk, reveal, later, startWalk, reduced]);

  const revealAll = useCallback(() => {
    if (walk) return;
    const hidden = order.map((_, i) => i).filter((i) => !up.has(i));
    const plain = hidden.filter((i) => order[i].p.rarity < 2);
    const special = hidden.filter((i) => order[i].p.rarity >= 2);
    const gap = reduced ? 0 : 150;
    plain.forEach((i, k) => later(() => reveal(i), k * gap));
    if (special.length) {
      queue.current = special.slice(1);
      later(() => startWalk(special[0]), plain.length * gap + (reduced ? 0 : 350));
    }
  }, [walk, order, up, reduced, later, reveal, startWalk]);

  const allUp = up.size === order.length;
  const dupes = order.filter((c) => !c.fresh && !sold.has(c.id));
  const dupeValue = dupes.reduce((s, c) => s + sellValue(c.p.ovr), 0);
  const fresh = order.filter((c) => c.fresh).length;

  const sellDupes = async () => {
    const d = await act('sell-dupes', 'sell', { ids: dupes.map((c) => c.id) });
    if (d?.removeCards) setSold((s) => new Set([...s, ...d.removeCards!]));
  };

  // Escape: salta a entrada, revela o resto ou fecha (as cartas já estão guardadas na coleção).
  const keyRef = useRef<(e: KeyboardEvent) => void>(() => {});
  keyRef.current = (e: KeyboardEvent) => {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    if (walk) advance();
    else if (phase === 'cards' && !allUp) revealAll();
    else onClose();
  };
  useEffect(() => {
    const h = (e: KeyboardEvent) => keyRef.current(e);
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, []);

  const n = order.length;
  const cols = n === 1 ? 1 : n <= 4 ? 2 : 3;
  const colsWide = n === 1 ? 1 : n <= 6 ? n : 5;
  const w = walk ? order[walk.i] : null;

  return createPortal(
    <div role="dialog" aria-modal="true" aria-label={`Abrir pack ${def?.name ?? ''}`} className="fixed inset-0 z-[70] flex flex-col bg-[#05070d]/[0.96] pb-[env(safe-area-inset-bottom)] pt-[env(safe-area-inset-top)] backdrop-blur-md">
      <header className="flex items-center gap-3 px-4 py-3 sm:px-6">
        <div className="min-w-0 flex-1">
          <p className="eyebrow">Pack {def?.name ?? ''}</p>
          <p className="text-sm text-sub">
            {phase === 'cards' ? (
              <>
                <span className="nums font-semibold text-fg">{up.size}</span> de {n} reveladas
              </>
            ) : (
              `${n} ${n === 1 ? 'carta' : 'cartas'} lá dentro`
            )}
          </p>
        </div>
        <button onClick={onClose} className="grid h-11 w-11 place-items-center rounded-xl text-sub transition-colors hover:bg-white/[0.06] hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber" aria-label="Fechar (as cartas já estão na coleção)">
          <Icon name="x" className="h-5 w-5" />
        </button>
      </header>

      <main className="relative flex-1 overflow-y-auto overscroll-contain px-4 pb-6 sm:px-6">
        {phase !== 'cards' ? (
          <div className="flex min-h-full flex-col items-center justify-center gap-6 py-6">
            <button
              ref={packBtn}
              onClick={open}
              className="relative w-[min(58vw,270px)] rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber focus-visible:ring-offset-4 focus-visible:ring-offset-ink"
              aria-label={`Abrir o pack ${def?.name ?? ''}`}
            >
              {phase === 'tear' ? (
                <div className="relative">
                  <div className="gc-tear-body" style={{ clipPath: tearPoly(false) }}>
                    <PackArt kind={opening.kind} />
                  </div>
                  <div className="gc-tear-cap absolute inset-0" style={{ clipPath: tearPoly(true) }}>
                    <PackArt kind={opening.kind} />
                  </div>
                  <span className="gc-burst" />
                </div>
              ) : (
                <div className={phase === 'shake' ? 'gc-shake' : 'gc-float'}>
                  <PackArt kind={opening.kind} className="drop-shadow-[0_30px_40px_rgba(0,0,0,0.6)]" />
                </div>
              )}
            </button>
            <p className={`flex items-center gap-2 text-sm font-semibold text-sub transition-opacity ${phase === 'sealed' ? 'opacity-100' : 'opacity-0'}`}>
              <Icon name="sparkles" className="h-4 w-4 text-amber" /> Toca no pack para abrir
            </p>
          </div>
        ) : (
          <div
            className="mx-auto grid grid-cols-[repeat(var(--c),minmax(0,1fr))] gap-3 py-4 sm:grid-cols-[repeat(var(--cw),minmax(0,1fr))] sm:gap-4"
            style={{ '--c': cols, '--cw': colsWide, maxWidth: n === 1 ? 260 : colsWide * 190 } as CSSProperties}
          >
            {order.map((c, i) => (
              <Slot key={c.id} c={c} i={i} n={n} up={up.has(i)} sold={sold.has(c.id)} delay={reduced ? 0 : i * 70} onFlip={() => flip(i)} />
            ))}
          </div>
        )}

        {w && walk && <Walkout c={w} step={walk.step} onNext={advance} />}
      </main>

      {phase === 'cards' && (
        <footer className="border-t border-line bg-panel/80 px-4 py-3 sm:px-6">
          {!allUp ? (
            <div className="mx-auto flex max-w-3xl items-center justify-between gap-3">
              <p className="text-xs text-sub">Toca numa carta para a virar.</p>
              <button className="btn-primary" onClick={revealAll} disabled={!!walk}>
                <Icon name="eye" className="h-4 w-4" /> Revelar tudo
              </button>
            </div>
          ) : (
            <div className="mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-3">
              <p className="text-sm text-sub">
                <span className="font-semibold text-win">{fresh} {fresh === 1 ? 'nova' : 'novas'}</span>
                {order.length - fresh > 0 && <> · {order.length - fresh} {order.length - fresh === 1 ? 'repetida' : 'repetidas'}</>}
              </p>
              <div className="flex flex-wrap gap-2">
                {dupes.length > 0 && (
                  <button className="btn-ghost" onClick={sellDupes} disabled={!!busy}>
                    <Icon name="coins" className="h-4 w-4 text-amber" /> Vender repetidas <span className="nums text-amber">+{fmt(dupeValue)}</span>
                  </button>
                )}
                <button className="btn-primary" onClick={onClose}>
                  Continuar <Icon name="arrowRight" className="h-4 w-4" />
                </button>
              </div>
            </div>
          )}
        </footer>
      )}
    </div>,
    document.body,
  );
}

function Slot({ c, i, n, up, sold, delay, onFlip }: { c: OpenedCard; i: number; n: number; up: boolean; sold: boolean; delay: number; onFlip: () => void }) {
  const face = faceOf(c.p);
  return (
    <div className="gc-deal relative" style={{ animationDelay: `${delay}ms` }}>
      <button
        onClick={onFlip}
        disabled={up}
        className={`gc-flip block w-full rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber disabled:cursor-default ${up ? 'is-flipped' : 'cursor-pointer'}`}
        aria-label={up ? `${cardLabel(face)}${c.fresh ? ', nova' : ', repetida'}` : `Carta ${i + 1} de ${n}, por revelar`}
      >
        <div className="gc-flip-inner">
          <div className="gc-face">
            <CardBack hint={c.p.rarity} />
          </div>
          <div className="gc-face gc-face-front">
            <PlayerCard face={face} attrs={c.p.attrs} className={sold ? 'opacity-40 grayscale' : ''} />
          </div>
        </div>
      </button>
      {up && (
        <span
          className={`pointer-events-none absolute -top-2 left-1/2 -translate-x-1/2 rounded-full px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider shadow ${
            sold ? 'bg-white/15 text-sub' : c.fresh ? 'bg-win text-ink' : 'bg-white/10 text-sub ring-1 ring-inset ring-white/15'
          }`}
        >
          {sold ? 'Vendida' : c.fresh ? 'Nova' : `Repetida · ${fmt(sellValue(c.p.ovr))}`}
        </span>
      )}
    </div>
  );
}

/** Entrada de uma Épica ou Lendária. Toca para saltar os passos; na carta, toca para continuar. */
function Walkout({ c, step, onNext }: { c: OpenedCard; step: number; onNext: () => void }) {
  const p = c.p;
  const t = RARITY_TONE[p.rarity];
  const flag = flagOf(p.natCode);
  const glow = { background: `radial-gradient(60% 50% at 50% 45%, ${t.glow}55, transparent 70%), #05070d` };
  return (
    <button onClick={onNext} className="fixed inset-0 z-[75] flex flex-col items-center justify-center gap-6 overflow-hidden px-6 focus-visible:outline-none" style={glow} aria-label={step < 3 ? 'Saltar a apresentação' : 'Continuar'}>
      {step === 3 && <span className="gc-rays" style={{ '--gc-ray': `${t.glow}2e` } as CSSProperties} />}
      <p className={`relative text-xs font-extrabold uppercase tracking-[0.4em] ${t.text}`}>{RARITIES[p.rarity].name}</p>
      <div key={step} className={step === 3 ? 'gc-pop relative' : 'gc-clue relative flex flex-col items-center gap-4'}>
        {step === 0 &&
          (flag ? (
            <>
              <img src={flag} alt="" className="h-20 w-auto rounded-md shadow-[0_10px_30px_rgba(0,0,0,.5)] ring-1 ring-white/20" />
              <p className="text-2xl font-extrabold">{p.nat || 'Nacionalidade'}</p>
            </>
          ) : (
            <p className="text-2xl font-extrabold">{p.nat || 'De algures no mundo'}</p>
          ))}
        {step === 1 && (
          <>
            {p.clubLogo && <img src={p.clubLogo} alt="" className="crest-img h-24 w-24 object-contain" />}
            <p className="text-center text-2xl font-extrabold">{p.club}</p>
          </>
        )}
        {step === 2 && (
          <>
            <span className="nums text-6xl font-black text-white/90">{p.pos}</span>
            <p className="text-2xl font-extrabold">{POS_NAME[p.pos]}</p>
          </>
        )}
        {step === 3 && <PlayerCard face={faceOf(p)} attrs={p.attrs} className="w-[min(68vw,290px)] drop-shadow-[0_24px_50px_rgba(0,0,0,.6)]" />}
      </div>
      <p className="relative text-sm font-medium text-sub">{step < 3 ? 'Toca para saltar' : c.fresh ? 'Nova na coleção! Toca para continuar' : 'Toca para continuar'}</p>
    </button>
  );
}
