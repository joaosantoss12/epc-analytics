import { useEffect, useMemo, useRef, useState } from 'react';
import { useData } from '../context/DataContext';
import { CATALOG, norm } from '../lib/competitions';
import { COMPETITION_IDS, COMPETITIONS } from '../lib/football';
import { FavStar } from './FavStar';
import { LeagueFlag } from './Flag';
import { Icon } from './Icon';
import { Crest } from './LogoSelect';
import { Modal } from './Modal';

export const leagueImg = (id: number) => `https://media.api-sports.io/football/leagues/${id}.png`;

// Resto do catálogo (Sportmonks e API-Football): fica sempre dentro do menu "Outras".
const OTHERS = CATALOG.filter((c) => !COMPETITION_IDS.includes(c.id)).sort((a, b) => a.country.localeCompare(b.country, 'pt') || a.name.localeCompare(b.name, 'pt'));

/**
 * Fila de ligas com logo; as favoritas aparecem primeiro. `multi` permite escolher várias.
 * "Outras" abre o resto do catálogo; tocar numa liga já escolhida desmarca-a (em modo simples, `onChange([])`).
 * Em `multi`, "Principais" escolhe (ou tira) todas as da fila principal de uma vez; as de "Outras" ficam como estão.
 */
export function LeaguePicker({ value, onChange, multi }: { value: number[]; onChange: (ids: number[]) => void; multi?: boolean }) {
  const { isFavorite } = useData();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const box = useRef<HTMLDivElement>(null);

  const toggle = (id: number) => {
    const on = value.includes(id);
    onChange(multi ? (on ? value.filter((v) => v !== id) : [...value, id]) : on ? [] : [id]);
  };
  const allMain = COMPETITION_IDS.every((id) => value.includes(id));
  const toggleMain = () => onChange(allMain ? value.filter((v) => !COMPETITION_IDS.includes(v)) : [...value, ...COMPETITION_IDS.filter((id) => !value.includes(id))]);

  // Fila: favoritas primeiro (incluindo as de "Outras", para ficarem à mão), depois as principais.
  const list = useMemo(() => {
    const extra = OTHERS.filter((c) => isFavorite('league', c.id)).map((c) => ({ id: c.id, name: c.name }));
    return [...extra, ...COMPETITIONS].sort((a, b) => Number(isFavorite('league', b.id)) - Number(isFavorite('league', a.id)));
  }, [isFavorite]);
  const found = useMemo(() => {
    const t = norm(q);
    const hits = t ? OTHERS.filter((c) => [c.name, c.country, ...(c.aliases ?? [])].some((s) => norm(s).includes(t))) : OTHERS;
    return [...hits].sort((a, b) => Number(isFavorite('league', b.id)) - Number(isFavorite('league', a.id)));
  }, [q, isFavorite]);
  // Escolhidas no menu que não estão já na fila.
  const chosen = OTHERS.filter((c) => value.includes(c.id) && !isFavorite('league', c.id));

  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => box.current && !box.current.contains(e.target as Node) && setOpen(false);
    const key = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', down);
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('mousedown', down);
      document.removeEventListener('keydown', key);
    };
  }, [open]);

  return (
    <div ref={box} className="relative">
      {/* Telemóvel: um botão abre a lista toda numa janela, com o contador ao lado. */}
      <MobilePicker value={value} onChange={onChange} multi={multi} list={list} toggle={toggle} allMain={allMain} toggleMain={toggleMain} />
      <div className="hidden gap-1.5 pb-1 sm:flex sm:flex-wrap">
        {multi && (
          <button
            aria-pressed={allMain}
            aria-label={allMain ? 'Tirar todas as ligas principais' : 'Escolher todas as ligas principais'}
            onClick={toggleMain}
            className={`chip flex shrink-0 items-center gap-1.5 py-1 ${allMain ? 'chip-on' : 'border-dashed'}`}
          >
            <Icon name="check" className="h-3.5 w-3.5" strokeWidth={2.6} />
            Principais
          </button>
        )}
        {list.map((c) => {
          const on = value.includes(c.id);
          return (
            <button
              key={c.id}
              aria-pressed={on}
              onClick={() => (multi || !on ? toggle(c.id) : undefined)}
              className={`chip flex shrink-0 items-center gap-1.5 py-1 pr-1 ${on ? 'chip-on' : ''}`}
            >
              <Crest src={leagueImg(c.id)} size="xs" />
              {c.name}
              <LeagueFlag id={c.id} label={false} />
              <FavStar kind="league" id={c.id} name={c.name} logo={leagueImg(c.id)} size="xs" />
            </button>
          );
        })}
        <button
          aria-expanded={open}
          aria-haspopup="listbox"
          onClick={() => setOpen((o) => !o)}
          className={`chip flex shrink-0 items-center gap-1.5 py-1 ${open || chosen.length ? 'chip-on' : ''}`}
        >
          {!multi && chosen[0] ? <Crest src={leagueImg(chosen[0].id)} size="xs" /> : <Icon name="globe" className="h-3.5 w-3.5" />}
          {!multi && chosen[0] ? chosen[0].name : 'Outras'}
          {multi && chosen.length > 0 && <span className="nums rounded-full bg-amber px-1.5 text-[10px] font-bold text-ink">{chosen.length}</span>}
          <Icon name="chevronRight" className={`h-3.5 w-3.5 transition-transform ${open ? '-rotate-90' : 'rotate-90'}`} />
        </button>
      </div>

      {open && (
        // Só em ecrãs maiores (no telemóvel há a janela).
        <div className="absolute left-0 right-0 top-full z-30 mt-2 hidden overflow-hidden sm:block rounded-2xl border border-line bg-ink shadow-2xl shadow-black/50 sm:left-auto sm:w-96">
          <div className="border-b border-line p-2">
            <span className="relative block">
              <Icon name="search" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-sub" />
              <input
                autoFocus
                className="input min-h-[40px] pl-9"
                placeholder="Procurar liga ou país"
                aria-label="Procurar liga ou país"
                value={q}
                onChange={(e) => setQ(e.target.value)}
              />
            </span>
          </div>
          <ul role="listbox" aria-multiselectable={multi} className="max-h-80 overflow-y-auto overscroll-contain p-1">
            {found.map((c) => {
              const on = value.includes(c.id);
              return (
                <li key={c.id}>
                  <button
                    role="option"
                    aria-selected={on}
                    onClick={() => {
                      toggle(c.id);
                      if (!multi) setOpen(false);
                    }}
                    className={`flex min-h-[40px] w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber ${
                      on ? 'bg-amber-soft text-amber' : 'hover:bg-white/[0.04]'
                    }`}
                  >
                    <Crest src={leagueImg(c.id)} size="xs" />
                    <span className="min-w-0 flex-1 truncate font-medium">{c.name}</span>
                    <LeagueFlag id={c.id} />
                    <FavStar kind="league" id={c.id} name={c.name} logo={leagueImg(c.id)} size="xs" className="-my-1" />
                    <span className={`grid h-4 w-4 place-items-center ${on ? '' : 'opacity-0'}`}>
                      <Icon name="check" className="h-3.5 w-3.5" strokeWidth={2.4} />
                    </span>
                  </button>
                </li>
              );
            })}
            {found.length === 0 && <li className="px-3 py-6 text-center text-sm text-dim">Nenhuma liga encontrada.</li>}
          </ul>
        </div>
      )}
    </div>
  );
}

/** Telemóvel: botão "Ligas selecionadas" + contador; a janela tem a pesquisa e todas as ligas (principais e outras). */
function MobilePicker({
  value,
  onChange,
  multi,
  list,
  toggle,
  allMain,
  toggleMain,
}: {
  value: number[];
  onChange: (ids: number[]) => void;
  multi?: boolean;
  list: { id: number; name: string }[];
  toggle: (id: number) => void;
  allMain: boolean;
  toggleMain: () => void;
}) {
  const { isFavorite } = useData();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const rows = useMemo(() => {
    const t = norm(q);
    const inList = new Set(list.map((c) => c.id));
    if (!t) return [...list, ...OTHERS.filter((c) => !inList.has(c.id)).sort((a, b) => Number(isFavorite('league', b.id)) - Number(isFavorite('league', a.id)))];
    return CATALOG.filter((c) => [c.name, c.country, ...(c.aliases ?? [])].some((s) => norm(s).includes(t)));
  }, [q, list, isFavorite]);
  const single = !multi && value[0] != null ? CATALOG.find((c) => c.id === value[0]) ?? list.find((c) => c.id === value[0]) : undefined;
  const close = () => {
    setOpen(false);
    setQ('');
  };

  return (
    <div className="flex items-center gap-2 sm:hidden">
      <button onClick={() => setOpen(true)} aria-haspopup="dialog" className="chip flex min-h-[44px] flex-1 items-center gap-2 py-1">
        {single ? <Crest src={leagueImg(single.id)} size="xs" /> : <Icon name="trophy" className="h-4 w-4" />}
        <span className="min-w-0 flex-1 truncate text-left">{single ? single.name : multi ? 'Ligas selecionadas' : 'Escolher liga'}</span>
        <Icon name="chevronRight" className="h-4 w-4 rotate-90" />
      </button>
      <span
        className={`nums grid h-[44px] min-w-[44px] place-items-center rounded-xl px-2 text-sm font-bold ${value.length ? 'bg-amber text-ink' : 'border border-line text-sub'}`}
        aria-label={`${value.length} ${value.length === 1 ? 'liga escolhida' : 'ligas escolhidas'}`}
      >
        {value.length}
      </span>

      {open && (
        <Modal title={multi ? `Ligas selecionadas (${value.length})` : 'Escolher liga'} onClose={close}>
          <div className="space-y-2 p-3">
            <span className="relative block">
              <Icon name="search" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-sub" />
              <input
                className="input min-h-[44px] pl-9"
                placeholder="Procurar liga ou país"
                aria-label="Procurar liga ou país"
                value={q}
                onChange={(e) => setQ(e.target.value)}
              />
            </span>
            {multi && (
              <div className="flex gap-2">
                <button aria-pressed={allMain} onClick={toggleMain} className={`chip flex min-h-[40px] items-center gap-1.5 ${allMain ? 'chip-on' : 'border-dashed'}`}>
                  <Icon name="check" className="h-3.5 w-3.5" strokeWidth={2.6} />
                  Principais
                </button>
                {value.length > 0 && (
                  <button onClick={() => onChange([])} className="chip flex min-h-[40px] items-center gap-1.5">
                    <Icon name="x" className="h-3.5 w-3.5" />
                    Limpar
                  </button>
                )}
              </div>
            )}
            <ul role="listbox" aria-multiselectable={multi} className="space-y-0.5">
              {rows.map((c) => {
                const on = value.includes(c.id);
                return (
                  <li key={c.id}>
                    <button
                      role="option"
                      aria-selected={on}
                      onClick={() => {
                        if (multi || !on) toggle(c.id);
                        if (!multi) close();
                      }}
                      className={`flex min-h-[44px] w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber ${
                        on ? 'bg-amber-soft text-amber' : 'hover:bg-white/[0.04]'
                      }`}
                    >
                      <Crest src={leagueImg(c.id)} size="xs" />
                      <span className="min-w-0 flex-1 truncate font-medium">{c.name}</span>
                      <LeagueFlag id={c.id} />
                      <FavStar kind="league" id={c.id} name={c.name} logo={leagueImg(c.id)} size="xs" className="-my-1" />
                      <span className={`grid h-5 w-5 shrink-0 place-items-center rounded border ${on ? 'border-amber bg-amber text-ink' : 'border-line'}`}>
                        {on && <Icon name="check" className="h-3.5 w-3.5" strokeWidth={2.6} />}
                      </span>
                    </button>
                  </li>
                );
              })}
              {rows.length === 0 && <li className="px-3 py-6 text-center text-sm text-dim">Nenhuma liga encontrada.</li>}
            </ul>
          </div>
          {multi && (
            <div className="sticky bottom-0 border-t border-line bg-panel p-3">
              <button onClick={close} className="btn-primary min-h-[44px] w-full">
                Ver {value.length} {value.length === 1 ? 'liga' : 'ligas'}
              </button>
            </div>
          )}
        </Modal>
      )}
    </div>
  );
}
