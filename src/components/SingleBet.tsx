import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { BetForm } from './BetForm';
import { Icon } from './Icon';
import { captureSingle, singleBet, slip, useSingleBet, type SlipItem } from '../lib/slip';
import { chatUi, tipFromItem } from '../lib/chat';

// Aviso curto "Adicionada à múltipla" (um de cada vez, mostrado pelo SingleBetHost).
let toast: { id: number; text: string } | null = null;
const toastSubs = new Set<() => void>();
let toastTimer: ReturnType<typeof setTimeout> | undefined;
function showToast(text: string) {
  toast = { id: Date.now(), text };
  toastSubs.forEach((f) => f());
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toast = null;
    toastSubs.forEach((f) => f());
  }, 4500);
}
function hideToast() {
  clearTimeout(toastTimer);
  toast = null;
  toastSubs.forEach((f) => f());
}

/** Formulário único de "aposta simples" (aberto a partir de qualquer "Adicionar aposta") e o aviso da múltipla. */
export function SingleBetHost() {
  const item = useSingleBet();
  const t = useSyncExternalStore(
    (f) => (toastSubs.add(f), () => toastSubs.delete(f)),
    () => toast,
  );
  const [home, away] = item ? item.match.split(/\s+vs\.?\s+/i) : [];
  return (
    <>
      {item && (
        <BetForm
          key={`${item.match}|${item.market}|${item.odd}`}
          onClose={singleBet.close}
          initial={{
            bet_type: 'single',
            home: away ? home.trim() : '',
            away: away ? away.trim() : '',
            selection: away ? '' : item.match,
            market: item.market,
            odd: item.odd,
            competition: item.competition ?? '',
            ...(item.date ? { event_date: item.date } : {}),
          }}
        />
      )}
      {t && (
        <div
          key={t.id}
          role="status"
          aria-live="polite"
          className="rise fixed inset-x-0 bottom-[calc(84px+env(safe-area-inset-bottom))] z-[70] mx-auto flex w-[min(92vw,420px)] items-center gap-3 rounded-xl border border-win/30 bg-panel px-3 py-2.5 shadow-[0_18px_40px_-12px_rgba(0,0,0,0.8)] lg:bottom-6"
        >
          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-win-soft text-win">
            <Icon name="check" className="h-4 w-4" strokeWidth={2.4} />
          </span>
          <p className="min-w-0 flex-1 text-sm">
            <span className="block truncate font-semibold">Adicionada à múltipla</span>
            <span className="block truncate text-xs text-sub">{t.text}</span>
          </p>
          <Link to="/multiplas" onClick={hideToast} className="shrink-0 rounded-lg px-2 py-1.5 text-xs font-bold text-amber hover:bg-amber-soft">
            Ver Múltiplas
          </Link>
          <button type="button" onClick={hideToast} aria-label="Fechar aviso" className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-dim hover:text-fg">
            <Icon name="x" className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </>
  );
}

/** Lê o item que o clique "simples" de cada página iria abrir (sem abrir o formulário). */
function itemOf(run: () => void) {
  let got: Omit<SlipItem, 'id'> | null = null;
  captureSingle(run, (i) => (got = i));
  return got as Omit<SlipItem, 'id'> | null;
}

const BTN =
  'inline-flex shrink-0 items-center justify-center gap-1 rounded-lg text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber';

/**
 * "Adicionar aposta": abre um menu com "Aposta simples" (formulário já preenchido) ou "Juntar à múltipla" (com aviso).
 * `onClick` é o registo como simples de cada página: daí se tira a seleção para as duas opções e para "Partilhar".
 * `icon` = só ícones (botões quadrados); `grow` = o botão estica na linha.
 */
export function SingleBtn({ onClick, label, icon = false, big = false, grow = false }: { onClick: () => void; label: string; icon?: boolean; big?: boolean; grow?: boolean }) {
  const [open, setOpen] = useState(false);
  const [done, setDone] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  const size = icon ? (big ? 'h-11 w-11' : 'h-9 w-9') : 'min-h-[36px] px-3';

  function multi() {
    setOpen(false);
    const i = itemOf(onClick);
    if (!i) return;
    slip.add(i);
    setDone(true);
    showToast(`${i.market} · ${i.match}`);
  }
  function single() {
    setOpen(false);
    onClick();
  }

  return (
    <>
      <button
        ref={btn}
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Adicionar aposta: ${label}`}
        title={done ? 'Já na múltipla · adicionar outra vez' : 'Adicionar aposta (simples ou múltipla)'}
        className={`${BTN} ${size} ${grow ? 'flex-1 sm:flex-none' : ''} ${
          done ? 'bg-win-soft text-win ring-1 ring-inset ring-win/30' : 'bg-amber text-ink hover:bg-amber/90'
        }`}
      >
        <Icon name={done ? 'check' : 'plus'} className={icon ? 'h-4 w-4' : 'h-3.5 w-3.5'} strokeWidth={2.4} />
        {!icon && (done ? 'Adicionada' : 'Adicionar aposta')}
      </button>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          captureSingle(onClick, (i) => chatUi.share(tipFromItem(i)));
        }}
        aria-label={`Partilhar ${label} no chat`}
        title="Partilhar no chat (Tips)"
        className={`${BTN} ${icon ? size : 'h-9 w-9'} border border-line text-sub hover:border-amber/40 hover:bg-amber-soft hover:text-amber`}
      >
        <Icon name="share" className={icon ? 'h-4 w-4' : 'h-3.5 w-3.5'} />
      </button>
      {open && <AddMenu anchor={btn.current} onClose={() => setOpen(false)} onSingle={single} onMulti={multi} />}
    </>
  );
}

function AddMenu({ anchor, onClose, onSingle, onMulti }: { anchor: HTMLElement | null; onClose: () => void; onSingle: () => void; onMulti: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);

  useLayoutEffect(() => {
    if (!anchor || !box.current) return;
    const r = anchor.getBoundingClientRect();
    const w = box.current.offsetWidth, h = box.current.offsetHeight;
    const below = r.bottom + 6 + h <= window.innerHeight - 8;
    setPos({
      top: below ? r.bottom + 6 : Math.max(8, r.top - 6 - h),
      left: Math.min(Math.max(8, r.right - w), window.innerWidth - w - 8),
    });
    box.current.querySelector<HTMLButtonElement>('button')?.focus();
  }, [anchor]);

  useEffect(() => {
    const out = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node) && !anchor?.contains(e.target as Node)) onClose();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
        anchor?.focus();
      }
    };
    const away = () => onClose();
    document.addEventListener('pointerdown', out, true);
    document.addEventListener('keydown', key, true);
    window.addEventListener('resize', away);
    window.addEventListener('scroll', away, true);
    return () => {
      document.removeEventListener('pointerdown', out, true);
      document.removeEventListener('keydown', key, true);
      window.removeEventListener('resize', away);
      window.removeEventListener('scroll', away, true);
    };
  }, [anchor, onClose]);

  const item =
    'flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-white/[0.06] focus-visible:bg-white/[0.06] focus-visible:outline-none';
  return createPortal(
    <div
      ref={box}
      role="menu"
      onClick={(e) => e.stopPropagation()}
      style={pos ? { top: pos.top, left: pos.left } : { top: -9999, left: -9999 }}
      className="fixed z-[60] w-60 rounded-xl border border-line bg-panel p-1.5 shadow-[0_18px_40px_-12px_rgba(0,0,0,0.85)]"
    >
      <button type="button" role="menuitem" className={item} onClick={onSingle}>
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-amber-soft text-amber">
          <Icon name="ticket" className="h-4 w-4" />
        </span>
        <span className="min-w-0">
          <span className="block text-sm font-semibold">Aposta simples</span>
          <span className="block text-[11px] text-dim">Registar já, com tudo preenchido</span>
        </span>
      </button>
      <button type="button" role="menuitem" className={item} onClick={onMulti}>
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-white/[0.06] text-sub">
          <Icon name="layers" className="h-4 w-4" />
        </span>
        <span className="min-w-0">
          <span className="block text-sm font-semibold">Juntar à múltipla</span>
          <span className="block text-[11px] text-dim">Fica na página Múltiplas</span>
        </span>
      </button>
    </div>,
    document.body,
  );
}
