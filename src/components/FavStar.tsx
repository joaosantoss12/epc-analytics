import type { KeyboardEvent, MouseEvent } from 'react';
import { useData } from '../context/DataContext';
import type { FavKind } from '../lib/types';
import { Icon } from './Icon';

/**
 * Estrela de favorito para ligas e equipas. É um <span role="button"> para poder viver
 * dentro de linhas e cartões clicáveis sem abrir o jogo nem aninhar botões.
 */
export function FavStar({
  kind,
  id,
  name,
  logo,
  size = 'sm',
  className = '',
}: {
  kind: FavKind;
  id: number | null | undefined;
  name: string;
  logo?: string | null;
  size?: 'xs' | 'sm' | 'md';
  className?: string;
}) {
  const { isFavorite, toggleFavorite } = useData();
  if (!id) return null;
  const on = isFavorite(kind, id);
  const box = { xs: 'h-6 w-6', sm: 'h-7 w-7', md: 'h-9 w-9' }[size];
  const icon = { xs: 'h-3.5 w-3.5', sm: 'h-4 w-4', md: 'h-5 w-5' }[size];
  const label = `${on ? 'Remover' : 'Adicionar'} ${name} ${on ? 'dos' : 'aos'} favoritos`;

  function act(e: MouseEvent | KeyboardEvent) {
    e.preventDefault();
    e.stopPropagation();
    void toggleFavorite(kind, { id: id!, name, logo });
  }

  return (
    <span
      role="button"
      tabIndex={0}
      aria-pressed={on}
      aria-label={label}
      title={label}
      onClick={act}
      onPointerDown={(e) => e.stopPropagation()}
      onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && act(e)}
      className={`${box} inline-grid shrink-0 cursor-pointer place-items-center rounded-full transition-[color,background-color,transform] duration-150 hover:bg-white/[0.06] active:scale-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber ${
        on ? 'text-amber' : 'text-dim hover:text-amber'
      } ${className}`}
    >
      <Icon name="star" filled={on} className={icon} strokeWidth={on ? 1.6 : 1.8} />
    </span>
  );
}

/** Interruptor "Só favoritos" para listas de jogos e equipas. */
export function FavFilter({ on, onChange }: { on: boolean; onChange: (on: boolean) => void }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={() => onChange(!on)}
      className={`inline-flex min-h-[44px] shrink-0 items-center gap-2 rounded-xl border px-3 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber ${
        on ? 'border-amber/40 bg-amber-soft text-amber' : 'border-line bg-white/[0.02] text-sub hover:text-fg'
      }`}
    >
      <Icon name="star" filled={on} className="h-4 w-4" />
      Só favoritos
    </button>
  );
}
