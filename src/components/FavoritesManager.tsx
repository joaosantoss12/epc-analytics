import { useId, useState } from 'react';
import { useData } from '../context/DataContext';
import { COMPETITIONS } from '../lib/football';
import { LEAGUES, leagueIdOf, leagueLogo, teamIdOf, teamLogo } from '../lib/leagues';
import { SPORTS, textRef, type Favorite } from '../lib/types';
import { SPORT_ICON } from './BetForm';
import { Icon, type IconName } from './Icon';
import { leagueImg } from './LeaguePicker';
import { Crest, LogoSelect } from './LogoSelect';
import { LeagueFlag } from './Flag';

const LEAGUE_OPTIONS = Object.keys(LEAGUES).map((l) => ({ value: l, label: l, logo: leagueLogo(l), meta: <LeagueFlag id={leagueIdOf(l)} /> }));

/** Gerir ligas, desportos, mercados e equipas favoritas no perfil. */
export function FavoritesManager() {
  const { favorites, isFavorite, toggleFavorite } = useData();
  const id = useId();
  const [league, setLeague] = useState('');
  const [team, setTeam] = useState('');
  const teams = (LEAGUES[league] ?? []).map((t) => {
    const tid = teamIdOf(t, league);
    return { value: t, label: t, logo: teamLogo(t, league), fav: tid ? { kind: 'team' as const, id: tid } : undefined };
  });
  const favTeams = favorites.filter((f) => f.kind === 'team');
  const favMarkets = favorites.filter((f) => f.kind === 'market');
  const teamId = team ? teamIdOf(team, league) : null;
  const already = teamId != null && isFavorite('team', teamId);

  function addTeam() {
    if (!teamId || already) return;
    void toggleFavorite('team', { id: teamId, name: team, logo: teamLogo(team, league) });
    setTeam('');
  }

  return (
    <section className="card overflow-hidden">
      <header className="flex items-center gap-2.5 border-b border-line px-5 py-4">
        <span className="grid h-9 w-9 place-items-center rounded-xl bg-amber-soft text-amber">
          <Icon name="star" filled className="h-[18px] w-[18px]" />
        </span>
        <div>
          <h2 className="font-bold">Favoritos</h2>
          <p className="text-xs text-sub">Aparecem primeiro e podes filtrar por eles em Jogos, Previsões, Value Bets e Planeamento Live.</p>
        </div>
      </header>

      <div className="space-y-6 p-5">
        <div>
          <p className="eyebrow mb-2.5">Ligas</p>
          <div className="flex flex-wrap gap-1.5">
            {COMPETITIONS.map((c) => {
              const on = isFavorite('league', c.id);
              return (
                <button
                  key={c.id}
                  aria-pressed={on}
                  onClick={() => toggleFavorite('league', { id: c.id, name: c.name, logo: leagueImg(c.id) })}
                  className={`chip flex min-h-[40px] items-center gap-2 ${on ? 'chip-on' : ''}`}
                >
                  <Crest src={leagueImg(c.id)} size="xs" />
                  {c.name}
                  <LeagueFlag id={c.id} label={false} />
                  <Icon name="star" filled={on} className={`h-3.5 w-3.5 ${on ? 'text-amber' : 'text-dim'}`} />
                </button>
              );
            })}
          </div>
        </div>

        <div>
          <p className="eyebrow mb-2.5">Desportos</p>
          <div className="flex flex-wrap gap-1.5">
            {Object.entries(SPORTS).map(([k, label]) => {
              const ref = textRef(k);
              const on = isFavorite('sport', ref);
              return (
                <button
                  key={k}
                  aria-pressed={on}
                  onClick={() => toggleFavorite('sport', { id: ref, name: label, logo: null })}
                  className={`chip flex min-h-[40px] items-center gap-2 ${on ? 'chip-on' : ''}`}
                >
                  <Icon name={SPORT_ICON[k] ?? 'ticket'} className="h-4 w-4" />
                  {label}
                  <Icon name="star" filled={on} className={`h-3.5 w-3.5 ${on ? 'text-amber' : 'text-dim'}`} />
                </button>
              );
            })}
          </div>
          <p className="mt-2 text-xs text-dim">Os favoritos aparecem primeiro na lista de desportos ao registar uma aposta.</p>
        </div>

        {favMarkets.length > 0 && (
          <div>
            <p className="eyebrow mb-2.5">Mercados</p>
            <ul className="grid gap-2 sm:grid-cols-2">
              {favMarkets.map((f) => (
                <FavRow key={f.id} fav={f} icon="target" onRemove={() => toggleFavorite('market', { id: f.ref_id, name: f.name, logo: f.logo })} />
              ))}
            </ul>
          </div>
        )}

        <div>
          <p className="eyebrow mb-2.5">Equipas</p>
          <div className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
            <div>
              <span id={`${id}-l`} className="sr-only">
                Liga
              </span>
              <LogoSelect labelId={`${id}-l`} value={league} options={LEAGUE_OPTIONS} placeholder="Escolher liga" onChange={(l) => (setLeague(l), setTeam(''))} />
            </div>
            <div>
              <span id={`${id}-t`} className="sr-only">
                Equipa
              </span>
              <LogoSelect
                labelId={`${id}-t`}
                value={team}
                options={teams}
                disabled={!teams.length}
                placeholder={teams.length ? 'Escolher equipa' : 'Escolhe primeiro a liga'}
                onChange={setTeam}
              />
            </div>
            <button className="btn-primary min-h-[44px]" disabled={!teamId || already} onClick={addTeam}>
              <Icon name={already ? 'check' : 'plus'} className="h-4 w-4" /> {already ? 'Já é favorita' : 'Adicionar'}
            </button>
          </div>
          <p className="mt-2 text-xs text-dim">Também podes tocar na estrela ao lado de qualquer equipa, em qualquer página.</p>

          {favTeams.length === 0 ? (
            <p className="mt-4 rounded-xl border border-dashed border-line px-4 py-6 text-center text-sm text-sub">Ainda não tens equipas favoritas.</p>
          ) : (
            <ul className="mt-4 grid gap-2 sm:grid-cols-2">
              {favTeams.map((f) => (
                <FavRow key={f.id} fav={f} onRemove={() => toggleFavorite('team', { id: f.ref_id, name: f.name, logo: f.logo })} />
              ))}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}

function FavRow({ fav, icon, onRemove }: { fav: Favorite; icon?: IconName; onRemove: () => void }) {
  return (
    <li className="flex items-center gap-3 rounded-xl border border-line bg-white/[0.02] py-1.5 pl-3 pr-1.5">
      {icon ? (
        <span className="grid h-7 w-7 shrink-0 place-items-center text-sub">
          <Icon name={icon} className="h-4 w-4" />
        </span>
      ) : (
        <Crest src={fav.logo} size="md" />
      )}
      <span className="flex-1 truncate text-sm font-semibold">{fav.name}</span>
      <button onClick={onRemove} className="grid h-9 w-9 place-items-center rounded-lg text-dim hover:bg-loss-soft hover:text-loss" aria-label={`Remover ${fav.name} dos favoritos`}>
        <Icon name="x" className="h-4 w-4" />
      </button>
    </li>
  );
}

