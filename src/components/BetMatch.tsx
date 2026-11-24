import { useData } from '../context/DataContext';
import { matchLabel, odd } from '../lib/format';
import type { BetLeg } from '../lib/types';
import { teamLogo } from '../lib/leagues';
import { knownLogo } from '../lib/teamLogos';
import { Crest } from './LogoSelect';

type Teams = { home: string | null; away: string | null; home_logo?: string | null; away_logo?: string | null; selection?: string | null; player?: string | null; legs?: BetLeg[] | null };

/** Logo da equipa: o guardado na aposta, o catálogo local, as favoritas e por fim as equipas já vistas na API. */
export function useTeamLogo() {
  const { favorites } = useData();
  return (name: string | null, saved?: string | null) => {
    if (saved) return saved;
    if (!name) return null;
    return teamLogo(name) ?? favorites.find((f) => f.kind === 'team' && f.name === name)?.logo ?? knownLogo(name);
  };
}

/** "Casa vs Fora" com os logos das duas equipas; sem equipas, mostra a seleção ou o jogador. */
export function BetMatch({ b, className = '' }: { b: Teams; className?: string }) {
  const logo = useTeamLogo();
  if (b.legs?.length) return <span className={`block truncate ${className}`}>Múltipla · {b.legs.length} jogos</span>;
  if (!b.home && !b.away) return <span className={`block truncate ${className}`}>{matchLabel(b as Parameters<typeof matchLabel>[0])}</span>;
  return (
    <span className={`flex min-w-0 items-center gap-1.5 ${className}`}>
      <Crest src={logo(b.home, b.home_logo)} size="xs" />
      <span className="truncate">{b.home ?? '?'}</span>
      <span className="shrink-0 text-dim">vs</span>
      <Crest src={logo(b.away, b.away_logo)} size="xs" />
      <span className="truncate">{b.away ?? '?'}</span>
    </span>
  );
}

/** Jogos de uma múltipla, um por linha: equipas, mercado e odd. */
export function LegsList({ legs, max = 4 }: { legs: BetLeg[]; max?: number }) {
  const logo = useTeamLogo();
  return (
    <ul className="mt-1 space-y-0.5 text-xs">
      {legs.slice(0, max).map((l, i) => (
        <li key={i} className="flex min-w-0 items-center gap-1.5">
          <Crest src={logo(l.home, l.home_logo)} size="xs" />
          <span className="min-w-0 truncate text-sub">
            {l.home || '?'} vs {l.away || '?'}
            {l.market && <span className="text-dim"> · {l.market}</span>}
          </span>
          {l.odd > 0 && <span className="nums ml-auto shrink-0 pl-1 font-semibold text-sub">{odd(l.odd)}</span>}
        </li>
      ))}
      {legs.length > max && <li className="text-dim">+{legs.length - max} jogos</li>}
    </ul>
  );
}
