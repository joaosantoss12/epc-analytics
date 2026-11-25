import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ApiNotice } from '../components/ApiNotice';
import { FixtureModal } from '../components/FixtureModal';
import { Icon } from '../components/Icon';
import { LeaguePicker } from '../components/LeaguePicker';
import { Crest } from '../components/LogoSelect';
import { ClearFilters, DualRange, EmptyState, Meter, PageHeader, Skeleton } from '../components/ui';
import { buildContext, candidates, confidence, CRITERIA, CRITERIA_RULE, lineMarket, MARKET_TABS, MAX_PICKS, marketLabel, marketShort, needsMatchStats, needsScorers, STRATEGIES, suggest, type Filters, type Leg, type Pick } from '../lib/builder';
import { leagueMeta } from '../lib/competitions';
import { kickoff, modelFixtures, modelInput, type Fixture } from '../lib/football';
import { money, odd as fmtOdd, plainPct } from '../lib/format';
import { leagueOddsOn, marketOdds, pool, useBookmaker } from '../lib/odds';
import { buildModel } from '../lib/poisson';
import { leagueMatchStats } from '../lib/referees';
import { leagueTopScorers } from '../lib/scorers';
import { singleBet, slip } from '../lib/slip';
import { SingleBtn } from '../components/SingleBet';
import { supabase } from '../lib/supabase';
import { readToday, useFilter, writeToday } from '../lib/persist';

/** Intervalo máximo de datas: cada dia com jogos é um pedido de odds por liga. */
const MAX_DAYS = 14;
const isoDay = (d: Date) => d.toLocaleDateString('sv-SE');
const addDays = (n: number) => {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return isoDay(d);
};
const daysBetween = (a: string, b: string) => Math.round((new Date(b).getTime() - new Date(a).getTime()) / 86400000);

const DEFAULTS: Filters = {
  legs: 3,
  from: addDays(0),
  to: addDays(6),
  minOdd: 1.2,
  maxOdd: 1.8,
  leagues: [94, 39, 140, 135, 78, 2],
  markets: ['over_1_5', '1X', 'X2'],
  stake: 10,
  count: 3,
};

/** Separador onde aparece cada mercado (para o contador). */
const TAB_KEYS = MARKET_TABS.map((t) => new Set([...t.groups.flatMap((g) => [true, false].flatMap((o) => g.lines.map((l) => lineMarket(g.prefix, o, l)))), ...(t.keys ?? []).flatMap((g) => g.keys)]));
const tabOf = (k: string) => TAB_KEYS.findIndex((t) => t.has(k));

interface Template {
  id: string;
  name: string;
  data: Partial<Filters>;
}

/** Múltipla guardada nos favoritos: cópia das pernas (os jogos podem já ter saído da lista) e a configuração usada. */
interface FavLeg {
  fixture: number;
  date: string;
  home: string;
  away: string;
  homeLogo: string;
  awayLogo: string;
  league: string;
  competition: string;
  key: string;
  odd: number;
  q: number;
}
interface FavData {
  strategy: Pick['strategy'];
  rank?: number;
  odd: number;
  avgQ: number;
  book: string;
  filters: Filters;
  legs: FavLeg[];
}
interface Favorite {
  id: string;
  created_at: string;
  data: FavData;
}
const pickId = (legs: { fixture: number; key: string }[]) => legs.map((l) => `${l.fixture}:${l.key}`).sort().join('|');
const legsOf = (p: Pick): FavLeg[] =>
  p.legs.map((l) => ({
    fixture: l.f.fixture.id,
    date: l.f.fixture.date,
    home: l.f.teams.home.name,
    away: l.f.teams.away.name,
    homeLogo: l.f.teams.home.logo,
    awayLogo: l.f.teams.away.logo,
    league: l.f.league.name,
    competition: leagueMeta(l.f.league).label,
    key: l.key,
    odd: l.odd,
    q: l.q,
  }));

/** Templates guardados com datas antigas passam a começar hoje, mantendo a duração. */
function fromTemplate(d: Partial<Filters>): Filters {
  const span = d.from && d.to ? Math.min(MAX_DAYS, Math.max(0, daysBetween(d.from, d.to))) : daysBetween(DEFAULTS.from, DEFAULTS.to);
  const { criteria: _old, ...rest } = d as Partial<Filters> & { criteria?: unknown };
  return { ...DEFAULTS, ...rest, from: addDays(0), to: addDays(span) };
}

/** Perfis prontos: só mexem em jogos, odds e mercados (competições, datas e stake ficam). */
const PRESETS: { name: string; sub: string; icon: 'shield' | 'ball' | 'flag' | 'rocket'; data: Partial<Filters> }[] = [
  { name: 'Segura', sub: '3 jogos · odds 1.15–1.45 · golos e dupla hipótese', icon: 'shield', data: { legs: 3, minOdd: 1.15, maxOdd: 1.45, markets: ['over_0_5', 'over_1_5', '1X', 'X2'] } },
  { name: 'Golos', sub: '3 jogos · odds 1.30–1.90 · overs e ambas marcam', icon: 'ball', data: { legs: 3, minOdd: 1.3, maxOdd: 1.9, markets: ['over_1_5', 'over_2_5', 'h1_over_0_5', 'btts_yes'] } },
  { name: 'Cantos e cartões', sub: '3 jogos · odds 1.30–1.90 · cantos e cartões do jogo', icon: 'flag', data: { legs: 3, minOdd: 1.3, maxOdd: 1.9, markets: ['corners_over_8_5', 'corners_over_9_5', 'cards_over_3_5', 'cards_over_4_5'] } },
  { name: 'Odd alta', sub: '4 jogos · odds 1.60–2.40 · resultado e overs', icon: 'rocket', data: { legs: 4, minOdd: 1.6, maxOdd: 2.4, markets: ['home', 'away', 'over_2_5', 'btts_yes'] } },
];
const sameSet = <T,>(a: T[] = [], b: T[] = []) => a.length === b.length && a.every((x) => b.includes(x));
const matches = (d: Partial<Filters>, f: Filters) => d.legs === f.legs && d.minOdd === f.minOdd && d.maxOdd === f.maxOdd && sameSet(d.markets, f.markets);

const LEG_OPTIONS = [2, 3, 4, 5, 6, 7, 8];
const ODD_QUICK: { label: string; range: [number, number] }[] = [
  { label: 'Baixa', range: [1.1, 1.4] },
  { label: 'Média', range: [1.3, 1.8] },
  { label: 'Alta', range: [1.7, 2.5] },
];
const DATE_QUICK: { label: string; range: () => [string, string] }[] = [
  { label: 'Hoje', range: () => [addDays(0), addDays(0)] },
  { label: 'Amanhã', range: () => [addDays(1), addDays(1)] },
  {
    label: 'Fim de semana',
    // Ao domingo é só hoje; nos outros dias, o próximo sábado e domingo.
    range: () => {
      const d = new Date().getDay();
      return d === 0 ? [addDays(0), addDays(0)] : [addDays(6 - d), addDays(7 - d)];
    },
  },
  { label: '3 dias', range: () => [addDays(0), addDays(2)] },
  { label: '7 dias', range: () => [addDays(0), addDays(6)] },
];
const dayLabel = (d: string) => new Date(`${d}T12:00`).toLocaleDateString('pt-PT', { weekday: 'short', day: '2-digit', month: '2-digit' });
const dateSummary = (a: string, b: string) => (a === b ? dayLabel(a) : `${dayLabel(a)} – ${dayLabel(b)}`);

type BuildState = { status: 'idle' | 'loading' | 'done'; picks: Pick[]; pool: number; games: number; error?: string; stale?: boolean; ran?: Filters };

export default function Builder() {
  const [f, setF] = useFilter<Filters>('builder:filters', DEFAULTS, {
    // Datas que já passaram: volta à semana a partir de hoje (o resto fica).
    fix: (v) => ({ ...DEFAULTS, ...v, ...(v.to < DEFAULTS.from ? { from: DEFAULTS.from, to: DEFAULTS.to } : v.from < DEFAULTS.from ? { from: DEFAULTS.from } : {}) }),
  });
  const set = <K extends keyof Filters>(k: K, v: Filters[K]) => setF((p) => ({ ...p, [k]: v }));
  const book = useBookmaker();
  // Última geração do dia: volta a aparecer ao regressar à página (só se terminou; um pedido a meio não fica preso em "a carregar").
  const [state, setState] = useState<BuildState>(() => readToday<BuildState>('builder:result') ?? { status: 'idle', picks: [], pool: 0, games: 0 });
  useEffect(() => {
    if (state.status === 'done') writeToday('builder:result', state);
  }, [state]);
  const [customDates, setCustomDates] = useFilter('builder:customDates', false);
  const resultsRef = useRef<HTMLElement>(null);
  const [marketTab, setMarketTab] = useFilter('builder:marketTab', 0, { keep: true });
  const [open, setOpen] = useState<Fixture | null>(null);
  const [templates, setTemplates] = useState<Template[]>([]);
  const [naming, setNaming] = useState<string | null>(null);
  const [favs, setFavs] = useState<Favorite[]>([]);

  useEffect(() => {
    supabase
      .from('saved_filters')
      .select('id, name, data')
      .eq('kind', 'builder')
      .order('created_at')
      .then(({ data }) => setTemplates((data as Template[]) ?? []));
    // Favoritos: mesma tabela, outro tipo (sem migração nova).
    supabase
      .from('saved_filters')
      .select('id, created_at, data')
      .eq('kind', 'builder_fav')
      .order('created_at', { ascending: false })
      .limit(60)
      .then(({ data }) => setFavs((data as Favorite[]) ?? []));
  }, []);

  const favIds = useMemo(() => new Map(favs.map((x) => [pickId(x.data.legs), x.id])), [favs]);
  async function toggleFav(p: Pick, filters: Filters) {
    const legs = legsOf(p);
    const id = favIds.get(pickId(legs));
    if (id) return removeFav(id);
    const data: FavData = { strategy: p.strategy, rank: p.rank, odd: p.odd, avgQ: p.avgQ, book: book.label, filters, legs };
    const name = `${legs.length} jogos · odd ${p.odd.toFixed(2)}`;
    const { data: row } = await supabase.from('saved_filters').insert({ kind: 'builder_fav', name, data }).select('id, created_at, data').single();
    if (row) setFavs((x) => [row as Favorite, ...x]);
  }
  async function removeFav(id: string) {
    setFavs((x) => x.filter((f) => f.id !== id));
    await supabase.from('saved_filters').delete().eq('id', id);
  }

  const span = daysBetween(f.from, f.to);
  const invalid =
    !f.leagues.length ? 'Escolhe pelo menos uma competição.' : !f.markets.length ? 'Escolhe pelo menos um mercado.' : span < 0 ? 'A data final é anterior à inicial.' : span >= MAX_DAYS ? `Máximo de ${MAX_DAYS} dias.` : f.from < addDays(0) ? 'A data inicial já passou.' : null;

  async function generate() {
    if (invalid) return;
    const run = f;
    setState((s) => ({ ...s, status: 'loading', error: undefined }));
    requestAnimationFrame(() => resultsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
    const legs: Leg[] = [];
    let games = 0;
    let error: string | undefined;
    let stale = false;
    // Liga a liga: época (já em cache), depois odds só dos dias em que essa liga tem jogos no intervalo.
    await pool(run.leagues, 2, async (league) => {
      const season = await modelFixtures(league);
      if (season.error) error ??= season.error;
      stale ||= !!season.stale;
      const fixtures = season.response.filter((x) => {
        const d = isoDay(new Date(x.fixture.date));
        return ['NS', 'TBD'].includes(x.fixture.status.short) && d >= run.from && d <= run.to && x.fixture.timestamp * 1000 > Date.now();
      });
      if (!fixtures.length) return;
      const days = [...new Set(fixtures.map((x) => isoDay(new Date(x.fixture.date))))];
      const odds = await leagueOddsOn(league, days, book.id);
      if (odds.error) error ??= odds.error;
      stale ||= !!odds.stale;
      const byFixture = new Map(odds.response.map((o) => [o.fixture.id, marketOdds(o)]));
      games += fixtures.filter((x) => byFixture.has(x.fixture.id)).length;
      // Cantos/cartões/partes: estatísticas por jogo da loja partilhada do servidor (só se algum desses mercados estiver escolhido).
      // Também com mercados de golos: os remates enquadrados podem entrar nas forças (o mesmo modelo que na Previsão).
      const stats = await leagueMatchStats(league);
      if (stats?.error) error ??= stats.error;
      // Marcadores: 1 pedido por liga (cache de 12h no servidor), só com esse mercado escolhido.
      const scorers = run.markets.some(needsScorers) ? await leagueTopScorers(league) : undefined;
      if (scorers?.error) error ??= scorers.error;
      const input = modelInput(season);
      const ctx = buildContext(buildModel(...input, stats.response), ...input, run.markets.some(needsMatchStats) ? stats.response : undefined, scorers?.response);
      legs.push(...candidates(ctx, fixtures, byFixture, run));
    });
    setState({ status: 'done', picks: suggest(legs, run.legs, run.count), pool: legs.length, games, error, stale, ran: run });
  }

  async function saveTemplate() {
    const name = naming?.trim();
    if (!name) return;
    const { data } = await supabase.from('saved_filters').insert({ kind: 'builder', name: name.slice(0, 40), data: f }).select('id, name, data').single();
    if (data) setTemplates((t) => [...t, data as Template]);
    setNaming(null);
  }
  async function deleteTemplate(id: string) {
    await supabase.from('saved_filters').delete().eq('id', id);
    setTemplates((t) => t.filter((x) => x.id !== id));
  }

  /** Perfil (só os campos dele) ou template (tudo); o separador de mercados salta para o primeiro escolhido. */
  function applyPreset(d: Partial<Filters>, full = false) {
    setF((p) => (full ? (d as Filters) : { ...p, ...d }));
    if (full) setCustomDates(false);
    const tab = d.markets?.length ? tabOf(d.markets[0]) : -1;
    if (tab >= 0) setMarketTab(tab);
  }
  const showDates =
    customDates ||
    !DATE_QUICK.some((q) => {
      const [a, b] = q.range();
      return f.from === a && f.to === b;
    });

  const toggle = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  /** "Todos" de uma linha de mercados: junta os que faltam ou, se já estão todos, tira-os. */
  const allOn = (keys: string[]) => keys.every((k) => f.markets.includes(k));
  const toggleAll = (keys: string[]) => set('markets', allOn(keys) ? f.markets.filter((k) => !keys.includes(k)) : [...f.markets, ...keys.filter((k) => !f.markets.includes(k))]);

  return (
    <div className="mx-auto max-w-[calc(24rem_+_70%)] space-y-6">
      <PageHeader
        icon="zap"
        title="Construtor de Múltiplas"
        plan="pro"
        actions={<ClearFilters page="builder" />}
        subtitle={`Múltiplas sugeridas com odds reais da tua casa e probabilidades do modelo. Começa por um perfil ou ajusta cada passo.`}
      />

      {/* ───── Começo rápido ───── */}
      <section aria-labelledby="quick-title">
        <h2 id="quick-title" className="eyebrow">
          Começo rápido
        </h2>
        <div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          {PRESETS.map((p) => {
            const on = matches(p.data, f);
            return (
              <button
                key={p.name}
                aria-pressed={on}
                onClick={() => applyPreset(p.data)}
                className={`flex items-start gap-3 rounded-2xl border p-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber ${
                  on ? 'border-amber/50 bg-amber-soft' : 'border-line bg-panel hover:border-white/[0.14] hover:bg-white/[0.03]'
                }`}
              >
                <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl ${on ? 'bg-amber text-ink' : 'bg-white/[0.05] text-sub'}`}>
                  <Icon name={p.icon} className="h-4 w-4" />
                </span>
                <span className="min-w-0">
                  <span className={`block text-sm font-bold ${on ? 'text-amber' : ''}`}>{p.name}</span>
                  <span className="block text-xs leading-snug text-dim">{p.sub}</span>
                </span>
              </button>
            );
          })}
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          <span className="mr-1 inline-flex items-center gap-1.5 text-xs font-semibold text-sub">
            <Icon name="save" className="h-3.5 w-3.5" /> Os meus templates
          </span>
          {templates.map((t) => (
            <span key={t.id} className="chip gap-0 p-0">
              <button className="min-h-[32px] rounded-l-full pl-3 pr-1.5 hover:text-amber" onClick={() => applyPreset(fromTemplate(t.data), true)}>
                {t.name}
              </button>
              <button onClick={() => deleteTemplate(t.id)} className="grid min-h-[32px] w-8 place-items-center rounded-r-full text-dim hover:text-loss" aria-label={`Apagar ${t.name}`}>
                <Icon name="x" className="h-3.5 w-3.5" />
              </button>
            </span>
          ))}
          {naming === null ? (
            <button className="chip border-dashed" onClick={() => setNaming('')}>
              <Icon name="plus" className="h-3.5 w-3.5" /> Guardar configuração atual
            </button>
          ) : (
            <form
              className="flex w-full gap-2 sm:w-auto"
              onSubmit={(e) => {
                e.preventDefault();
                saveTemplate();
              }}
            >
              <input autoFocus className="input min-h-[36px] py-1.5 sm:w-56" maxLength={40} placeholder="Nome do template" aria-label="Nome do template" value={naming} onChange={(e) => setNaming(e.target.value)} />
              <button className="btn-primary btn-sm min-h-[36px]" disabled={!naming.trim()}>
                Guardar
              </button>
              <button type="button" className="btn-ghost btn-sm min-h-[36px] px-2" onClick={() => setNaming(null)} aria-label="Cancelar">
                <Icon name="x" className="h-3.5 w-3.5" />
              </button>
            </form>
          )}
        </div>
      </section>

      {/* ───── Configuração ───── */}
      <section className="card" aria-label="Configuração do gerador">
        <div className="divide-y divide-line">
          <Step n={1} title="Competições" aside={`${f.leagues.length} ${f.leagues.length === 1 ? 'escolhida' : 'escolhidas'}`}>
            <LeaguePicker multi value={f.leagues} onChange={(ids) => set('leagues', ids)} />
          </Step>

          <div className="grid divide-y divide-line lg:grid-cols-2 lg:divide-x lg:divide-y-0">
            <Step n={2} title="Quando" aside={dateSummary(f.from, f.to)}>
              <div className="flex flex-wrap gap-1.5">
                {DATE_QUICK.map((q) => {
                  const [a, b] = q.range();
                  const on = !customDates && f.from === a && f.to === b;
                  return (
                    <button
                      key={q.label}
                      className={`chip ${on ? 'chip-on' : ''}`}
                      aria-pressed={on}
                      onClick={() => {
                        setCustomDates(false);
                        setF((p) => ({ ...p, from: a, to: b }));
                      }}
                    >
                      {q.label}
                    </button>
                  );
                })}
                <button className={`chip ${showDates ? 'chip-on' : ''}`} aria-pressed={showDates} onClick={() => setCustomDates(true)}>
                  <Icon name="calendar" className="h-3.5 w-3.5" /> Personalizar
                </button>
              </div>
              {showDates && (
                <div className="mt-3 grid grid-cols-2 gap-2">
                  <label className="block">
                    <span className="text-xs text-dim">De</span>
                    <input type="date" className="input mt-1 min-h-[44px] px-2.5" min={addDays(0)} value={f.from} onChange={(e) => e.target.value && set('from', e.target.value)} />
                  </label>
                  <label className="block">
                    <span className="text-xs text-dim">Até (máx. {MAX_DAYS} dias)</span>
                    <input type="date" className="input mt-1 min-h-[44px] px-2.5" min={f.from} max={addDays(daysBetween(addDays(0), f.from) + MAX_DAYS - 1)} value={f.to} onChange={(e) => e.target.value && set('to', e.target.value)} />
                  </label>
                </div>
              )}
            </Step>

            <Step n={3} title="Jogos na múltipla" aside={`odd total ≈ ${fmtOdd(f.minOdd ** f.legs)} – ${fmtOdd(f.maxOdd ** f.legs)}`}>
              <div className="grid grid-cols-7 gap-1 rounded-xl border border-line bg-white/[0.02] p-1" role="radiogroup" aria-label="Número de jogos">
                {LEG_OPTIONS.map((n) => {
                  const on = f.legs === n;
                  return (
                    <button
                      key={n}
                      role="radio"
                      aria-checked={on}
                      onClick={() => set('legs', n)}
                      className={`nums min-h-[40px] rounded-lg text-sm font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber ${on ? 'bg-amber text-ink' : 'text-sub hover:bg-white/[0.05] hover:text-fg'}`}
                    >
                      {n}
                    </button>
                  );
                })}
              </div>
              <div className="mt-4">
                <DualRange label="Odd de cada jogo" value={[f.minOdd, f.maxOdd]} min={1.05} max={4} step={0.05} format={(v) => v.toFixed(2)} onChange={([a, b]) => setF((p) => ({ ...p, minOdd: Math.round(a * 100) / 100, maxOdd: Math.round(b * 100) / 100 }))} />
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {ODD_QUICK.map((q) => {
                    const on = f.minOdd === q.range[0] && f.maxOdd === q.range[1];
                    return (
                      <button key={q.label} className={`chip ${on ? 'chip-on' : ''}`} aria-pressed={on} onClick={() => setF((p) => ({ ...p, minOdd: q.range[0], maxOdd: q.range[1] }))}>
                        {q.label} <span className="nums text-[11px] opacity-70">{q.range[0].toFixed(2)}–{q.range[1].toFixed(2)}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </Step>
          </div>

          <Step n={4} title="Mercados" aside={f.markets.length ? `${f.markets.length} ${f.markets.length === 1 ? 'escolhido' : 'escolhidos'}` : undefined}>
            <div className="flex min-h-[32px] flex-wrap items-center gap-1.5">
              {f.markets.length === 0 ? (
                <span className="text-xs text-loss">Escolhe pelo menos um mercado em baixo.</span>
              ) : (
                <>
                  {f.markets.map((k) => (
                    <button key={k} className="chip chip-on" onClick={() => set('markets', f.markets.filter((x) => x !== k))} aria-label={`Remover ${marketLabel(k)}`} title={marketLabel(k)}>
                      {marketShort(k)}
                      <Icon name="x" className="h-3 w-3" />
                    </button>
                  ))}
                  <button className="ml-1 min-h-[32px] px-1 text-xs font-semibold text-dim hover:text-fg" onClick={() => set('markets', [])}>
                    Limpar
                  </button>
                </>
              )}
            </div>
            <p className="mt-1 text-xs text-dim">Em cada jogo entra o mercado com melhor pontuação que cumpre todos os critérios ({CRITERIA.map((c) => c.label.toLowerCase()).join(', ')}); um jogo nunca aparece duas vezes.</p>

            <div className="mt-4 flex gap-1 overflow-x-auto rounded-xl border border-line bg-white/[0.02] p-1" role="tablist" aria-label="Tipo de mercado">
              {MARKET_TABS.map((t, i) => {
                const n = f.markets.filter((k) => tabOf(k) === i).length;
                const on = marketTab === i;
                return (
                  <button
                    key={t.title}
                    role="tab"
                    aria-selected={on}
                    onClick={() => setMarketTab(i)}
                    className={`inline-flex min-h-[40px] flex-1 shrink-0 items-center justify-center gap-1.5 rounded-lg px-3 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber ${
                      on ? 'bg-white/[0.08] text-fg' : 'text-sub hover:text-fg'
                    }`}
                  >
                    {t.title}
                    {n > 0 && <span className="nums rounded-md bg-amber px-1.5 text-[11px] font-bold text-ink">{n}</span>}
                  </button>
                );
              })}
            </div>

            <div className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-3" role="tabpanel" aria-label={MARKET_TABS[marketTab].title}>
              {MARKET_TABS[marketTab].groups.map((g) => (
                <div key={g.prefix} className="rounded-xl border border-line bg-white/[0.015] p-3">
                  <p className="text-xs font-bold text-fg">{g.title}</p>
                  {(g.overOnly ? [true] : [true, false]).map((over) => {
                    const row = g.lines.map((line) => lineMarket(g.prefix, over, line));
                    const every = allOn(row);
                    return (
                      <div key={String(over)} className="mt-2 flex items-start gap-2">
                        <span className="w-12 shrink-0 pt-2 text-[11px] font-semibold text-dim">{over ? 'Mais de' : 'Menos de'}</span>
                        <div className="flex flex-wrap gap-1.5">
                          <SelectAll on={every} label={`${g.title} · ${over ? 'Mais de' : 'Menos de'}`} onClick={() => toggleAll(row)} />
                          {g.lines.map((line) => {
                            const k = lineMarket(g.prefix, over, line);
                            const on = f.markets.includes(k);
                            return (
                              <button key={k} className={`chip nums min-w-[44px] justify-center ${on ? 'chip-on' : ''}`} aria-pressed={on} title={marketLabel(k)} aria-label={marketLabel(k)} onClick={() => set('markets', toggle(f.markets, k))}>
                                {line}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              ))}
              {MARKET_TABS[marketTab].keys?.map((g) => (
                <div key={g.title} className="rounded-xl border border-line bg-white/[0.015] p-3">
                  <p className="text-xs font-bold text-fg">{g.title}</p>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {g.keys.length > 2 && <SelectAll on={allOn(g.keys)} label={g.title} onClick={() => toggleAll(g.keys)} />}
                    {g.keys.map((k, i) => {
                      const on = f.markets.includes(k);
                      return (
                        <button key={k} className={`chip nums min-w-[44px] justify-center ${on ? 'chip-on' : ''}`} aria-pressed={on} title={marketLabel(k)} aria-label={marketLabel(k)} onClick={() => set('markets', toggle(f.markets, k))}>
                          {g.chips?.[i] ?? marketLabel(k)}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
            {MARKET_TABS[marketTab].note && (
              <p className="mt-2 flex items-start gap-1.5 text-xs leading-relaxed text-dim">
                <Icon name="info" className="mt-px h-3.5 w-3.5 shrink-0" />
                {MARKET_TABS[marketTab].note}
              </p>
            )}
          </Step>

        </div>

        {/* Barra de ação: fica visível enquanto se mexe na configuração. */}
        <div className="sticky bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-10 rounded-b-2xl border-t border-line bg-card/95 px-4 py-3 backdrop-blur sm:px-5 lg:bottom-0">
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-2">
              <span className="text-xs font-semibold text-sub">Stake</span>
              <span className="relative block w-24">
                <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-sm text-dim">€</span>
                <input type="number" min={0} step={1} inputMode="decimal" className="input nums min-h-[40px] py-1.5 pl-6" value={f.stake} onChange={(e) => set('stake', Math.max(0, Number(e.target.value) || 0))} />
              </span>
            </label>
            <div className="flex items-center gap-2" role="group" aria-label="Múltiplas a gerar">
              <span className="text-xs font-semibold text-sub" title="No máximo: se não houver jogos ou pernas que façam sentido, saem menos">
                Múltiplas
              </span>
              <span className="flex items-center rounded-xl border border-line bg-white/[0.02]">
                <button className="grid h-10 w-9 place-items-center rounded-l-xl text-sub hover:text-fg disabled:opacity-40" disabled={f.count <= 1} onClick={() => set('count', f.count - 1)} aria-label="Menos uma múltipla">
                  <Icon name="chevronLeft" className="h-4 w-4" />
                </button>
                <span className="nums w-6 text-center text-sm font-bold" aria-live="polite">
                  {f.count}
                </span>
                <button className="grid h-10 w-9 place-items-center rounded-r-xl text-sub hover:text-fg disabled:opacity-40" disabled={f.count >= MAX_PICKS} onClick={() => set('count', f.count + 1)} aria-label="Mais uma múltipla">
                  <Icon name="chevronRight" className="h-4 w-4" />
                </button>
              </span>
            </div>
            <p className="hidden min-w-0 flex-1 truncate text-xs text-dim md:block">
              {invalid ? (
                <span className="font-semibold text-loss" role="alert">
                  {invalid}
                </span>
              ) : (
                `${f.legs} jogos · ${f.leagues.length} ${f.leagues.length === 1 ? 'competição' : 'competições'} · ${f.markets.length} ${f.markets.length === 1 ? 'mercado' : 'mercados'} · todos os critérios`
              )}
            </p>
            <button className="btn-primary ml-auto min-h-[44px] px-5" disabled={!!invalid || state.status === 'loading'} onClick={generate}>
              <Icon name={state.status === 'loading' ? 'refresh' : 'zap'} className={`h-4 w-4 ${state.status === 'loading' ? 'animate-spin' : ''}`} />
              {state.status === 'loading' ? 'A analisar…' : f.count === 1 ? 'Gerar múltipla' : `Gerar ${f.count} múltiplas`}
            </button>
          </div>
          {invalid && (
            <p className="mt-2 text-xs font-semibold text-loss md:hidden" role="alert">
              {invalid}
            </p>
          )}
        </div>
      </section>

      {/* ───── Resultados ───── */}
      <section ref={resultsRef} className="min-w-0 scroll-mt-4 space-y-4" aria-label="Resultados">
        <ApiNotice error={state.error} stale={state.stale} />

        {state.status === 'idle' && (
          <EmptyState icon="target" title="Pronto para gerar">
            Escolhe um perfil ou ajusta os passos e carrega em «Gerar». As odds só são pedidas nessa altura, e só para os dias em que há jogos.
          </EmptyState>
        )}

        {state.status === 'loading' && (
          <div className="space-y-4" role="status" aria-label="A gerar múltiplas">
            {Array.from({ length: Math.min(f.count, 3) }, (_, i) => (
              <div key={i} className="card space-y-3 p-5">
                <Skeleton className="h-4 w-40" />
                {Array.from({ length: f.legs }, (_, j) => (
                  <Skeleton key={j} className="h-12 rounded-xl" />
                ))}
                <Skeleton className="h-10 rounded-xl" />
              </div>
            ))}
          </div>
        )}

        {state.status === 'done' && state.picks.length === 0 && (
          <EmptyState icon="filter" title="Nenhuma múltipla com estes filtros">
            {state.pool === 0
              ? state.games === 0
                ? 'Não há jogos com odds publicadas nestas datas e competições. As casas publicam as odds poucos dias antes.'
                : `Nenhum dos ${state.games} jogos com odds cumpre os critérios, mercados e intervalo de odds. Junta mercados ou alarga as odds.`
              : `Só ${state.pool} ${state.pool === 1 ? 'perna cumpre' : 'pernas cumprem'} os filtros (em menos de ${state.ran?.legs} jogos diferentes). Baixa o nº de jogos ou alarga os filtros.`}
          </EmptyState>
        )}

        {state.status === 'done' && state.picks.length > 0 && (
          <>
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-lg font-bold">Sugestões</h2>
              <p className="text-xs text-dim">
                {state.games} jogos com odds analisados · {state.pool} {state.pool === 1 ? 'perna cumpre' : 'pernas cumprem'} os filtros
              </p>
            </div>
            {state.ran && state.picks.length < state.ran.count && (
              <p className="flex items-start gap-2 rounded-xl border border-line bg-white/[0.02] px-3 py-2 text-xs text-sub">
                <Icon name="info" className="mt-px h-3.5 w-3.5 shrink-0" />
                Pediste {state.ran.count}, mas só {state.picks.length === 1 ? 'esta faz' : `estas ${state.picks.length} fazem`} sentido: não há mais jogos ou pernas com valor para outra múltipla diferente (cada alternativa partilha no máximo metade dos jogos com as outras).
              </p>
            )}
            {state.picks.map((p, i) => (
              <PickCard key={pickId(legsOf(p))} pick={p} filters={state.ran!} book={book.label} onOpen={setOpen} delay={i * 60} fav={favIds.has(pickId(legsOf(p)))} onFav={() => toggleFav(p, state.ran!)} />
            ))}
          </>
        )}

        <p className="flex items-start gap-2 text-xs text-dim">
          <Icon name="info" className="mt-px h-3.5 w-3.5 shrink-0" />
          Um mercado por jogo. Ignora jogos em que alguma equipa tem menos de 4 jogos na época. Confirma sempre a odd na casa antes de apostar.
        </p>
      </section>

      {/* ───── Favoritos ───── */}
      <section aria-labelledby="favs-title" className="space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="favs-title" className="flex items-center gap-2 text-lg font-bold">
            <Icon name="star" className="h-4 w-4 fill-amber text-amber" /> Favoritos
            {favs.length > 0 && <span className="nums text-sm font-semibold text-dim">{favs.length}</span>}
          </h2>
          <p className="text-xs text-dim">Cada múltipla fica com a configuração com que foi gerada.</p>
        </div>
        {favs.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-line px-4 py-6 text-center text-sm text-dim">Ainda sem favoritos. Carrega na estrela de uma sugestão para a guardar aqui.</p>
        ) : (
          <div className="grid gap-3 lg:grid-cols-2">
            {favs.map((x) => (
              <FavCard
                key={x.id}
                fav={x}
                onReuse={() => {
                  applyPreset(fromTemplate(x.data.filters), true);
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                onRemove={() => removeFav(x.id)}
              />
            ))}
          </div>
        )}
      </section>

      {open && <FixtureModal base={open} onClose={() => setOpen(null)} />}
    </div>
  );
}

function FavCard({ fav, onReuse, onRemove }: { fav: Favorite; onReuse: () => void; onRemove: () => void }) {
  const d = fav.data;
  const [added, setAdded] = useState(false);
  const s = STRATEGIES.find((x) => x.key === d.strategy);
  const f = d.filters;
  const done = d.legs.every((l) => new Date(l.date).getTime() < Date.now());
  function addAll() {
    for (const l of d.legs) slip.add({ match: `${l.home} vs ${l.away}`, market: marketLabel(l.key), odd: l.odd, competition: l.competition, date: l.date.slice(0, 10) });
    setAdded(true);
  }
  return (
    <article className="card flex flex-col overflow-hidden">
      <header className="flex items-start gap-3 border-b border-line px-4 py-3">
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-2 text-xs">
            {s && (
              <span className="inline-flex items-center gap-1 rounded-md bg-amber-soft px-1.5 py-0.5 font-bold text-amber">
                <Icon name={s.icon} className="h-3 w-3" /> {s.label}
                {d.rank && d.rank > 1 && <span className="nums">#{d.rank}</span>}
              </span>
            )}
            <span className="text-dim">
              Guardada a {new Date(fav.created_at).toLocaleDateString('pt-PT', { day: '2-digit', month: '2-digit', year: '2-digit' })}
            </span>
            {done && <span className="rounded-md bg-white/[0.05] px-1.5 py-0.5 font-semibold text-dim">Jogos já começaram</span>}
          </p>
          <p className="mt-1 text-xs text-sub">
            {d.legs.length} jogos · {plainPct(d.avgQ * 100)} prob. média
          </p>
        </div>
        <p className="nums text-xl font-extrabold tracking-tight">{fmtOdd(d.odd)}</p>
      </header>
      <ul className="divide-y divide-line text-sm">
        {d.legs.map((l) => (
          <li key={`${l.fixture}-${l.key}`} className="flex items-center gap-2 px-4 py-2">
            <span className="min-w-0 flex-1">
              <span className="flex min-w-0 items-center gap-1.5 font-semibold">
                <Crest src={l.homeLogo} size="xs" />
                <span className="truncate">{l.home}</span>
                <span className="shrink-0 text-xs font-normal text-dim">vs</span>
                <Crest src={l.awayLogo} size="xs" />
                <span className="truncate">{l.away}</span>
              </span>
              <span className="nums block truncate text-[11px] text-dim">
                {new Date(l.date).toLocaleDateString('pt-PT', { weekday: 'short', day: '2-digit', month: '2-digit' })} {new Date(l.date).toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit' })} · {l.league}
              </span>
            </span>
            <span className="shrink-0 rounded-md border border-line bg-white/[0.03] px-2 py-0.5 text-xs font-semibold" title={marketLabel(l.key)}>
              {marketShort(l.key)}
            </span>
            <span className="nums w-11 shrink-0 text-right text-sm font-bold">{fmtOdd(l.odd)}</span>
            {!done && (
              <SingleBtn
                icon
                label={`${marketLabel(l.key)} de ${l.home} vs ${l.away}`}
                onClick={() => singleBet.open({ match: `${l.home} vs ${l.away}`, market: marketLabel(l.key), odd: l.odd, competition: l.competition, date: l.date.slice(0, 10) })}
              />
            )}
          </li>
        ))}
      </ul>
      <div className="mt-auto border-t border-line bg-white/[0.015] px-4 py-2.5">
        <p className="eyebrow">Configuração usada</p>
        <p className="mt-1 flex flex-wrap gap-1 text-[11px] text-sub">
          <span className="rounded-md bg-white/[0.04] px-1.5 py-0.5">{f.legs} jogos</span>
          <span className="nums rounded-md bg-white/[0.04] px-1.5 py-0.5">
            odds {f.minOdd.toFixed(2)}–{f.maxOdd.toFixed(2)}
          </span>
          <span className="rounded-md bg-white/[0.04] px-1.5 py-0.5">
            {f.leagues.length} {f.leagues.length === 1 ? 'competição' : 'competições'}
          </span>
          {f.markets.map((k) => (
            <span key={k} className="rounded-md bg-white/[0.04] px-1.5 py-0.5" title={marketLabel(k)}>
              {marketShort(k)}
            </span>
          ))}
        </p>
      </div>
      <footer className="flex flex-wrap items-center gap-2 border-t border-line px-4 py-2.5">
        <button className="btn-ghost btn-sm min-h-[36px]" onClick={onReuse}>
          <Icon name="undo" className="h-3.5 w-3.5" /> Usar esta configuração
        </button>
        {!done &&
          (added ? (
            <Link to="/multiplas" className="btn-ghost btn-sm min-h-[36px] text-win">
              <Icon name="check" className="h-3.5 w-3.5" strokeWidth={2.4} /> No boletim
            </Link>
          ) : (
            <button className="btn-ghost btn-sm min-h-[36px]" onClick={addAll}>
              <Icon name="plus" className="h-3.5 w-3.5" /> Boletim
            </button>
          ))}
        <button className="btn-ghost btn-sm ml-auto min-h-[36px] text-dim hover:text-loss" onClick={onRemove} aria-label="Remover dos favoritos">
          <Icon name="trash" className="h-3.5 w-3.5" />
        </button>
      </footer>
    </article>
  );
}

function PickCard({ pick, filters, book, onOpen, delay, fav, onFav }: { pick: Pick; filters: Filters; book: string; onOpen: (f: Fixture) => void; delay: number; fav: boolean; onFav: () => void }) {
  const [added, setAdded] = useState(false);
  const s = STRATEGIES.find((x) => x.key === pick.strategy)!;
  const conf = confidence(pick.avgQ, pick.avgConf);
  const ret = filters.stake * pick.odd;
  const chance = useMemo(() => pick.legs.reduce((a, l) => a * l.q, 1), [pick]);

  function addAll() {
    for (const l of pick.legs)
      slip.add({
        match: `${l.f.teams.home.name} vs ${l.f.teams.away.name}`,
        market: marketLabel(l.key),
        odd: l.odd,
        competition: leagueMeta(l.f.league).label,
        date: l.f.fixture.date.slice(0, 10),
      });
    setAdded(true);
  }

  return (
    <article className="card rise overflow-hidden" style={{ animationDelay: `${delay}ms` }}>
      <header className="flex flex-wrap items-start gap-3 border-b border-line px-4 py-3.5 sm:px-5">
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-lg bg-amber-soft px-2 py-1 text-xs font-bold text-amber">
              <Icon name={s.icon} className="h-3.5 w-3.5" /> {s.label}
              {pick.rank > 1 && <span className="nums">#{pick.rank}</span>}
            </span>
            <span className={`text-xs font-semibold ${conf.tone}`}>
              {conf.label} · {plainPct(pick.avgQ * 100)} média
            </span>
          </p>
          <p className="mt-1.5 text-sm text-sub">
            {pick.legs.length} jogos — {pick.rank > 1 ? `alternativa ${pick.rank} · ${s.sub}` : s.sub}
          </p>
        </div>
        <div className="text-right">
          <p className="nums text-2xl font-extrabold tracking-tight">{fmtOdd(pick.odd)}</p>
          <p className="text-[11px] text-dim">odd combinada</p>
        </div>
        <button
          onClick={onFav}
          aria-pressed={fav}
          aria-label={fav ? 'Remover dos favoritos' : 'Guardar nos favoritos'}
          title={fav ? 'Remover dos favoritos' : 'Guardar nos favoritos (com a configuração usada)'}
          className={`grid h-11 w-11 shrink-0 place-items-center rounded-xl border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber ${
            fav ? 'border-amber/50 bg-amber-soft text-amber' : 'border-line text-dim hover:border-white/[0.14] hover:text-fg'
          }`}
        >
          <Icon name="star" className={`h-5 w-5 ${fav ? 'fill-amber' : ''}`} />
        </button>
      </header>

      <ul className="divide-y divide-line">
        {pick.legs.map((l) => (
          <li key={`${l.f.fixture.id}-${l.key}`} className="flex items-center pr-3 sm:pr-4">
            <button onClick={() => onOpen(l.f)} className="group flex min-w-0 flex-1 items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-white/[0.02] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-amber sm:px-5">
              <span className="hidden w-16 shrink-0 text-xs leading-tight text-dim sm:block">
                <span className="block capitalize">{new Date(l.f.fixture.date).toLocaleDateString('pt-PT', { weekday: 'short', day: '2-digit', month: '2-digit' })}</span>
                <span className="nums font-semibold text-sub">{kickoff(l.f)}</span>
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex min-w-0 items-center gap-1.5 text-sm font-semibold">
                  <Crest src={l.f.teams.home.logo} size="xs" />
                  <span className="truncate">{l.f.teams.home.name}</span>
                  <span className="shrink-0 text-xs font-normal text-dim">vs</span>
                  <Crest src={l.f.teams.away.logo} size="xs" />
                  <span className="truncate">{l.f.teams.away.name}</span>
                </span>
                <span className="mt-0.5 flex min-w-0 items-center gap-1.5 text-xs text-dim">
                  <Crest src={l.f.league.logo} size="xs" />
                  <span className="truncate">{l.f.league.name}</span>
                  <span className="nums shrink-0 sm:hidden">· {new Date(l.f.fixture.date).toLocaleDateString('pt-PT', { day: '2-digit', month: '2-digit' })} {kickoff(l.f)}</span>
                </span>
                <span className="mt-2 flex items-center gap-3">
                  <span className="max-w-[220px] flex-1">
                    <Meter value={l.q * 100} tone={l.q >= 0.75 ? 'bg-win' : l.q >= 0.6 ? 'bg-amber' : 'bg-loss'} />
                  </span>
                  <span className="nums shrink-0 text-[11px] text-sub">{plainPct(l.q * 100)} prob.</span>
                </span>
              </span>
              <span className="flex shrink-0 flex-col items-end gap-1.5 sm:flex-row sm:items-center sm:gap-2">
                <span className="rounded-md border border-line bg-white/[0.03] px-2 py-1 text-xs font-semibold" title={marketLabel(l.key)}>
                  {marketShort(l.key)}
                </span>
                <span className="rounded-lg bg-white/[0.06] px-2 py-1 text-center ring-1 ring-inset ring-white/10" title="Odd da casa">
                  <span className="nums block text-sm font-bold leading-tight">{fmtOdd(l.odd)}</span>
                  <span className="block max-w-[56px] truncate text-[9px] font-semibold uppercase tracking-wider text-dim">{book}</span>
                </span>
              </span>
            </button>
            <SingleBtn
              icon
              label={`${marketLabel(l.key)} de ${l.f.teams.home.name} vs ${l.f.teams.away.name}`}
              onClick={() =>
                singleBet.open({ match: `${l.f.teams.home.name} vs ${l.f.teams.away.name}`, market: marketLabel(l.key), odd: l.odd, competition: leagueMeta(l.f.league).label, date: l.f.fixture.date.slice(0, 10) })
              }
            />
          </li>
        ))}
      </ul>

      <div className="flex flex-wrap items-center gap-2 border-t border-line bg-white/[0.015] px-4 py-2.5 text-xs sm:px-5">
        <span className="eyebrow">Critérios</span>
        {CRITERIA.map((c) => (
          <span key={c.key} className="inline-flex items-center gap-1 rounded-md bg-white/[0.04] px-2 py-0.5 text-sub" title={`${c.hint} ${CRITERIA_RULE}`}>
            <Icon name="check" className="h-3 w-3 text-win" strokeWidth={2.6} />
            {c.label}
          </span>
        ))}
        <span className="ml-auto text-dim" title="Produto das probabilidades das pernas (assume jogos independentes)">
          Hipótese de acertar <span className="nums font-semibold text-sub">{plainPct(chance * 100)}</span>
        </span>
      </div>

      <footer className="grid grid-cols-3 items-center gap-3 border-t border-line px-4 py-3 sm:flex sm:px-5">
        <Figure label="Stake" value={money(filters.stake)} />
        <Figure label="Retorno" value={money(ret)} tone="text-win" />
        <Figure label="Lucro" value={`+${money(ret - filters.stake)}`} tone="text-win" />
        {added ? (
          <Link to="/multiplas" className="btn-ghost col-span-3 min-h-[40px] text-win sm:ml-auto">
            <Icon name="check" className="h-4 w-4" strokeWidth={2.4} /> No boletim · abrir
          </Link>
        ) : (
          <button className="btn-primary col-span-3 min-h-[40px] sm:ml-auto" onClick={addAll}>
            <Icon name="plus" className="h-4 w-4" strokeWidth={2.2} /> Adicionar ao boletim
          </button>
        )}
      </footer>
    </article>
  );
}

function Figure({ label, value, tone = 'text-fg' }: { label: string; value: string; tone?: string }) {
  return (
    <div className="sm:min-w-[110px]">
      <p className="text-[10px] font-semibold uppercase tracking-wider text-dim">{label}</p>
      <p className={`nums mt-0.5 text-base font-bold ${tone}`}>{value}</p>
    </div>
  );
}

function Step({ n, title, aside, children }: { n: number; title: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <div className="p-4 sm:p-5">
      <div className="mb-3 flex flex-wrap items-center gap-x-2.5 gap-y-1">
        <span className="nums grid h-6 w-6 shrink-0 place-items-center rounded-full bg-amber-soft text-xs font-bold text-amber">{n}</span>
        <h2 className="text-sm font-bold">{title}</h2>
        {aside && <span className="ml-auto text-xs text-dim">{aside}</span>}
      </div>
      {children}
    </div>
  );
}

/** Botão "Todos" no início de uma linha de mercados (tracejado até estarem todos escolhidos). */
function SelectAll({ on, label, onClick }: { on: boolean; label: string; onClick: () => void }) {
  return (
    <button className={`chip justify-center ${on ? 'chip-on' : 'border-dashed'}`} aria-pressed={on} aria-label={`${on ? 'Tirar' : 'Escolher'} todos: ${label}`} title={on ? 'Tirar todos' : 'Escolher todos'} onClick={onClick}>
      <Icon name="check" className="h-3 w-3" strokeWidth={2.6} />
      Todos
    </button>
  );
}
