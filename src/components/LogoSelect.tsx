import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { useData } from '../context/DataContext';
import type { FavKind } from '../lib/types';
import { FavStar } from './FavStar';

export type LogoOption = {
  value: string;
  label: string;
  logo: string | null;
  /** Ícone no lugar do logo (opções sem emblema, como os desportos). */
  icon?: ReactNode;
  fav?: { kind: FavKind; id: number };
  /** Bandeira/país, discreto à direita. */
  meta?: ReactNode;
};

// Logos remotos vêm com margens transparentes diferentes: corta-as para todos ocuparem a mesma caixa.
const trimmed = new Map<string, string | null>();
const pending = new Map<string, Promise<string | null>>();
/** Lado do quadrado "cheio" de tinta, em fração da caixa (≈ quanto ocupa um emblema quadrado e opaco). */
const INK = 0.66;

function trim(src: string): Promise<string | null> {
  if (!pending.has(src))
    pending.set(
      src,
      new Promise<string | null>((resolve) => {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.onerror = () => resolve(null);
        img.onload = () => {
          try {
            const { naturalWidth: w, naturalHeight: h } = img;
            const c = document.createElement('canvas');
            c.width = w;
            c.height = h;
            const ctx = c.getContext('2d')!;
            ctx.drawImage(img, 0, 0);
            const px = ctx.getImageData(0, 0, w, h).data;
            let x0 = w, y0 = h, x1 = -1, y1 = -1, ink = 0;
            for (let y = 0; y < h; y++)
              for (let x = 0; x < w; x++) {
                const a = px[(y * w + x) * 4 + 3];
                if (a > 12) {
                  ink += a / 255;
                  if (x < x0) x0 = x;
                  if (x > x1) x1 = x;
                  if (y < y0) y0 = y;
                  if (y > y1) y1 = y;
                }
              }
            if (x1 < 0) return resolve(null);
            // Equilíbrio visual: um emblema cheio (escudo, círculo) ocupa menos caixa do que um fino ou
            // alongado, para que todos pareçam do mesmo tamanho. Nenhum passa a caixa.
            const cw = x1 - x0 + 1, ch = y1 - y0 + 1;
            const s = Math.ceil(Math.max(cw, ch, Math.sqrt(ink) / INK));
            const out = document.createElement('canvas');
            out.width = out.height = s;
            out.getContext('2d')!.drawImage(img, x0, y0, cw, ch, (s - cw) / 2, (s - ch) / 2, cw, ch);
            resolve(out.toDataURL());
          } catch {
            resolve(null); // sem CORS: fica o original
          }
        };
        img.src = src;
      }).then((r) => (trimmed.set(src, r), r)),
    );
  return pending.get(src)!;
}

function useTrimmed(src: string | null | undefined) {
  const [, force] = useState(0);
  useEffect(() => {
    if (src && !src.startsWith('data:') && !trimmed.has(src)) trim(src).then(() => force((n) => n + 1));
  }, [src]);
  const ready = !src || src.startsWith('data:') || trimmed.has(src);
  return { shown: (src && trimmed.get(src)) || src, ready };
}

/** Logo sem fundo e sem margens; `.crest-img` dá um contorno subtil aos emblemas escuros. */
export function Crest({ src, size = 'md' }: { src: string | null | undefined; size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl' }) {
  const box = { xs: 'h-4 w-4', sm: 'h-5 w-5', md: 'h-7 w-7', lg: 'h-12 w-12', xl: 'h-16 w-16' }[size];
  const { shown, ready } = useTrimmed(src);
  if (!src) return <span className={`${box} shrink-0 rounded-full bg-white/[0.06]`} aria-hidden />;
  return (
    <span className={`${box} grid shrink-0 place-items-center`} aria-hidden>
      <img
        src={shown ?? src}
        alt=""
        loading="lazy"
        decoding="async"
        className={`crest-img h-full w-full object-contain transition-opacity duration-150 ${ready ? '' : 'opacity-0'}`}
        onError={(e) => {
          // Falha de rede: tenta mais uma vez antes de esconder.
          const el = e.currentTarget;
          if (el.dataset.retry || src.startsWith('data:')) return void (el.style.visibility = 'hidden');
          el.dataset.retry = '1';
          window.setTimeout(() => (el.src = src + (src.includes('?') ? '&' : '?') + 'r=1'), 1500);
        }}
        onLoad={(e) => (e.currentTarget.style.visibility = '')}
      />
    </span>
  );
}

/** Dropdown com logos (o <select> nativo não mostra imagens). */
export function LogoSelect({
  value,
  options: raw,
  onChange,
  placeholder,
  disabled,
  labelId,
}: {
  value: string;
  options: LogoOption[];
  onChange: (value: string) => void;
  placeholder: string;
  disabled?: boolean;
  labelId?: string;
}) {
  const { isFavorite } = useData();
  // Favoritos primeiro (ordem estável no resto).
  const options = useMemo(() => [...raw].sort((a, b) => Number(!!b.fav && isFavorite(b.fav.kind, b.fav.id)) - Number(!!a.fav && isFavorite(a.fav.kind, a.fav.id))), [raw, isFavorite]);
  const [open, setOpen] = useState(false);
  const [up, setUp] = useState(false);
  const [active, setActive] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const typed = useRef({ text: '', at: 0 });
  const id = useId();
  const selected = options.find((o) => o.value === value);

  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => !root.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, [open]);

  useEffect(() => {
    if (open) list.current?.children[active]?.scrollIntoView({ block: 'nearest' });
  }, [open, active]);

  function show() {
    const r = root.current!.getBoundingClientRect();
    const below = window.innerHeight - r.bottom;
    setUp(below < 300 && r.top > below);
    setActive(Math.max(0, options.findIndex((o) => o.value === value)));
    setOpen(true);
  }

  function pick(i: number) {
    onChange(options[i].value);
    setOpen(false);
  }

  function onKey(e: KeyboardEvent) {
    if (disabled) return;
    const last = options.length - 1;
    const move = (i: number) => (e.preventDefault(), open ? setActive(i) : show());
    switch (e.key) {
      case 'ArrowDown': return move(Math.min(last, active + 1));
      case 'ArrowUp': return move(Math.max(0, active - 1));
      case 'Home': return open && move(0);
      case 'End': return open && move(last);
      case 'Enter':
      case ' ':
        e.preventDefault();
        return open ? pick(active) : show();
      case 'Escape':
        if (open) e.stopPropagation();
        return setOpen(false);
      case 'Tab':
        return setOpen(false);
    }
    // Escrever salta para a primeira opção que começa pelo texto.
    if (e.key.length === 1 && /\S/.test(e.key)) {
      const now = Date.now();
      typed.current = { text: (now - typed.current.at < 700 ? typed.current.text : '') + e.key.toLowerCase(), at: now };
      const i = options.findIndex((o) => o.label.toLowerCase().startsWith(typed.current.text));
      if (i >= 0) open ? setActive(i) : onChange(options[i].value);
    }
  }

  return (
    <div ref={root} className="relative">
      <button
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={`${id}-list`}
        aria-labelledby={labelId}
        aria-activedescendant={open ? `${id}-${active}` : undefined}
        disabled={disabled}
        onClick={() => (open ? setOpen(false) : show())}
        onKeyDown={onKey}
        className={`input flex min-h-[44px] items-center gap-2.5 pr-10 text-left disabled:cursor-not-allowed disabled:opacity-50 ${
          open ? 'ring-2 ring-amber' : ''
        }`}
      >
        {selected ? (
          <>
            {selected.icon ?? <Crest src={selected.logo} size="sm" />}
            <span className="truncate">{selected.label}</span>
            {selected.meta && <span className="ml-auto flex shrink-0">{selected.meta}</span>}
          </>
        ) : (
          <span className="truncate text-dim">{placeholder}</span>
        )}
        <svg
          viewBox="0 0 20 20"
          aria-hidden
          className={`pointer-events-none absolute right-3.5 h-[18px] w-[18px] text-sub transition-transform duration-200 ${open ? 'rotate-180' : ''}`}
          fill="none"
          stroke="currentColor"
          strokeWidth={1.8}
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M6 8l4 4 4-4" />
        </svg>
      </button>

      {open && (
        <ul
          ref={list}
          id={`${id}-list`}
          role="listbox"
          aria-labelledby={labelId}
          className={`absolute inset-x-0 z-20 max-h-72 overflow-y-auto overscroll-contain rounded-xl border border-line bg-card p-1.5 shadow-[0_16px_40px_rgba(0,0,0,0.55)] ${
            up ? 'bottom-full mb-1.5' : 'top-full mt-1.5'
          }`}
        >
          {options.map((o, i) => (
            <li
              key={o.value}
              id={`${id}-${i}`}
              role="option"
              aria-selected={o.value === value}
              onPointerEnter={() => setActive(i)}
              onClick={() => pick(i)}
              className={`flex min-h-[44px] cursor-pointer items-center gap-3 rounded-lg px-2.5 py-1.5 text-sm ${
                i === active ? 'bg-white/[0.06] text-fg' : 'text-fg/90'
              }`}
            >
              {o.icon ?? <Crest src={o.logo} />}
              <span className="flex-1 truncate">{o.label}</span>
              {o.meta}
              {o.fav && <FavStar kind={o.fav.kind} id={o.fav.id} name={o.label} logo={o.logo} size="md" className="-my-1" />}
              {o.value === value && (
                <svg viewBox="0 0 20 20" aria-hidden className="h-4 w-4 shrink-0 text-amber" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round">
                  <path d="M5 10.5l3.2 3L15 7" />
                </svg>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
