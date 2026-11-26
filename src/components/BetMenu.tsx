import { useEffect, useLayoutEffect, useRef, useState, type TouchEvent as RTouchEvent } from 'react';
import { createPortal } from 'react-dom';
import { useData } from '../context/DataContext';
import { chatUi, tipFromBet } from '../lib/chat';
import { STATUS_LABEL, STATUS_STYLE, type Bet, type BetStatus } from '../lib/types';
import { Icon, type IconName } from './Icon';

export interface BetMenuState {
  bet: Bet;
  x: number;
  y: number;
}

const QUICK: { status: BetStatus; icon: IconName; label?: string }[] = [
  { status: 'green', icon: 'check' },
  { status: 'red', icon: 'x' },
  { status: 'void', icon: 'undo', label: 'Devolvida' },
  { status: 'half_green', icon: 'check' },
  { status: 'half_red', icon: 'x' },
  { status: 'pending', icon: 'clock' },
];

/**
 * Menu rápido de uma aposta (botão direito, toque longo ou "⋯"): mudar o resultado sem abrir a edição,
 * cashout, editar, duplicar e apagar.
 */
export function BetMenu({
  state,
  onClose,
  onEdit,
  onDuplicate,
  onSelect,
}: {
  state: BetMenuState;
  onClose: () => void;
  onEdit: (b: Bet, patch?: Partial<Bet>) => void;
  onDuplicate: (b: Bet) => void;
  onSelect?: (b: Bet) => void;
}) {
  const { setBetStatus, deleteBets } = useData();
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: state.x, top: state.y });
  const { bet } = state;

  // Mantém o menu dentro do ecrã.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const { width, height } = el.getBoundingClientRect();
    const left = Math.max(8, Math.min(state.x, window.innerWidth - width - 8));
    const top = state.y + height > window.innerHeight - 8 ? Math.max(8, state.y - height) : state.y;
    setPos({ left, top });
    el.querySelector<HTMLButtonElement>('button')?.focus();
  }, [state.x, state.y]);

  useEffect(() => {
    const close = (e: Event) => {
      if (e instanceof MouseEvent || e instanceof TouchEvent) {
        if (ref.current?.contains(e.target as Node)) return;
      }
      onClose();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const items = [...(ref.current?.querySelectorAll<HTMLButtonElement>('button') ?? [])];
        const i = items.indexOf(document.activeElement as HTMLButtonElement);
        items[(i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]?.focus();
      }
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('touchstart', close);
    document.addEventListener('keydown', key);
    window.addEventListener('resize', onClose);
    window.addEventListener('scroll', onClose, true);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('touchstart', close);
      document.removeEventListener('keydown', key);
      window.removeEventListener('resize', onClose);
      window.removeEventListener('scroll', onClose, true);
    };
  }, [onClose]);

  const run = (fn: () => unknown) => () => {
    onClose();
    void fn();
  };

  const item = 'flex min-h-[36px] w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-sm transition-colors focus-visible:outline-none';

  return createPortal(
    <div
      ref={ref}
      role="menu"
      aria-label="Ações da aposta"
      style={{ left: pos.left, top: pos.top }}
      className="fixed z-[70] w-56 rounded-xl border border-line bg-panel p-1.5 shadow-2xl shadow-black/50"
      onContextMenu={(e) => e.preventDefault()}
    >
      <p className="truncate px-2.5 pb-1.5 pt-1 text-[11px] text-dim">{[bet.home && bet.away ? `${bet.home} – ${bet.away}` : bet.selection, bet.market].filter(Boolean).join(' · ') || 'Aposta'}</p>
      <div className="grid grid-cols-2 gap-1">
        {QUICK.map((q) => (
          <button
            key={q.status}
            role="menuitem"
            disabled={bet.status === q.status}
            onClick={run(() => setBetStatus([bet.id], q.status))}
            className={`flex min-h-[36px] items-center gap-1.5 rounded-lg px-2 text-xs font-semibold transition-opacity hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber disabled:cursor-default disabled:opacity-40 ${STATUS_STYLE[q.status]}`}
          >
            <Icon name={q.icon} className="h-3.5 w-3.5" /> {q.label ?? STATUS_LABEL[q.status]}
          </button>
        ))}
      </div>
      <div className="my-1.5 h-px bg-line" />
      <button role="menuitem" className={`${item} text-sub hover:bg-white/[0.05] hover:text-fg focus-visible:bg-white/[0.05]`} onClick={run(() => onEdit(bet, { status: 'cashout' }))}>
        <Icon name="coins" className="h-4 w-4" /> Cashout…
      </button>
      <button role="menuitem" className={`${item} text-sub hover:bg-white/[0.05] hover:text-fg focus-visible:bg-white/[0.05]`} onClick={run(() => onEdit(bet))}>
        <Icon name="edit" className="h-4 w-4" /> Editar
      </button>
      <button role="menuitem" className={`${item} text-sub hover:bg-white/[0.05] hover:text-fg focus-visible:bg-white/[0.05]`} onClick={run(() => onDuplicate(bet))}>
        <Icon name="layers" className="h-4 w-4" /> Duplicar
      </button>
      <button role="menuitem" className={`${item} text-sub hover:bg-white/[0.05] hover:text-fg focus-visible:bg-white/[0.05]`} onClick={run(() => chatUi.share(tipFromBet(bet)))}>
        <Icon name="share" className="h-4 w-4" /> Partilhar no chat
      </button>
      {onSelect && (
        <button role="menuitem" className={`${item} text-sub hover:bg-white/[0.05] hover:text-fg focus-visible:bg-white/[0.05]`} onClick={run(() => onSelect(bet))}>
          <Icon name="check" className="h-4 w-4" /> Selecionar
        </button>
      )}
      <button
        role="menuitem"
        className={`${item} text-loss hover:bg-loss-soft focus-visible:bg-loss-soft`}
        onClick={run(() => {
          if (confirm('Apagar esta aposta?')) return deleteBets([bet.id]);
        })}
      >
        <Icon name="trash" className="h-4 w-4" /> Apagar
      </button>
    </div>,
    document.body,
  );
}

/** Toque longo (telemóvel) abre o menu; devolve handlers e se o último toque foi longo (para ignorar o clique). */
export function useLongPress(open: (x: number, y: number) => void, ms = 500) {
  const timer = useRef<number | null>(null);
  const fired = useRef(false);
  const start = useRef({ x: 0, y: 0 });
  const clear = () => {
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = null;
  };
  return {
    fired,
    handlers: {
      onTouchStart: (e: RTouchEvent) => {
        fired.current = false;
        const t = e.touches[0];
        start.current = { x: t.clientX, y: t.clientY };
        clear();
        timer.current = window.setTimeout(() => {
          fired.current = true;
          navigator.vibrate?.(10);
          open(start.current.x, start.current.y);
        }, ms);
      },
      onTouchMove: (e: RTouchEvent) => {
        const t = e.touches[0];
        if (Math.hypot(t.clientX - start.current.x, t.clientY - start.current.y) > 10) clear();
      },
      onTouchEnd: clear,
      onTouchCancel: clear,
    },
  };
}
