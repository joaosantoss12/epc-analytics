import { useEffect, useRef, useState } from 'react';
import { THEMES, useTheme, type Theme, type ThemeChoice } from '../lib/theme';
import { Icon } from './Icon';

const EMOJI: Record<Theme, string> = { none: '', snow: '❄️', christmas: '🎄', halloween: '🎃' };
const OPT_EMOJI: Record<ThemeChoice, string> = { none: '⚪', auto: '📅', snow: '❄️', christmas: '🎄', halloween: '🎃' };

/** Botão compacto para trocar o tema sazonal (canto superior direito). O menu abre por baixo, alinhado à direita. */
export function ThemeMenu({ className = '', size = 'md' }: { className?: string; size?: 'md' | 'lg' }) {
  const [choice, active, setTheme] = useTheme();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const down = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const key = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('pointerdown', down);
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('pointerdown', down);
      document.removeEventListener('keydown', key);
    };
  }, [open]);

  const cur = THEMES.find((t) => t.value === choice)!;
  const box = size === 'lg' ? 'h-11 w-11 rounded-xl' : 'h-9 w-9 rounded-lg';

  return (
    <div ref={ref} className={`relative shrink-0 ${className}`}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Tema: ${cur.label}`}
        title={`Tema: ${cur.label}`}
        className={`grid ${box} place-items-center text-sub transition-colors hover:bg-white/[0.06] hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber ${
          open ? 'bg-white/[0.06] text-fg' : ''
        }`}
      >
        {active === 'none' ? <Icon name="sparkles" className="h-[18px] w-[18px]" /> : <span className="text-lg leading-none">{EMOJI[active]}</span>}
      </button>
      {open && (
        <div role="menu" aria-label="Tema" className="absolute right-0 top-full z-40 mt-2 w-60 max-w-[calc(100vw-2rem)] rounded-xl border border-line bg-panel p-1.5 shadow-xl shadow-black/40">
          <p className="px-2.5 pb-1 pt-1.5 text-[11px] font-bold uppercase tracking-wider text-dim">Tema</p>
          {THEMES.map((t) => (
            <button
              key={t.value}
              type="button"
              role="menuitemradio"
              aria-checked={choice === t.value}
              onClick={() => {
                setTheme(t.value);
                setOpen(false);
              }}
              className={`flex min-h-[40px] w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-sm transition-colors hover:bg-white/[0.06] ${
                choice === t.value ? 'text-amber' : 'text-fg'
              }`}
            >
              <span className="w-5 text-center" aria-hidden>
                {OPT_EMOJI[t.value]}
              </span>
              <span className="flex-1">{t.label}</span>
              {choice === t.value && <Icon name="check" className="h-4 w-4" />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
