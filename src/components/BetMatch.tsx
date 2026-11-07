import { useData } from '../context/DataContext';
import { matchLabel } from '../lib/format';
import { teamLogo } from '../lib/leagues';
import { Crest } from './LogoSelect';

type Teams = { home: string | null; away: string | null; selection?: string | null; player?: string | null };

/** Logo da equipa: catálogo local primeiro, depois as equipas favoritas (logos da API). */
export function useTeamLogo() {
  const { favorites } = useData();
  return (name: string | null) => {
    if (!name) return null;
    return teamLogo(name) ?? favorites.find((f) => f.kind === 'team' && f.name === name)?.logo ?? null;
  };
}

/** "Casa vs Fora" com os logos das duas equipas; sem equipas, mostra a seleção ou o jogador. */
export function BetMatch({ b, className = '' }: { b: Teams; className?: string }) {
  const logo = useTeamLogo();
  if (!b.home && !b.away) return <span className={`block truncate ${className}`}>{matchLabel(b as Parameters<typeof matchLabel>[0])}</span>;
  return (
    <span className={`flex min-w-0 items-center gap-1.5 ${className}`}>
      <Crest src={logo(b.home)} size="xs" />
      <span className="truncate">{b.home ?? '?'}</span>
      <span className="shrink-0 text-dim">vs</span>
      <Crest src={logo(b.away)} size="xs" />
      <span className="truncate">{b.away ?? '?'}</span>
    </span>
  );
}
