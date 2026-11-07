import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { PANE_NAME } from '../lib/embed';
import { Icon, type IconName } from './Icon';
import type { NavItem } from './Layout';

/**
 * Ecrã dividido (só desktop): duas páginas lado a lado, cada uma num iframe do próprio site.
 * Cada iframe tem a sua própria largura de ecrã, por isso cada página se adapta ao espaço que tem
 * (numa metade estreita vê-se o layout de tablet/telemóvel, sem nada cortado).
 * O URL do browser acompanha a página da esquerda; a barra lateral navega a da esquerda.
 */

const KEY = 'stakely_split';
const MIN_PANE = 380;

interface SplitState {
  open: boolean;
  /** Página da direita. */
  path: string;
  /** Fração da área de conteúdo ocupada pela página da direita. */
  frac: number;
}

function load(): SplitState {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? '') as Partial<SplitState>;
    return { open: !!s.open, path: typeof s.path === 'string' && s.path.startsWith('/') ? s.path : '/banca', frac: Number(s.frac) || 0.5 };
  } catch {
    return { open: false, path: '/banca', frac: 0.5 };
  }
}

export function useSplit() {
  const [state, setState] = useState(load);
  useEffect(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(state));
    } catch {
      /* armazenamento indisponível */
    }
  }, [state]);
  const set = useCallback((patch: Partial<SplitState>) => setState((s) => ({ ...s, ...patch })), []);
  return [state, set] as const;
}

const desktopQuery = '(min-width: 1024px)';
export function useDesktop() {
  return useSyncExternalStore(
    (cb) => {
      const m = window.matchMedia(desktopQuery);
      m.addEventListener('change', cb);
      return () => m.removeEventListener('change', cb);
    },
    () => window.matchMedia(desktopQuery).matches,
  );
}

function clampFrac(f: number, sidebar: number) {
  const avail = window.innerWidth - sidebar;
  const min = Math.min(0.45, MIN_PANE / avail);
  return Math.min(1 - min, Math.max(min, f));
}

/** Parte de base da rota ("/jogos?x=1" → "/jogos"), para o seletor de página. */
export const basePath = (path: string) => '/' + (path.split(/[?#]/)[0].split('/')[1] ?? '');

type Msg = { type: 'stakely:path' | 'stakely:navigate'; path: string };

/** Dentro do iframe: diz ao pai em que página está e aceita pedidos de navegação. */
export function PaneBridge() {
  const loc = useLocation();
  const navigate = useNavigate();
  useEffect(() => {
    window.parent.postMessage({ type: 'stakely:path', path: loc.pathname + loc.search } satisfies Msg, window.location.origin);
  }, [loc.pathname, loc.search]);
  useEffect(() => {
    const on = (e: MessageEvent<Msg>) => {
      if (e.origin === window.location.origin && e.source === window.parent && e.data?.type === 'stakely:navigate') navigate(e.data.path);
    };
    window.addEventListener('message', on);
    return () => window.removeEventListener('message', on);
  }, [navigate]);
  return null;
}

type FrameRef = RefObject<HTMLIFrameElement | null>;

const send = (frame: FrameRef, path: string) =>
  frame.current?.contentWindow?.postMessage({ type: 'stakely:navigate', path } satisfies Msg, window.location.origin);

/** Ouve as mudanças de página de um iframe. */
function useFramePath(frame: FrameRef, onPath: (path: string) => void) {
  const cb = useRef(onPath);
  useEffect(() => {
    cb.current = onPath;
  });
  useEffect(() => {
    const on = (e: MessageEvent<Msg>) => {
      if (e.origin === window.location.origin && e.source === frame.current?.contentWindow && e.data?.type === 'stakely:path') cb.current(e.data.path);
    };
    window.addEventListener('message', on);
    return () => window.removeEventListener('message', on);
  }, [frame]);
}

/** As duas metades: ocupam as colunas 2 e 3 da grelha do Layout. */
export function SplitView({
  pages,
  state,
  set,
  sidebar,
}: {
  pages: NavItem[];
  state: SplitState;
  set: (patch: Partial<SplitState>) => void;
  /** Largura atual do menu lateral (normal ou encolhido). */
  sidebar: number;
}) {
  const loc = useLocation();
  const navigate = useNavigate();
  const here = loc.pathname + loc.search;
  const left = useRef<HTMLIFrameElement>(null);
  const right = useRef<HTMLIFrameElement>(null);
  const [leftSrc] = useState(here); // só a primeira carga; depois navega-se por mensagem
  const [rightSrc] = useState(state.path);
  const [dragging, setDragging] = useState(false);
  const lastLeft = useRef(here);

  // Esquerda → URL do browser (sem criar entradas novas no histórico).
  useFramePath(left, (p) => {
    lastLeft.current = p;
    if (p !== window.location.pathname + window.location.search) navigate(p, { replace: true });
  });
  useFramePath(right, (p) => set({ path: p }));

  // Barra lateral (ou voltar atrás) → página da esquerda.
  useEffect(() => {
    if (here !== lastLeft.current) {
      lastLeft.current = here;
      send(left, here);
    }
  }, [here]);

  function swap() {
    send(left, state.path);
    send(right, here);
  }

  function startDrag(e: ReactPointerEvent<HTMLDivElement>) {
    e.preventDefault();
    setDragging(true);
    const move = (ev: PointerEvent) => set({ frac: clampFrac((window.innerWidth - ev.clientX) / (window.innerWidth - sidebar), sidebar) });
    const up = () => {
      setDragging(false);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  }

  function onKey(e: KeyboardEvent) {
    const step = e.shiftKey ? 0.1 : 0.03;
    if (e.key === 'ArrowLeft') set({ frac: clampFrac(state.frac + step, sidebar) });
    else if (e.key === 'ArrowRight') set({ frac: clampFrac(state.frac - step, sidebar) });
    else if (e.key === 'Home' || e.key === 'Enter') set({ frac: 0.5 });
    else return;
    e.preventDefault();
  }

  return (
    <>
      <section aria-label="Página da esquerda" className="sticky top-0 flex h-screen min-w-0 flex-col self-start">
        <PaneHeader id="split-left" label="Página da esquerda" pages={pages} path={here} onPick={(p) => send(left, p)}>
          <PaneButton icon="external" label="Abrir a página da esquerda num separador novo" onClick={() => window.open(here, '_blank', 'noopener')} />
        </PaneHeader>
        <PaneFrame frame={left} name={`${PANE_NAME}-l`} src={leftSrc} title="Página da esquerda" dragging={dragging} />
      </section>

      <section aria-label="Página da direita" className="sticky top-0 flex h-screen min-w-0 self-start">
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="Ajustar largura das páginas (setas; Enter repõe a meio)"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round((1 - state.frac) * 100)}
          tabIndex={0}
          onPointerDown={startDrag}
          onDoubleClick={() => set({ frac: 0.5 })}
          onKeyDown={onKey}
          title="Arrasta para ajustar · duplo clique repõe a meio"
          className="group relative z-10 w-2 shrink-0 cursor-col-resize touch-none bg-panel focus-visible:outline-none"
        >
          <span
            className={`absolute inset-y-0 left-1/2 w-px -translate-x-1/2 transition-colors ${
              dragging ? 'bg-amber' : 'bg-line group-hover:bg-amber/60 group-focus-visible:bg-amber'
            }`}
          />
          <span
            className={`absolute left-1/2 top-1/2 h-10 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full transition-colors ${
              dragging ? 'bg-amber' : 'bg-white/15 group-hover:bg-amber/70 group-focus-visible:bg-amber'
            }`}
          />
        </div>
        <div className="flex min-w-0 flex-1 flex-col">
          <PaneHeader id="split-right" label="Página da direita" pages={pages} path={state.path} onPick={(p) => send(right, p)}>
            <PaneButton icon="swap" label="Trocar as páginas de lado" onClick={swap} />
            <PaneButton icon="external" label="Abrir a página da direita num separador novo" onClick={() => window.open(state.path, '_blank', 'noopener')} />
            <PaneButton icon="x" label="Fechar ecrã dividido" onClick={() => set({ open: false })} />
          </PaneHeader>
          <PaneFrame frame={right} name={PANE_NAME} src={rightSrc} title="Página da direita" dragging={dragging} />
        </div>
      </section>
    </>
  );
}

function PaneHeader({
  id,
  label,
  pages,
  path,
  onPick,
  children,
}: {
  id: string;
  label: string;
  pages: NavItem[];
  path: string;
  onPick: (path: string) => void;
  children: ReactNode;
}) {
  const current = basePath(path);
  const known = pages.some((p) => p.to === current);
  return (
    <header className="flex h-14 shrink-0 items-center gap-1.5 border-b border-line bg-panel px-3">
      <label className="sr-only" htmlFor={id}>
        {label}
      </label>
      <div className="relative mr-auto min-w-0 max-w-xs flex-1">
        <select
          id={id}
          value={known ? current : ''}
          onChange={(e) => onPick(e.target.value)}
          className="input min-h-[40px] w-full cursor-pointer appearance-none py-1.5 pr-9 text-sm font-semibold"
        >
          {!known && <option value="">Outra página</option>}
          {pages.map((p) => (
            <option key={p.to} value={p.to}>
              {p.label}
            </option>
          ))}
        </select>
        <svg viewBox="0 0 20 20" aria-hidden className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-sub" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
          <path d="M6 8l4 4 4-4" />
        </svg>
      </div>
      {children}
    </header>
  );
}

function PaneFrame({ frame, name, src, title, dragging }: { frame: FrameRef; name: string; src: string; title: string; dragging: boolean }) {
  const [ready, setReady] = useState(false);
  return (
    <div className="relative min-h-0 flex-1 bg-ink">
      <iframe
        ref={frame}
        name={name}
        src={src}
        title={title}
        onLoad={() => setReady(true)}
        className={`h-full w-full border-0 ${dragging ? 'pointer-events-none' : ''}`}
      />
      {!ready && <div className="absolute inset-0 grid place-items-center text-sm text-sub">A carregar…</div>}
    </div>
  );
}

function PaneButton({ icon, label, onClick }: { icon: IconName; label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={label}
      aria-label={label}
      className="grid h-10 w-10 shrink-0 place-items-center rounded-lg text-sub transition-colors hover:bg-white/[0.06] hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber"
    >
      <Icon name={icon} className="h-4 w-4" />
    </button>
  );
}
