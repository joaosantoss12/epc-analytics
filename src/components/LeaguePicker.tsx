import { useEffect, useMemo, useRef, useState } from 'react';
import { useData } from '../context/DataContext';
import { CATALOG, norm } from '../lib/competitions';
import { COMPETITION_IDS, COMPETITIONS, PLAN_LEAGUES } from '../lib/football';
import { FavStar } from './FavStar';
import { LeagueFlag } from './Flag';
import { Icon } from './Icon';
import { Crest } from './LogoSelect';

export const leagueImg = (id: number) => `https://media.api-sports.io/football/leagues/${id}.png`;

// Ligas do plano fora das principais: ficam sempre dentro do menu "Outras".
const OTHERS = CATALOG.filter((c) => PLAN_LEAGUES.includes(c.id) && !COMPETITION_IDS.includes(c.id)).sort((a, b) => a.country.localeCompare(b.country, 'pt') || a.name.localeCompare(b.name, 'pt'));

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
      <div className="-mx-4 flex gap-1.5 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:px-0">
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
        <div className="absolute left-0 right-0 top-full z-30 mt-2 overflow-hidden rounded-2xl border border-line bg-ink shadow-2xl shadow-black/50 sm:left-auto sm:w-96">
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
