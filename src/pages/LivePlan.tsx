import { useEffect, useMemo, useState } from 'react';
import { isDayPeriod } from '../lib/football';
import { ApiNotice } from '../components/ApiNotice';
import { FavFilter } from '../components/FavStar';
import { FixtureModal } from '../components/FixtureModal';
import { Icon } from '../components/Icon';
import { LeaguePicker } from '../components/LeaguePicker';
import { gridCols, useColumns } from '../components/Columns';
import { FilterCard, InfoPill, MatchHead } from '../components/MatchCard';
import { PeriodPicker } from '../components/PeriodPicker';
import { ClearFilters, EmptyState, Meter, PageHeader, Range, Segmented, Skeleton } from '../components/ui';
import { inPeriod, modelFixtures, modelInput, type Fixture, type Period } from '../lib/football';
import { plainPct } from '../lib/format';
import { buildModel, expectedGoals, predict, type TeamForm } from '../lib/poisson';
import { supabase } from '../lib/supabase';
import { useAsync } from '../lib/useAsync';
import { cardsPerGame, findReferee, leagueReferees, type RefereeRow } from '../lib/referees';
import { useFavoriteFixture } from '../context/DataContext';
import { Form } from './Predictions';
import { useFilter } from '../lib/persist';
import { buildContext, fixtureExpected, lineMarket, lineProbability } from '../lib/builder';
import { leagueMatchStats } from '../lib/referees';

interface Filters {
  leagues: number[];
  period: Period;
  over25: number;
  btts: number;
  goal1H: number;
  goals: number;
  minPlayed: number;
  /** Média mínima de cartões do árbitro (0 = desligado). */
  refCards: number;
  // Mercados do modelo (probabilidade mínima em %; 0 = desligado).
  over15: number;
  over35: number;
  under25: number;
  noBtts: number;
  favWin: number;
  draw: number;
  homeScores: number;
  awayScores: number;
  cleanSheet: number;
  // Cantos (modelo do Construtor/Previsões; 0 = desligado).
  corners: number;
  c85: number;
  c95: number;
  c105: number;
  c1h45: number;
}
const DEFAULTS: Filters = {
  leagues: [94, 39],
  period: 'today',
  over25: 60,
  btts: 50,
  goal1H: 0,
  goals: 0,
  minPlayed: 4,
  refCards: 0,
  over15: 0,
  over35: 0,
  under25: 0,
  noBtts: 0,
  favWin: 0,
  draw: 0,
  homeScores: 0,
  awayScores: 0,
  cleanSheet: 0,
  corners: 0,
  c85: 0,
  c95: 0,
  c105: 0,
  c1h45: 0,
};
type Slider = { key: keyof Filters; label: string; max: number; step: number; unit: string };
/** Mercados do modelo de Poisson: chave do filtro → chave da previsão (favWin e cleanSheet calculados à parte). */
const MODEL_SLIDERS: (Slider & { short: string })[] = [
  { key: 'over15', short: '+1.5', label: 'Mais de 1.5 golos (modelo)', max: 100, step: 5, unit: '%' },
  { key: 'over35', short: '+3.5', label: 'Mais de 3.5 golos (modelo)', max: 100, step: 5, unit: '%' },
  { key: 'under25', short: '-2.5', label: 'Menos de 2.5 golos (modelo)', max: 100, step: 5, unit: '%' },
  { key: 'noBtts', short: 'BTTS Não', label: 'Ambas marcam — Não (modelo)', max: 100, step: 5, unit: '%' },
  { key: 'favWin', short: 'Favorito', label: 'Vitória do favorito (modelo)', max: 100, step: 5, unit: '%' },
  { key: 'draw', short: 'Empate', label: 'Empate (modelo)', max: 100, step: 5, unit: '%' },
  { key: 'homeScores', short: 'Casa marca', label: 'Casa marca (modelo)', max: 100, step: 5, unit: '%' },
  { key: 'awayScores', short: 'Fora marca', label: 'Fora marca (modelo)', max: 100, step: 5, unit: '%' },
  { key: 'cleanSheet', short: 'Sem sofrer', label: 'Alguém sem sofrer (época)', max: 100, step: 5, unit: '%' },
];
/** Cantos: probabilidade mínima de cada linha (o total esperado é um slider à parte). */
const CORNER_SLIDERS: (Slider & { short: string; market: string })[] = [
  { key: 'c85', short: '+8.5 cantos', market: lineMarket('corners', true, 8.5), label: 'Mais de 8.5 cantos', max: 100, step: 5, unit: '%' },
  { key: 'c95', short: '+9.5 cantos', market: lineMarket('corners', true, 9.5), label: 'Mais de 9.5 cantos', max: 100, step: 5, unit: '%' },
  { key: 'c105', short: '+10.5 cantos', market: lineMarket('corners', true, 10.5), label: 'Mais de 10.5 cantos', max: 100, step: 5, unit: '%' },
  { key: 'c1h45', short: '+4.5 cantos 1ªP', market: lineMarket('corners1h', true, 4.5), label: 'Mais de 4.5 cantos na 1ª parte', max: 100, step: 5, unit: '%' },
];
const PRED_KEY: Partial<Record<keyof Filters, string>> = {
  over15: 'over_1_5',
  over35: 'over_3_5',
  under25: 'under_2_5',
  noBtts: 'btts_no',
  draw: 'draw',
  homeScores: 'home_over_0_5',
  awayScores: 'away_over_0_5',
};
const SLIDERS: Slider[] = [
  { key: 'over25', label: 'Mais de 2.5 golos', max: 100, step: 5, unit: '%' },
  { key: 'btts', label: 'Ambas marcam', max: 100, step: 5, unit: '%' },
  { key: 'goal1H', label: 'Golo na 1ª parte', max: 100, step: 5, unit: '%' },
  { key: 'goals', label: 'Golos esperados (total)', max: 5, step: 0.1, unit: '' },
  { key: 'refCards', label: 'Cartões do árbitro (média/jogo)', max: 8, step: 0.5, unit: '' },
];

interface Preset {
  id: string;
  name: string;
  data: Filters & { days?: number };
}

/** Filtros guardados antes do período Hoje/Amanhã tinham `days` (2 = hoje e amanhã). */
const fromPreset = ({ days, ...d }: Preset['data']): Filters => ({ ...DEFAULTS, ...d, period: d.period ?? (days ? (days <= 3 ? '3' : '7') : DEFAULTS.period) });

const rate = (t: TeamForm, n: number) => (t.played ? (n / t.played) * 100 : 0);

export default function LivePlan() {
  const [f, setF] = useFilter<Filters>('plan:filters', DEFAULTS, { fix: (v) => ({ ...DEFAULTS, ...v, period: isDayPeriod(v.period) && v.period < new Date().toLocaleDateString('sv-SE') ? DEFAULTS.period : v.period }) });
  const [open, setOpen] = useState<Fixture | null>(null);
  const [presets, setPresets] = useState<Preset[]>([]);
  const [naming, setNaming] = useState<string | null>(null);
  const [favOnly, setFavOnly] = useFilter('plan:favOnly', false);
  const [sort, setSort] = useFilter<'prob' | 'time'>('plan:sort', 'prob');
  const isFav = useFavoriteFixture();
  const [cols, setCols] = useColumns('live');
  const set = <K extends keyof Filters>(k: K, v: Filters[K]) => setF((p) => ({ ...p, [k]: v }));

  useEffect(() => {
    supabase
      .from('saved_filters')
      .select('id, name, data')
      .eq('kind', 'live')
      .order('created_at')
      .then(({ data }) => setPresets((data as Preset[]) ?? []));
  }, []);

  // Dois pedidos por liga: época atual (cache 12h) e anterior (cache 7 dias), para o modelo.
  const res = useAsync(() => Promise.all(f.leagues.map(modelFixtures)), [f.leagues.join(',')]);

  // Árbitros só com o filtro ligado (resumo guardado no servidor, partilhado por todos).
  const refOn = f.refCards > 0;
  const refs = useAsync(() => (refOn ? Promise.all(f.leagues.map(leagueReferees)) : Promise.resolve(null)), [f.leagues.join(','), refOn]);
  const refByLeague = useMemo(() => new Map((refs.data ?? []).map((r, i) => [f.leagues[i], r.response])), [refs.data]); // eslint-disable-line react-hooks/exhaustive-deps

  // Cantos só com um filtro de cantos ligado (estatísticas por jogo guardadas no servidor, sem pedidos extra à API).
  const cornersOn = f.corners > 0 || CORNER_SLIDERS.some((s) => (f[s.key] as number) > 0);
  // Sempre: os remates enquadrados também alimentam o modelo de golos (loja do servidor, sem pedidos à API).
  const stats = useAsync(() => Promise.all(f.leagues.map(leagueMatchStats)), [f.leagues.join(',')]);

  const rows = useMemo(() => {
    const out: { fx: Fixture; h: TeamForm; a: TeamForm; o: number; b: number; g1: number; xg: number; ref?: RefereeRow; corners?: number; extra: { short: string; v: number }[] }[] = [];
    for (const [li, r] of (stats.loading ? [] : res.data ?? []).entries()) {
      if (!r.response.length) continue;
      const model = buildModel(...modelInput(r), stats.data?.[li]?.response);
      const st = stats.data?.[li];
      const ctx = cornersOn && st ? buildContext(model, ...modelInput(r), st.response) : null;
      if (cornersOn && !ctx) continue;
      for (const fx of inPeriod(r.response, f.period)) {
        const h = model.teams.get(fx.teams.home.id);
        const a = model.teams.get(fx.teams.away.id);
        if (favOnly && !isFav(fx)) continue;
        if (!h || !a || h.played < f.minPlayed || a.played < f.minPlayed) continue;
        const xg = expectedGoals(model, h.id, a.id);
        const row = {
          fx,
          h,
          a,
          o: (rate(h, h.over25) + rate(a, a.over25)) / 2,
          b: (rate(h, h.btts) + rate(a, a.btts)) / 2,
          g1: (rate(h, h.goal1H) + rate(a, a.goal1H)) / 2,
          xg: xg ? xg.home + xg.away : 0,
        };
        const ref = findReferee(refByLeague.get(fx.league.id) ?? [], fx.fixture.referee);
        if (refOn && (!ref || cardsPerGame(ref) < f.refCards)) continue;
        if (row.o < f.over25 || row.b < f.btts || row.g1 < f.goal1H || row.xg < f.goals) continue;
        // Mercados do modelo: só os ligados contam (e aparecem no cartão).
        const pred = xg ? predict(xg.home, xg.away, xg.sample, model.rho, model.cal) : null;
        const value = (k: keyof Filters) => {
          if (k === 'cleanSheet') return Math.max(rate(h, h.cleanSheets), rate(a, a.cleanSheets));
          if (!pred) return 0;
          if (k === 'favWin') return Math.max(pred.p.home, pred.p.away) * 100;
          return (pred.p[PRED_KEY[k]!] ?? 0) * 100;
        };
        const extra = MODEL_SLIDERS.filter((s) => (f[s.key] as number) > 0).map((s) => ({ short: s.short, v: value(s.key), min: f[s.key] as number }));
        // Cantos: total esperado e linhas (sem dados de cantos das duas equipas, o jogo sai).
        let corners: number | undefined;
        if (ctx && xg) {
          const exp = fixtureExpected(ctx, fx, [xg.home, xg.away]);
          if (!exp.corners) continue;
          corners = exp.corners[0] + exp.corners[1];
          if (corners < f.corners) continue;
          for (const s of CORNER_SLIDERS) {
            const min = f[s.key] as number;
            if (min <= 0) continue;
            const v = (lineProbability(s.market, exp, ctx.disp) ?? 0) * 100;
            extra.push({ short: s.short, v, min });
          }
        } else if (cornersOn) continue;
        if (extra.some((e) => e.v < e.min)) continue;
        out.push({ ...row, ref, corners, extra });
      }
    }
    // Mais provável primeiro: média dos mercados ativos (os mínimos ligados e os mercados do modelo escolhidos).
    const score = (r: (typeof out)[number]) => {
      const parts = [r.o, r.b, ...(f.goal1H > 0 ? [r.g1] : []), ...r.extra.map((e) => e.v)];
      return parts.reduce((a, v) => a + v, 0) / parts.length;
    };
    const sorted = out.map((r) => ({ ...r, score: score(r) }));
    return sort === 'prob'
      ? sorted.sort((x, y) => y.score - x.score || x.fx.fixture.timestamp - y.fx.fixture.timestamp)
      : sorted.sort((x, y) => Number(isFav(y.fx)) - Number(isFav(x.fx)) || x.fx.fixture.timestamp - y.fx.fixture.timestamp);
  }, [res.data, stats.loading, stats.data, cornersOn, f, favOnly, isFav, refOn, refByLeague, sort]);

  async function savePreset() {
    const name = naming?.trim();
    if (!name) return;
    const { data } = await supabase.from('saved_filters').insert({ kind: 'live', name: name.slice(0, 40), data: f }).select('id, name, data').single();
    if (data) setPresets((p) => [...p, data as Preset]);
    setNaming(null);
  }
  async function deletePreset(id: string) {
    await supabase.from('saved_filters').delete().eq('id', id);
    setPresets((p) => p.filter((x) => x.id !== id));
  }

  const error = res.data?.find((r) => r.error)?.error ?? refs.data?.find((r) => r.error)?.error ?? stats.data?.find((r) => r.error)?.error;

  return (
    <div className="mx-auto max-w-[calc(24rem_+_70%)] space-y-5">
      <PageHeader icon="activity" title="Planeamento" plan="elite" actions={<ClearFilters page="plan" />} subtitle="Encontra os jogos certos para entrar, com base no que as equipas fazem esta época. Em taças e provas europeias contam também os jogos do campeonato." />

      <div>
        <LeaguePicker multi value={f.leagues} onChange={(ids) => set('leagues', ids)} />
        <p className="mt-2 text-xs text-dim">
          {f.leagues.length} {f.leagues.length === 1 ? 'liga escolhida' : 'ligas escolhidas'} · mais em «Outras»
        </p>
      </div>

      <FilterCard
        top={
          <>
            <PeriodPicker value={f.period} onChange={(p) => set('period', p)} />
            <FavFilter on={favOnly} onChange={setFavOnly} />
          </>
        }
        cols={cols}
        onCols={setCols}
        footer={
          <>
          <span className="eyebrow mr-1 flex items-center gap-1.5">
            <Icon name="save" className="h-3.5 w-3.5" /> Os meus filtros
          </span>
          {presets.length === 0 && naming === null && <span className="text-xs text-dim">Ainda nenhum guardado.</span>}
          {presets.map((p) => (
            <span key={p.id} className="chip gap-0 p-0">
              <button className="min-h-[32px] rounded-l-full pl-3 pr-1.5 hover:text-amber" onClick={() => setF(fromPreset(p.data))}>
                {p.name}
              </button>
              <button onClick={() => deletePreset(p.id)} className="grid min-h-[32px] w-8 place-items-center rounded-r-full text-dim hover:text-loss" aria-label={`Apagar ${p.name}`}>
                <Icon name="x" className="h-3.5 w-3.5" />
              </button>
            </span>
          ))}
          {naming === null ? (
            <button className="btn-ghost btn-sm ml-auto min-h-[36px]" onClick={() => setNaming('')}>
              <Icon name="plus" className="h-3.5 w-3.5" /> Guardar filtro
            </button>
          ) : (
            <form
              className="ml-auto flex w-full gap-2 sm:w-auto"
              onSubmit={(e) => {
                e.preventDefault();
                savePreset();
              }}
            >
              <input
                autoFocus
                className="input min-h-[36px] py-1.5 sm:w-48"
                maxLength={40}
                placeholder="Nome do filtro"
                aria-label="Nome do filtro"
                value={naming}
                onChange={(e) => setNaming(e.target.value)}
                onKeyDown={(e) => e.key === 'Escape' && setNaming(null)}
              />
              <button className="btn-primary btn-sm min-h-[36px]" disabled={!naming.trim()}>
                <Icon name="check" className="h-3.5 w-3.5" /> Guardar
              </button>
              <button type="button" className="btn-ghost btn-sm min-h-[36px]" onClick={() => setNaming(null)} aria-label="Cancelar">
                <Icon name="x" className="h-3.5 w-3.5" />
              </button>
            </form>
          )}
          </>
        }
      >
        <div className="grid gap-x-8 gap-y-5 p-4 sm:grid-cols-2 sm:p-5">
          {SLIDERS.map((s) => {
            const v = f[s.key] as number;
            return (
              <Range
                key={s.key}
                label={s.label}
                value={v}
                display={s.key === 'refCards' && v === 0 ? 'Desligado' : `≥ ${s.step < 1 ? v.toFixed(1) : v}${s.unit}`}
                max={s.max}
                step={s.step}
                onChange={(n) => set(s.key, n as never)}
              />
            );
          })}
          <details className="group sm:col-span-2" open={cornersOn}>
            <summary className="flex cursor-pointer list-none items-center gap-2 rounded-lg py-1 text-sm font-semibold text-sub hover:text-fg">
              <Icon name="chevronRight" className="h-4 w-4 transition-transform group-open:rotate-90" />
              Cantos
              <span className="text-xs font-normal text-dim">total esperado, linhas do jogo e da 1ª parte</span>
              {cornersOn && (
                <span className="nums rounded-full bg-amber px-1.5 text-[10px] font-bold text-ink">{[f.corners, ...CORNER_SLIDERS.map((s) => f[s.key] as number)].filter((v) => v > 0).length}</span>
              )}
            </summary>
            <div className="mt-4 grid gap-x-8 gap-y-5 sm:grid-cols-2">
              <Range label="Cantos esperados (total)" value={f.corners} display={f.corners === 0 ? 'Desligado' : `≥ ${f.corners.toFixed(1)}`} max={16} step={0.5} onChange={(n) => set('corners', n)} />
              {CORNER_SLIDERS.map((s) => {
                const v = f[s.key] as number;
                return <Range key={s.key} label={s.label} value={v} display={v === 0 ? 'Desligado' : `≥ ${v}${s.unit}`} max={s.max} step={s.step} onChange={(n) => set(s.key, n as never)} />;
              })}
            </div>
            <p className="mt-3 text-xs text-dim">Médias de cantos das equipas nesta época, ajustadas pelo volume de ataque e pelo confronto. Só entram jogos com cantos registados das duas equipas.</p>
          </details>
          <details className="group sm:col-span-2" open={MODEL_SLIDERS.some((s) => (f[s.key] as number) > 0)}>
            <summary className="flex cursor-pointer list-none items-center gap-2 rounded-lg py-1 text-sm font-semibold text-sub hover:text-fg">
              <Icon name="chevronRight" className="h-4 w-4 transition-transform group-open:rotate-90" />
              Mais mercados
              <span className="text-xs font-normal text-dim">resultado, linhas de golos, quem marca</span>
              {MODEL_SLIDERS.some((s) => (f[s.key] as number) > 0) && (
                <span className="nums rounded-full bg-amber px-1.5 text-[10px] font-bold text-ink">{MODEL_SLIDERS.filter((s) => (f[s.key] as number) > 0).length}</span>
              )}
            </summary>
            <div className="mt-4 grid gap-x-8 gap-y-5 sm:grid-cols-2">
              {MODEL_SLIDERS.map((s) => {
                const v = f[s.key] as number;
                return (
                  <Range key={s.key} label={s.label} value={v} display={v === 0 ? 'Desligado' : `≥ ${v}${s.unit}`} max={s.max} step={s.step} onChange={(n) => set(s.key, n as never)} />
                );
              })}
            </div>
          </details>
          <label className="flex items-center justify-between gap-2 sm:col-span-2">
            <span className="eyebrow">Mín. jogos por equipa</span>
            <input type="number" min={0} max={20} className="input nums min-h-[40px] w-16 text-center" value={f.minPlayed} onChange={(e) => set('minPlayed', Number(e.target.value))} />
          </label>
        </div>
      </FilterCard>

      <ApiNotice error={error} />
      {(res.loading || refs.loading) && (
        <div className={gridCols(cols)} role="status" aria-label="A procurar jogos">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="card space-y-3 p-4">
              <Skeleton className="h-3 w-24" />
              <Skeleton className="h-4 w-3/4" />
              <Skeleton className="h-4 w-2/3" />
              <Skeleton className="h-14 rounded-xl" />
            </div>
          ))}
        </div>
      )}
      {!res.loading && !refs.loading && !error && rows.length === 0 && (
        <EmptyState
          icon="filter"
          title="Nenhum jogo bate nestes filtros"
          action={
            <button className="btn-ghost" onClick={() => setF((p) => ({ ...DEFAULTS, leagues: p.leagues, period: '7' }))}>
              <Icon name="undo" className="h-4 w-4" /> Repor filtros (7 dias)
            </button>
          }
        >
          Alivia um pouco os mínimos ou alarga o período.{refOn && ' Com o filtro de árbitro só entram jogos com árbitro já anunciado (1–2 dias antes).'}
        </EmptyState>
      )}

      {!res.loading && !refs.loading && rows.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <InfoPill icon="ball" label="Jogos encontrados" value={rows.length} />
          <InfoPill icon="layers" label="Ligas" value={new Set(rows.map((r) => r.fx.league.id)).size} />
          <div className="ml-auto">
            <Segmented
              label="Ordenar"
              value={sort}
              onChange={setSort}
              options={[
                { value: 'prob', label: 'Mais prováveis', icon: 'percent' },
                { value: 'time', label: 'Hora', icon: 'clock' },
              ]}
            />
          </div>
        </div>
      )}

      <div className={gridCols(cols)}>
        {rows.map(({ fx, h, a, o, b, g1, xg, ref, corners, extra, score }, i) => (
          <article key={fx.fixture.id} className="card card-hover rise flex flex-col p-4" style={{ animationDelay: `${Math.min(i, 10) * 35}ms` }}>
            <MatchHead f={fx} league onOpen={() => setOpen(fx)} aside={(s) => <Form form={(s === 'home' ? h : a).form} />} />
            <p className="nums mt-3 flex items-center gap-1.5 text-[11px] text-sub" title="Média das probabilidades dos mercados filtrados">
              <Icon name="percent" className="h-3.5 w-3.5 text-amber" /> Probabilidade média <span className={`ml-auto font-bold ${score >= 65 ? 'text-win' : 'text-fg'}`}>{plainPct(score)}</span>
            </p>
            <dl className="mt-4 grid grid-cols-4 gap-1.5 text-center text-[11px]">
              <Metric label="+2.5" value={o} />
              <Metric label="BTTS" value={b} />
              <Metric label="Golo 1ªP" value={g1} />
              <div className="rounded-lg bg-amber-soft px-2 py-2">
                <dt className="font-bold text-amber/80">xG</dt>
                <dd className="nums mt-0.5 text-sm font-bold text-amber">{xg.toFixed(2)}</dd>
              </div>
            </dl>
            {(extra.length > 0 || corners != null) && (
              <ul className="mt-2 flex flex-wrap gap-1.5 text-[11px]">
                {corners != null && (
                  <li className="nums flex items-center gap-1 rounded-md bg-white/[0.04] px-1.5 py-0.5 font-semibold text-sub">
                    <Icon name="flag" className="h-3 w-3 text-amber" /> {corners.toFixed(1)} cantos esp.
                  </li>
                )}
                {extra.map((e) => (
                  <li key={e.short} className={`nums rounded-md px-1.5 py-0.5 font-semibold ${e.v >= 65 ? 'bg-win-soft text-win' : 'bg-white/[0.04] text-sub'}`}>
                    {e.short} {plainPct(e.v)}
                  </li>
                ))}
              </ul>
            )}
            {ref && (
              <p className="mt-2 flex items-center gap-1.5 text-[11px] text-sub">
                <span className="h-3 w-2 rounded-[2px] bg-[#FFD43B]" />
                <span className="min-w-0 truncate">{ref.name}</span>
                <span className="nums ml-auto shrink-0 font-semibold text-fg">{cardsPerGame(ref).toFixed(1)} cartões/jogo</span>
              </p>
            )}
          </article>
        ))}
      </div>

      {open && <FixtureModal base={open} onClose={() => setOpen(null)} />}
    </div>
  );
}

function Metric({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-lg bg-white/[0.02] px-2 py-2">
      <dt className="truncate font-bold text-dim">{label}</dt>
      <dd className={`nums mt-0.5 text-sm font-semibold ${value >= 65 ? 'text-win' : ''}`}>{plainPct(value)}</dd>
      <div className="mt-1.5">
        <Meter value={value} tone={value >= 65 ? 'bg-win' : 'bg-white/30'} />
      </div>
    </div>
  );
}
