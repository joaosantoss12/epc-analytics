import { useState } from 'react';
import { Segmented } from './ui';

export type Cols = 1 | 2 | 3;

/** Classes da grelha de cards: no telemóvel é sempre 1 coluna. */
export const gridCols = (n: Cols) => `grid grid-cols-1 gap-3 ${n === 1 ? '' : n === 2 ? 'md:grid-cols-2' : 'md:grid-cols-2 lg:grid-cols-3'}`;

/** Nº de cards por linha, guardado neste browser por página. */
export function useColumns(page: string, initial: Cols = 2) {
  const key = `stakely:cols:${page}`;
  const [n, setN] = useState<Cols>(() => {
    try {
      const v = Number(localStorage.getItem(key));
      return v === 1 || v === 2 || v === 3 ? v : initial;
    } catch {
      return initial;
    }
  });
  const set = (v: Cols) => {
    setN(v);
    try {
      localStorage.setItem(key, String(v));
    } catch {
      /* sem armazenamento: fica só nesta sessão */
    }
  };
  return [n, set] as const;
}

function Bars({ n }: { n: Cols }) {
  const w = (18 - (n - 1) * 2) / n;
  return (
    <svg viewBox="0 0 18 12" className="h-3 w-[18px]" aria-hidden>
      {Array.from({ length: n }, (_, i) => (
        <rect key={i} x={i * (w + 2)} y="0" width={w} height="12" rx="1.5" fill="currentColor" />
      ))}
    </svg>
  );
}

/** Escolha de 1 / 2 / 3 cards por linha (só aparece a partir de ecrãs médios). */
export function ColumnsPicker({ value, onChange }: { value: Cols; onChange: (n: Cols) => void }) {
  return (
    <div className="hidden md:block">
      <Segmented
        label="Cards por linha"
        value={value}
        onChange={onChange}
        options={([1, 2, 3] as const).map((n) => ({ value: n, label: <span className="flex items-center" title={`${n} por linha`} aria-label={`${n} por linha`}><Bars n={n} /></span> }))}
      />
    </div>
  );
}
