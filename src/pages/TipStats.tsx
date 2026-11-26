// Desempenho das tips da Previsão: o que o modelo sugeriu, como acabou e quanto dava com a mesma stake em tudo.
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Icon, type IconName } from '../components/Icon';
import { MarketIcon } from '../components/MarketIcon';
import { espnMomentum } from '../components/Momentum';
import { Stat } from '../components/Stat';
import { halfCorners } from '../components/TipHistory';
import { CardHeader, ClearFilters, EmptyState, PageHeader, Segmented } from '../components/ui';
import { useFilter } from '../lib/persist';
import { useData } from '../context/DataContext';
import { baseWeight, defaultWeight, devig, FAMILIES, FAMILY_NAME, learnedWeights, type Family } from '../lib/engine';
import { ledgerSummary, loadLearnedWeights } from '../lib/ledger';
import { useAsync } from '../lib/useAsync';
import { football, isFinished, type Fixture } from '../lib/football';
import { fixtureOdds, marketOdds, useBookmaker } from '../lib/odds';
import { odd as fmtOdd, money, pct, plainPct, signed, toneOf } from '../lib/format';
import { PRE_SOURCES, tipLog, useAllTipLogs, VOIDED, type FixtureLog, type LoggedTip, type Outcome, type TipMeta, type TipSource } from '../lib/tipLog';

const SOURCE: Record<TipSource, string> = {
  pre: 'Previsão #1',
  value: 'Value Bets',
  hardcore: 'Hardcore pré-jogo',
  live: 'Ao vivo',
  'live-risk': 'Ao vivo · arrisca',
  ladder: 'Golo até ao minuto',
  'hardcore-live': 'Hardcore ao vivo',
  scorer: 'Marcador',
  yellow: 'Cartão amarelo',
  'hardcore-players': 'Hardcore jogadores',
  ia: 'IA ao vivo',
  'ia-pre': 'IA pré-jogo',
  'ia-force': 'IA mercado forçado',
};
/** Quem deu a tip: o motor (modelo + mercado) ou a IA. Cada um com os seus filtros. */
type Engine = 'motor' | 'ia';
const IA_SOURCES: TipSource[] = ['ia-pre', 'ia', 'ia-force'];
const MOTOR_SOURCES = (Object.keys(SOURCE) as TipSource[]).filter((s) => !IA_SOURCES.includes(s));
type View = 'all' | 'pre' | 'live' | 'players' | 'hardcore' | 'force';
const VIEWS: Record<Engine, { value: View; label: string; src: TipSource[] }[]> = {
  motor: [
    { value: 'all', label: 'Todas', src: MOTOR_SOURCES },
    { value: 'pre', label: 'Pré-jogo', src: ['pre', 'hardcore', 'value'] },
    { value: 'live', label: 'Ao vivo', src: ['live', 'live-risk', 'ladder', 'hardcore-live'] },
    { value: 'players', label: 'Jogadores', src: ['scorer', 'yellow', 'hardcore-players'] },
    { value: 'hardcore', label: 'Hardcore', src: ['hardcore', 'hardcore-live', 'hardcore-players'] },
  ],
  ia: [
    { value: 'all', label: 'Todas', src: IA_SOURCES },
    { value: 'pre', label: 'Pré-jogo', src: ['ia-pre'] },
    { value: 'live', label: 'Ao vivo', src: ['ia'] },
    { value: 'force', label: 'Mercado forçado', src: ['ia-force'] },
  ],
};
const viewOf = (engine: Engine, view: View) => VIEWS[engine].find((v) => v.value === view) ?? VIEWS[engine][0];
const PERIODS = [
  { value: 7, label: '7 dias' },
  { value: 30, label: '30 dias' },
  { value: 90, label: '90 dias' },
  { value: 180, label: 'Tudo' },
];
const PROB_BANDS: [number, number, string][] = [
  [0, 0.3, 'Menos de 30%'],
  [0.3, 0.5, '30–49%'],
  [0.5, 0.7, '50–69%'],
  [0.7, 0.85, '70–84%'],
  [0.85, 1.01, '85% ou mais'],
];
const ODD_BANDS: [number, number, string][] = [
  [1, 1.5, '1.00–1.49'],
  [1.5, 2, '1.50–1.99'],
  [2, 3, '2.00–2.99'],
  [3, 5, '3.00–4.99'],
  [5, Infinity, '5.00+'],
];
const MIN = 5; // amostra mínima para "melhor mercado"
const STAKE_KEY = 'stakely_tipstats_stake';
const SHOW = 25;

/** Família do mercado pela chave, para agrupar (Mais e Menos ficam separados: comportam-se de forma diferente). */
function marketGroup(key: string): string {
  if (key.startsWith('sc-')) return 'Marcador';
  if (key.startsWith('yc-')) return 'Amarelo a jogador';
  if (/^(home|draw|away)$/.test(key)) return 'Resultado final';
  if (/^(1X|X2|12)$/.test(key)) return 'Dupla hipótese';
  if (/^h1_(home|draw|away)$/.test(key)) return 'Resultado ao intervalo';
  if (key.startsWith('btts_')) return 'Ambas marcam';
  if (key.startsWith('next_')) return 'Próximo golo';
  if (/^(any|home|away)_\d+$/.test(key)) return 'Golo até ao minuto';
  if (key === 'goal_76') return 'Golo depois do 75\'';
  if (/^chcap_/.test(key)) return 'Handicap de cantos';
  if (/^khcap_/.test(key)) return 'Handicap de cartões';
  if (/^(h1|h2)?ah_/.test(key)) return 'Handicap asiático';
  if (/^dnb_/.test(key)) return 'Empate anula';
  const x = key.match(/^(?:(home|away|h1|h2|h1home|h1away|h2home|h2away|corners1h|corners2h|corners|hcorners|acorners|cards1h|cards2h|cards|hcards|acards|sot|hsot|asot)_)?(over|under)_/);
  if (x) {
    const base =
      {
        home: 'Golos de uma equipa',
        away: 'Golos de uma equipa',
        h1: 'Golos 1ª parte',
        h2: 'Golos 2ª parte',
        h1home: 'Golos de uma equipa por parte',
        h1away: 'Golos de uma equipa por parte',
        h2home: 'Golos de uma equipa por parte',
        h2away: 'Golos de uma equipa por parte',
        corners1h: 'Cantos 1ª parte',
        corners2h: 'Cantos 2ª parte',
        corners: 'Cantos',
        hcorners: 'Cantos de uma equipa',
        acorners: 'Cantos de uma equipa',
        cards1h: 'Cartões 1ª parte',
        cards2h: 'Cartões 2ª parte',
        cards: 'Cartões',
        hcards: 'Cartões de uma equipa',
        acards: 'Cartões de uma equipa',
        sot: 'Remates à baliza',
        hsot: 'Remates à baliza',
        asot: 'Remates à baliza',
      }[x[1] ?? ''] ?? 'Golos';
    return `${base} · ${x[2] === 'over' ? 'Mais de' : 'Menos de'}`;
  }
  return 'Outros';
}

interface Tip {
  fixture: number;
  meta?: TipMeta;
  t: LoggedTip;
  key: string;
  o: Outcome;
}

interface Group {
  key: string;
  n: number;
  won: number;
  lost: number;
  /** Probabilidade média que o modelo dava, nas liquidadas. */
  exp: number;
  /** Com odd da casa: lucro com a stake fixa, total apostado e quantas. */
  profit: number;
  staked: number;
  nOdd: number;
}

function group(key: string, list: Tip[], stake: number): Group {
  const done = list.filter((x) => x.o === 'won' || x.o === 'lost');
  const priced = done.filter((x) => x.t.odd0);
  return {
    key,
    n: list.length,
    won: done.filter((x) => x.o === 'won').length,
    lost: done.filter((x) => x.o === 'lost').length,
    exp: done.length ? done.reduce((a, x) => a + x.t.q0, 0) / done.length : 0,
    profit: priced.reduce((a, x) => a + (x.o === 'won' ? stake * (x.t.odd0! - 1) : -stake), 0),
    staked: priced.length * stake,
    nOdd: priced.length,
  };
}
const hit = (g: Group) => (g.won + g.lost ? (g.won / (g.won + g.lost)) * 100 : 0);
const roi = (g: Group) => (g.staked ? (g.profit / g.staked) * 100 : 0);

function rankBy(list: Tip[], by: (x: Tip) => string, stake: number): Group[] {
  const m = new Map<string, Tip[]>();
  for (const x of list) m.set(by(x), [...(m.get(by(x)) ?? []), x]);
  return [...m].map(([k, v]) => group(k, v, stake)).sort((a, b) => b.profit - a.profit || hit(b) - hit(a));
}

// ───────── Liquidar os jogos que acabaram sem estarem abertos ─────────

const tried = new Map<string, number>();
/**
 * Hora a partir da qual o jogo já deve ter acabado. Uma tip vista ao vivo prova que o jogo já tinha começado: conta
 * também, para um jogo remarcado que ficou guardado com a data antiga não esperar por ela.
 */
const dueAt = (fx: FixtureLog) =>
  Math.min(
    fx.meta ? fx.meta.ts * 1000 + 2 * 3600e3 : fx.at + 3 * 3600e3,
    ...Object.values(fx.tips)
      .filter((t) => t.m0 != null)
      .map((t) => t.t0 + 3 * 3600e3),
  );

/**
 * Pede cada jogo por acabar (1 pedido à API-Football por jogo, uma vez: depois fica guardado) e liquida as tips.
 * Os cantos da 1ª parte vêm dos lances da Sportmonks, que não contam para a quota da API-Football.
 */
async function settlePending(logs: Record<string, FixtureLog>, onStep: (left: number) => void) {
  const now = Date.now();
  const todo = Object.entries(logs)
    .filter(([id, fx]) => !fx.done && now > dueAt(fx) && now - (tried.get(id) ?? 0) > 10 * 60e3)
    .slice(0, 40);
  // Até 20 jogos por pedido (`ids`); se o servidor ainda não aceitar, 1 pedido por jogo (no máximo 15).
  const got = new Map<number, Fixture>();
  let batch = true;
  for (let i = 0; i < todo.length && batch; i += 20) {
    onStep(todo.length - i);
    const ids = todo.slice(i, i + 20).map(([id]) => id);
    const res = await football<Fixture>('fixtures', { ids: ids.join('-') });
    if (res.error) batch = false;
    else for (const f of res.response) got.set(f.fixture.id, f);
  }
  const list = batch ? todo : todo.slice(0, 15);
  for (let i = 0; i < list.length; i++) {
    const [id, fx] = list[i];
    onStep(list.length - i);
    tried.set(id, Date.now());
    const f = got.get(+id) ?? (batch ? undefined : (await football<Fixture>('fixtures', { id: +id })).response[0]);
    if (!f) continue;
    tipLog.meta(+id, f);
    const st = f.fixture.status.short;
    if (!isFinished(f) && !VOIDED.includes(st)) continue;
    const needHt = fx.ht == null && Object.values(fx.tips).some((t) => t.settle?.t === 'count' && t.settle.what === 'corners1h');
    if (needHt && isFinished(f)) {
      const ht = halfCorners((await espnMomentum(f)).response[0]);
      if (ht != null) tipLog.halftime(+id, ht);
    }
    tipLog.close(+id, f);
  }
  onStep(0);
}

/**
 * Odds de fecho (as últimas de pré-jogo) dos jogos já começados com tips de pré-jogo com odd: 1 pedido por jogo,
 * uma vez, no máximo 8 por visita. A API guarda as odds uns dias depois do jogo; sem elas o jogo fica marcado.
 */
async function fetchClosing(logs: Record<string, FixtureLog>, book: number) {
  const now = Date.now();
  const todo = Object.entries(logs)
    .filter(([, fx]) => {
      const kick = (fx.meta?.ts ?? Infinity) * 1000;
      return fx.clv == null && now > kick + 10 * 60e3 && now - kick < 6 * 864e5 && Object.values(fx.tips).some((t) => PRE_SOURCES.includes(t.source) && t.odd0 && t.t0 < kick - 5 * 60e3);
    })
    .slice(0, 8);
  for (const [id] of todo) {
    const res = await fixtureOdds(+id, book);
    if (res.error) return;
    const odds = marketOdds(res.response[0]);
    tipLog.closing(+id, book, odds, devig(odds));
  }
}

/** Intervalo de confiança de 95% do ROI (stake fixa): média ± 1,96 × erro-padrão do retorno por tip. */
function roiCi(rs: number[]) {
  const n = rs.length;
  if (n < 2) return null;
  const mean = rs.reduce((a, x) => a + x, 0) / n;
  const sd = Math.sqrt(rs.reduce((a, x) => a + (x - mean) ** 2, 0) / (n - 1));
  const se = sd / Math.sqrt(n);
  // Tips precisas para o ROI atual deixar de poder ser sorte (com o mesmo desvio).
  const need = mean > 0 ? Math.ceil((1.96 * sd / mean) ** 2) : null;
  return { mean, lo: mean - 1.96 * se, hi: mean + 1.96 * se, n, need };
}

/**
 * Banca simulada (100 unidades) pela ordem das tips: stake fixa de 1% da banca inicial contra ¼ de Kelly
 * (máx. 5% da banca do momento), calculado com a probabilidade e a odd que a tip tinha quando apareceu.
 */
function simulate(tips: Tip[]) {
  let flat = 100;
  let kelly = 100;
  let peakF = 100;
  let peakK = 100;
  let ddF = 0;
  let ddK = 0;
  let skipped = 0;
  for (const x of tips) {
    const o = x.t.odd0!;
    const win = x.o === 'won';
    flat += win ? o - 1 : -1;
    const f = Math.min(0.05, Math.max(0, ((x.t.q0 * o - 1) / (o - 1)) * 0.25));
    if (f <= 0) skipped++;
    const st = kelly * f;
    kelly += win ? st * (o - 1) : -st;
    peakF = Math.max(peakF, flat);
    peakK = Math.max(peakK, kelly);
    ddF = Math.max(ddF, (peakF - flat) / peakF);
    ddK = Math.max(ddK, (peakK - kelly) / peakK);
  }
  return { flat, kelly, ddF, ddK, skipped };
}

function readStake() {
  try {
    const v = Number(localStorage.getItem(STAKE_KEY));
    return v > 0 ? v : 10;
  } catch {
    return 10;
  }
}

export default function TipStats() {
  const { profile } = useData();
  const logs = useAllTipLogs();
  const book = useBookmaker();
  const [engine, setEngine] = useFilter<Engine>('tips:engine', 'motor');
  const [view, setView] = useFilter<View>('tips:view', 'all');
  const sel = viewOf(engine === 'ia' ? 'ia' : 'motor', view);
  const who = engine === 'ia' ? 'A IA' : 'O motor';
  const [days, setDays] = useFilter('tips:days', 30);
  const [stake, setStake] = useState(readStake);
  const [left, setLeft] = useState(0);
  const [all, setAll] = useState(false);
  const [synced, setSynced] = useState(false);

  useEffect(() => {
    try {
      localStorage.setItem(STAKE_KEY, String(stake));
    } catch {
      /* fica só nesta sessão */
    }
  }, [stake]);

  // Só ao abrir a página: os jogos que entretanto acabem liquidam-se na próxima visita (ou com o jogo aberto).
  useEffect(() => {
    // Primeiro junta a conta com este dispositivo, para não liquidar outra vez o que outro dispositivo já liquidou.
    void tipLog
      .ready()
      .finally(() => setSynced(true))
      .then(() => settlePending(tipLog.all(), setLeft))
      .then(() => fetchClosing(tipLog.all(), book.id));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const d = useMemo(() => {
    const src = new Set(sel.src);
    const cut = Date.now() - days * 864e5;
    // A mesma aposta no mesmo jogo conta uma vez (ex.: um mercado ao vivo que também foi a hardcore), na 1ª vez que apareceu.
    const seen = new Map<string, Tip>();
    for (const [id, fx] of Object.entries(logs))
      for (const t of Object.values(fx.tips)) {
        if (!src.has(t.source) || t.t0 < cut) continue;
        const key = t.id.slice(t.id.indexOf(':') + 1);
        const k = `${id}:${key}`;
        const old = seen.get(k);
        if (!old || t.t0 < old.t.t0) seen.set(k, { fixture: +id, meta: fx.meta, t, key, o: t.o ?? 'open' });
      }
    const tips = [...seen.values()].sort((a, b) => b.t.t0 - a.t.t0);
    const total = group('Total', tips, stake);
    const settled = tips.filter((x) => x.o === 'won' || x.o === 'lost');
    const markets = rankBy(settled, (x) => marketGroup(x.key), stake);
    const sources = rankBy(settled, (x) => SOURCE[x.t.source], stake);
    const probs = PROB_BANDS.map(([lo, hi, k]) => group(k, settled.filter((x) => x.t.q0 >= lo && x.t.q0 < hi), stake));
    const odds = ODD_BANDS.map(([lo, hi, k]) => group(k, settled.filter((x) => x.t.odd0 && x.t.odd0 >= lo && x.t.odd0 < hi), stake));
    const leagues = rankBy(settled, (x) => x.meta?.leagueName ?? 'Sem liga', stake);
    const priced = settled.filter((x) => x.t.odd0);
    const avgOdd = priced.length ? priced.reduce((a, x) => a + x.t.odd0!, 0) / priced.length : 0;
    // Sequências e queda máxima, pela ordem em que as tips apareceram.
    let cum = 0;
    let peak = 0;
    let dd = 0;
    let best = 0;
    let worst = 0;
    let cur = 0;
    for (const x of [...settled].reverse()) {
      cur = x.o === 'won' ? Math.max(cur, 0) + 1 : Math.min(cur, 0) - 1;
      best = Math.max(best, cur);
      worst = Math.min(worst, cur);
      if (!x.t.odd0) continue;
      cum += x.o === 'won' ? stake * (x.t.odd0 - 1) : -stake;
      peak = Math.max(peak, cum);
      dd = Math.max(dd, peak - cum);
    }
    // Retorno por tip com odd (stake 1), para o intervalo de confiança do ROI.
    const ci = roiCi(priced.map((x) => (x.o === 'won' ? x.t.odd0! - 1 : -1)));
    // CLV: a odd que a tip tinha contra a de fecho na mesma casa; EV no fecho = odd × prob. sem margem no fecho − 1.
    const closed = tips.filter((x) => x.t.oc && x.t.odd0 && x.o !== 'void');
    const clv = closed.length
      ? {
          n: closed.length,
          avg: closed.reduce((a, x) => a + x.t.odd0! / x.t.oc! - 1, 0) / closed.length,
          beat: closed.filter((x) => x.t.odd0! > x.t.oc!).length / closed.length,
          ev: (() => {
            const w = closed.filter((x) => x.t.pc);
            return w.length ? w.reduce((a, x) => a + x.t.odd0! * x.t.pc! - 1, 0) / w.length : null;
          })(),
        }
      : null;
    const sim = priced.length >= 5 ? simulate([...priced].reverse()) : null;
    return {
      ci,
      clv,
      sim,
      tips,
      total,
      settled,
      markets,
      sources,
      probs,
      odds,
      leagues,
      avgOdd,
      best,
      worst,
      dd,
      open: tips.filter((x) => x.o === 'open').length,
      voids: tips.filter((x) => x.o === 'void').length,
      noOdd: settled.length - priced.length,
    };
  }, [logs, sel, days, stake]);

  const header = (
    <PageHeader
      icon="chart"
      title="Tips do modelo"
      actions={<ClearFilters page="tips" />}
      subtitle="Todas as tips que a Previsão mostrou (Resumo, Ao vivo e Jogadores), como acabaram e quanto davam com a mesma stake em tudo. Guardado na tua conta (sem repetidos), até 180 dias."
    />
  );
  if (!Object.keys(logs).length)
    return (
      <div className="mx-auto max-w-[calc(24rem_+_70%)] space-y-5">
        {header}
        {!synced ? (
          <p className="flex items-center gap-2 text-xs text-sub" aria-live="polite">
            <Icon name="refresh" className="h-3.5 w-3.5 animate-spin" />A carregar as tips da tua conta…
          </p>
        ) : (
          <EmptyState
            icon="chart"
            title="Ainda não há tips guardadas"
            action={
              <Link to="/jogos" className="btn-primary">
                Ir para os jogos <Icon name="arrowRight" className="h-4 w-4" />
              </Link>
            }
          >
            Abre um jogo (ou os Value Bets) e a Previsão guarda na tua conta cada tip que mostrar. Quando o jogo acaba, ficam liquidadas sozinhas.
          </EmptyState>
        )}
      </div>
    );

  const t = d.total;
  const marketsOk = d.markets.filter((g) => g.nOdd >= MIN);
  const bestM = [...marketsOk].sort((a, b) => roi(b) - roi(a))[0];
  const worstM = [...marketsOk].sort((a, b) => roi(a) - roi(b))[0];
  const surest = d.markets.filter((g) => g.won + g.lost >= MIN).sort((a, b) => hit(b) - hit(a))[0];
  const insights: { tone: 'good' | 'bad' | 'info'; text: string }[] = [];
  if (bestM && bestM.profit > 0) insights.push({ tone: 'good', text: `Melhor mercado: "${bestM.key}", ROI ${pct(roi(bestM))} em ${bestM.nOdd} tips com odd (${signed(bestM.profit, profile)}).` });
  if (worstM && worstM !== bestM && worstM.profit < 0) insights.push({ tone: 'bad', text: `Pior mercado: "${worstM.key}", ROI ${pct(roi(worstM))} em ${worstM.nOdd} tips com odd (${signed(worstM.profit, profile)}).` });
  if (surest) insights.push({ tone: 'info', text: `Mais certeiro: "${surest.key}", ${plainPct(hit(surest))} de acerto em ${surest.won + surest.lost} tips.` });
  if (t.won + t.lost >= 10) {
    const gap = hit(t) - t.exp * 100;
    insights.push({
      tone: Math.abs(gap) <= 5 ? 'good' : gap > 0 ? 'good' : 'bad',
      text:
        Math.abs(gap) <= 5
          ? `${who} está calibrado: previa ${plainPct(t.exp * 100)} de acerto e acertou ${plainPct(hit(t))}.`
          : `${who} previa ${plainPct(t.exp * 100)} de acerto e acertou ${plainPct(hit(t))}: está ${gap > 0 ? 'a ser prudente demais' : 'otimista demais'}.`,
    });
  }
  if (d.avgOdd && t.nOdd >= MIN) {
    const priced = d.settled.filter((x) => x.t.odd0);
    const rate = (priced.filter((x) => x.o === 'won').length / priced.length) * 100;
    insights.push({
      tone: rate >= 100 / d.avgOdd ? 'good' : 'bad',
      text: `Com odd média ${fmtOdd(d.avgOdd)} é preciso ${plainPct(100 / d.avgOdd)} de acerto para empatar; as tips com odd acertaram ${plainPct(rate)}.`,
    });
  }
  if (d.ci && d.ci.lo < 0 && d.ci.hi > 0)
    insights.push({
      tone: 'info',
      text: `Amostra pequena: com ${d.ci.n} tips com odd, o ROI real pode estar entre ${pct(d.ci.lo * 100)} e ${pct(d.ci.hi * 100)}. Ainda não dá para separar sorte de mérito${
        d.ci.need ? ` (com este ROI seriam precisas ~${d.ci.need} tips)` : ''
      }.`,
    });
  if (d.clv && d.clv.n >= MIN)
    insights.push({
      tone: d.clv.avg > 0 ? 'good' : 'bad',
      text:
        d.clv.avg > 0
          ? `As tips de pré-jogo bateram a odd de fecho em ${plainPct(d.clv.beat * 100)} das vezes (CLV médio ${pct(d.clv.avg * 100)}): o mercado foi atrás do modelo. É o melhor sinal de valor a longo prazo.`
          : `As tips de pré-jogo ficaram abaixo da odd de fecho (CLV médio ${pct(d.clv.avg * 100)}): o mercado foi contra o modelo. Mesmo com greens, é sinal de pouco valor.`,
    });
  const list = all ? d.settled : d.settled.slice(0, SHOW);

  return (
    <div className="mx-auto max-w-[calc(24rem_+_70%)] space-y-5">
      {header}

      <Segmented
        label="Quem deu a tip"
        value={engine === 'ia' ? 'ia' : 'motor'}
        onChange={(e) => {
          setEngine(e);
          setView('all');
        }}
        options={[
          { value: 'motor', label: 'Motor', icon: 'activity' },
          { value: 'ia', label: 'IA', icon: 'sparkles' },
        ]}
      />
      <p className="-mt-2 text-xs text-dim">
        {engine === 'ia'
          ? 'As apostas que a IA escolheu ao ler o jogo (Antevisão, Análise ao vivo e Mercado forçado), com o preço do motor no momento.'
          : 'As apostas calculadas pelo motor: modelo estatístico, odds do mercado e o histórico real das tips.'}
      </p>

      <div className="flex flex-wrap items-end gap-3">
        <Segmented label="Origem das tips" value={sel.value} onChange={setView} options={VIEWS[engine === 'ia' ? 'ia' : 'motor'].map((v) => ({ value: v.value, label: v.label }))} />
        <Segmented label="Período" value={days} onChange={setDays} options={PERIODS} />
        <label className="flex flex-col gap-1 text-[11px] font-semibold text-sub">
          Stake por tip (€)
          <input
            type="number"
            inputMode="decimal"
            min={0.1}
            step={0.5}
            value={stake}
            onChange={(e) => setStake(Math.max(0.1, Number(e.target.value) || 0))}
            className="input nums h-10 w-28"
          />
        </label>
      </div>

      {left > 0 && (
        <p className="flex items-center gap-2 text-xs text-sub" aria-live="polite">
          <Icon name="refresh" className="h-3.5 w-3.5 animate-spin" />A liquidar jogos que acabaram sem estarem abertos ({left} em falta)…
        </p>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat icon="wallet" label="Profit" value={signed(t.profit, profile)} tone={toneOf(t.profit)} sub={`${t.nOdd} tips com odd · stake ${money(stake, profile)}`} />
        <Stat icon="percent" label="ROI" value={pct(roi(t))} tone={toneOf(roi(t))} sub={d.avgOdd ? `Odd média ${fmtOdd(d.avgOdd)}` : 'Sem odds ainda'} />
        <Stat icon="target" label="Acerto" value={t.won + t.lost ? plainPct(hit(t)) : '—'} sub={t.won + t.lost ? `Previsto ${plainPct(t.exp * 100)}` : undefined} />
        <Stat
          icon="list"
          label="Tips"
          value={
            <>
              <span className="text-win">{t.won}</span>
              <span className="text-dim"> / </span>
              <span className="text-loss">{t.lost}</span>
            </>
          }
          sub={`Green / red · ${d.open} em jogo${d.voids ? ` · ${d.voids} sem dados` : ''}`}
        />
        <Stat icon="flame" label="Melhor sequência" value={`${d.best} greens`} tone="text-win" sub={`Pior: ${-d.worst} reds`} />
        <Stat icon="trendDown" label="Queda máxima" value={signed(-d.dd, profile)} tone={d.dd ? 'text-loss' : 'text-sub'} sub="Do pico ao fundo do profit" />
        <Stat icon="layers" label="Total de tips" value={t.n} sub={`${new Set(d.tips.map((x) => x.fixture)).size} jogos`} />
        <Stat icon="info" label="Sem odd" value={d.noOdd} sub="Contam no acerto, não no profit" />
      </div>

      <section className="card overflow-hidden">
        <CardHeader title="Qualidade do valor" icon="shield" right={<span className="eyebrow">Como um apostador profissional mede</span>} />
        <div className="grid grid-cols-2 gap-3 p-4 lg:grid-cols-4">
          <Stat
            icon="trendUp"
            label="CLV médio"
            value={d.clv ? pct(d.clv.avg * 100) : '—'}
            tone={d.clv ? toneOf(d.clv.avg) : 'text-sub'}
            sub={d.clv ? `${plainPct(d.clv.beat * 100)} bateram o fecho · ${d.clv.n} tips` : 'Odd de fecho das tips de pré-jogo (aparece depois do jogo)'}
          />
          <Stat
            icon="target"
            label="EV no fecho"
            value={d.clv?.ev != null ? pct(d.clv.ev * 100) : '—'}
            tone={d.clv?.ev != null ? toneOf(d.clv.ev) : 'text-sub'}
            sub="Odd tirada × probabilidade sem margem no fecho"
          />
          <Stat
            icon="percent"
            label="ROI · IC 95%"
            value={d.ci ? `${pct(d.ci.lo * 100)} a ${pct(d.ci.hi * 100)}` : '—'}
            tone={d.ci ? (d.ci.lo > 0 ? 'text-win' : d.ci.hi < 0 ? 'text-loss' : 'text-sub') : 'text-sub'}
            sub={d.ci ? (d.ci.lo > 0 ? 'Positivo mesmo no pior caso' : d.ci.hi < 0 ? 'Negativo mesmo no melhor caso' : 'Ainda pode ser sorte ou azar') : 'Precisa de tips com odd'}
          />
          <Stat
            icon="wallet"
            label="Kelly vs stake fixa"
            value={d.sim ? `${pct(d.sim.kelly - 100)} · ${pct(d.sim.flat - 100)}` : '—'}
            tone={d.sim ? toneOf(d.sim.kelly - d.sim.flat) : 'text-sub'}
            sub={
              d.sim
                ? `¼ Kelly vs 1% fixo · queda ${plainPct(d.sim.ddK * 100)} vs ${plainPct(d.sim.ddF * 100)}${d.sim.skipped ? ` · Kelly não aposta em ${d.sim.skipped} sem valor` : ''}`
                : 'Banca simulada, precisa de 5 tips com odd'
            }
          />
        </div>
        <p className="border-t border-line px-4 py-2.5 text-[11px] leading-relaxed text-dim">
          Só contam os jogos que abriste ou que apareceram nos Value Bets (que guardam sempre as mesmas regras: valor ≥ 3%, odd 1.30–5.00). Se abres mais jogos quando o
          modelo gosta deles, os números ficam enviesados: o CLV é o indicador menos afetado por isso.
        </p>
      </section>

      {insights.length > 0 && (
        <section className="card overflow-hidden">
          <CardHeader title="Conclusões" icon="sparkles" right={<span className="eyebrow">Mín. {MIN} tips por mercado</span>} />
          <ul className="grid gap-2.5 p-4 md:grid-cols-2">
            {insights.map((i, k) => {
              const [icon, cls]: [IconName, string] =
                i.tone === 'good' ? ['check', 'border-win/25 bg-win-soft text-win'] : i.tone === 'bad' ? ['alert', 'border-loss/25 bg-loss-soft text-loss'] : ['info', 'border-wait/25 bg-wait-soft text-wait'];
              return (
                <li key={k} className="flex gap-3 rounded-xl border border-line bg-white/[0.02] p-3 text-sm leading-relaxed">
                  <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg border ${cls}`}>
                    <Icon name={icon} className="h-4 w-4" />
                  </span>
                  <span className="pt-1">{i.text}</span>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <div className="grid gap-5 md:grid-cols-2">
        <Table icon="target" title="Por mercado" rows={d.markets} profile={profile} />
        <Table icon="compass" title="Por origem" rows={d.sources} profile={profile} />
        <Table icon="percent" title="Por probabilidade do modelo" rows={d.probs} profile={profile} calib />
        <Table icon="chart" title="Por intervalo de odd" rows={d.odds} profile={profile} />
        <Table icon="trophy" title="Por competição" rows={d.leagues} profile={profile} />
      </div>

      <GlobalLedger />

      <section className="card overflow-hidden">
        <CardHeader title="Tips liquidadas" icon="list" right={<span className="eyebrow">Mais recentes primeiro</span>} />
        {list.length === 0 && <p className="px-4 py-6 text-center text-sm text-sub">Ainda nenhuma tip deste filtro acabou.</p>}
        <ul className="divide-y divide-line">
          {list.map((x) => {
            const p = x.t.odd0 ? (x.o === 'won' ? stake * (x.t.odd0 - 1) : -stake) : null;
            return (
              <li key={`${x.fixture}:${x.t.id}`} className="flex items-center gap-2.5 px-4 py-2.5">
                <MarketIcon k={x.key} logo={x.t.logo} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold">{x.t.label}</span>
                  <span className="nums block truncate text-[11px] text-dim">
                    {x.meta ? `${x.meta.home} – ${x.meta.away}` : `Jogo ${x.fixture}`} · {SOURCE[x.t.source]} · {x.t.m0 == null ? 'pré-jogo' : `${x.t.m0}'`} · {plainPct(x.t.q0 * 100)}
                  </span>
                </span>
                <span className="nums shrink-0 text-right text-[11px]">
                  <span className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 font-semibold ${x.o === 'won' ? 'bg-win-soft text-win' : 'bg-loss-soft text-loss'}`}>
                    <Icon name={x.o === 'won' ? 'check' : 'x'} className="h-3 w-3" />
                    {x.o === 'won' ? 'Green' : 'Red'}
                  </span>
                  <span className="mt-0.5 block text-dim">
                    {x.t.odd0 ? `@${fmtOdd(x.t.odd0)} · ` : 'sem odd'}
                    {p != null && <b className={toneOf(p)}>{signed(p, profile)}</b>}
                  </span>
                </span>
              </li>
            );
          })}
        </ul>
        {d.settled.length > SHOW && (
          <button
            onClick={() => setAll((v) => !v)}
            className="flex min-h-[40px] w-full items-center justify-center gap-1.5 border-t border-line text-xs font-semibold text-sub transition-colors hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-amber"
          >
            <Icon name={all ? 'chevronUp' : 'chevronDown'} className="h-3.5 w-3.5" />
            {all ? 'Mostrar menos' : `Ver todas (${d.settled.length})`}
          </button>
        )}
      </section>
    </div>
  );
}

function Table({ icon, title, rows, profile, calib }: { icon: IconName; title: string; rows: Group[]; profile: ReturnType<typeof useData>['profile']; calib?: boolean }) {
  const max = Math.max(1, ...rows.map((r) => Math.abs(roi(r))));
  return (
    <section className="card overflow-hidden">
      <CardHeader title={title} icon={icon} right={<span className="eyebrow">{calib ? 'Previsto · real · ROI' : 'G/R · acerto · ROI'}</span>} />
      {rows.length === 0 && <p className="px-4 py-6 text-center text-sm text-sub">Ainda sem tips liquidadas.</p>}
      <ul className="divide-y divide-line text-sm">
        {rows.map((r) => (
          <li key={r.key} className={`grid grid-cols-[1fr_auto_auto] items-center gap-3 px-4 py-2.5 ${r.n ? '' : 'opacity-40'}`}>
            <span className="min-w-0">
              <span className="block truncate">{r.key}</span>
              <span className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-white/[0.06]">
                <span className={`block h-full rounded-full transition-[width] duration-500 ${roi(r) >= 0 ? 'bg-win' : 'bg-loss'}`} style={{ width: `${(Math.abs(roi(r)) / max) * 100}%` }} />
              </span>
            </span>
            <span className="nums text-right text-xs">
              {calib ? (
                <span className="block text-dim">prev. {r.n ? plainPct(r.exp * 100) : '—'}</span>
              ) : (
                <span className="block">
                  <b className="text-win">{r.won}</b>
                  <span className="text-dim">/</span>
                  <b className="text-loss">{r.lost}</b>
                </span>
              )}
              <span className="block font-semibold">{r.n ? plainPct(hit(r)) : '—'}</span>
            </span>
            <span className="nums w-24 text-right">
              <span className={`block font-semibold ${r.nOdd ? toneOf(roi(r)) : 'text-dim'}`}>{r.nOdd ? pct(roi(r)) : 'sem odd'}</span>
              {r.nOdd > 0 && <span className={`block text-[11px] ${toneOf(r.profit)}`}>{signed(r.profit, profile)}</span>}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Chave de exemplo de cada família (para ler o peso por omissão e o atual). */
const FAMILY_KEY: Record<Family, string> = {
  '1x2': 'home',
  dc: '1X',
  ou: 'over_2_5',
  btts: 'btts_yes',
  team: 'home_over_1_5',
  ah: 'ah_home_m1_5',
  half: 'h1_over_0_5',
  corners: 'corners_over_9_5',
  cards: 'cards_over_4_5',
  sot: 'sot_over_8_5',
  other: 'other',
};

/**
 * Registo global (de todos os utilizadores, liquidado no servidor): acerto, ROI e CLV por fonte e por força da IA, e o
 * peso do modelo contra o mercado aprendido em cada tipo de mercado. Sem o enviesamento de cada um só abrir os jogos
 * de que gosta.
 */
function GlobalLedger() {
  const sum = useAsync(async () => {
    await loadLearnedWeights().catch(() => null);
    return ledgerSummary().catch(() => null);
  }, []);
  const rows = (sum.data ?? []).filter((r) => r.n > 0).sort((a, b) => a.source.localeCompare(b.source) || a.strength.localeCompare(b.strength));
  const learned = learnedWeights();
  const fams = FAMILIES.filter((f) => learned[f]);
  return (
    <section className="card overflow-hidden">
      <CardHeader title="Registo global" icon="globe" right={<span className="eyebrow">Todos os utilizadores</span>} />
      {sum.loading && <p className="px-4 py-6 text-center text-sm text-sub">A carregar…</p>}
      {!sum.loading && sum.data == null && <p className="px-4 py-6 text-center text-sm text-sub">Registo global indisponível.</p>}
      {!sum.loading && sum.data != null && rows.length === 0 && <p className="px-4 py-6 text-center text-sm text-sub">Ainda sem previsões liquidadas no registo global.</p>}
      {rows.length > 0 && (
        <ul className="divide-y divide-line text-sm">
          {rows.map((r) => (
            <li key={`${r.source}:${r.strength}`} className="grid grid-cols-[1fr_auto_auto] items-center gap-3 px-4 py-2.5">
              <span className="min-w-0">
                <span className="block truncate">
                  {SOURCE[r.source as TipSource] ?? r.source}
                  {r.strength && <span className="text-dim"> · {r.strength}</span>}
                </span>
                <span className="nums block text-[11px] text-dim">
                  {r.n} liquidadas{r.open ? ` · ${r.open} por liquidar` : ''} · prev. {r.avg_q != null ? plainPct(r.avg_q * 100) : '—'}
                </span>
              </span>
              <span className="nums text-right text-xs">
                <span className="block font-semibold">{r.hit != null ? plainPct(r.hit * 100) : '—'}</span>
                <span className="block text-dim">acerto</span>
              </span>
              <span className="nums w-28 text-right text-xs">
                <span className={`block font-semibold ${r.n_odd ? toneOf(r.roi ?? 0) : 'text-dim'}`}>{r.n_odd && r.roi != null ? `ROI ${pct(r.roi * 100)}` : 'sem odd'}</span>
                <span className={`block ${r.n_clv ? toneOf(r.clv ?? 0) : 'text-dim'}`}>{r.n_clv && r.clv != null ? `CLV ${pct(r.clv * 100)} (${r.n_clv})` : 'sem fecho'}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
      {fams.length > 0 && (
        <>
          <p className="border-t border-line px-4 pb-1 pt-3 text-xs font-semibold text-sub">Peso do modelo contra o mercado (aprendido)</p>
          <ul className="divide-y divide-line text-sm">
            {fams.map((f) => {
              const l = learned[f]!;
              const k = FAMILY_KEY[f];
              const better = l.llModel != null && l.llMarket != null ? (l.llModel < l.llMarket ? 'modelo' : 'mercado') : null;
              return (
                <li key={f} className="grid grid-cols-[1fr_auto] items-center gap-3 px-4 py-2">
                  <span className="min-w-0">
                    <span className="block truncate">{FAMILY_NAME[f]}</span>
                    <span className="nums block text-[11px] text-dim">
                      {l.n} jogos · ótimo {plainPct(l.w * 100)}
                      {better ? ` · acerta mais o ${better}` : ''}
                    </span>
                  </span>
                  <span className="nums text-right text-xs">
                    <span className="block font-semibold">{plainPct(baseWeight(k) * 100)}</span>
                    <span className="block text-dim">era {plainPct(defaultWeight(k) * 100)}</span>
                  </span>
                </li>
              );
            })}
          </ul>
        </>
      )}
      <p className="border-t border-line px-4 py-2.5 text-[11px] leading-relaxed text-dim">
        A 1.ª vez que cada tip apareceu a alguém, com a odd dessa altura, liquidada no servidor com o resultado oficial. O peso aprendido só pesa a sério com centenas de
        jogos (até lá fica perto do valor de partida).
      </p>
    </section>
  );
}
