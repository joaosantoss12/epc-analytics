import type { ReactNode } from 'react';
import { Icon, type IconName } from './Icon';

export function Stat({ label, value, tone = 'text-fg', sub, icon }: { label: string; value: ReactNode; tone?: string; sub?: ReactNode; icon?: IconName }) {
  return (
    <div className="card p-4">
      <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-sub">
        {icon && <Icon name={icon} className="h-3.5 w-3.5" />}
        {label}
      </p>
      <p className={`nums mt-1.5 text-xl font-bold sm:text-2xl ${tone}`}>{value}</p>
      {sub && <p className="mt-1 text-xs text-dim">{sub}</p>}
    </div>
  );
}
