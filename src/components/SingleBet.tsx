import { BetForm } from './BetForm';
import { Icon } from './Icon';
import { singleBet, useSingleBet } from '../lib/slip';

/** Formulário único de "aposta simples", aberto a partir de qualquer "+ Múltipla" da app. */
export function SingleBetHost() {
  const item = useSingleBet();
  if (!item) return null;
  const [home, away] = item.match.split(/\s+vs\.?\s+/i);
  return (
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
  );
}

/**
 * Botão "Simples" ao lado do "+ Múltipla": regista logo a seleção como aposta simples.
 * `icon` = só o ícone (para os botões quadrados), com o nome no aria-label e no title.
 */
export function SingleBtn({ onClick, label, icon = false, big = false }: { onClick: () => void; label: string; icon?: boolean; big?: boolean }) {
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      aria-label={`Registar ${label} como aposta simples`}
      title="Registar como aposta simples"
      className={`inline-flex shrink-0 items-center justify-center gap-1 rounded-lg border border-line text-xs font-semibold text-sub transition-colors hover:border-amber/40 hover:bg-amber-soft hover:text-amber focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber ${
        icon ? (big ? 'h-11 w-11' : 'h-9 w-9') : 'min-h-[36px] px-3'
      }`}
    >
      <Icon name="ticket" className={icon ? 'h-4 w-4' : 'h-3.5 w-3.5'} />
      {!icon && 'Simples'}
    </button>
  );
}
