import { useId } from 'react';
import { CREST_PATTERNS, CREST_SHAPES, initials, type Crest } from './core';
import { crestOf } from './util';

// Emblema dos clubes dos jogadores: forma, padrão, duas cores e iniciais. É desenhado aqui (SVG), por isso não há
// imagens para carregar nem nada para moderar.

const SHAPES = [
  'M50 4 L90 16 V48 C90 74 72 90 50 97 C28 90 10 74 10 48 V16 Z',
  'M4 50 A46 46 0 1 0 96 50 A46 46 0 1 0 4 50 Z',
  'M50 3 L91 26 V74 L50 97 L9 74 V26 Z',
  'M12 8 H88 V60 C88 80 70 92 50 97 C30 92 12 80 12 60 Z',
];
const SHAPE_NAMES = ['Escudo', 'Círculo', 'Hexágono', 'Brasão'];
const PATTERN_NAMES = ['Liso', 'Metades', 'Faixa', 'Riscas', 'Banda'];
export const PALETTE = ['#F5B300', '#FF5A5F', '#2BD47D', '#7C8CFF', '#1E88E5', '#0B0F1A', '#FFFFFF', '#8E24AA', '#00ACC1', '#F4511E', '#6D4C41', '#C62828', '#2E7D32', '#121826', '#FDD835', '#3949AB'];

function Pattern({ n, c1, c2 }: { n: number; c1: string; c2: string }) {
  return (
    <>
      <rect width="100" height="100" fill={c1} />
      {n === 1 && <rect x="50" width="50" height="100" fill={c2} />}
      {n === 2 && <rect y="38" width="100" height="24" fill={c2} />}
      {n === 3 && [16, 44, 72].map((x) => <rect key={x} x={x} width="12" height="100" fill={c2} />)}
      {n === 4 && <path d="M-10 22 L22 -10 L110 78 L78 110 Z" fill={c2} />}
    </>
  );
}

const SIZES = { xs: 'h-5 w-5', sm: 'h-7 w-7', md: 'h-10 w-10', lg: 'h-14 w-14', xl: 'h-20 w-20', '2xl': 'h-28 w-28' } as const;

/** Emblema de um clube de jogador. Aceita o emblema como vem do servidor; se vier estranho, usa o de origem. */
export function ClubBadge({ crest, club, size = 'md', className = '' }: { crest: unknown; club: string; size?: keyof typeof SIZES; className?: string }) {
  const c = crestOf(crest, club);
  return <BadgeSvg c={c} className={`${SIZES[size]} ${className}`} label={`Emblema: ${club}`} />;
}

function BadgeSvg({ c, className, label }: { c: Crest; className: string; label?: string }) {
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const d = SHAPES[c.shape] ?? SHAPES[0];
  const fs = c.ini.length >= 3 ? 25 : c.ini.length === 2 ? 31 : 40;
  return (
    <svg viewBox="0 0 100 100" className={`shrink-0 drop-shadow-[0_2px_4px_rgba(0,0,0,0.45)] ${className}`} role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
      <defs>
        <clipPath id={`k${id}`}>
          <path d={d} />
        </clipPath>
        <linearGradient id={`g${id}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity="0.28" />
          <stop offset="0.5" stopColor="#fff" stopOpacity="0" />
          <stop offset="1" stopColor="#000" stopOpacity="0.18" />
        </linearGradient>
      </defs>
      <g clipPath={`url(#k${id})`}>
        <Pattern n={c.pattern} c1={c.c1} c2={c.c2} />
        <rect width="100" height="100" fill={`url(#g${id})`} />
      </g>
      <path d={d} fill="none" stroke="#fff" strokeOpacity="0.92" strokeWidth="4" strokeLinejoin="round" />
      <text
        x="50"
        y={c.shape === 1 ? 51 : 50}
        textAnchor="middle"
        dominantBaseline="central"
        fontSize={fs}
        fontWeight="800"
        fontFamily="Inter, system-ui, sans-serif"
        fill="#fff"
        stroke="rgba(0,0,0,0.6)"
        strokeWidth="5"
        paintOrder="stroke"
        letterSpacing="0.5"
      >
        {c.ini}
      </text>
    </svg>
  );
}

/** Editor do emblema: forma, padrão, cores e iniciais, com pré-visualização ao vivo. */
export function CrestEditor({ value, club, onChange }: { value: Crest; club: string; onChange: (c: Crest) => void }) {
  const set = (patch: Partial<Crest>) => onChange({ ...value, ...patch });
  const swatches = (key: 'c1' | 'c2', label: string) => (
    <fieldset>
      <legend className="label">{label}</legend>
      <div className="flex flex-wrap gap-1.5">
        {PALETTE.map((c) => (
          <button
            key={c}
            type="button"
            onClick={() => set({ [key]: c })}
            aria-label={`${label}: ${c}`}
            aria-pressed={value[key] === c}
            className={`h-8 w-8 rounded-lg ring-1 ring-inset ring-white/15 transition-transform focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber ${
              value[key] === c ? 'scale-110 shadow-[0_0_0_2px_#0B0F1A,0_0_0_4px_#F5B300]' : 'hover:scale-105'
            }`}
            style={{ background: c }}
          />
        ))}
      </div>
    </fieldset>
  );
  return (
    <div className="grid gap-5 sm:grid-cols-[auto_1fr]">
      <div className="flex flex-col items-center gap-2 sm:pt-2">
        <BadgeSvg c={value} className="h-28 w-28" label={`Pré-visualização do emblema do ${club || 'teu clube'}`} />
        <button type="button" className="btn-ghost btn-sm" onClick={() => set({ ini: initials(club || 'FC') })}>
          Iniciais do nome
        </button>
      </div>
      <div className="space-y-4">
        <fieldset>
          <legend className="label">Forma</legend>
          <div className="flex flex-wrap gap-2">
            {Array.from({ length: CREST_SHAPES }, (_, i) => (
              <button
                key={i}
                type="button"
                onClick={() => set({ shape: i })}
                aria-pressed={value.shape === i}
                aria-label={SHAPE_NAMES[i]}
                title={SHAPE_NAMES[i]}
                className={`grid h-12 w-12 place-items-center rounded-xl border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber ${
                  value.shape === i ? 'border-amber/60 bg-amber-soft' : 'border-line bg-white/[0.03] hover:bg-white/[0.07]'
                }`}
              >
                <BadgeSvg c={{ ...value, shape: i, ini: '' }} className="h-8 w-8" />
              </button>
            ))}
          </div>
        </fieldset>
        <fieldset>
          <legend className="label">Padrão</legend>
          <div className="flex flex-wrap gap-2">
            {Array.from({ length: CREST_PATTERNS }, (_, i) => (
              <button
                key={i}
                type="button"
                onClick={() => set({ pattern: i })}
                aria-pressed={value.pattern === i}
                aria-label={PATTERN_NAMES[i]}
                title={PATTERN_NAMES[i]}
                className={`grid h-12 w-12 place-items-center rounded-xl border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber ${
                  value.pattern === i ? 'border-amber/60 bg-amber-soft' : 'border-line bg-white/[0.03] hover:bg-white/[0.07]'
                }`}
              >
                <BadgeSvg c={{ ...value, pattern: i, ini: '' }} className="h-8 w-8" />
              </button>
            ))}
          </div>
        </fieldset>
        {swatches('c1', 'Cor principal')}
        {swatches('c2', 'Segunda cor')}
        <label className="block">
          <span className="label">Iniciais (até 3)</span>
          <input
            className="input nums max-w-[8rem] uppercase tracking-widest"
            value={value.ini}
            maxLength={3}
            autoComplete="off"
            onChange={(e) => {
              const ini = e.target.value
                .normalize('NFD')
                .replace(/[̀-ͯ]/g, '')
                .toUpperCase()
                .replace(/[^A-Z0-9]/g, '')
                .slice(0, 3);
              set({ ini });
            }}
          />
        </label>
      </div>
    </div>
  );
}
