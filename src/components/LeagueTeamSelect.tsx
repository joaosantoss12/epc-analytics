import { useId } from 'react';
import { LEAGUES, leagueIdOf, leagueLogo, teamIdOf, teamLogo } from '../lib/leagues';
import { LogoSelect } from './LogoSelect';
import { LeagueFlag } from './Flag';

const Optional = () => <span className="ml-1 font-medium normal-case tracking-normal text-dim">(opcional)</span>;

const LEAGUE_OPTIONS = Object.keys(LEAGUES).map((l) => ({ value: l, label: l, logo: leagueLogo(l), meta: <LeagueFlag id={leagueIdOf(l)} />, fav: { kind: 'league' as const, id: leagueIdOf(l)! } }));

/** Liga → equipa: a equipa só fica disponível depois de escolher a liga. */
export function LeagueTeamSelect({
  league,
  team,
  onChange,
  optional,
  stacked,
}: {
  league: string;
  team: string;
  onChange: (league: string, team: string) => void;
  optional?: boolean;
  /** Um campo por linha (ecrãs/modais estreitos). */
  stacked?: boolean;
}) {
  const id = useId();
  const teams = (LEAGUES[league] ?? []).map((t) => ({ value: t, label: t, logo: teamLogo(t, league), fav: { kind: 'team' as const, id: teamIdOf(t, league)! } }));

  return (
    <div className={`grid gap-4 ${stacked ? '' : 'sm:grid-cols-2'}`}>
      <div>
        <span id={`${id}-l`} className="label">
          Liga favorita
          {optional && <Optional />}
        </span>
        <LogoSelect
          labelId={`${id}-l`}
          value={league}
          options={LEAGUE_OPTIONS}
          placeholder="Escolher liga"
          onChange={(l) => l !== league && onChange(l, '')}
        />
      </div>
      <div>
        <span id={`${id}-t`} className="label">
          Equipa favorita
          {optional && <Optional />}
        </span>
        <LogoSelect
          labelId={`${id}-t`}
          value={team}
          options={teams}
          disabled={!teams.length}
          placeholder={teams.length ? 'Escolher equipa' : 'Escolhe primeiro a liga'}
          onChange={(t) => onChange(league, t)}
        />
      </div>
    </div>
  );
}
