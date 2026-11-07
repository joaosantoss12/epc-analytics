import { useEffect, useState } from 'react';
import { Icon } from '../components/Icon';
import { EmptyState, Meter, SkeletonList } from '../components/ui';
import { DIVISIONS, divisionOf } from './core';
import { call, GameError, type LadderRow } from './api';
import { ClubBadge } from './Badge';
import { useTab } from './nav';
import { useGame } from './store';
import { fmt } from './util';

// Ranking online: só entra quem já jogou online (a desafiar ou a defender), porque toda a gente começa com 1000.
// O Elo mexe-se nos desafios (por inteiro para quem desafia, metade para quem defende).

export function RankingScreen() {
  const { profile, version } = useGame();
  const [, go] = useTab();
  const [data, setData] = useState<{ ladder: LadderRow[]; rank: number | null } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [n, setN] = useState(0);

  useEffect(() => {
    let alive = true;
    setError(null);
    call<{ ladder: LadderRow[]; rank: number | null }>('ladder')
      .then((d) => alive && setData(d))
      .catch((e) => alive && setError(e instanceof GameError ? e.message : 'Algo correu mal. Tenta outra vez.'));
    return () => {
      alive = false;
    };
  }, [version, n]);

  if (!profile) return null;
  const elo = profile.elo;
  const di = divisionOf(elo);
  const next = DIVISIONS[di + 1];
  const from = DIVISIONS[di].min;
  const progress = next ? ((elo - from) / (next.min - from)) * 100 : 100;

  return (
    <div className="space-y-4">
      <div className="card p-4">
        <div className="flex flex-wrap items-center gap-4">
          <span className="grid h-14 w-14 shrink-0 place-items-center rounded-2xl bg-amber-soft text-amber ring-1 ring-inset ring-amber/30">
            <Icon name="trophy" className="h-7 w-7" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold uppercase tracking-wider text-sub">Divisão {DIVISIONS[di].name}</p>
            <p className="nums text-2xl font-black">{fmt(elo)} Elo</p>
            <p className="nums text-xs text-sub">
              Melhor: {fmt(profile.best_elo)} · {data?.rank ? `${fmt(data.rank)}.º lugar` : 'Sem posição: joga online para entrar'}
            </p>
          </div>
          {!data?.rank && (
            <button className="btn-primary btn-sm" onClick={() => go('jogar')}>
              <Icon name="swords" className="h-3.5 w-3.5" />
              Jogar online
            </button>
          )}
        </div>
        <div className="mt-4">
          <p className="mb-1.5 flex justify-between text-xs text-sub">
            <span>{DIVISIONS[di].name}</span>
            <span className="nums">{next ? `${next.name} aos ${fmt(next.min)} (faltam ${fmt(next.min - elo)})` : 'Divisão mais alta'}</span>
          </p>
          <Meter value={progress} />
        </div>
        <ol className="mt-4 grid grid-cols-3 gap-1.5 sm:grid-cols-6" aria-label="Divisões">
          {DIVISIONS.map((d, i) => (
            <li
              key={d.name}
              className={`rounded-lg px-2 py-1.5 text-center text-xs ring-1 ring-inset ${
                i === di ? 'bg-amber-soft font-bold text-amber ring-amber/40' : i < di ? 'text-sub ring-line' : 'text-dim ring-line'
              }`}
              aria-current={i === di ? 'true' : undefined}
            >
              {d.name}
              <span className="nums block text-[10px] font-normal opacity-80">{fmt(d.min)}+</span>
            </li>
          ))}
        </ol>
      </div>

      {error && !data ? (
        <EmptyState
          icon="alert"
          title="Não deu para carregar o ranking"
          action={
            <button className="btn-ghost" onClick={() => setN((x) => x + 1)}>
              <Icon name="refresh" className="h-4 w-4" />
              Tentar outra vez
            </button>
          }
        >
          {error}
        </EmptyState>
      ) : !data ? (
        <SkeletonList rows={6} className="h-14" />
      ) : !data.ladder.length ? (
        <EmptyState icon="trophy" title="Ainda ninguém jogou online">
          Sê o primeiro: desafia um clube em Jogar → Online.
        </EmptyState>
      ) : (
        <div className="card overflow-hidden">
          <table className="w-full text-sm">
            <caption className="sr-only">Top 50 do ranking online</caption>
            <thead className="border-b border-line text-left text-[11px] uppercase tracking-wider text-sub">
              <tr>
                <th scope="col" className="w-12 px-3 py-2.5 text-center">
                  #
                </th>
                <th scope="col" className="px-2 py-2.5">
                  Clube
                </th>
                <th scope="col" className="hidden px-2 py-2.5 text-right sm:table-cell">
                  OVR
                </th>
                <th scope="col" className="hidden px-2 py-2.5 text-right sm:table-cell">
                  Jogos
                </th>
                <th scope="col" className="px-3 py-2.5 text-right">
                  Elo
                </th>
              </tr>
            </thead>
            <tbody>
              {data.ladder.map((r, i) => (
                <tr key={r.id} className={`border-b border-line last:border-0 ${r.me ? 'bg-amber-soft' : ''}`} aria-current={r.me ? 'true' : undefined}>
                  <td className="nums px-3 py-2 text-center font-bold">
                    {i < 3 ? (
                      <>
                        <Icon name="medal" className={`mx-auto h-4 w-4 ${['text-amber', 'text-[#C9D2E0]', 'text-[#D08B4F]'][i]}`} />
                        <span className="sr-only">{i + 1}</span>
                      </>
                    ) : (
                      i + 1
                    )}
                  </td>
                  <td className="px-2 py-2">
                    <span className="flex min-w-0 items-center gap-2.5">
                      <ClubBadge crest={r.crest} club={r.club} size="sm" />
                      <span className="min-w-0">
                        <span className={`block truncate font-semibold ${r.me ? 'text-amber' : ''}`}>
                          {r.club}
                          {r.me && ' (tu)'}
                        </span>
                        <span className="block text-[11px] text-sub">{DIVISIONS[divisionOf(r.elo)].name}</span>
                      </span>
                    </span>
                  </td>
                  <td className="nums hidden px-2 py-2 text-right sm:table-cell">{r.ovr}</td>
                  <td className="nums hidden px-2 py-2 text-right text-sub sm:table-cell" title="Desafios feitos + jogos a defender">
                    {fmt(r.pvp + r.def)}
                  </td>
                  <td className="nums px-3 py-2 text-right font-bold">{fmt(r.elo)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
