import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { leagueMeta } from '../lib/competitions';
import { ahead, football, headToHead, isFinished, isLive, latest, modelFixtures, modelInput, statusLabel, type Fixture } from '../lib/football';
import { odd as fmtOdd, plainPct } from '../lib/format';
import { buildModel, expectedGoals, fairOdd, h2hAdjust, MARKET_LABEL, predict, prob, proven, type Backtest } from '../lib/poisson';
import { asianFair, assess, devig, shareBetween, type Tier } from '../lib/engine';
import { fixtureOdds, marketOdds, useBookmaker } from '../lib/odds';
import { fmStatistics, fotmobMatch, withFotmob, type FmMatch } from '../lib/fotmob';
import { addBet } from '../lib/slip';
import { SingleBtn } from './SingleBet';
import { useAsync } from '../lib/useAsync';
import { cardsPerGame, findReferee, leagueMatchStats, leagueReferees } from '../lib/referees';
import { buildContext, countDist, countHcapKey, countHcapProb, fixtureExpected, fixtureInsight, lineMarket, lineProbability, marketLabel, type Disp, type Insight } from '../lib/builder';
import { matchTiming, type Timing } from '../lib/goalTimes';
import { ApiNotice } from './ApiNotice';
import { BetForm } from './BetForm';
import { Icon, type IconName } from './Icon';
import { FavStar } from './FavStar';
import { Flag } from './Flag';
import { CardGlyph, CornerGlyph, GoalGlyph, PenMissGlyph, SubGlyph } from './Glyphs';
import { Pitch } from './Pitch';
import { espnMomentum, Momentum } from './Momentum';
import { PredictedXI } from './LiveTracker';
import { Crest } from './LogoSelect';
import { Modal } from './Modal';
import { PreMatch } from './PreMatch';
import { TeamAnalysis } from './TeamAnalysis';
import { LeagueTable } from './LeagueTable';
import { FixtureExtras, TeamExtras } from './SmExtras';
import { EmptyState, Meter, Segmented, Skeleton } from './ui';
import { ExtraTips, type PlayerTip } from './ExtraTips';
import { TipSettings } from './TipSettings';
import { hardcoreLimits, useTipPrefs, type TipPrefs } from '../lib/tipPrefs';
import { TipHistory } from './TipHistory';
import { Filtered, isValue, MAX_Q, MIN_EDGE, PickBox, pickFrom, PickRow, picksFrom, withEv, type PickCand } from './Picks';
import { tipLog, useTipLog } from '../lib/tipLog';
import { aiTips, shortHash, type AiAnswer, type AiOption, type AiStep } from '../lib/ai';
import { preContext, preSnapshot, type PreInput } from '../lib/aiPre';
import { AiPanel, type AiPoolItem } from './AiPanel';

const TABS = ['Pré-jogo', 'Análise', 'Tabela', 'Eventos', 'Estatísticas', 'Onzes'] as const;
/** Separadores que precisam do detalhe do jogo (só existe depois de começar). */
const DETAIL_TABS: readonly string[] = ['Eventos', 'Estatísticas', 'Onzes'];
type Half = 'all' | '1' | '2';
const HALVES: { value: Half; label: string }[] = [
  { value: 'all', label: 'Tudo' },
  { value: '1', label: '1ª parte' },
  { value: '2', label: '2ª parte' },
];
/** Parte do jogo de um evento: 1, 2 ou 3 (prolongamento). Os descontos contam para a parte em que acontecem. */
/** Separadores do painel da Previsão. */
const PRED_TABS = ['Resumo', 'Ao vivo', 'Jogadores', 'Mercados', 'Histórico'] as const;
type PredTab = (typeof PRED_TABS)[number];
const PRED_ICON: Record<PredTab, IconName> = { Resumo: 'target', 'Ao vivo': 'zap', Jogadores: 'ball', Mercados: 'chart', Histórico: 'clock' };
const periodOf = (e: { time: { elapsed: number } }) => (e.time.elapsed <= 45 ? 1 : e.time.elapsed <= 90 ? 2 : 3);
const TAB_ICON: Record<(typeof TABS)[number], IconName> = { 'Pré-jogo': 'list', Análise: 'compass', Tabela: 'trophy', Eventos: 'clock', Estatísticas: 'chart', Onzes: 'shirt' };

/** Estado do jogo em forma de "pílula": ao vivo (verde a pulsar), terminado ou hora de início. */
export function StatusPill({ f }: { f: Fixture }) {
  const label = statusLabel(f);
  if (isLive(f))
    return (
      <span className="nums inline-flex w-fit items-center gap-1.5 rounded-full bg-win-soft px-2 py-0.5 text-[11px] font-bold text-win">
        <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-win" />
        {label}
      </span>
    );
  if (isFinished(f)) return <span className="text-[11px] font-semibold uppercase tracking-wide text-dim">Fim</span>;
  const off = ['PST', 'CANC', 'ABD', 'SUSP'].includes(f.fixture.status.short);
  return <span className={`nums text-sm font-bold ${off ? 'text-[11px] font-semibold text-loss' : 'text-fg'}`}>{label}</span>;
}

function EventIcon({ type, detail }: { type: string; detail: string }) {
  const glyph =
    type === 'Card' ? (detail.includes('Red') || detail.includes('Second') ? ['Vermelho', <CardGlyph red size={16} />] : ['Amarelo', <CardGlyph size={16} />])
    : type === 'Goal' ? (detail === 'Missed Penalty' ? ['Penálti falhado', <PenMissGlyph size={16} />] : [detail === 'Own Goal' ? 'Autogolo' : 'Golo', <GoalGlyph size={17} />])
    : type === 'subst' ? ['Substituição', <SubGlyph />]
    : type === 'Corner' ? ['Canto', <CornerGlyph size={16} />]
    : null;
  if (glyph)
    return (
      <span role="img" aria-label={glyph[0] as string} className="flex shrink-0 drop-shadow-[0_1px_2px_rgba(0,0,0,0.5)]">
        {glyph[1]}
      </span>
    );
  const m = type === 'Var' ? { icon: 'tv' as const, tone: 'text-sub', label: 'VAR' } : { icon: 'info' as const, tone: 'text-dim', label: type };
  return (
    <span className={m.tone} aria-label={m.label} role="img">
      <Icon name={m.icon} className="h-4 w-4" />
    </span>
  );
}

export function FixtureModal({ base, onClose }: { base: Fixture; onClose: () => void }) {
  const started = isLive(base) || isFinished(base);
  const [tab, setTab] = useState<(typeof TABS)[number]>(started ? 'Eventos' : 'Pré-jogo');
  const [bet, setBet] = useState(false);
  const [half, setHalf] = useState<Half>('all');
  const prefs = useTipPrefs();
  // Marcadores e amarelos (vêm das tips extra) para a aposta hardcore.
  const [players, setPlayers] = useState<PlayerTip[] | null>(null);
  const [ptab, setPtab] = useState<PredTab>(isLive(base) ? 'Ao vivo' : 'Resumo');
  // Separadores pesados da Previsão só se montam na primeira visita (depois ficam, escondidos).
  const opened = useRef(new Set<PredTab>());
  opened.current.add(ptab);
  const logged = Object.keys(useTipLog(base.fixture.id)?.tips ?? {}).length;
  // O detalhe (eventos/estatísticas/onzes) só é pedido para jogos já começados.
  const fresh = useRef(false);
  const detail = useAsync(
    () => (started ? football<Fixture>('fixtures', { id: base.fixture.id }, { fresh: fresh.current }) : Promise.resolve(null)),
    [base.fixture.id, started],
  );
  // Sportmonks: preenche eventos e estatísticas que faltem e junta o xG.
  const fm = useAsync(() => (started ? fotmobMatch(base, fresh.current) : Promise.resolve(null)), [base.fixture.id, started]);
  const fmd = fm.data?.response[0];
  const raw = detail.data?.response[0];
  // A API-Football às vezes deixa o detalhe parado (1' no detalhe com 37' na lista ao vivo). Enquanto ficar atrás do
  // jogo que se abriu, ou 3 minutos sem mexer, o minuto e o resultado vêm também da lista `live=all` — a mesma do
  // separador Ao vivo, guardada 60s no servidor e partilhada por todos, por isso não gasta pedidos por jogo.
  const [frozen, setFrozen] = useState(false);
  const still = useRef<{ key: string; at: number } | null>(null);
  useEffect(() => {
    const s = raw?.fixture.status;
    // No intervalo e nas pausas o minuto não anda: aí não há nada a vigiar.
    if (!s || !['1H', '2H', 'ET'].includes(s.short)) {
      still.current = null;
      return;
    }
    const key = `${s.short}${s.elapsed}+${s.extra ?? 0}`;
    if (still.current?.key !== key) still.current = { key, at: Date.now() };
  }, [raw]);
  const lag = !!raw && isLive(base) && (frozen || ahead(base, raw));
  // A última linha da lista que se viu: quando o jogo sai de lá (fim) não volta ao minuto parado do detalhe.
  const lastRow = useRef<Fixture | null>(null);
  const liveAll = useAsync(async () => {
    if (!lag) return null;
    const list = await football<Fixture>('fixtures', { live: 'all' }, { fresh: fresh.current });
    const row = list.response.find((x) => x.fixture.id === base.fixture.id);
    if (row && (!lastRow.current || !ahead(lastRow.current, row))) lastRow.current = row;
    return lastRow.current;
  }, [lag, base.fixture.id]);
  const f = useMemo(() => withFotmob(latest(raw ?? base, base, liveAll.data), fmd), [raw, base, liveAll.data, fmd]);
  // Ao vivo: atualiza o detalhe a cada minuto (o servidor guarda 90s, por isso não gasta mais pedidos à API), só com o separador visível.
  const liveNow = isLive(f);
  useEffect(() => {
    if (!liveNow) return;
    const t = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      if (still.current && Date.now() - still.current.at > 180_000) setFrozen(true);
      fresh.current = true;
      detail.refresh();
      fm.refresh();
      if (lag) liveAll.refresh();
    }, 60_000);
    return () => window.clearInterval(t);
  }, [liveNow, lag, detail.refresh, fm.refresh, liveAll.refresh]);

  // A Previsão abre sempre ao lado do jogo: modelo da liga e confrontos diretos (1 pedido por jogo aberto, cache de 1 dia).
  const model = useAsync(() => modelFixtures(base.league.id), [base.league.id]);
  const h2h = useAsync(() => headToHead(base.teams.home.id, base.teams.away.id), [base.teams.home.id, base.teams.away.id]);
  // O modelo da liga (com o teste às cegas) é pesado: só se recalcula quando chegam dados novos, não a cada render.
  const m = useMemo(() => (model.data?.response.length ? buildModel(...modelInput(model.data)) : null), [model.data]);
  const homeId = f.teams.home.id;
  const awayId = f.teams.away.id;
  const baseXg = useMemo(() => (m ? expectedGoals(m, homeId, awayId) : null), [m, homeId, awayId]);
  const adj = useMemo(
    () => (baseXg && !h2h.loading ? h2hAdjust(baseXg, h2h.data?.response ?? [], homeId) : null),
    [baseXg, h2h.loading, h2h.data, homeId],
  );
  const pred = useMemo(() => (baseXg && adj && m ? predict(adj.home, adj.away, baseXg.sample, m.rho, m.cal) : null), [baseXg, adj, m]);
  const book = useBookmaker();
  // Odds da casa (1 pedido; cache de 1h). Num jogo já começado são as de pré-jogo,
  // comparáveis com a previsão (que também é de pré-jogo).
  const odds = useAsync(() => fixtureOdds(base.fixture.id, book.id), [base.fixture.id, book.id]);
  const bookLabel = started ? `${book.label} pré-jogo` : book.label;
  const bo = useMemo(() => marketOdds(odds.data?.response[0]), [odds.data]);
  // Estatísticas por jogo (cantos/cartões) da loja do servidor: sem pedidos extra à API quando já existem.
  const matchStats = useAsync(() => leagueMatchStats(base.league.id), [base.league.id]);
  const ctx = useMemo(
    () => (m && model.data ? buildContext(m, ...modelInput(model.data), matchStats.data?.response ?? []) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [model.data, matchStats.data],
  );
  // Probabilidade final de cada mercado: modelo misturado com o mercado sem margem (onde a casa cota o mercado todo).
  const fair = useMemo(() => devig(bo), [bo]);
  const eng = useMemo(() => ({ bt: m?.backtest, n: baseXg?.n ?? 0 }), [m, baseXg]);
  const final = (key: string, q: number, odd?: number) => assess(key, q, odd, fair, eng);
  const exp = useMemo(() => (ctx && adj ? fixtureExpected(ctx, f, [adj.home, adj.away]) : adj ? { goals: [adj.home, adj.away] as [number, number] } : null), [ctx, adj?.home, adj?.away, f]);
  const insight = ctx && adj ? fixtureInsight(ctx, f, [adj.home, adj.away]) : null;
  // Blocos de 15' de cada lado (minutos dos golos da loja do servidor): golo no fim e ritmo ao vivo.
  const timing = useMemo(() => (ctx ? matchTiming(ctx.goalTimes, f.teams.home.id, f.teams.away.id) : null), [ctx, f.teams.home.id, f.teams.away.id]);
  const groups = useMemo(
    () =>
      (pred && exp ? marketGroups(f, pred, exp, bo, ctx?.disp, timing) : []).map((g) => ({
        ...g,
        rows: g.rows.map((row) => {
          const a = assess(row.key, row.q, row.odd, fair, eng);
          return { ...row, q: a.p, model: row.q, market: a.market, conf: a.conf, tier: a.tier, kelly: a.kelly };
        }),
      })),
    [f, pred, exp, bo, ctx, timing, fair, eng],
  );
  // Com o mercado (título do grupo): o Top 5 leva uma linha de cada.
  const rows = useMemo(() => groups.flatMap((g) => g.rows.map((r) => ({ ...r, group: g.title }))), [groups]);
  const p1x2 = pred ? Object.fromEntries((['home', 'draw', 'away'] as const).map((k) => [k, final(k, pred.p[k], bo[k])])) : null;
  const match = `${f.teams.home.name} vs ${f.teams.away.name}`;
  const live = isLive(f);
  const meta = leagueMeta(f.league);

  // IA pré-jogo (Resumo): a antevisão (`preSnapshot`, só com o que já está carregado) e os mercados do modelo, mais
  // os marcadores/amarelos das tips extra; sem as quase impossíveis nem as quase certas. O preço é o do modelo.
  const aiPool = new Map<string, AiPoolItem>();
  if (!started && pred) {
    const ps = (players ?? []).filter((t) => t.q >= 0.05 && t.q <= 0.97).sort((a, b) => b.q - a.q);
    const people = [...ps.filter((t) => t.kind === 'scorer').slice(0, 10), ...ps.filter((t) => t.kind === 'yellow').slice(0, 8)];
    for (const r of rows.filter((r) => r.q >= 0.05 && r.q <= 0.97).slice(0, 240 - people.length))
      if (!aiPool.has(r.key))
        aiPool.set(r.key, { key: r.key, label: r.label, full: r.full, group: r.group, q: r.q, odd: r.odd ?? null, edge: r.odd ? r.q * r.odd - 1 : null, conf: r.conf, tier: r.tier, logo: r.logo });
    for (const t of people)
      if (!aiPool.has(t.key))
        aiPool.set(t.key, { key: t.key, label: t.label, full: t.full, group: t.kind === 'scorer' ? 'Marcador' : 'Amarelo', q: t.q, odd: t.odd ?? null, edge: t.odd ? t.q * t.odd - 1 : null, logo: t.logo, settle: t.settle });
  }
  const aiOptions: AiOption[] = [...aiPool.values()].map((o) => ({ k: o.key, g: o.group, l: o.full, q: +o.q.toFixed(3), o: o.odd ?? null, c: o.conf ?? null }));
  // Muda se as odds/linhas mudarem: só aí faz sentido uma nova análise.
  const aiStamp = shortHash(aiOptions.map((o) => `${o.k}:${o.q}:${o.o ?? ''}`).join('|'));
  // O que a IA sabe das equipas antes do apito: a antevisão inteira no pré-jogo, o essencial dela ao vivo.
  const preIn = (): PreInput | null =>
    pred && p1x2 && adj
      ? {
          f,
          league: meta.label,
          p1x2: { home: p1x2.home.p, draw: p1x2.draw.p, away: p1x2.away.p },
          model1x2: { home: pred.p.home, draw: pred.p.draw, away: pred.p.away },
          market1x2: fair.home && fair.draw && fair.away ? { home: fair.home, draw: fair.draw, away: fair.away } : null,
          goals: [adj.home, adj.away],
          scores: pred.scores,
          exp: exp ?? null,
          sample: baseXg?.sample ?? 0,
          insight,
          bt: m?.backtest,
          season: model.data ? modelInput(model.data)[0] : [],
          // Numa taça os jogos são de várias competições: a classificação calculada não faria sentido.
          table: !!model.data && !model.data.model,
          h2h: h2h.data?.response ?? [],
          stats: matchStats.data?.response ?? [],
        }
      : null;
  const aiAsk = (onStep: (s: AiStep) => void, fresh: boolean) => aiTips('pre', f.fixture.id, null, aiStamp, preSnapshot(preIn()!), aiOptions, onStep, fresh);
  const livePre = () => {
    const i = preIn();
    return i ? preContext(i) : null;
  };
  // No histórico como "IA pré-jogo", com o preço do modelo na hora da análise.
  const aiLog = (a: AiAnswer) =>
    tipLog.record(
      f.fixture.id,
      'ia-pre',
      a.picks.flatMap((p) => {
        const o = aiPool.get(p.key);
        return o ? [{ key: o.key, label: o.full, sub: p.reason, logo: o.logo, q: o.q, odd: o.odd, settle: o.settle }] : [];
      }),
      null,
    );

  const prediction = (
    <>
      {(model.loading || h2h.loading) && (
        <div className="space-y-3" role="status" aria-label="A calcular previsão">
          <div className="grid grid-cols-3 gap-2">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-28 rounded-xl" />
            ))}
          </div>
          <Skeleton className="h-3 w-2/3" />
          <div className="grid gap-3 sm:grid-cols-2">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-8" />
            ))}
          </div>
        </div>
      )}
      <ApiNotice error={model.data?.error} stale={model.data?.stale} />
      {!model.loading && !pred && !model.data?.error && (
        <EmptyState icon="sparkles" title="Sem dados suficientes">
          Ainda não há jogos suficientes desta época para prever este encontro.
        </EmptyState>
      )}
      {pred && (
        <div className="space-y-5">
          <Segmented
            label="Previsão"
            value={ptab}
            onChange={setPtab}
            options={PRED_TABS.map((t) => ({
              value: t,
              icon: PRED_ICON[t],
              label: (
                <>
                  {t}
                  {t === 'Ao vivo' && live && <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-win motion-reduce:animate-none" aria-label="a decorrer" />}
                  {t === 'Jogadores' && !!players?.length && <span className="nums rounded-full bg-white/[0.08] px-1.5 text-[11px] font-semibold">{players.length}</span>}
                  {t === 'Histórico' && logged > 0 && <span className="nums rounded-full bg-white/[0.08] px-1.5 text-[11px] font-semibold">{logged}</span>}
                </>
              ),
            }))}
          />

          <div className={ptab === 'Resumo' ? 'space-y-5' : 'hidden'} role="tabpanel" aria-label="Resumo">
            <div className="grid grid-cols-3 gap-2">
              {(['home', 'draw', 'away'] as const).map((k) => (
                <ProbCell
                  key={k}
                  label={k === 'home' ? '1' : k === 'draw' ? 'X' : '2'}
                  sub={k === 'home' ? f.teams.home.name : k === 'draw' ? 'Empate' : f.teams.away.name}
                  logo={k === 'draw' ? undefined : f.teams[k].logo}
                  q={p1x2![k].p}
                  model={p1x2![k].model}
                  market={p1x2![k].market}
                  top={p1x2![k].p === Math.max(p1x2!.home.p, p1x2!.draw.p, p1x2!.away.p)}
                  book={bo[k] ? { name: bookLabel, odd: bo[k] } : undefined}
                  onAdd={(single) => addBet({ match, market: MARKET_LABEL[k], odd: bo[k] ?? +fairOdd(p1x2![k].p).toFixed(2), competition: meta.label }, single)}
                />
              ))}
            </div>


            <TopPicks
              rows={rows}
              players={players}
              prefs={prefs}
              bt={m?.backtest}
              book={bookLabel}
              started={started}
              oddsLoading={odds.loading}
              onAdd={(p, odd, single) => addBet({ match, market: /^(sc|yc)-/.test(p.key) ? p.full : marketLabel(p.key), odd, competition: meta.label }, single)}
              logAs={started ? undefined : f.fixture.id}
            />

            {!started && (
              <AiPanel
                key={f.fixture.id}
                mode="pre"
                fixture={f.fixture.id}
                stamp={aiStamp}
                ready={!odds.loading && !matchStats.loading && players !== null}
                pool={aiPool}
                ask={aiAsk}
                onAnswer={aiLog}
                onAdd={(o, single) => addBet({ match, market: /^(sc|yc)-/.test(o.key) ? o.full : marketLabel(o.key), odd: o.odd ?? +fairOdd(o.q).toFixed(2), competition: meta.label }, single)}
              />
            )}

            {insight && <ModelWhy f={f} why={insight} />}

            <div>
              <p className="eyebrow mb-2">Resultados mais prováveis</p>
              <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
                {pred.scores.map((s, i) => (
                  <div key={s.score} className={`rounded-xl border px-2 py-2 text-center ${i === 0 ? 'border-amber/40 bg-amber-soft' : 'border-line bg-white/[0.02]'}`}>
                    <p className={`nums text-base font-bold ${i === 0 ? 'text-amber' : ''}`}>{s.score}</p>
                    <p className="nums text-[11px] text-sub">{plainPct(s.p * 100)}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Sempre montado (histórico e odds ao vivo); mostra a secção do separador ativo. */}
          {m && (
            <ExtraTips
              f={f}
              pred={pred}
              model={m}
              competition={meta.label}
              exp={ctx && exp ? exp : undefined}
              timing={timing}
              pre={livePre}
              n={baseXg?.n ?? 0}
              bookOdds={bo}
              book={bookLabel}
              onPlayers={setPlayers}
              view={ptab === 'Ao vivo' ? 'live' : ptab === 'Jogadores' ? 'players' : null}
            />
          )}

          <div className={ptab === 'Mercados' ? 'space-y-5' : 'hidden'} role="tabpanel" aria-label="Mercados">
            {opened.current.has('Mercados') && (
              <>
                <Markets groups={groups} book={bookLabel} statsLoading={matchStats.loading} />

                {exp && <AsianLines pred={pred} exp={exp} disp={ctx?.disp} />}

                {pred && book.id !== PINNACLE && (
                  <SharpCheck fixture={f.fixture.id} pred={pred} exp={ctx && exp ? exp : undefined} disp={ctx?.disp} bo={bo} book={bookLabel} started={started} />
                )}
              </>
            )}

          </div>

          <div className={ptab === 'Histórico' ? 'space-y-5' : 'hidden'} role="tabpanel" aria-label="Histórico">
            {!opened.current.has('Histórico') ? null : logged ? (
              <TipHistory f={f} />
            ) : (
              <EmptyState icon="clock" title="Ainda sem tips">
                Tudo o que a Previsão sugerir neste jogo (antes do apito e ao vivo) fica guardado aqui, com a odd e o resultado.
              </EmptyState>
            )}
          </div>
        </div>
      )}
    </>
  );

  return (
    <Modal
      title={f.league.name}
      onClose={onClose}
      wide
      aside={{
        title: `Previsão: ${match}`,
        heading: (
          <>
            <Icon name="sparkles" className="h-4 w-4 shrink-0 text-amber" />
            <h2 className="truncate font-bold">Previsão</h2>
            <span className="hidden truncate text-xs text-dim sm:inline">{match}</span>
            <TipSettings priced={rows.filter((r) => r.odd).length} total={rows.length} />
          </>
        ),
        content: prediction,
        tabs: [
          { label: 'Jogo', icon: 'ball' },
          { label: 'Previsão', icon: 'sparkles' },
        ],
      }}
      heading={
        <>
          <Crest src={f.league.logo} size="sm" />
          <h2 className="truncate font-bold">{f.league.name}</h2>
          <Flag src={meta.flag} country={meta.country} className="hidden sm:inline-flex" />
          <Flag src={meta.flag} country={meta.country} label={false} className="sm:hidden" />
          <FavStar kind="league" id={f.league.id} name={f.league.name} logo={f.league.logo} />
          <button className="btn-primary btn-sm ml-auto min-h-[36px] shrink-0" onClick={() => setBet(true)}>
            <Icon name="plus" className="h-4 w-4" />
            <span className="sm:hidden">Aposta</span>
            <span className="hidden sm:inline">Registar aposta</span>
          </button>
        </>
      }
    >
      {/* Placar */}
      <div className="relative overflow-hidden rounded-2xl border border-line bg-gradient-to-b from-white/[0.04] to-transparent px-3 py-5">
        <div className="pointer-events-none absolute inset-x-0 -top-16 mx-auto h-40 w-80 bg-[radial-gradient(closest-side,rgba(245,179,0,0.12),transparent)]" />
        <FavStar kind="fixture" id={f.fixture.id} name={`${f.teams.home.name} vs ${f.teams.away.name}`} logo={f.league.logo} className="absolute right-2 top-2 z-10" />
        <div className="relative grid grid-cols-[1fr_auto_1fr] items-center gap-3 text-center">
          <TeamHead team={f.teams.home} />
          <div className="min-w-[96px]">
            <p className={`nums text-4xl font-extrabold tracking-tight ${live ? 'text-win' : ''}`}>
              {started ? (
                <>
                  {f.goals.home ?? 0}
                  <span className="mx-1.5 text-dim">–</span>
                  {f.goals.away ?? 0}
                </>
              ) : (
                <span className="text-2xl text-sub">vs</span>
              )}
            </p>
            <div className="mt-2 flex justify-center">
              <StatusPill f={f} />
            </div>
          </div>
          <TeamHead team={f.teams.away} />
        </div>
        <div className="relative mt-4 flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-xs text-dim">
          <span className="inline-flex items-center gap-1.5">
            <Icon name="calendar" className="h-3.5 w-3.5" />
            {new Date(f.fixture.date).toLocaleDateString('pt-PT', { weekday: 'long', day: 'numeric', month: 'long' })}
          </span>
          {f.fixture.venue.name && (
            <span className="inline-flex items-center gap-1.5">
              <Icon name="pitch" className="h-3.5 w-3.5" />
              {f.fixture.venue.name}
            </span>
          )}
          {f.fixture.referee && (
            <span className="inline-flex items-center gap-1.5">
              <Icon name="users" className="h-3.5 w-3.5" />
              {f.fixture.referee}
            </span>
          )}
        </div>
      </div>

      <div className="mt-5">
        <Segmented label="Detalhe do jogo" value={tab} onChange={setTab} options={TABS.map((t) => ({ value: t, label: t, icon: TAB_ICON[t] }))} />
      </div>

      <div className="mt-5">
        {DETAIL_TABS.includes(tab) && tab !== 'Onzes' && !started && (
          <EmptyState icon="clock" title="Ainda não começou">
            Eventos, estatísticas e onzes ficam disponíveis quando o jogo arrancar.
          </EmptyState>
        )}
        {DETAIL_TABS.includes(tab) && started && detail.loading && (
          <div className="space-y-2.5" role="status" aria-label="A carregar">
            {[0, 1, 2, 3, 4].map((i) => (
              <Skeleton key={i} className="h-9" />
            ))}
          </div>
        )}
        {DETAIL_TABS.includes(tab) && started && <ApiNotice error={detail.data?.error} stale={detail.data?.stale} />}

        {tab === 'Pré-jogo' && (
          <>
            <PreMatch f={f} />
            {f.fixture.referee ? (
              <RefereeCard f={f} />
            ) : (
              <p className="mt-5 flex items-center gap-2 rounded-xl border border-dashed border-line px-4 py-3 text-xs text-dim">
                <Icon name="users" className="h-3.5 w-3.5 shrink-0" /> Árbitro ainda não nomeado para este jogo.
              </p>
            )}
            <FixtureExtras f={f} />
          </>
        )}
        {tab === 'Análise' && (
          <>
            <TeamAnalysis f={f} model={m} loading={model.loading || matchStats.loading} stats={matchStats.data?.response ?? []} />
            <TeamExtras f={f} />
          </>
        )}
        {tab === 'Tabela' && <LeagueTable f={f} />}

        {tab === 'Eventos' && started && !detail.loading && (
          // Campo com a bola ao vivo (LiveTracker) desligado por agora: com muitos jogos em simultâneo gasta demasiados pedidos.
          <Momentum f={f} />
        )}

        {(tab === 'Eventos' || tab === 'Estatísticas') && started && !detail.loading && (
          <div className="mb-4">
            <Segmented label="Parte do jogo" value={half} onChange={setHalf} options={HALVES} />
          </div>
        )}

        {tab === 'Eventos' && started && !detail.loading && <Events f={f} half={half} />}

        {tab === 'Estatísticas' && started && !detail.loading && <Stats f={f} half={half} fm={fmd} />}


        {tab === 'Onzes' && !started && (f.lineups ?? []).length === 0 && (
          <PredictedXI
            f={f}
            fallback={
              <EmptyState icon="shirt" title="Onzes ainda não disponíveis">
                Normalmente saem cerca de uma hora antes do jogo.
              </EmptyState>
            }
          />
        )}
        {tab === 'Onzes' && started && !detail.loading && (
          <>
            {(f.lineups ?? []).length === 0 ? (
              <PredictedXI
                f={f}
                fallback={
                  <EmptyState icon="shirt" title="Onzes ainda não disponíveis">
                    Normalmente saem cerca de uma hora antes do jogo.
                  </EmptyState>
                }
              />
            ) : (
              <>
              {f.lineups!.length === 2 && <Pitch home={f.lineups![0]} away={f.lineups![1]} events={f.events ?? []} />}
              <div className="grid gap-3 sm:grid-cols-2">
                {(f.lineups ?? []).map((l) => (
                  <div key={l.team.id} className="card overflow-hidden">
                    <header className="flex items-center gap-2.5 border-b border-line px-4 py-3">
                      <Crest src={l.team.logo} size="sm" />
                      <p className="flex-1 truncate text-sm font-bold">{l.team.name}</p>
                      <FavStar kind="team" id={l.team.id} name={l.team.name} logo={l.team.logo} size="xs" />
                      <span className="nums rounded-md bg-white/[0.05] px-1.5 py-0.5 text-xs font-semibold text-sub">{l.formation}</span>
                    </header>
                    <ul className="divide-y divide-line text-sm">
                      {l.startXI.map(({ player }) => (
                        <li key={player.name} className="flex items-center gap-3 px-4 py-2">
                          <span className="nums grid h-6 w-6 place-items-center rounded-md bg-white/[0.04] text-[11px] font-bold text-sub">{player.number}</span>
                          <span className="flex-1 truncate">{player.name}</span>
                          <span className="w-5 text-center text-[11px] font-semibold text-dim">{player.pos}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
              </>
            )}
          </>
        )}
      </div>

      {bet && (
        <BetForm
          league={{ label: meta.label, logo: f.league.logo, country: meta.country, flag: meta.flag }}
          onClose={() => setBet(false)}
          initial={{
            event_date: f.fixture.date.slice(0, 10),
            competition: meta.label,
            home: f.teams.home.name,
            away: f.teams.away.name,
            home_logo: f.teams.home.logo,
            away_logo: f.teams.away.logo,
            moment: isLive(f) ? 'live' : 'pre',
          }}
        />
      )}
    </Modal>
  );
}

type FxEvent = NonNullable<Fixture['events']>[number];

/** Eventos do minuto mais recente para o mais antigo (no mesmo minuto, o último registado primeiro). */
const newestFirst = (events: FxEvent[]) => {
  const at = (e: FxEvent) => e.time.elapsed * 100 + (e.time.extra ?? 0);
  return [...events].reverse().sort((x, y) => at(y) - at(x));
};

/**
 * Cantos com minuto (lances da Sportmonks), no mesmo formato dos eventos da API-Football (que não os traz).
 * Mesmo pedido que o momentum e as estatísticas (cache partilhada).
 */
function useCorners(f: Fixture): { corners: FxEvent[]; missing: boolean } {
  const live = isLive(f);
  const sm = useAsync(() => espnMomentum(f), [f.fixture.id]);
  useEffect(() => {
    if (!live) return;
    const t = setInterval(sm.refresh, 65_000);
    return () => clearInterval(t);
  }, [live, sm.refresh]);
  const plays = sm.data?.response[0]?.plays ?? [];
  // Sem lances (fora das ligas do plano): os cantos não têm minuto.
  const missing = !sm.loading && plays.length === 0;
  const corners = plays
    .filter((p) => p.k === 'corner-awarded')
    .map((p) => ({
      time: { elapsed: p.m, extra: p.x || null },
      team: p.side === 'h' ? f.teams.home : f.teams.away,
      player: { name: 'Canto' },
      assist: { name: null },
      type: 'Corner',
      detail: '',
    }));
  return { corners, missing };
}

function Events({ f, half }: { f: Fixture; half: Half }) {
  const { corners, missing } = useCorners(f);
  const all = newestFirst([...(f.events ?? []), ...corners]);
  const list = half === 'all' ? all : all.filter((e) => periodOf(e) === Number(half));
  if (!list.length)
    return <EmptyState icon="clock" title={half === 'all' ? 'Sem eventos registados' : `Sem eventos na ${half}ª parte`} />;
  // O intervalo aparece por cima dos eventos da 1ª parte, desde que o jogo já lá tenha chegado.
  const pastHalf = f.fixture.status.short !== '1H';
  const ht = f.score.halftime;
  return (
    <>
    <ol className="relative space-y-1 before:absolute before:inset-y-2 before:left-1/2 before:w-px before:-translate-x-1/2 before:bg-line">
      {list.map((e, i) => {
        const home = e.team.id === f.teams.home.id;
        const p = periodOf(e);
        const prev = i ? periodOf(list[i - 1]) : null;
        const divider =
          half === 'all' && prev !== p
            ? p === 1 && pastHalf
              ? `Intervalo${ht.home != null ? ` · ${ht.home}–${ht.away}` : ''}`
              : p === 2 && prev === 3
                ? 'Fim do tempo regulamentar'
                : null
            : null;
        return (
          <Fragment key={i}>
            {divider && (
              <li className="relative z-[1] flex justify-center py-2" aria-label={divider}>
                <span className="nums rounded-full border border-amber/30 bg-panel px-3 py-1 text-[11px] font-bold uppercase tracking-wide text-amber">{divider}</span>
              </li>
            )}
            <li className="relative grid grid-cols-[1fr_auto_1fr] items-center gap-3 text-sm">
              <div className={home ? 'flex items-center justify-end gap-2 text-right' : ''}>{home && <EventText e={e} />}</div>
              <span className="nums relative z-[1] grid h-8 min-w-[44px] place-items-center rounded-full border border-line bg-panel px-2 text-xs font-semibold text-sub">
                {e.time.elapsed}
                {e.time.extra ? `+${e.time.extra}` : ''}'
              </span>
              <div className={home ? '' : 'flex items-center gap-2'}>{!home && <EventText e={e} />}</div>
            </li>
          </Fragment>
        );
      })}
    </ol>
    {missing && (
      <p className="mt-3 flex items-start gap-2 rounded-lg border border-line bg-white/[0.02] px-3 py-2 text-xs text-dim">
        <CornerGlyph size={14} />
        Nesta competição não há lances minuto a minuto, por isso os cantos não aparecem na cronologia. O total está em Estatísticas.
      </p>
    )}
    </>
  );
}

function EventText({ e }: { e: FxEvent }) {
  return (
    <>
      <EventIcon type={e.type} detail={e.detail} />
      <span className="min-w-0">
        <span className="block truncate font-medium">{e.player.name}</span>
        {e.type === 'subst' && e.assist.name && <span className="block truncate text-xs text-dim">sai {e.assist.name}</span>}
        {e.type === 'Goal' && e.assist.name && <span className="block truncate text-xs text-dim">assist. {e.assist.name}</span>}
      </span>
    </>
  );
}

function TeamHead({ team }: { team: Fixture['teams']['home'] }) {
  return (
    <div className={`flex flex-col items-center gap-2 ${team.winner === false ? 'opacity-70' : ''}`}>
      <Crest src={team.logo} size="xl" />
      <p className="text-sm font-bold leading-tight">{team.name}</p>
      <FavStar kind="team" id={team.id} name={team.name} logo={team.logo} size="xs" className="-mt-1" />
    </div>
  );
}

type BookOdd = { name: string; odd: number };

function ProbCell({
  label,
  sub,
  logo,
  q,
  model,
  market,
  top,
  book,
  onAdd,
}: {
  label: string;
  sub: string;
  logo?: string;
  q: number;
  model?: number;
  market?: number | null;
  top: boolean;
  book?: BookOdd;
  onAdd: (single?: boolean) => void;
}) {
  return (
    <div className={`flex flex-col rounded-xl border p-3 text-center ${top ? 'border-amber/40 bg-amber-soft' : 'border-line bg-white/[0.02]'}`}>
      <p className={`nums text-xs font-bold ${top ? 'text-amber' : 'text-sub'}`}>{label}</p>
      <p className="flex min-w-0 items-center justify-center gap-1.5 text-[11px] text-dim">
        {logo && <Crest src={logo} size="xs" />}
        <span className="truncate">{sub}</span>
      </p>
      <p className="nums mt-1.5 text-2xl font-extrabold">{plainPct(q * 100)}</p>
      <p className="text-[10px] uppercase tracking-wider text-dim">probabilidade</p>
      {model != null && market != null && (
        <p className="nums mt-0.5 text-[10px] text-dim" title="Modelo Dixon-Coles · mercado sem margem">
          Modelo {plainPct(model * 100)} · Mercado {plainPct(market * 100)}
        </p>
      )}
      <dl className="mt-2 space-y-0.5 text-[11px]">
        <div className="flex justify-between gap-2">
          <dt className="text-dim">Odd justa</dt>
          <dd className="nums text-sub">{fmtOdd(fairOdd(q))}</dd>
        </div>
        {book && (
          <div className="flex justify-between gap-2">
            <dt className="truncate text-dim">{book.name}</dt>
            <dd className={`nums font-semibold ${q * book.odd > 1 ? 'text-win' : 'text-fg'}`}>{fmtOdd(book.odd)}</dd>
          </div>
        )}
      </dl>
      <div className="mt-2.5 flex gap-1.5">
        <button
          onClick={() => onAdd()}
          className="inline-flex min-h-[32px] flex-1 items-center justify-center gap-1 rounded-lg border border-line text-xs font-semibold text-amber transition-colors hover:border-amber/40 hover:bg-amber-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber"
          aria-label={`Adicionar ${label} à múltipla`}
        >
          <Icon name="plus" className="h-3.5 w-3.5" /> Múltipla
        </button>
        <SingleBtn icon label={label} onClick={() => onAdd(true)} />
      </div>
    </div>
  );
}

// ───────── Top 5 (Previsão #1 à cabeça) e aposta hardcore ─────────

type TopPick = PickCand;
/** Apostas no Top do Resumo; só a primeira (Previsão #1) entra no histórico. */
const TOP_N = 5;

function TopPicks({
  rows,
  players,
  prefs,
  bt,
  book,
  started,
  oddsLoading,
  onAdd,
  logAs,
}: {
  rows: (MarketRow & { group: string })[];
  /** null = ainda a carregar. */
  players: PlayerTip[] | null;
  prefs: TipPrefs;
  bt?: Backtest | null;
  book: string;
  started: boolean;
  oddsLoading: boolean;
  onAdd: (p: TopPick, odd: number, single?: boolean) => void;
  /** Antes do apito: guarda a Previsão #1 (e a hardcore) no histórico do jogo. */
  logAs?: number;
}) {
  const markets = rows.map(withEv);
  const hasOdds = markets.some((x) => x.odd);
  const top = picksFrom(markets, prefs, MAX_Q, prefs.value, bt, TOP_N);
  const best = top[0] as TopPick | undefined;
  const hl = hardcoreLimits(prefs);
  const hard = prefs.hardcore
    ? pickFrom(
        [...markets, ...(players ?? []).map((t) => withEv({ key: t.key, label: t.label, full: t.full, q: t.q, odd: t.odd, logo: t.logo, settle: t.settle }))].filter((x) => !top.some((t) => t.key === x.key)),
        hl,
        1,
        prefs.value,
        bt,
      )
    : undefined;

  const sig = (x?: TopPick) => (x ? `${x.key}:${x.q.toFixed(2)}:${x.odd ?? ''}` : '');
  useEffect(() => {
    if (logAs == null || oddsLoading) return;
    tipLog.record(logAs, 'pre', best ? [{ key: best.key, label: best.full, logo: best.logo, q: best.q, odd: best.odd }] : [], null);
    // Só com o modo ligado: desligá-lo não deve marcar a tip como "já não válida".
    if (prefs.hardcore && players) tipLog.record(logAs, 'hardcore', hard ? [{ key: hard.key, label: hard.full, logo: hard.logo, q: hard.q, odd: hard.odd, settle: hard.settle }] : [], null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [logAs, sig(best), sig(hard), prefs.hardcore, !players, oddsLoading]);

  if (!rows.length) return null;
  // Quantos mercados (que passam os filtros) pagam acima do justo: é o que o modo valor põe à frente.
  const valueCount = picksFrom(markets.filter(isValue), prefs, MAX_Q, true, bt, 99).length;
  const filters = `odd ≥ ${fmtOdd(prefs.minOdd)}, probabilidade ≥ ${plainPct(prefs.minProb * 100)}${prefs.minConf ? `, confiança ≥ ${prefs.minConf}` : ''}`;
  const note = !best
    ? ''
    : !prefs.value
      ? 'Valor desligado nas definições: escolhida só pela probabilidade comprovada nesta liga.'
      : best.ev == null
        ? started
          ? oddsLoading
            ? 'A carregar odds…'
            : 'Jogo já começou e não há odds de pré-jogo: escolhida só pela probabilidade.'
          : oddsLoading
            ? 'A carregar odds…'
            : !hasOdds
              ? `Sem odds da ${book} ainda: escolhida só pela probabilidade. O valor entra quando forem publicadas.`
              : 'A casa não tem odd para este mercado: escolhida só pela probabilidade.'
        : best.ev >= MIN_EDGE
          ? `Junta ${plainPct(best.q * 100)} de probabilidade com uma odd ${plainPct(best.ev * 100)} acima do justo.`
          : best.ev >= 0
            ? 'A mais equilibrada entre probabilidade e odd: paga perto do justo.'
            : `A odd da ${book} paga um pouco abaixo do justo, mas nenhum mercado junta melhor probabilidade e valor.`;
  const player = !!hard && /^(sc|yc)-/.test(hard.key);
  const hardNote = !hard
    ? ''
    : player
      ? `${hard.key.startsWith('sc-') ? 'Ritmo de golo do jogador nesta época, ajustado ao ataque previsto da equipa' : 'Ritmo de amarelos do jogador nesta época'}. Jogadores não entram no teste às cegas: é a tip de mais risco.${
          hard.ev == null ? ' Sem odd da casa para este jogador: compara com a justa.' : ''
        }`
      : hard.ev != null && hard.ev >= MIN_EDGE
        ? `Odd alta com ${plainPct(hard.q * 100)} de hipótese e ${plainPct(hard.ev * 100)} acima do justo.`
        : `Odd alta com ${plainPct(hard.q * 100)} de hipótese${hard.ev == null ? ' (sem odd da casa: compara com a justa)' : ''}.`;

  return (
    <div className="space-y-3">
      <div>
        <p className="eyebrow mb-2">Top {TOP_N} pré-jogo</p>
        <ValueStatus on={prefs.value} count={valueCount} hasOdds={hasOdds} loading={oddsLoading} book={book} />
        {best ? (
          <>
            <PickBox kind={prefs.value && best.ev != null && best.ev >= MIN_EDGE ? 'value' : 'likely'} pick={best} book={book} onAdd={onAdd} note={note} proof={proven(bt, best.key, best.q)} />
            {top.length > 1 && (
              <ol className="mt-2 divide-y divide-line overflow-hidden rounded-xl border border-line bg-white/[0.02]" aria-label={`Apostas 2 a ${top.length}`}>
                {top.slice(1).map((p, i) => (
                  <PickRow key={p.key} rank={i + 2} pick={p} book={book} value={prefs.value} onAdd={onAdd} />
                ))}
              </ol>
            )}
            <p className="mt-1.5 text-[11px] leading-snug text-dim">
              {top.length < TOP_N
                ? `Só ${top.length === 1 ? '1 mercado passa' : `${top.length} mercados passam`} as definições (${filters}).`
                : 'Pela mesma ordem da #1, uma linha por mercado.'}{' '}
              Só a #1 fica no Histórico.
            </p>
          </>
        ) : (
          <Filtered>Nenhum mercado passa as definições ({filters}). Baixa a odd ou a probabilidade mínima.</Filtered>
        )}
      </div>
      {prefs.hardcore && (
        <div>
          <p className="eyebrow mb-2">Aposta hardcore</p>
          {hard ? (
            <PickBox kind="hardcore" pick={hard} book={book} onAdd={onAdd} note={hardNote} proof={player ? null : proven(bt, hard.key, hard.q)} />
          ) : (
            <Filtered>
              Nada neste jogo com odd ≥ {fmtOdd(hl.minOdd)} e pelo menos {plainPct(hl.minProb * 100)} de hipótese.
            </Filtered>
          )}
        </div>
      )}
    </div>
  );
}

/** Estado do modo valor por cima do Top 5: muda logo ao ligar/desligar nas definições e diz o que isso fez neste jogo. */
function ValueStatus({ on, count, hasOdds, loading, book }: { on: boolean; count: number; hasOdds: boolean; loading: boolean; book: string }) {
  const [tone, text] = !on
    ? (['off', 'Value bets desligado: Top ordenado só pela probabilidade comprovada.'] as const)
    : loading
      ? (['warn', 'Value bets ligado · a carregar odds…'] as const)
      : !hasOdds
        ? (['warn', `Value bets ligado, mas a ${book} ainda não tem odds para este jogo: o Top fica pela probabilidade.`] as const)
        : count
          ? (['on', `Value bets ligado: ${count === 1 ? '1 mercado paga' : `${count} mercados pagam`} acima do justo e ${count === 1 ? 'vem' : 'vêm'} primeiro.`] as const)
          : (['warn', `Value bets ligado, mas nenhum mercado (com estes filtros) paga ${plainPct(MIN_EDGE * 100)} acima do justo neste jogo.`] as const);
  const cls = tone === 'on' ? 'border-win/30 bg-win-soft text-win' : tone === 'warn' ? 'border-amber/30 bg-amber-soft text-amber' : 'border-line bg-white/[0.02] text-dim';
  return (
    <p role="status" className={`mb-2 flex items-start gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium leading-snug ${cls}`}>
      <Icon name="gem" className="mt-px h-3.5 w-3.5 shrink-0" />
      <span>{text}</span>
    </p>
  );
}

/** Mercados em tabela: cada número tem a sua coluna com nome. */
interface MarketRow {
  key: string;
  /** Texto curto dentro do grupo ("Mais de 2.5"). */
  label: string;
  /** Nome completo para a múltipla e para a Previsão #1. */
  full: string;
  /** Probabilidade final (modelo + mercado). */
  q: number;
  odd?: number;
  /** Emblema da equipa quando o mercado é dela. */
  logo?: string;
  /** Só o modelo; mercado sem margem; confiança 0–100 e ¼ de Kelly (preenchidos depois pelo motor). */
  model?: number;
  market?: number | null;
  conf?: number;
  tier?: Tier;
  kelly?: number;
}
interface MarketGroup {
  title: string;
  /** Média esperada mostrada ao lado do título (cantos, cartões, golos). */
  mean?: number;
  meanLabel?: string;
  rows: MarketRow[];
  /** Sem estatísticas suficientes para este mercado. */
  empty?: boolean;
}

type Exp = Partial<Record<string, [number, number]>>;
const LINES = (xs: number[], prefix: string, exp: Exp, bo: Record<string, number>, metricName: string, disp?: Disp) =>
  xs.flatMap((line) =>
    [true, false].map((over) => {
      const key = lineMarket(prefix, over, line);
      return { key, label: `${over ? 'Mais' : 'Menos'} de ${line}`, full: marketLabel(key), q: lineProbability(key, exp, disp) ?? 0, odd: bo[key], metricName };
    }),
  );

/** Linhas à volta da média esperada (ex.: média 9.8 → 8.5, 9.5, 10.5). */
const around = (mean: number) => {
  const c = Math.floor(mean) + 0.5;
  return [c - 1, c, c + 1].filter((x) => x > 0);
};

/** Tabela de mercados do jogo: resultado, golos (total, por equipa e por parte), ambas marcam, cantos e cartões (jogo, equipa, parte, handicap). */
function marketGroups(f: Fixture, pred: ReturnType<typeof predict>, exp: Exp, bo: Record<string, number>, disp?: Disp, timing?: Timing | null): MarketGroup[] {
  const H = f.teams.home;
  const A = f.teams.away;
  const xg = exp.goals!;
  const out: MarketGroup[] = [
    {
      title: 'Resultado',
      rows: (['home', 'draw', 'away'] as const).map((k) => ({
        key: k,
        label: k === 'draw' ? 'Empate' : `Vitória ${f.teams[k].name}`,
        full: k === 'draw' ? 'Empate' : `Vitória ${f.teams[k].name}`,
        q: prob(pred, k),
        odd: bo[k],
        logo: k === 'draw' ? undefined : f.teams[k].logo,
      })),
    },
    { title: 'Golos', mean: xg[0] + xg[1], rows: LINES([1.5, 2.5, 3.5], '', exp, bo, 'golos').map((r) => ({ ...r, q: prob(pred, r.key) })) },
    { title: `Golos ${f.teams.home.name}`, mean: xg[0], rows: LINES([0.5, 1.5, 2.5], 'home', exp, bo, 'golos').map((r) => ({ ...r, q: pred.p[r.key] ?? r.q, full: `${f.teams.home.name}: ${r.label.toLowerCase()} golos`, logo: f.teams.home.logo })) },
    { title: `Golos ${f.teams.away.name}`, mean: xg[1], rows: LINES([0.5, 1.5, 2.5], 'away', exp, bo, 'golos').map((r) => ({ ...r, q: pred.p[r.key] ?? r.q, full: `${f.teams.away.name}: ${r.label.toLowerCase()} golos`, logo: f.teams.away.logo })) },
    { title: 'Ambas marcam', rows: [{ key: 'btts_yes', label: 'Sim', full: 'Ambas marcam — Sim', q: prob(pred, 'btts_yes'), odd: bo.btts_yes }] },
  ];
  if (exp.h2) out.push({ title: 'Golos na 2ª parte', mean: exp.h2[0] + exp.h2[1], rows: LINES([0.5, 1.5, 2.5], 'h2', exp, bo, 'golos') });
  // Quem marca em cada parte e golo no fim do jogo (os últimos 15' têm ~21% dos golos; com minutos, a parte de cada lado).
  const scores = (k: string, label: string, logo?: string) => ({ key: k, label, full: label, q: lineProbability(k, exp) ?? 0, odd: bo[k], logo });
  out.push({
    title: 'Golos por parte',
    rows: [
      ...(exp.h1
        ? [
            scores('h1home_over_0_5', `${H.name} marca na 1ª parte`, H.logo),
            scores('h1away_over_0_5', `${A.name} marca na 1ª parte`, A.logo),
            scores('h2home_over_0_5', `${H.name} marca na 2ª parte`, H.logo),
            scores('h2away_over_0_5', `${A.name} marca na 2ª parte`, A.logo),
          ]
        : []),
      { key: 'goal_76', label: 'Golo depois do minuto 75', full: 'Golo depois do minuto 75', q: 1 - Math.exp(-(xg[0] * shareBetween(75, 90, timing?.home) + xg[1] * shareBetween(75, 90, timing?.away))), odd: bo.goal_76 },
    ],
  });

  const count = (metric: 'corners' | 'cards', title: string) => {
    const pre = metric === 'corners' ? ['corners', 'hcorners', 'acorners', 'corners1h', 'corners2h'] : ['cards', 'hcards', 'acards', 'cards1h', 'cards2h'];
    const e = exp[metric];
    if (!e) {
      out.push({ title, rows: [], empty: true });
      return;
    }
    const team = (i: 0 | 1, prefix: string) => {
      const t = i ? A : H;
      return { title: `${title} ${t.name}`, mean: e[i], rows: LINES(around(e[i]), prefix, exp, bo, title, disp).map((r) => ({ ...r, full: `${t.name}: ${r.label.toLowerCase()} ${title.toLowerCase()}`, logo: t.logo })) };
    };
    const half = (prefix: string, which: string) => {
      const h = exp[prefix];
      return h ? [{ title: `${title} ${which}`, mean: h[0] + h[1], rows: LINES(around(h[0] + h[1]), prefix, exp, bo, title, disp) }] : [];
    };
    out.push(
      { title, mean: e[0] + e[1], rows: LINES(around(e[0] + e[1]), pre[0], exp, bo, title, disp) },
      team(0, pre[1]),
      team(1, pre[2]),
      ...half(pre[3], '1ª parte'),
      ...half(pre[4], '2ª parte'),
    );
    // Handicap: linha central perto da diferença esperada e uma para cada lado.
    const d = e[0] - e[1];
    const h0 = -Math.round(d) + 0.5;
    const rows = [h0 - 1, h0, h0 + 1].flatMap((h) =>
      (['home', 'away'] as const).map((side) => {
        const hh = side === 'home' ? h : -h;
        const key = countHcapKey(metric, side, hh);
        const t = f.teams[side];
        const label = `${t.name} ${hh > 0 ? '+' : ''}${hh}`;
        return { key, label, full: `Handicap de ${title.toLowerCase()}: ${label}`, q: countHcapProb(metric, side, hh, exp, disp) ?? 0, odd: bo[key], logo: t.logo };
      }),
    );
    out.push({ title: `Handicap de ${title.toLowerCase()}`, mean: d, meanLabel: 'diferença esperada', rows });
  };
  count('corners', 'Cantos');
  count('cards', 'Cartões');
  return out;
}

/** P(total ≤ k) dos golos a partir das linhas da previsão (já calibradas). */
const goalCdf = (pred: ReturnType<typeof predict>) => (k: number) => (k < 0 ? 0 : k > 4 ? 1 : Math.max(0, 1 - (pred.p[`over_${k}_5`] ?? 0)));

/** Linhas asiáticas (inteiras e de quarto) de golos e cantos: só a odd justa, para comparar com a casa. */
const PINNACLE = 4;

/**
 * Comparação com a Pinnacle (a casa de referência: margens baixas e aceita apostadores profissionais, por isso a odd
 * dela sem margem é a melhor estimativa pública da probabilidade real). Só pede as odds dela ao carregar no botão
 * (1 pedido, cache de 1h no servidor). Mostra onde o modelo discorda dela e onde a odd da tua casa tem valor contra ela.
 */
function SharpCheck({ fixture, pred, exp, disp, bo, book, started }: { fixture: number; pred: ReturnType<typeof predict>; exp?: Exp; disp?: Disp; bo: Record<string, number>; book: string; started: boolean }) {
  const [on, setOn] = useState(false);
  const pin = useAsync(() => (on ? fixtureOdds(fixture, PINNACLE) : Promise.resolve(null)), [on, fixture]);
  const po = marketOdds(pin.data?.response[0]);
  const fair = devig(po);
  const rows = Object.keys(fair)
    .map((k) => {
      const model = pred.p[k] ?? (exp ? lineProbability(k, exp, disp) : null);
      const mine = bo[k];
      return { k, sharp: fair[k], model, pOdd: po[k], mine, value: mine ? mine * fair[k] - 1 : null, gap: model != null ? model - fair[k] : null };
    })
    .filter((x) => x.model != null || x.value != null)
    .sort((a, b) => (b.value ?? -1) - (a.value ?? -1) || Math.abs(b.gap ?? 0) - Math.abs(a.gap ?? 0))
    .slice(0, 14);
  const far = rows.filter((x) => x.gap != null && Math.abs(x.gap) >= 0.08);

  return (
    <div>
      <p className="eyebrow mb-2">Modelo vs Pinnacle</p>
      {!on ? (
        <button onClick={() => setOn(true)} className="btn-ghost min-h-[44px] w-full justify-center text-sm">
          <Icon name="compass" className="h-4 w-4" />
          Comparar com a Pinnacle {started ? '(odds de fecho)' : ''}
        </button>
      ) : pin.loading ? (
        <Skeleton className="h-32" />
      ) : !rows.length ? (
        <p className="rounded-xl border border-line px-3 py-3 text-xs text-sub">A Pinnacle não tem odds para este jogo na API.</p>
      ) : (
        <div className="overflow-hidden rounded-xl border border-line">
          {far.length > 0 && (
            <p className="flex gap-2 border-b border-line bg-loss-soft px-3 py-2 text-xs leading-relaxed text-sub">
              <Icon name="alert" className="mt-0.5 h-4 w-4 shrink-0 text-loss" />
              <span>
                O modelo afasta-se 8 pontos ou mais da Pinnacle em {far.length} {far.length === 1 ? 'mercado' : 'mercados'}. Quando isso acontece, quem costuma estar errado é o
                modelo (falta de informação: lesões, onzes, motivação). Confirma antes de apostar.
              </span>
            </p>
          )}
          <div className="grid grid-cols-[1fr_58px_58px_64px] gap-2 border-b border-line bg-white/[0.02] px-3 py-2 text-[10px] font-semibold uppercase tracking-wider text-dim">
            <span>Mercado</span>
            <span className="text-right">Modelo</span>
            <span className="text-right">Pinnacle</span>
            <span className="text-right" title={`Odd de ${book} × probabilidade sem margem da Pinnacle − 1`}>
              Valor
            </span>
          </div>
          <ul className="divide-y divide-line">
            {rows.map((x) => (
              <li key={x.k} className="grid grid-cols-[1fr_58px_58px_64px] items-center gap-2 px-3 py-1.5 text-xs">
                <span className="min-w-0 truncate font-medium">{MARKET_LABEL[x.k] ?? marketLabel(x.k)}</span>
                <span className={`nums text-right ${x.gap != null && Math.abs(x.gap) >= 0.08 ? 'font-semibold text-loss' : 'text-sub'}`}>{x.model != null ? plainPct(x.model * 100) : '—'}</span>
                <span className="nums text-right text-sub" title={`@${fmtOdd(x.pOdd)} com margem`}>
                  {plainPct(x.sharp * 100)}
                </span>
                <span className={`nums text-right ${x.value != null && x.value >= 0.02 ? 'font-semibold text-win' : 'text-dim'}`} title={x.mine ? `${book} @${fmtOdd(x.mine)} · Pinnacle @${fmtOdd(x.pOdd)}` : undefined}>
                  {x.value != null ? `${x.value >= 0 ? '+' : ''}${plainPct(x.value * 100)}` : '—'}
                </span>
              </li>
            ))}
          </ul>
          <p className="border-t border-line px-3 py-2 text-[11px] leading-relaxed text-dim">
            Valor a verde: a odd de {book} paga mais do que a probabilidade da Pinnacle sem margem (≥ 2%). Odd com valor contra a Pinnacle é o sinal mais fiável que há, mesmo
            sem o modelo.{' '}
            {(() => {
              const better = rows.filter((x) => x.mine && x.pOdd > x.mine).length;
              return better ? `A Pinnacle paga mais em ${better} destes mercados: vale a pena comparar casas.` : '';
            })()}
          </p>
        </div>
      )}
    </div>
  );
}

function AsianLines({ pred, exp, disp }: { pred: ReturnType<typeof predict>; exp: Exp; disp?: Disp }) {
  const tables: { title: string; mean: number; cdf: (k: number) => number; max: number }[] = [];
  const g = exp.goals!;
  tables.push({ title: 'Golos', mean: g[0] + g[1], cdf: goalCdf(pred), max: 4.25 });
  const c = exp.corners;
  const dist = c ? countDist('corners', 'total', exp, disp) : null;
  if (c && dist) {
    const cum = dist.reduce<number[]>((acc, x) => [...acc, (acc[acc.length - 1] ?? 0) + x], []);
    tables.push({ title: 'Cantos', mean: c[0] + c[1], cdf: (k) => (k < 0 ? 0 : cum[Math.min(k, cum.length - 1)]), max: 30 });
  }
  const linesAround = (mean: number, max: number) => {
    const out: number[] = [];
    for (let x = Math.floor(mean) - 1; x <= Math.floor(mean) + 1.5; x += 0.25) if (x > 0.5 && x <= max && x % 1 !== 0.5 && Math.abs(x - mean) <= 1.1) out.push(x);
    return out;
  };
  return (
    <div>
      <p className="eyebrow mb-2">Linhas asiáticas</p>
      <div className="grid gap-3 sm:grid-cols-2">
        {tables.map((t) => (
          <div key={t.title} className="overflow-hidden rounded-xl border border-line">
            <div className="grid grid-cols-[1fr_72px_72px] gap-2 border-b border-line bg-white/[0.02] px-3 py-2 text-[10px] font-semibold uppercase tracking-wider text-dim">
              <span>{t.title}</span>
              <span className="text-right">Mais</span>
              <span className="text-right">Menos</span>
            </div>
            <ul className="divide-y divide-line">
              {linesAround(t.mean, t.max).map((line) => {
                const o = asianFair(t.cdf, line, true);
                const u = asianFair(t.cdf, line, false);
                return (
                  <li key={line} className="grid grid-cols-[1fr_72px_72px] items-center gap-2 px-3 py-1.5 text-xs">
                    <span className="nums font-medium">{line.toFixed(2).replace(/0$/, '').replace(/\.0$/, '')}</span>
                    <span className="nums text-right text-sub">{fmtOdd(o.odd)}</span>
                    <span className="nums text-right text-sub">{fmtOdd(u.odd)}</span>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </div>
      <p className="mt-2 text-[11px] text-dim">
        Odds justas (sem margem). Linha inteira: devolução se acertar em cheio. Quarto (ex. 2.25): metade em 2 e metade em 2.5, por isso pode ganhar ou perder só metade. Se a casa paga mais do que isto, há valor.
      </p>
    </div>
  );
}

/** O que mexeu nas médias de cantos e cartões deste jogo (pressão ofensiva, árbitro, confronto, equilíbrio). */
function ModelWhy({ f, why }: { f: Fixture; why: Insight }) {
  const c = why.corners;
  const k = why.cards;
  const t = why.timing;
  if (!c && !k && !t) return null;
  const n = (x: number) => x.toFixed(1);
  const pct = (a: number, b: number) => {
    const d = (a / b - 1) * 100;
    return `${d >= 0 ? '+' : ''}${d.toFixed(0)}%`;
  };
  const tot = (p: [number, number]) => p[0] + p[1];
  return (
    <div className="rounded-xl border border-line bg-white/[0.02] p-3">
      <p className="eyebrow mb-2 flex items-center gap-1.5">
        <Icon name="compass" className="h-3.5 w-3.5" /> Porque estes números
      </p>
      <ul className="space-y-2 text-xs text-sub">
        {c && (
          <li className="flex gap-2">
            <CornerGlyph size={15} />
            <span>
              <b className="font-semibold text-fg">Cantos {n(tot(c.final))}</b>
              {c.pressure ? (
                <>
                  {' '}
                  · médias das equipas {n(tot(c.base))}, volume de ataque previsto aponta para {n(tot(c.pressure))}.{' '}
                  {(['home', 'away'] as const).map((side, i) => {
                    const ch = c.final[i] / c.base[i];
                    return Math.abs(ch - 1) >= 0.06 ? (
                      <span key={side}>
                        {f.teams[side].name} {pct(c.final[i], c.base[i])}
                        {ch > 1 ? ' (vai rematar mais do que costuma: mais cantos)' : ' (menos ataque do que a média dela)'}.{' '}
                      </span>
                    ) : null;
                  })}
                </>
              ) : (
                ' · só as médias das equipas (sem remates suficientes nesta liga).'
              )}
            </span>
          </li>
        )}
        {k && (
          <li className="flex gap-2">
            <CardGlyph size={15} />
            <span>
              <b className="font-semibold text-fg">Cartões {n(tot(k.final))}</b> · médias das equipas {n(k.base)}
              {k.ref ? (
                <>
                  , árbitro {f.fixture.referee?.split(',')[0]} com {n(k.ref.avg)} por jogo ({k.ref.games} jogos)
                </>
              ) : f.fixture.referee ? (
                <>, árbitro {f.fixture.referee.split(',')[0]} ainda com menos de 5 jogos (não conta)</>
              ) : (
                ', árbitro ainda não nomeado'
              )}
              {k.h2h && (
                <>
                  , confronto desta época {n(k.h2h.avg)} ({k.h2h.games} {k.h2h.games === 1 ? 'jogo' : 'jogos'})
                </>
              )}
              {k.close >= 0.85 ? ', jogo equilibrado (mais faltas)' : k.close <= 0.45 ? ', jogo desequilibrado (menos faltas)' : ''}.
            </span>
          </li>
        )}
        {t && (
          <li className="flex gap-2">
            <Icon name="clock" className="h-[15px] w-[15px] shrink-0" />
            <span>
              <b className="font-semibold text-fg">Golos no tempo</b> · na 1ª parte {f.teams.home.name} {plainPct(t.h1[0] * 100)}, {f.teams.away.name} {plainPct(t.h1[1] * 100)} dos golos de cada um (liga{' '}
              {plainPct(t.league.h1 * 100)}); depois do 75' {plainPct(t.late[0] * 100)} e {plainPct(t.late[1] * 100)} (liga {plainPct(t.league.late * 100)}). Do minuto de{' '}
              {t.n[0]} e {t.n[1]} golos (marcados por quem ataca e sofridos por quem defende), puxados para a liga.
            </span>
          </li>
        )}
      </ul>
      {(c || k) && (
        <p className="mt-2 text-[11px] text-dim">
          Cantos e cartões com binomial negativa (variam mais do que um Poisson): dispersão desta liga r = {why.disp.corners?.toFixed(0) ?? '—'} nos cantos e {why.disp.cards?.toFixed(0) ?? '—'} nos cartões (menor = mais imprevisível).
        </p>
      )}
    </div>
  );
}

function Markets({ groups, book, statsLoading }: { groups: MarketGroup[]; book: string; statsLoading: boolean }) {
  const hasOdds = groups.some((g) => g.rows.some((r) => r.odd));
  const cols = hasOdds ? 'grid-cols-[minmax(0,1fr)_112px_56px_56px_60px]' : 'grid-cols-[minmax(0,1fr)_112px_56px]';
  return (
    <div>
      <p className="eyebrow mb-2">Mercados</p>
      <div className="overflow-x-auto rounded-xl border border-line">
        <div className="min-w-[364px]">
          <div className={`grid ${cols} items-center gap-3 border-b border-line bg-white/[0.02] px-3 py-2 text-[10px] font-semibold uppercase tracking-wider text-dim`}>
            <span>Mercado</span>
            <span>Probabilidade</span>
            <span className="text-right" title="A odd correta para a probabilidade final (1 ÷ probabilidade). Não é a odd da casa.">
              Justa
            </span>
            {hasOdds && <span className="truncate text-right">{book}</span>}
            {hasOdds && (
              <span className="text-right" title="Quanto a odd da casa paga acima da justa">
                Valor
              </span>
            )}
          </div>
          {groups.map((g) => (
            <div key={g.title} className="border-b border-line last:border-b-0">
              <p className="flex items-center justify-between gap-2 bg-white/[0.03] px-3 py-1.5 text-[11px] font-bold text-sub">
                <span className="truncate">{g.title}</span>
                {g.mean != null && <span className="nums shrink-0 font-medium text-dim">{g.meanLabel ?? 'média esperada'} {g.mean.toFixed(1)}</span>}
              </p>
              {g.empty ? (
                <p className="px-3 py-2.5 text-xs text-dim">{statsLoading ? 'A carregar estatísticas…' : 'Ainda sem jogos com estatísticas suficientes nesta liga.'}</p>
              ) : (
                <ul className="divide-y divide-line">
                  {g.rows.map((r) => {
                    const v = r.q * 100;
                    const value = r.odd ? r.q * r.odd - 1 : null;
                    return (
                      <li
                        key={r.key}
                        className={`grid ${cols} items-center gap-3 px-3 py-2 text-xs`}
                        title={r.model != null ? `Modelo ${plainPct(r.model * 100)}${r.market != null ? ` · Mercado ${plainPct(r.market * 100)}` : ''}${r.conf != null ? ` · Confiança ${r.conf}` : ''}` : undefined}
                      >
                        <span className="truncate font-medium">{r.label}</span>
                        <span className="flex items-center gap-3">
                          <span className="nums w-9 shrink-0 font-semibold">{plainPct(v)}</span>
                          <span className="min-w-0 flex-1">
                            <Meter value={v} tone={v >= 65 ? 'bg-win' : v >= 45 ? 'bg-amber' : 'bg-white/30'} />
                          </span>
                        </span>
                        <span className="nums text-right text-sub">{fmtOdd(fairOdd(r.q))}</span>
                        {hasOdds && <span className="nums text-right font-semibold">{r.odd ? fmtOdd(r.odd) : <span className="text-dim">—</span>}</span>}
                        {hasOdds && (
                          <span className="text-right">
                            {value == null ? (
                              <span className="text-dim">—</span>
                            ) : value > 0 ? (
                              <span className="nums rounded-full bg-win-soft px-1.5 py-0.5 text-[11px] font-bold text-win">+{plainPct(value * 100)}</span>
                            ) : (
                              <span className="nums text-[11px] text-dim">{plainPct(value * 100)}</span>
                            )}
                          </span>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          ))}
        </div>
      </div>
      <p className="mt-2 text-[11px] text-dim">
        <b className="font-semibold text-sub">Probabilidade</b>: o modelo Dixon-Coles misturado com o preço do mercado sem margem, quando a casa cota o mercado completo (passa o rato por cima para ver os dois). <b className="font-semibold text-sub">Justa</b>: 1 ÷ probabilidade, não a odd da casa.{hasOdds && <> <b className="font-semibold text-sub">Valor</b>: quanto a odd da {book} paga acima da justa (verde = vale a pena).</>}
      </p>
    </div>
  );
}

const STAT_LABEL: Record<string, string> = {
  'Shots on Goal': 'Remates à baliza',
  'Shots off Goal': 'Remates para fora',
  'Total Shots': 'Remates totais',
  'Blocked Shots': 'Remates bloqueados',
  'Shots insidebox': 'Remates dentro da área',
  'Shots outsidebox': 'Remates fora da área',
  Fouls: 'Faltas',
  'Corner Kicks': 'Cantos',
  Offsides: 'Foras de jogo',
  'Ball Possession': 'Posse de bola',
  'Yellow Cards': 'Cartões amarelos',
  'Red Cards': 'Cartões vermelhos',
  'Goalkeeper Saves': 'Defesas do guarda-redes',
  'Total passes': 'Passes totais',
  'Passes accurate': 'Passes certos',
  'Passes %': 'Precisão de passe',
  expected_goals: 'Golos esperados (xG)',
  goals_prevented: 'Golos evitados',
  big_chance: 'Grandes oportunidades',
  shots_woodwork: 'Bolas no ferro',
  touches_opp_box: 'Toques na área adversária',
};

type TeamStats = NonNullable<Fixture['statistics']>[number];
type HalfStats = TeamStats & { statistics_1h?: TeamStats['statistics']; statistics_2h?: TeamStats['statistics'] };

function Stats({ f, half, fm }: { f: Fixture; half: Half; fm?: FmMatch }) {
  // As estatísticas por parte vêm de outro endpoint: só se pede quando se escolhe uma parte (e fica em cache).
  const byHalf = useAsync(
    () => (half === 'all' ? Promise.resolve(null) : football<HalfStats>('fixtures/statistics', { fixture: f.fixture.id, half: 'true' })),
    [f.fixture.id, half !== 'all'],
  );
  if (half !== 'all') {
    if (byHalf.loading)
      return (
        <div className="space-y-3.5" role="status" aria-label="A carregar estatísticas">
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <Skeleton key={i} className="h-7" />
          ))}
        </div>
      );
    const rows = byHalf.data?.response ?? [];
    const pick = (r?: HalfStats) => r && { ...r, statistics: (half === '1' ? r.statistics_1h : r.statistics_2h) ?? [] };
    let h = pick(rows.find((r) => r.team.id === f.teams.home.id));
    let a = pick(rows.find((r) => r.team.id === f.teams.away.id));
    // Sem estatísticas por parte no detalhe: usam-se as das tendências da Sportmonks.
    const fmHalf = fm && fmStatistics(half === '1' ? fm.stats.h1 : fm.stats.h2, f);
    if (!(h?.statistics.length && a?.statistics.length) && fmHalf) [h, a] = fmHalf;
    return (
      <>
        <ApiNotice error={byHalf.data?.error} stale={byHalf.data?.stale} />
        {h?.statistics.length && a?.statistics.length ? (
          <StatBars f={f} h={h} a={a} />
        ) : (
          <EmptyState icon="chart" title={`Sem estatísticas da ${half}ª parte`}>
            {half === '2' && f.fixture.status.short === '1H'
              ? 'A 2ª parte ainda não começou.'
              : 'A API só tem estatísticas por parte para alguns jogos (a partir da época 2024).'}
          </EmptyState>
        )}
      </>
    );
  }
  const [h, a] = f.statistics ?? [];
  if (!h || !a) return <EmptyState icon="chart" title="Estatísticas ainda não disponíveis" />;
  return <StatBars f={f} h={h} a={a} />;
}

function StatBars({ f, h, a }: { f: Fixture; h: TeamStats; a: TeamStats }) {
  return (
    <div>
      <div className="mb-4 flex items-center justify-between text-xs font-semibold">
        <span className="flex items-center gap-2">
          <span className="h-2 w-2 rounded-full bg-amber" />
          <Crest src={f.teams.home.logo} size="xs" /> {f.teams.home.name}
        </span>
        <span className="flex items-center gap-2">
          {f.teams.away.name} <Crest src={f.teams.away.logo} size="xs" />
          <span className="h-2 w-2 rounded-full bg-wait" />
        </span>
      </div>
      <ul className="space-y-3.5">
        {h.statistics.map((s) => {
          const hv = s.value ?? 0;
          const av = a.statistics.find((x) => x.type === s.type)?.value ?? 0;
          const hn = parseFloat(String(hv)) || 0;
          const an = parseFloat(String(av)) || 0;
          const share = hn + an ? (hn / (hn + an)) * 100 : 50;
          return (
            <li key={s.type}>
              <div className="mb-1.5 flex justify-between text-xs">
                <span className={`nums font-bold ${hn > an ? 'text-amber' : ''}`}>{String(hv)}</span>
                <span className="text-sub">{STAT_LABEL[s.type] ?? s.type}</span>
                <span className={`nums font-bold ${an > hn ? 'text-wait' : ''}`}>{String(av)}</span>
              </div>
              <div className="flex h-1.5 gap-1">
                <div className="flex flex-1 justify-end overflow-hidden rounded-full bg-white/[0.06]">
                  <div className="h-full rounded-full bg-amber" style={{ width: `${share}%` }} />
                </div>
                <div className="flex-1 overflow-hidden rounded-full bg-white/[0.06]">
                  <div className="h-full rounded-full bg-wait" style={{ width: `${100 - share}%` }} />
                </div>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** Árbitro do jogo: média de cartões na época, face à da liga, e o que deu a cada uma destas equipas. */
function RefereeCard({ f }: { f: Fixture }) {
  const res = useAsync(() => leagueReferees(f.league.id), [f.league.id]);
  const all = res.data?.response ?? [];
  const ref = res.data ? findReferee(all, f.fixture.referee) : undefined;
  // Cada jogo tem um árbitro: a soma dos jogos de todos é a da liga.
  const played = all.reduce((a, r) => a + r.games, 0);
  const leagueAvg = played ? all.reduce((a, r) => a + r.yellow + r.red, 0) / played : 0;
  const diff = ref && leagueAvg ? cardsPerGame(ref) / leagueAvg - 1 : 0;
  if (res.loading) return <Skeleton className="mt-5 h-24 rounded-xl" />;
  return (
    <div className="mt-5 rounded-xl border border-line bg-white/[0.02] p-4">
      <p className="eyebrow mb-3 flex items-center gap-1.5">
        <Icon name="users" className="h-3.5 w-3.5" /> Árbitro · {ref?.name ?? f.fixture.referee}
      </p>
      {!ref ? (
        <p className="text-xs text-dim">{res.data?.error ? 'Não foi possível carregar os cartões do árbitro.' : 'Ainda sem jogos desta época com este árbitro nesta competição.'}</p>
      ) : (
        <>
          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="rounded-lg bg-white/[0.03] px-2 py-2">
              <p className="text-[11px] font-bold text-dim">Cartões / jogo</p>
              <p className={`nums mt-0.5 text-lg font-bold ${cardsPerGame(ref) >= 5 ? 'text-amber' : ''}`}>{cardsPerGame(ref).toFixed(1)}</p>
            </div>
            <div className="rounded-lg bg-white/[0.03] px-2 py-2">
              <p className="flex items-center justify-center gap-1 text-[11px] font-bold text-dim">
                <span className="h-3 w-2 rounded-[2px] bg-[#FFD43B]" /> Amarelos
              </p>
              <p className="nums mt-0.5 text-lg font-bold">{(ref.yellow / ref.games).toFixed(1)}</p>
            </div>
            <div className="rounded-lg bg-white/[0.03] px-2 py-2">
              <p className="flex items-center justify-center gap-1 text-[11px] font-bold text-dim">
                <span className="h-3 w-2 rounded-[2px] bg-loss" /> Vermelhos
              </p>
              <p className="nums mt-0.5 text-lg font-bold">{(ref.red / ref.games).toFixed(2)}</p>
            </div>
          </div>
          <p className="mt-3 text-xs text-sub">
            {ref.games} {ref.games === 1 ? 'jogo apitado' : 'jogos apitados'} nesta época · {ref.yellow} amarelos e {ref.red} vermelhos
          </p>
          {leagueAvg > 0 && (
            <p className="nums mt-1 text-xs text-sub">
              Média da liga <b className="text-fg">{leagueAvg.toFixed(1)}</b> por jogo
              {ref.games >= 5 &&
                (Math.abs(diff) < 0.1 ? (
                  ' · em linha com a média'
                ) : (
                  <>
                    {' · '}
                    <b className={diff > 0 ? 'text-amber' : 'text-fg'}>
                      {Math.round(Math.abs(diff) * 100)}% {diff > 0 ? 'mais' : 'menos'}
                    </b>{' '}
                    cartões do que a média
                  </>
                ))}
            </p>
          )}
          <ul className="mt-2 space-y-1 text-xs text-sub">
            {(['home', 'away'] as const).map((s) => {
              const t = ref.teams[f.teams[s].id];
              return (
                <li key={s} className="flex items-center gap-2">
                  <Crest src={f.teams[s].logo} size="xs" />
                  <span className="min-w-0 truncate">{f.teams[s].name}</span>
                  {t ? (
                    <span className="nums ml-auto inline-flex items-center gap-1.5">
                      {t.games} {t.games === 1 ? 'jogo' : 'jogos'} com ele ·
                      <span className="inline-flex items-center gap-1" aria-label={`${t.yellow} amarelos`}>
                        {t.yellow}
                        <span className="h-3 w-2 rounded-[2px] bg-[#FFD43B]" />
                      </span>
                      <span className="inline-flex items-center gap-1" aria-label={`${t.red} vermelhos`}>
                        {t.red}
                        <span className="h-3 w-2 rounded-[2px] bg-loss" />
                      </span>
                    </span>
                  ) : (
                    <span className="ml-auto text-dim">ainda não o teve esta época</span>
                  )}
                </li>
              );
            })}
          </ul>
          {ref.games < 5 && <p className="mt-2 text-[11px] text-dim">Amostra pequena: trata a média com cautela.</p>}
        </>
      )}
    </div>
  );
}
