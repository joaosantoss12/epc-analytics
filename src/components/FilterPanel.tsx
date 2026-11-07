import type { ReactNode } from 'react';
import { competitionByLabel, flagUrl } from '../lib/competitions';
import { Flag } from './Flag';
import { useMemo, useState } from 'react';
import { useData } from '../context/DataContext';
import { EMPTY_FILTERS, type BetFilters } from '../lib/filters';
import { BET_TYPE_LABEL, SPORTS, STATUS_LABEL, type BetStatus, type BetType } from '../lib/types';
import { Modal } from './Modal';

const WEEKDAYS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

export function FilterPanel({ value, onApply, onClose }: { value: BetFilters; onApply: (f: BetFilters) => void; onClose: () => void }) {
  const { bets } = useData();
  const [f, setF] = useState(value);
  const set = <K extends keyof BetFilters>(k: K, v: BetFilters[K]) => setF((p) => ({ ...p, [k]: v }));
  const toggle = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

  // Só se mostram valores que existem nas apostas do utilizador.
  const used = useMemo(() => {
    const pick = (fn: (b: (typeof bets)[number]) => string | null) => [...new Set(bets.map(fn).filter(Boolean) as string[])].sort();
    return {
      bookmakers: pick((b) => b.bookmaker),
      markets: pick((b) => b.market),
      strategies: pick((b) => b.strategy),
      competitions: pick((b) => b.competition),
    };
  }, [bets]);

  return (
    <Modal title="Filtrar apostas" onClose={onClose} wide>
      <div className="space-y-5">
        <Group label="Período">
          <div className="flex flex-wrap items-center gap-2">
            <input type="date" className="input w-auto" value={f.from} onChange={(e) => set('from', e.target.value)} />
            <span className="text-dim">→</span>
            <input type="date" className="input w-auto" value={f.to} onChange={(e) => set('to', e.target.value)} />
          </div>
        </Group>

        <Group label="Resultado">
          <Chips all={Object.keys(STATUS_LABEL) as BetStatus[]} label={(s) => STATUS_LABEL[s]} on={f.statuses} toggle={(s) => set('statuses', toggle(f.statuses, s))} />
        </Group>
        <Group label="Tipo">
          <Chips all={Object.keys(BET_TYPE_LABEL) as BetType[]} label={(t) => BET_TYPE_LABEL[t]} on={f.types} toggle={(t) => set('types', toggle(f.types, t))} />
        </Group>

        <div className="grid gap-4 sm:grid-cols-2">
          <Group label="Momento">
            <select className="input" value={f.moment} onChange={(e) => set('moment', e.target.value as BetFilters['moment'])}>
              <option value="">Todos</option>
              <option value="pre">Pré-jogo</option>
              <option value="live">Ao vivo</option>
            </select>
          </Group>
          <Group label="Desporto">
            <select className="input" value={f.sport} onChange={(e) => set('sport', e.target.value)}>
              <option value="">Todos</option>
              {Object.entries(SPORTS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </Group>
          <Group label="Odd (mín. – máx.)">
            <div className="flex gap-2">
              <input className="input nums" placeholder="1.20" value={f.minOdd} onChange={(e) => set('minOdd', e.target.value)} />
              <input className="input nums" placeholder="3.00" value={f.maxOdd} onChange={(e) => set('maxOdd', e.target.value)} />
            </div>
          </Group>
          <Group label="Stake € (mín. – máx.)">
            <div className="flex gap-2">
              <input className="input nums" value={f.minStake} onChange={(e) => set('minStake', e.target.value)} />
              <input className="input nums" value={f.maxStake} onChange={(e) => set('maxStake', e.target.value)} />
            </div>
          </Group>
          <Group label="Equipa">
            <input className="input" value={f.team} onChange={(e) => set('team', e.target.value)} placeholder="Contém…" />
          </Group>
          <Group label="Dia da semana">
            <Chips all={[1, 2, 3, 4, 5, 6, 0]} label={(d) => WEEKDAYS[d]} on={f.weekdays} toggle={(d) => set('weekdays', toggle(f.weekdays, d))} />
          </Group>
        </div>

        {used.bookmakers.length > 0 && (
          <Group label="Casas de apostas">
            <Chips all={used.bookmakers} label={(x) => x} on={f.bookmakers} toggle={(x) => set('bookmakers', toggle(f.bookmakers, x))} />
          </Group>
        )}
        {used.markets.length > 0 && (
          <Group label="Mercados">
            <Chips all={used.markets} label={(x) => x} on={f.markets} toggle={(x) => set('markets', toggle(f.markets, x))} />
          </Group>
        )}
        {used.competitions.length > 0 && (
          <Group label="Competições">
            <Chips all={used.competitions} label={(x) => <CompLabel text={x} />} on={f.competitions} toggle={(x) => set('competitions', toggle(f.competitions, x))} />
          </Group>
        )}
        {used.strategies.length > 0 && (
          <Group label="Estratégias">
            <Chips all={used.strategies} label={(x) => x} on={f.strategies} toggle={(x) => set('strategies', toggle(f.strategies, x))} />
          </Group>
        )}

        <div className="flex justify-between border-t border-line pt-4">
          <button className="btn-ghost" onClick={() => setF({ ...EMPTY_FILTERS, search: f.search })}>
            Limpar tudo
          </button>
          <button className="btn-primary" onClick={() => (onApply(f), onClose())}>
            Aplicar filtros
          </button>
        </div>
      </div>
    </Modal>
  );
}

function Group({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <span className="label">{label}</span>
      {children}
    </div>
  );
}

function Chips<T extends string | number>({ all, on, toggle, label }: { all: T[]; on: T[]; toggle: (v: T) => void; label: (v: T) => ReactNode }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {all.map((v) => (
        <button type="button" key={String(v)} onClick={() => toggle(v)} className={`chip inline-flex items-center gap-1.5 ${on.includes(v) ? 'chip-on' : ''}`}>
          {label(v)}
        </button>
      ))}
    </div>
  );
}

/** Competição guardada com a bandeira do país, quando a reconhecemos. */
function CompLabel({ text }: { text: string }) {
  const c = competitionByLabel(text);
  return (
    <>
      {c && <Flag src={flagUrl(c.flag)} country={c.country} label={false} />}
      {text}
    </>
  );
}
