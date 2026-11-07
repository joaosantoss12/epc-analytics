import { useEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useScrollLock } from '../lib/useScrollLock';
import { Icon, type IconName } from './Icon';

/** Segundo painel, aberto ao mesmo tempo, ao lado do principal (em ecrãs estreitos alterna com ele). */
export interface ModalAside {
  title: string;
  heading?: ReactNode;
  content: ReactNode;
  /** Nomes curtos do principal e deste painel para o seletor em ecrãs estreitos. */
  tabs: [{ label: string; icon: IconName }, { label: string; icon: IconName }];
}

export function Modal({
  title,
  onClose,
  children,
  wide,
  heading,
  aside,
}: {
  title: string;
  /** Conteúdo do cabeçalho em vez do título simples (o título continua como etiqueta acessível). */
  heading?: ReactNode;
  onClose: () => void;
  children: ReactNode;
  wide?: boolean;
  aside?: ModalAside;
}) {
  useScrollLock();
  const [pane, setPane] = useState<0 | 1>(0);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  // Com aside, os dois painéis têm altura fixa: não mudam de tamanho com o conteúdo de cada separador.
  const panel = (i: 0 | 1, label: string, head: ReactNode, body: ReactNode) => (
    <div
      role="dialog"
      aria-label={label}
      onClick={(e) => e.stopPropagation()}
      aria-modal="true"
      className={`rise max-h-[92vh] w-full overflow-y-auto rounded-t-2xl border border-line bg-panel shadow-[0_24px_60px_-20px_rgba(0,0,0,0.8)] sm:rounded-2xl ${
        aside ? `h-[92vh] lg:h-[94vh] lg:max-h-[94vh] lg:min-w-0 lg:flex-1 lg:max-w-3xl ${pane === i ? '' : 'max-lg:hidden'}` : wide ? 'sm:max-w-3xl' : 'sm:max-w-lg'
      } ${aside ? 'sm:max-w-3xl' : ''}`}
    >
      <div className="sticky top-0 z-10 border-b border-line bg-panel">
        <div className="flex items-center justify-between py-3 pl-5 pr-3">
          {head ? <div className="mr-2 flex min-w-0 flex-1 items-center gap-2">{head}</div> : <h2 className="truncate font-bold">{label}</h2>}
          <button
            onClick={onClose}
            className="grid h-10 w-10 shrink-0 place-items-center rounded-xl text-sub transition-colors hover:bg-white/[0.06] hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber"
            aria-label="Fechar"
          >
            <Icon name="x" className="h-5 w-5" />
          </button>
        </div>
        {aside && (
          <div className="flex gap-1 px-5 pb-2.5 lg:hidden" role="tablist" aria-label="Painel">
            {aside.tabs.map((t, k) => (
              <button
                key={t.label}
                role="tab"
                aria-selected={pane === k}
                onClick={() => setPane(k as 0 | 1)}
                className={`inline-flex min-h-[36px] flex-1 items-center justify-center gap-1.5 rounded-lg text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber ${
                  pane === k ? 'bg-amber text-ink' : 'bg-white/[0.05] text-sub hover:text-fg'
                }`}
              >
                <Icon name={t.icon} className="h-3.5 w-3.5" />
                {t.label}
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="p-5">{body}</div>
    </div>
  );

  // Portal para o <body>: um antepassado com transform/filtro (animações, blur) prende o `fixed` e o fundo não cobria o topo.
  return createPortal(
    <div
      className={`fixed inset-0 z-50 flex items-end justify-center overscroll-contain bg-ink/35 pt-[env(safe-area-inset-top)] backdrop-blur-md sm:items-center sm:p-4 ${aside ? 'lg:gap-4' : ''}`}
      onClick={onClose}
    >
      {panel(0, title, heading, children)}
      {aside && panel(1, aside.title, aside.heading, aside.content)}
    </div>,
    document.body,
  );
}
