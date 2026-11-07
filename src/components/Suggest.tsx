import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { useData } from '../context/DataContext';
import { norm } from '../lib/competitions';
import type { FavKind } from '../lib/types';
import { FavStar } from './FavStar';
import { Crest } from './LogoSelect';

export type SuggestOption = {
  value: string;
  label: string;
  logo?: string | null;
  /** Informação discreta à direita (bandeira e país, liga…). */
  meta?: ReactNode;
  /** Texto extra para a pesquisa (aliases, país). */
  keywords?: string;
  /** Mostra a estrela e põe os favoritos no topo. */
  fav?: { kind: FavKind; id: number };
};

/** Campo de texto com sugestões: escolhe-se uma da lista ou fica o que se escreveu. */
export function Suggest({
  value,
  onChange,
  options,
  placeholder,
  labelId,
  loading,
}: {
  value: string;
  onChange: (value: string) => void;
  options: SuggestOption[];
  placeholder?: string;
  labelId?: string;
  /** Mostra "A carregar…" enquanto as opções chegam. */
  loading?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const root = useRef<HTMLDivElement>(null);
  const id = useId();
  const selected = options.find((o) => o.value === value);
  const { isFavorite } = useData();
  const isFav = (o: SuggestOption) => !!o.fav && isFavorite(o.fav.kind, o.fav.id);

  const list = useMemo(() => {
    const q = norm(value);
    const favFirst = (l: SuggestOption[]) => [...l].sort((a, b) => Number(isFav(b)) - Number(isFav(a)));
    if (!q || selected) return favFirst(options);
    // Só o início das palavras conta ("port" → Porto, não Sporting); cada palavra escrita tem de bater numa.
    const terms = q.split(/\s+/);
    const words = (t: string) => norm(t).split(/[^a-z0-9]+/).filter(Boolean);
    const starts: SuggestOption[] = [];
    const has: SuggestOption[] = [];
    for (const o of options) {
      const own = words(o.label);
      const all = [...own, ...words(o.keywords ?? '')];
      if (!terms.every((t) => all.some((w) => w.startsWith(t)))) continue;
      (norm(o.label).startsWith(q) || own.some((w) => w.startsWith(terms[0])) ? starts : has).push(o);
    }
    return favFirst([...starts, ...has]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [options, value, selected, isFavorite]);
  // Última linha: ficar com o texto escrito, sem escolher nenhuma sugestão.
  const free = value.trim() && !selected ? value.trim() : null;
  const count = list.length + (free ? 1 : 0);
  const showLoading = loading && !list.length;

  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => !root.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, [open]);

  // Com a lista toda, as setas têm de levar o scroll atrás da opção ativa.
  useEffect(() => {
    if (open && active >= 0) document.getElementById(`${id}-${active}`)?.scrollIntoView({ block: 'nearest' });
  }, [open, active, id]);

  function pick(i: number) {
    if (i < list.length) onChange(list[i].value);
    setOpen(false);
    setActive(-1);
  }

  function onKey(e: KeyboardEvent) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!open) return setOpen(true);
      const step = e.key === 'ArrowDown' ? 1 : -1;
      setActive((a) => (count ? (a + step + count) % count : -1));
    } else if (e.key === 'Enter' && open && active >= 0) {
      e.preventDefault();
      pick(active);
    } else if (e.key === 'Escape' && open) {
      e.stopPropagation();
      setOpen(false);
    } else if (e.key === 'Tab') setOpen(false);
  }

  return (
    <div ref={root} className="relative">
      {selected?.logo && (
        <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2">
          <Crest src={selected.logo} size="sm" />
        </span>
      )}
      <input
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={open && (count > 0 || !!showLoading)}
        aria-controls={`${id}-list`}
        aria-labelledby={labelId}
        aria-activedescendant={open && active >= 0 ? `${id}-${active}` : undefined}
        autoComplete="off"
        className={`input min-h-[44px] ${selected?.logo ? 'pl-10' : ''} ${selected?.meta ? 'pr-28' : ''}`}
        value={value}
        placeholder={placeholder}
        onChange={(e) => (onChange(e.target.value), setOpen(true), setActive(-1))}
        onFocus={() => setOpen(true)}
        onKeyDown={onKey}
      />
      {selected?.meta && <span className="pointer-events-none absolute right-3 top-1/2 flex max-w-[45%] -translate-y-1/2 justify-end overflow-hidden">{selected.meta}</span>}

      {open && (count > 0 || showLoading) && (
        <ul
          id={`${id}-list`}
          role="listbox"
          aria-labelledby={labelId}
          className="absolute inset-x-0 top-full z-20 mt-1.5 max-h-72 overflow-y-auto overscroll-contain rounded-xl border border-line bg-card p-1.5 shadow-[0_16px_40px_rgba(0,0,0,0.55)]"
        >
          {showLoading && (
            <li className="flex min-h-[44px] items-center gap-2 px-2.5 text-sm text-dim" aria-live="polite">
              <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white/15 border-t-amber motion-reduce:animate-none" />
              A carregar equipas…
            </li>
          )}
          {list.map((o, i) => (
            <li
              key={`${o.value}-${i}`}
              id={`${id}-${i}`}
              role="option"
              aria-selected={o.value === value}
              onPointerEnter={() => setActive(i)}
              onPointerDown={(e) => e.preventDefault()}
              onClick={() => pick(i)}
              className={`flex min-h-[44px] cursor-pointer items-center gap-3 rounded-lg px-2.5 py-1.5 text-sm ${i === active ? 'bg-white/[0.06] text-fg' : 'text-fg/90'}`}
            >
              {o.logo !== undefined && <Crest src={o.logo} />}
              <span className="flex-1 truncate">{o.label}</span>
              {o.meta}
              {o.fav && <FavStar kind={o.fav.kind} id={o.fav.id} name={o.label} logo={o.logo} size="xs" className="-my-1" />}
            </li>
          ))}
          {free && (
            <li
              id={`${id}-${list.length}`}
              role="option"
              aria-selected={false}
              onPointerEnter={() => setActive(list.length)}
              onPointerDown={(e) => e.preventDefault()}
              onClick={() => pick(list.length)}
              className={`flex min-h-[44px] cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-sm ${list.length ? 'mt-1 border-t border-line' : ''} ${
                active === list.length ? 'bg-white/[0.06] text-fg' : 'text-sub'
              }`}
            >
              <span className="truncate">
                Usar <b className="font-semibold text-fg">“{free}”</b>
              </span>
              <span className="ml-auto shrink-0 text-[11px] text-dim">nenhuma da lista</span>
            </li>
          )}
        </ul>
      )}
    </div>
  );
}
