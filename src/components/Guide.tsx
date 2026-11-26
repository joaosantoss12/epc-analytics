// Peças do guia com capturas (Início e página PRO). As capturas usam dados fictícios e vivem em public/guide.

import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from './Icon';

export type Shot = { src: string; alt: string; h?: number };
export const shot = (name: string, alt: string, h = 800): Shot => ({ src: `/guide/${name}.webp`, alt, h });

export function Figure({ s }: { s: Shot }) {
  const [open, setOpen] = useState(false);
  return (
    <figure className="overflow-hidden rounded-xl border border-line bg-ink">
      <button type="button" onClick={() => setOpen(true)} title="Ampliar imagem" aria-label={`Ampliar: ${s.alt}`} className="block w-full cursor-zoom-in focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-amber">
        <img src={s.src} alt={s.alt} width={1040} height={s.h} loading="lazy" decoding="async" className="block h-auto w-full" />
      </button>
      <figcaption className="border-t border-line px-3 py-2 text-xs text-dim">{s.alt}</figcaption>
      {open && <Zoom s={s} onClose={() => setOpen(false)} />}
    </figure>
  );
}

/**
 * Imagem ampliada dentro da app (antes abria o ficheiro num separador novo: na app instalada não havia como voltar).
 * Fecha no ✕, ao tocar fora, com Esc e com o botão/gesto de voltar do telemóvel (entra no histórico).
 */
function Zoom({ s, onClose }: { s: Shot; onClose: () => void }) {
  /** Tamanho real (desliza para ver) em vez de caber no ecrã. */
  const [full, setFull] = useState(false);
  useEffect(() => {
    history.pushState({ zoom: true }, '');
    const onPop = () => onClose();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && history.back();
    window.addEventListener('popstate', onPop);
    window.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('popstate', onPop);
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
    // Só ao abrir.
  }, []);
  const close = () => history.back();

  return createPortal(
    <div role="dialog" aria-modal="true" aria-label={s.alt} className="fixed inset-0 z-[200] flex flex-col bg-black/90" onClick={close}>
      <div className="flex items-center gap-2 px-3 pb-2 pt-[max(0.75rem,env(safe-area-inset-top))]">
        <p className="min-w-0 flex-1 truncate text-xs text-sub">{s.alt}</p>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setFull((f) => !f);
          }}
          className="min-h-[44px] rounded-lg px-3 text-xs font-bold text-sub hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber"
        >
          {full ? 'Caber no ecrã' : 'Tamanho real'}
        </button>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            close();
          }}
          aria-label="Fechar"
          autoFocus
          className="grid h-11 w-11 place-items-center rounded-full bg-white/10 text-fg hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber"
        >
          <Icon name="x" className="h-5 w-5" />
        </button>
      </div>
      <div className={`min-h-0 flex-1 overflow-auto overscroll-contain px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] ${full ? '' : 'grid place-items-center'}`}>
        <img
          src={s.src}
          alt={s.alt}
          onClick={(e) => e.stopPropagation()}
          className={full ? 'h-auto w-[1040px] max-w-none' : 'max-h-[calc(100dvh-6rem)] max-w-full object-contain'}
        />
      </div>
    </div>,
    document.body,
  );
}

export function Steps({ steps }: { steps: string[] }) {
  return (
    <ol className="space-y-2">
      {steps.map((t, i) => (
        <li key={i} className="flex gap-3 text-sm leading-relaxed text-sub">
          <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-amber-soft text-xs font-bold text-amber">{i + 1}</span>
          <span>{t}</span>
        </li>
      ))}
    </ol>
  );
}
