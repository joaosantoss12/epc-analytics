import { isDayPeriod, type Period } from '../lib/football';
import { Icon } from './Icon';
import { Segmented } from './ui';

const OPTIONS: { value: Period; label: string }[] = [
  { value: 'today', label: 'Hoje' },
  { value: 'tomorrow', label: 'Amanhã' },
  { value: '3', label: '3 dias' },
  { value: '7', label: '7 dias' },
];

/** Hoje / Amanhã / 3 dias / 7 dias e, com `custom`, um dia à escolha. */
export function PeriodPicker({ value, onChange, custom }: { value: Period; onChange: (p: Period) => void; custom?: boolean }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Segmented label="Período" value={value} onChange={onChange} options={OPTIONS} />
      {custom && (
        <span className="relative">
          <Icon name="calendar" className={`pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 ${isDayPeriod(value) ? 'text-amber' : 'text-sub'}`} />
          <input
            type="date"
            aria-label="Escolher dia"
            className={`input min-h-[44px] w-auto pl-9 ${isDayPeriod(value) ? 'border-amber/50 text-amber' : ''}`}
            value={isDayPeriod(value) ? value : ''}
            onChange={(e) => e.target.value && onChange(e.target.value)}
          />
        </span>
      )}
    </div>
  );
}
