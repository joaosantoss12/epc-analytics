import { useState, type CSSProperties, type ReactNode } from 'react';
import type { FixtureEvent, KitColors, Lineup } from '../lib/football';
import { Crest } from './LogoSelect';

type Spot = { id?: number; full: string; name: string; number: number; photo: string | null; gk: boolean; depth: number; across: number };
type Marks = { goals: number; assists: number; yellow: boolean; red: boolean; off: number | null };

/** O que cada jogador fez no jogo, a partir dos eventos (por id e, se faltar, pelo nome). */
function marksFor(events: FixtureEvent[]) {
  const map = new Map<string, Marks>();
  const get = (p: { id?: number | null; name: string | null }) => {
    const k = p.id ? `#${p.id}` : p.name ? `n:${p.name}` : null;
    if (!k) return null;
    if (!map.has(k)) map.set(k, { goals: 0, assists: 0, yellow: false, red: false, off: null });
    return map.get(k)!;
  };
  for (const e of events) {
    if (e.type === 'Goal' && !['Own Goal', 'Missed Penalty'].includes(e.detail)) {
      get(e.player) && (get(e.player)!.goals += 1);
      get(e.assist) && (get(e.assist)!.assists += 1);
    } else if (e.type === 'Card') {
      const m = get(e.player);
      if (m) e.detail.includes('Red') || e.detail.includes('Second') ? (m.red = true) : (m.yellow = true);
    } else if (e.type === 'subst') {
      // Como na lista de eventos: `assist` é quem sai.
      const m = get(e.assist);
      if (m && m.off == null) m.off = e.time.elapsed + (e.time.extra ?? 0);
    }
  }
  return (s: Spot) => (s.id && map.get(`#${s.id}`)) || map.get(`n:${s.full}`);
}

// Marcas do jogador em vetor (não emoji): nítidas a qualquer tamanho e iguais em todos os sistemas.
export const BallGlyph = ({ className = 'h-2.5 w-2.5' }: { className?: string }) => (
  <svg viewBox="0 0 24 24" className={className} aria-hidden>
    <circle cx="12" cy="12" r="10" fill="#fff" stroke="#0B0F1A" strokeWidth="2" />
    <path d="m12 7.2 4.3 3.1-1.6 5H9.3l-1.6-5z" fill="#0B0F1A" />
  </svg>
);
export const BootGlyph = ({ className = 'h-2.5 w-2.5' }: { className?: string }) => (
  <svg viewBox="0 0 24 24" className={className} aria-hidden>
    <path d="M3 5h7l1.2 4.2 6.3 1.8c1.9.5 3.5 1.6 3.5 3.6V17H3z" fill="#0B0F1A" />
    <path d="M5 19.5v-1.8M9 19.5v-1.8M14 19.5v-1.8M18.5 19.5v-1.8" stroke="#0B0F1A" strokeWidth="1.8" strokeLinecap="round" />
  </svg>
);
export const Card = ({ red, className = '' }: { red?: boolean; className?: string }) => (
  <span className={`block h-[11px] w-2 rounded-[2px] shadow-[0_1px_2px_rgba(0,0,0,0.6)] ring-1 ring-black/30 ${red ? 'bg-loss' : 'bg-amber'} ${className}`} />
);
export const SubOff = ({ className = 'h-2.5 w-2.5' }: { className?: string }) => (
  <svg viewBox="0 0 12 12" className={`${className} text-loss`} aria-hidden>
    <path d="M6 1.5v8M2.5 6 6 9.5 9.5 6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

/** Pílula branca com glifo e, se houver mais do que um, a contagem. */
function Chip({ glyph, n }: { glyph: ReactNode; n: number }) {
  return (
    <span className="flex h-4 min-w-[16px] items-center justify-center gap-px rounded-full bg-white px-[3px] shadow-[0_1px_3px_rgba(0,0,0,0.5)]">
      {glyph}
      {n > 1 && <span className="nums text-[9px] font-extrabold leading-none text-ink">{n}</span>}
    </span>
  );
}

/** Descrição para leitores de ecrã. */
function describe(m: Marks) {
  return [
    m.goals && `${m.goals} golo${m.goals > 1 ? 's' : ''}`,
    m.assists && `${m.assists} assistência${m.assists > 1 ? 's' : ''}`,
    m.red ? (m.yellow ? 'expulso por acumulação' : 'expulso') : m.yellow && 'amarelo',
    m.off != null && `substituído aos ${m.off} minutos`,
  ]
    .filter(Boolean)
    .join(', ');
}

/** Golos e assistências à direita da camisola, cartões à esquerda (como nas apps de resultados). */
function ShirtMarks({ m }: { m: Marks }) {
  return (
    <>
      {(m.yellow || m.red) && (
        <span className="absolute -left-1.5 -top-0.5 flex">
          {m.yellow && <Card className="-rotate-12" />}
          {m.red && <Card red className={m.yellow ? '-ml-1 rotate-6' : '-rotate-12'} />}
        </span>
      )}
      {(m.goals > 0 || m.assists > 0) && (
        <span className="absolute -right-2.5 -top-1 flex flex-col items-start gap-0.5">
          {m.goals > 0 && <Chip glyph={<BallGlyph />} n={m.goals} />}
          {m.assists > 0 && <Chip glyph={<BootGlyph />} n={m.assists} />}
        </span>
      )}
    </>
  );
}

/** Linhas (GR primeiro) e colunas de cada jogador. Usa a `grid` da API ("linha:coluna") ou, se faltar, a formação. */
function spots(l: Lineup): Spot[] {
  const xi = l.startXI.map((s) => s.player);
  let cells: [number, number][];
  if (xi.every((p) => p.grid)) cells = xi.map((p) => p.grid!.split(':').map(Number) as [number, number]);
  else {
    const rows = [1, ...l.formation.split('-').map(Number).filter(Boolean)];
    cells = [];
    rows.forEach((n, r) => {
      for (let c = 1; c <= n; c++) cells.push([r + 1, c]);
    });
  }
  const lines = Math.max(2, ...cells.map(([r]) => r));
  const perRow = new Map<number, number>();
  cells.forEach(([r]) => perRow.set(r, (perRow.get(r) ?? 0) + 1));
  return xi.map((p, i) => {
    const [r, c] = cells[i] ?? [lines, 1];
    return {
      id: p.id,
      full: p.name,
      name: p.name.split(' ').slice(-1)[0],
      number: p.number,
      photo: p.photo ?? null,
      gk: r === 1,
      // Do GR (perto da baliza) até à linha mais avançada (perto do meio-campo), em fração do campo inteiro.
      depth: 0.055 + ((r - 1) / (lines - 1)) * 0.37,
      across: (c - 0.5) / (perRow.get(r) ?? 1),
    };
  });
}

const FALLBACK: Record<'home' | 'away', KitColors> = {
  home: { primary: 'F5B300', number: '0B0F1A', border: 'F5B300' },
  away: { primary: '7C8CFF', number: '0B0F1A', border: '7C8CFF' },
};

function Shirt({ kit, number }: { kit: KitColors; number: number }) {
  return (
    <svg viewBox="0 0 32 30" className="h-7 w-7 drop-shadow-[0_2px_3px_rgba(0,0,0,0.45)] sm:h-8 sm:w-8" aria-hidden>
      <path
        d="M11 2 5.5 4.2 1.5 9.5l4.2 3.3L8 11v17h16V11l2.3 1.8 4.2-3.3-4-5.3L21 2c-.9 2-2.8 3.2-5 3.2S11.9 4 11 2Z"
        fill={`#${kit.primary}`}
        stroke={`#${kit.border}`}
        strokeWidth={1.4}
        strokeLinejoin="round"
      />
      <text x="16" y="21.5" textAnchor="middle" fontSize="10" fontWeight="800" fill={`#${kit.number}`} fontFamily="inherit">
        {number}
      </text>
    </svg>
  );
}

/**
 * Cara do jogador num círculo com o rebordo na cor do equipamento e o número num emblema. Sem foto (ou se a imagem
 * falhar) fica a camisola.
 */
export function PlayerFace({ photo, kit, number, className = 'h-8 w-8 sm:h-9 sm:w-9' }: { photo: string | null; kit: KitColors; number: number; className?: string }) {
  const [broken, setBroken] = useState(false);
  if (!photo || broken) return <Shirt kit={kit} number={number} />;
  return (
    <span className={`relative block ${className}`}>
      <img
        src={photo}
        alt=""
        loading="lazy"
        decoding="async"
        onError={() => setBroken(true)}
        className="h-full w-full rounded-full bg-[#0f3d22] object-cover object-top shadow-[0_2px_4px_rgba(0,0,0,0.5)]"
        style={{ boxShadow: `0 0 0 2px #${kit.border}, 0 2px 4px rgba(0,0,0,0.5)` }}
      />
      {number > 0 && (
        <span
          className="nums absolute -bottom-1 -right-1.5 grid h-4 min-w-[16px] place-items-center rounded-full px-0.5 text-[9px] font-extrabold leading-none ring-1 ring-black/40"
          style={{ background: `#${kit.primary}`, color: `#${kit.number}` }}
        >
          {number}
        </span>
      )}
    </span>
  );
}

function Side({ l, side, marks }: { l: Lineup; side: 'home' | 'away'; marks: ReturnType<typeof marksFor> }) {
  const colors = l.team.colors;
  return (
    <>
      {spots(l).map((s) => {
        const m = marks(s);
        const kit = (s.gk ? colors?.goalkeeper : colors?.player) ?? FALLBACK[side];
        const d = side === 'home' ? s.depth : 1 - s.depth;
        const a = side === 'home' ? s.across : 1 - s.across;
        // Telemóvel: campo na vertical (casa em cima). A partir de sm: na horizontal (casa à esquerda).
        const pos = { '--vx': `${(1 - a) * 100}%`, '--vy': `${d * 100}%`, '--hx': `${d * 100}%`, '--hy': `${a * 100}%` } as CSSProperties;
        const label = `${s.number} ${s.full}${m && describe(m) ? `: ${describe(m)}` : ''}`;
        return (
          <div
            key={`${s.number}-${s.name}`}
            style={pos}
            role="listitem"
            aria-label={label}
            title={label}
            className="absolute left-[var(--vx)] top-[var(--vy)] flex w-16 -translate-x-1/2 -translate-y-1/2 flex-col items-center sm:left-[var(--hx)] sm:top-[var(--hy)]"
          >
            <span className={`relative ${m?.off != null ? 'opacity-80' : ''}`} aria-hidden>
              <PlayerFace photo={s.photo} kit={kit} number={s.number} />
              {m && <ShirtMarks m={m} />}
            </span>
            <span className="mt-0.5 flex max-w-full items-center gap-0.5 rounded bg-black/55 px-1 text-[10px] font-semibold leading-4 text-white" aria-hidden>
              {m?.off != null && (
                <span className="nums flex shrink-0 items-center text-[9px] font-bold text-loss">
                  <SubOff />
                  {m.off}'
                </span>
              )}
              <span className="truncate">{s.name}</span>
            </span>
          </div>
        );
      })}
    </>
  );
}

/** Campo com os dois onzes nas posições da formação. */
export function Pitch({ home, away, events }: { home: Lineup; away: Lineup; events: FixtureEvent[] }) {
  const marks = marksFor(events);
  return (
    <div className="mb-4">
      <div className="mb-2 flex items-center justify-between gap-3 text-xs font-semibold">
        <span className="flex min-w-0 items-center gap-2">
          <Crest src={home.team.logo} size="xs" />
          <span className="truncate">{home.team.name}</span>
          <span className="nums text-sub">{home.formation}</span>
        </span>
        <span className="flex min-w-0 items-center gap-2">
          <span className="nums text-sub">{away.formation}</span>
          <span className="truncate">{away.team.name}</span>
          <Crest src={away.team.logo} size="xs" />
        </span>
      </div>
      <div
        role="list"
        aria-label={`Formações: ${home.team.name} ${home.formation}, ${away.team.name} ${away.formation}`}
        className="relative mx-auto aspect-[68/105] w-full max-w-md overflow-hidden rounded-2xl border border-white/10 bg-[#1d6b3a] sm:aspect-[105/68] sm:max-w-none"
      >
        <Markings vertical className="sm:hidden" />
        <Markings className="hidden sm:block" />
        <Side l={home} side="home" marks={marks} />
        <Side l={away} side="away" marks={marks} />
      </div>
      <ul className="mt-2.5 flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5 text-[11px] text-sub" aria-hidden>
        <li className="flex items-center gap-1.5">
          <Chip glyph={<BallGlyph />} n={1} /> Golo
        </li>
        <li className="flex items-center gap-1.5">
          <Chip glyph={<BootGlyph />} n={1} /> Assistência
        </li>
        <li className="flex items-center gap-1.5">
          <Card /> Amarelo
        </li>
        <li className="flex items-center gap-1.5">
          <Card red /> Vermelho
        </li>
        <li className="flex items-center gap-1.5">
          <SubOff className="h-3 w-3" /> Substituído
        </li>
      </ul>
    </div>
  );
}

/** Relvado às faixas e linhas do campo (105×68 m). */
export function Markings({ vertical, className }: { vertical?: boolean; className: string }) {
  const line = { fill: 'none', stroke: 'rgba(255,255,255,0.45)', strokeWidth: 0.4 };
  return (
    <svg viewBox={vertical ? '0 0 68 105' : '0 0 105 68'} className={`absolute inset-0 h-full w-full ${className}`} aria-hidden>
      <g transform={vertical ? 'translate(68 0) rotate(90)' : undefined}>
        {Array.from({ length: 10 }, (_, i) => (
          <rect key={i} x={i * 10.5} y={0} width={10.5} height={68} fill={i % 2 ? 'rgba(255,255,255,0.035)' : 'transparent'} />
        ))}
        <rect x={1.5} y={1.5} width={102} height={65} {...line} />
        <line x1={52.5} y1={1.5} x2={52.5} y2={66.5} {...line} />
        <circle cx={52.5} cy={34} r={9.15} {...line} />
        <circle cx={52.5} cy={34} r={0.5} fill="rgba(255,255,255,0.45)" />
        {[0, 1].map((s) => (
          <g key={s} transform={s ? 'translate(105 0) scale(-1 1)' : undefined}>
            <rect x={1.5} y={13.85} width={16.5} height={40.3} {...line} />
            <rect x={1.5} y={24.85} width={5.5} height={18.3} {...line} />
            <circle cx={12.5} cy={34} r={0.5} fill="rgba(255,255,255,0.45)" />
            <path d="M18 26.7a9.15 9.15 0 0 1 0 14.6" {...line} />
          </g>
        ))}
      </g>
    </svg>
  );
}
