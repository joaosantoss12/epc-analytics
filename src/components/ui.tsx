import type { CSSProperties, ReactNode } from 'react';
import { Icon, type IconName } from './Icon';
import { usePageFilters } from '../lib/persist';
import { PLAN_NAME, type PaidPlan } from '../lib/types';
import { TutorialButton } from './PageTutorial';
import { ThemeMenu } from './ThemeMenu';

const PLANS_FROM: Record<PaidPlan, string> = { pro: 'PRO, MASTER e ELITE', master: 'MASTER e ELITE', elite: 'ELITE' };

/** Plano mínimo de uma ferramenta: "PRO+" (todos os planos pagos), "MASTER+" (MASTER e ELITE) ou "ELITE". */
export function PlanBadge({ plan, className = 'rounded-md px-1.5 py-0.5 text-[10px]' }: { plan: PaidPlan; className?: string }) {
  return (
    <span title={plan === 'elite' ? 'Só no plano ELITE' : `Incluído nos planos ${PLANS_FROM[plan]}`} className={`${className} shrink-0 bg-amber-soft font-bold tracking-wider text-amber`}>
      {planLabel(plan)}
    </span>
  );
}
export const planLabel = (plan: PaidPlan) => (plan === 'elite' ? 'ELITE' : `${PLAN_NAME[plan]}+`);

/** Cabeçalho comum das páginas: ícone, título, descrição e ações à direita. */
export function PageHeader({ icon, title, subtitle, actions, plan }: { icon: IconName; title: string; subtitle?: ReactNode; actions?: ReactNode; plan?: PaidPlan }) {
  return (
    <header className="flex flex-wrap items-start justify-between gap-4">
      <div className="flex min-w-0 items-start gap-3.5">
        <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-amber/25 to-amber/5 text-amber ring-1 ring-inset ring-amber/25">
          <Icon name={icon} className="h-[22px] w-[22px]" />
        </span>
        <div className="min-w-0">
          <h1 className="flex items-center gap-2 text-2xl font-extrabold tracking-tight sm:text-[28px]">
            {title}
            {plan && <PlanBadge plan={plan} />}
            <TutorialButton />
          </h1>
          {subtitle && <p className="mt-1 max-w-2xl text-sm leading-relaxed text-sub">{subtitle}</p>}
        </div>
      </div>
      {actions ? (
        <div className="flex flex-wrap items-center gap-2">
          {actions}
          <ThemeMenu className="hidden lg:block" />
        </div>
      ) : (
        <ThemeMenu className="hidden lg:block" />
      )}
    </header>
  );
}

export function Skeleton({ className = '' }: { className?: string }) {
  return <span className={`skeleton block ${className}`} aria-hidden />;
}

/** Lista de cartões-esqueleto enquanto os dados chegam. */
export function SkeletonList({ rows = 4, className = 'h-20' }: { rows?: number; className?: string }) {
  return (
    <div className="space-y-3" role="status" aria-label="A carregar">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className={`card flex items-center gap-4 p-4 ${className}`}>
          <Skeleton className="h-9 w-9 rounded-full" />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-3 w-2/5" />
            <Skeleton className="h-3 w-1/4" />
          </div>
          <Skeleton className="h-6 w-14" />
        </div>
      ))}
    </div>
  );
}

export function EmptyState({ icon, title, children, action }: { icon: IconName; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="card flex flex-col items-center border-dashed px-6 py-12 text-center">
      <span className="grid h-12 w-12 place-items-center rounded-2xl bg-white/[0.04] text-sub ring-1 ring-inset ring-line">
        <Icon name={icon} className="h-6 w-6" />
      </span>
      <p className="mt-4 font-semibold">{title}</p>
      {children && <p className="mt-1 max-w-sm text-sm text-sub">{children}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

/** Controlo segmentado (separadores) com estado acessível. */
export function Segmented<T extends string | number>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: { value: T; label: ReactNode; icon?: IconName }[];
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <div role="tablist" aria-label={label} className="inline-flex max-w-full gap-1 overflow-x-auto rounded-xl border border-line bg-white/[0.02] p-1">
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button
            key={String(o.value)}
            role="tab"
            aria-selected={on}
            onClick={() => onChange(o.value)}
            className={`inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-lg px-3 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber ${
              on ? 'bg-amber-soft text-amber shadow-[inset_0_0_0_1px_rgba(245,179,0,0.3)]' : 'text-sub hover:bg-white/[0.04] hover:text-fg'
            }`}
          >
            {o.icon && <Icon name={o.icon} className="h-4 w-4" />}
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

/** Cabeçalho de um cartão com título, ícone opcional e ação à direita. */
export function CardHeader({ title, icon, right }: { title: ReactNode; icon?: IconName; right?: ReactNode }) {
  return (
    <header className="flex items-center gap-2 border-b border-line px-4 py-3">
      {icon && <Icon name={icon} className="h-4 w-4 text-sub" />}
      <h2 className="text-sm font-bold">{title}</h2>
      {right && <div className="ml-auto flex items-center gap-2">{right}</div>}
    </header>
  );
}

/** Slider com etiqueta e valor; o trilho fica preenchido até ao valor. */
export function Range({
  label,
  value,
  display,
  min = 0,
  max,
  step = 1,
  onChange,
}: {
  label: string;
  value: number;
  display: ReactNode;
  min?: number;
  max: number;
  step?: number;
  onChange: (v: number) => void;
}) {
  const fill = ((value - min) / (max - min)) * 100;
  return (
    <label className="block">
      <span className="flex items-baseline justify-between gap-2">
        <span className="eyebrow">{label}</span>
        <span className="nums rounded-md bg-amber-soft px-1.5 py-0.5 text-xs font-bold text-amber">{display}</span>
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="range mt-2"
        style={{ '--fill': `${fill}%` } as CSSProperties}
      />
    </label>
  );
}

/** Barra de probabilidade/percentagem com legenda. */
export function Meter({ value, tone = 'bg-amber' }: { value: number; tone?: string }) {
  return (
    <span className="block h-1.5 overflow-hidden rounded-full bg-white/[0.06]">
      <span className={`block h-full rounded-full ${tone} transition-[width] duration-500 ease-out`} style={{ width: `${Math.max(0, Math.min(100, value))}%` }} />
    </span>
  );
}

/** Slider de intervalo (mínimo e máximo) com o trilho preenchido entre os dois pontos. */
export function DualRange({
  label,
  value: [lo, hi],
  min,
  max,
  step = 1,
  format = String,
  onChange,
}: {
  label: string;
  value: [number, number];
  min: number;
  max: number;
  step?: number;
  format?: (v: number) => string;
  onChange: (v: [number, number]) => void;
}) {
  const pct = (v: number) => ((v - min) / (max - min)) * 100;
  // O centro do ponto anda entre 8px e (largura − 8px).
  const at = (v: number) => `calc(8px + (100% - 16px) * ${pct(v) / 100})`;
  return (
    <div>
      <span className="flex items-baseline justify-between gap-2">
        <span className="eyebrow">{label}</span>
        <span className="nums rounded-md bg-amber-soft px-1.5 py-0.5 text-xs font-bold text-amber">
          {format(lo)} – {format(hi)}
        </span>
      </span>
      <div className="relative mt-2 h-6">
        <span className="absolute inset-x-0 top-1/2 h-1.5 -translate-y-1/2 rounded-full bg-white/[0.08]" />
        <span className="absolute top-1/2 h-1.5 -translate-y-1/2 rounded-full bg-amber" style={{ left: at(lo), right: `calc(100% - ${at(hi)})` }} />
        <input type="range" className="range-dual" aria-label={`${label} — mínimo`} min={min} max={max} step={step} value={lo} onChange={(e) => onChange([Math.min(Number(e.target.value), hi - step), hi])} />
        <input type="range" className="range-dual" aria-label={`${label} — máximo`} min={min} max={max} step={step} value={hi} onChange={(e) => onChange([lo, Math.max(Number(e.target.value), lo + step)])} />
      </div>
    </div>
  );
}

/** Repõe todos os filtros da página (os guardados com `useFilter('pagina:…')`). Fica apagado se nada mudou. */
export function ClearFilters({ page, className = '' }: { page: string; className?: string }) {
  const { active, reset } = usePageFilters(page);
  return (
    <button
      type="button"
      onClick={reset}
      disabled={!active}
      title={active ? 'Voltar aos filtros iniciais' : 'Os filtros já estão nos valores iniciais'}
      className={`btn-ghost min-h-[40px] text-sm disabled:cursor-not-allowed disabled:opacity-40 ${className}`}
    >
      <Icon name="undo" className="h-4 w-4" />
      Limpar filtros
      {active > 0 && <span className="nums rounded-md bg-amber-soft px-1.5 text-[11px] font-bold text-amber">{active}</span>}
    </button>
  );
}
