import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { Icon, type IconName } from '../components/Icon';
import { Stat } from '../components/Stat';
import { CardHeader, EmptyState, PageHeader } from '../components/ui';
import { useData, useScoped } from '../context/DataContext';
import { money, pct, plainPct, toneOf } from '../lib/format';
import { rankBy, summarize, type RankRow } from '../lib/stats';
import { BET_TYPE_LABEL, type Bet } from '../lib/types';

const ODD_RANGES: [number, number, string][] = [
  [1, 1.5, '1.00–1.49'],
  [1.5, 2, '1.50–1.99'],
  [2, 3, '2.00–2.99'],
  [3, 5, '3.00–4.99'],
  [5, Infinity, '5.00+'],
];
const WEEKDAYS = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];
const MIN = 5; // amostra mínima para tirar conclusões

const won = (b: Bet) => b.profit > 0;
const lost = (b: Bet) => b.profit < 0;

interface Insight {
  tone: 'good' | 'bad' | 'info';
  text: string;
}

export default function Diagnosis() {
  const { profile } = useData();
  const { bets, bankrolls, movements } = useScoped();
  const d = useMemo(() => analyze(bets, summarize(bets, bankrolls, movements)), [bets, bankrolls, movements]);

  if (d.settled.length < 10)
    return (
      <div className="mx-auto max-w-[calc(24rem_+_70%)] space-y-5">
        <PageHeader icon="stethoscope" title="Diagnóstico" plan="pro" subtitle="O que as tuas apostas dizem sobre a forma como apostas." />
        <EmptyState
          icon="stethoscope"
          title={`Faltam ${10 - d.settled.length} apostas fechadas`}
          action={
            <Link to="/banca" className="btn-primary">
              Ir para a banca <Icon name="arrowRight" className="h-4 w-4" />
            </Link>
          }
        >
          Precisas de pelo menos 10 apostas fechadas para um diagnóstico com algum significado. Tens {d.settled.length}.
        </EmptyState>
        <div className="mx-auto h-1.5 max-w-xs overflow-hidden rounded-full bg-white/[0.06]" role="progressbar" aria-valuenow={d.settled.length} aria-valuemax={10} aria-label="Progresso">
          <div className="h-full rounded-full bg-amber" style={{ width: `${d.settled.length * 10}%` }} />
        </div>
      </div>
    );

  return (
    <div className="mx-auto max-w-[calc(24rem_+_70%)] space-y-5">
      <PageHeader icon="stethoscope" title="Diagnóstico" plan="pro" subtitle={`O que as tuas ${d.settled.length} apostas fechadas dizem sobre a forma como apostas.`} />
      <DiagnosisReport d={d} fmt={(v) => money(v, profile)} />
    </div>
  );
}

type Summary = Pick<ReturnType<typeof summarize>, 'roi' | 'hitRate' | 'wins' | 'losses' | 'avgOdd'>;
export type DiagnosisData = ReturnType<typeof analyze>;

/** Todas as contas do diagnóstico a partir das apostas (também usado na banca pública da Comunidade). */
export function analyze(bets: Bet[], s: Summary = summarize(bets, [], [])) {
    const settled = bets.filter((b) => b.status !== 'pending' && b.status !== 'void').sort((a, b) => a.event_date.localeCompare(b.event_date) || a.created_at.localeCompare(b.created_at));
    const markets = rankBy(settled, (b) => [b.market]).filter((r) => r.count >= MIN);
    const odds = ODD_RANGES.map(([lo, hi, key]) => row(key, settled.filter((b) => b.odd >= lo && b.odd < hi)));
    const moment = [row('Pré-jogo', settled.filter((b) => b.moment === 'pre')), row('Ao vivo', settled.filter((b) => b.moment === 'live'))];
    const types = rankBy(settled, (b) => [BET_TYPE_LABEL[b.bet_type]]);
    const weekdays = WEEKDAYS.map((w, i) => row(w, settled.filter((b) => new Date(`${b.event_date}T12:00:00`).getDay() === i)));

    // Sequências
    let best = 0;
    let worst = 0;
    let cur = 0;
    for (const b of settled) {
      if (won(b)) cur = cur > 0 ? cur + 1 : 1;
      else if (lost(b)) cur = cur < 0 ? cur - 1 : -1;
      best = Math.max(best, cur);
      worst = Math.min(worst, cur);
    }

    // Tilt: o que acontece à aposta seguinte a uma derrota
    const afterLoss: Bet[] = [];
    const afterOther: Bet[] = [];
    let stakeUp = 0;
    for (let i = 1; i < settled.length; i++) {
      const prev = settled[i - 1];
      (lost(prev) ? afterLoss : afterOther).push(settled[i]);
      if (lost(prev) && settled[i].stake > prev.stake * 1.5) stakeUp++;
    }

    // Disciplina de stake
    const stakes = settled.map((b) => b.stake);
    const mean = stakes.length ? stakes.reduce((a, b) => a + b, 0) / stakes.length : 0;
    const sd = stakes.length ? Math.sqrt(stakes.reduce((a, b) => a + (b - mean) ** 2, 0) / stakes.length) : 0;
    const big = stakes.filter((x) => x > mean * 2).length;
    const cv = mean ? sd / mean : 0;

    const competitions = rankBy(settled, (b) => [b.competition]).filter((r) => r.count >= MIN);
    const strategies = rankBy(settled, (b) => [b.strategy]).filter((r) => r.count >= MIN);

    // Tamanho da stake face à mediana: as apostas "de confiança" rendem mais?
    const median = [...stakes].sort((a, b) => a - b)[Math.floor(stakes.length / 2)] ?? 0;
    const sizes = [
      row('Baixa (< 0,75× mediana)', settled.filter((b) => b.stake < median * 0.75)),
      row('Normal', settled.filter((b) => b.stake >= median * 0.75 && b.stake <= median * 1.5)),
      row('Alta (> 1,5× mediana)', settled.filter((b) => b.stake > median * 1.5)),
    ];

    // Volume: quantas apostas fizeste nesse dia
    const perDay = new Map<string, number>();
    for (const b of settled) perDay.set(b.event_date, (perDay.get(b.event_date) ?? 0) + 1);
    const n = (b: Bet) => perDay.get(b.event_date)!;
    const volume = [
      row('1 aposta no dia', settled.filter((b) => n(b) === 1)),
      row('2–3 apostas', settled.filter((b) => n(b) >= 2 && n(b) <= 3)),
      row('4+ apostas', settled.filter((b) => n(b) >= 4)),
    ];

    // Forma recente: últimas 30 contra as anteriores
    const recent = settled.length >= 40 ? { last: row('Últimas 30', settled.slice(-30)), before: row('Anteriores', settled.slice(0, -30)) } : null;

    // Drawdown: maior queda desde um pico do lucro acumulado, e quanto falta para voltar ao pico
    let cum = 0;
    let peak = 0;
    let maxDd = 0;
    for (const b of settled) {
      cum += b.profit;
      peak = Math.max(peak, cum);
      maxDd = Math.max(maxDd, peak - cum);
    }
    const fromPeak = peak - cum;

    // Sorte ou mérito: vitórias esperadas pelas odds e intervalo de confiança (95%) do ROI
    const binary = settled.filter((b) => b.status === 'green' || b.status === 'red');
    const expWins = binary.reduce((a, b) => a + 1 / b.odd, 0);
    const varWins = binary.reduce((a, b) => a + (1 / b.odd) * (1 - 1 / b.odd), 0);
    const realWins = binary.filter((b) => b.status === 'green').length;
    const z = varWins ? (realWins - expWins) / Math.sqrt(varWins) : 0;
    const staked = settled.reduce((a, b) => a + b.stake, 0);
    const roi = staked ? settled.reduce((a, b) => a + b.profit, 0) / staked : 0;
    const se = staked ? Math.sqrt(settled.reduce((a, b) => a + (b.profit - b.stake * roi) ** 2, 0)) / staked : 0;
    const ci: [number, number] = [(roi - 1.96 * se) * 100, (roi + 1.96 * se) * 100];
    // Apostas necessárias para o intervalo deixar de incluir o zero, mantendo este ROI e esta variância.
    const need = roi && se ? Math.ceil(settled.length * ((1.96 * se) / Math.abs(roi)) ** 2) : null;
    const luck = { binary: binary.length, expWins, realWins, z, ci, need };

    return {
      settled, s, markets, odds, moment, types, weekdays, best, worst, cur,
      afterLoss: row('Após derrota', afterLoss), afterOther: row('Restantes', afterOther), stakeUp, mean, cv, big,
      competitions, strategies, sizes, volume, recent, maxDd, fromPeak, luck,
    };
}

/**
 * Resumo, conclusões, sorte ou mérito e tabelas. Sem `nick` fala contigo ("o teu melhor mercado");
 * com `nick` fala da outra pessoa. `fmt` formata os valores (euros/unidades, ou % da banca na Comunidade).
 */
export function DiagnosisReport({ d, fmt, nick }: { d: DiagnosisData; fmt: (v: number) => string; nick?: string }) {
  const T = (me: string, other: string) => (nick ? other : me);
  const sg = (v: number) => (v > 0 ? `+${fmt(v)}` : fmt(v));
  const insights: Insight[] = [];
  const [topM, lowM] = [d.markets[0], d.markets[d.markets.length - 1]];
  if (topM && topM.profit > 0) insights.push({ tone: 'good', text: `${T('O teu melhor mercado', 'O melhor mercado')} é "${topM.key}": ROI ${pct(topM.roi)} em ${topM.count} apostas.` });
  if (lowM && lowM !== topM && lowM.profit < 0) insights.push({ tone: 'bad', text: `"${lowM.key}" ${T('está a custar-te dinheiro', 'está a dar prejuízo')}: ROI ${pct(lowM.roi)} em ${lowM.count} apostas.${T(' Revê ou corta.', '')}` });
  const oddsOk = d.odds.filter((r) => r.count >= MIN);
  const bestOdd = [...oddsOk].sort((a, b) => b.roi - a.roi)[0];
  const worstOdd = [...oddsOk].sort((a, b) => a.roi - b.roi)[0];
  if (bestOdd && bestOdd.roi > 0) insights.push({ tone: 'good', text: `${T('Rendes', 'Rende')} mais com odds ${bestOdd.key} (ROI ${pct(bestOdd.roi)}).` });
  if (worstOdd && worstOdd !== bestOdd && worstOdd.roi < 0) insights.push({ tone: 'bad', text: `Nas odds ${worstOdd.key} o ROI é ${pct(worstOdd.roi)}.` });
  if (d.afterLoss.count >= MIN && d.afterLoss.roi < d.afterOther.roi - 10)
    insights.push({ tone: 'bad', text: `Sinal de tilt: depois de uma derrota o ${T('teu ', '')}ROI cai para ${pct(d.afterLoss.roi)} (contra ${pct(d.afterOther.roi)} no resto).` });
  if (d.stakeUp >= 3) insights.push({ tone: 'bad', text: `${T('Subiste', 'Subiu')} a stake mais de 50% logo após perder ${d.stakeUp} vezes. Perseguir perdas raramente acaba bem.` });
  if (d.cv > 0.8) insights.push({ tone: 'bad', text: `${T('As tuas stakes', 'As stakes')} variam muito (${d.big} apostas acima do dobro da média). Uma stake fixa ou por unidades protege a banca.` });
  else if (d.cv < 0.35) insights.push({ tone: 'good', text: 'Stakes consistentes: boa disciplina de gestão.' });
  const [pre, live] = d.moment;
  if (pre.count >= MIN && live.count >= MIN && Math.abs(pre.roi - live.roi) > 5)
    insights.push({ tone: 'info', text: `${T('Rendes', 'Rende')} mais ${pre.roi > live.roi ? 'em pré-jogo' : 'ao vivo'} (${pct(Math.max(pre.roi, live.roi))} vs ${pct(Math.min(pre.roi, live.roi))}).` });
  const [, normal, high] = d.sizes;
  if (high.count >= MIN && normal.count >= MIN && high.roi < normal.roi - 10)
    insights.push({ tone: 'bad', text: `As apostas ${T('em que pões', 'com')} mais dinheiro rendem pior (ROI ${pct(high.roi)} contra ${pct(normal.roi)} nas normais). A confiança não está a bater certo com o resultado.` });
  else if (high.count >= MIN && normal.count >= MIN && high.roi > normal.roi + 10)
    insights.push({ tone: 'good', text: `${T('Sabes', 'Sabe')} escolher quando carregar: as stakes altas rendem ${pct(high.roi)} (normais ${pct(normal.roi)}).` });
  const [one, , many] = d.volume;
  if (many.count >= MIN && one.count >= MIN && many.roi < one.roi - 10)
    insights.push({ tone: 'bad', text: `Nos dias com 4+ apostas o ROI cai para ${pct(many.roi)} (dias de 1 aposta: ${pct(one.roi)}). Menos volume, mais critério.` });
  const topC = d.competitions[0];
  const lowC = d.competitions[d.competitions.length - 1];
  if (topC && topC.profit > 0) insights.push({ tone: 'good', text: `"${topC.key}" é a competição onde mais ${T('lucras', 'lucra')}: ROI ${pct(topC.roi)} em ${topC.count} apostas.` });
  if (lowC && lowC !== topC && lowC.profit < 0) insights.push({ tone: 'bad', text: `Em "${lowC.key}" ${T('perdes', 'perde')}: ROI ${pct(lowC.roi)} em ${lowC.count} apostas.` });
  if (d.recent && Math.abs(d.recent.last.roi - d.recent.before.roi) > 8)
    insights.push({
      tone: d.recent.last.roi > d.recent.before.roi ? 'good' : 'bad',
      text: `Forma recente: ROI de ${pct(d.recent.last.roi)} nas últimas 30 apostas, ${d.recent.last.roi > d.recent.before.roi ? 'melhor' : 'pior'} do que antes (${pct(d.recent.before.roi)}).`,
    });
  if (d.luck.binary >= 20 && d.luck.z > 1.5)
    insights.push({ tone: 'info', text: `${T('Ganhaste', 'Ganhou')} ${d.luck.realWins} apostas quando as odds previam ${d.luck.expWins.toFixed(0)}. Parte do resultado pode ser sorte${T(': não subas stakes por isso', '')}.` });
  if (d.s.avgOdd && d.s.hitRate) {
    const breakeven = 100 / d.s.avgOdd;
    insights.push({
      tone: d.s.hitRate >= breakeven ? 'good' : 'bad',
      text: `Com odd média ${d.s.avgOdd.toFixed(2)} ${T('precisas', 'precisa')} de ${plainPct(breakeven)} de acerto para empatar; ${T('tens', 'tem')} ${plainPct(d.s.hitRate)}.`,
    });
  }

  return (
    <>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat icon="percent" label="ROI" value={pct(d.s.roi)} tone={toneOf(d.s.roi)} />
        <Stat icon="target" label="Acerto" value={plainPct(d.s.hitRate)} sub={`${d.s.wins}V · ${d.s.losses}D`} />
        <Stat icon="flame" label="Melhor sequência" value={`${d.best} vitórias`} tone="text-win" sub={`Pior: ${-d.worst} derrotas`} />
        <Stat
          icon="activity"
          label="Sequência atual"
          value={d.cur > 0 ? `${d.cur} vitórias` : d.cur < 0 ? `${-d.cur} derrotas` : '—'}
          tone={toneOf(d.cur)}
          sub={`Stake média ${fmt(d.mean)}`}
        />
      </div>

      <section className="card overflow-hidden">
        <CardHeader
          title="Conclusões"
          icon="sparkles"
          right={
            <span className="flex gap-1.5 text-[11px] font-semibold">
              <span className="rounded-md bg-win-soft px-1.5 py-0.5 text-win">{insights.filter((i) => i.tone === 'good').length} pontos fortes</span>
              <span className="rounded-md bg-loss-soft px-1.5 py-0.5 text-loss">{insights.filter((i) => i.tone === 'bad').length} a corrigir</span>
            </span>
          }
        />
        <ul className="grid gap-2.5 p-4 md:grid-cols-2">
          {insights.map((i, k) => {
            const [icon, cls]: [IconName, string] =
              i.tone === 'good' ? ['check', 'border-win/25 bg-win-soft text-win'] : i.tone === 'bad' ? ['alert', 'border-loss/25 bg-loss-soft text-loss'] : ['info', 'border-wait/25 bg-wait-soft text-wait'];
            return (
              <li key={k} className="rise flex gap-3 rounded-xl border border-line bg-white/[0.02] p-3 text-sm leading-relaxed" style={{ animationDelay: `${k * 40}ms` }}>
                <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg border ${cls}`}>
                  <Icon name={icon} className="h-4 w-4" />
                </span>
                <span className="pt-1">{i.text}</span>
              </li>
            );
          })}
          {insights.length === 0 && <li className="text-sm text-sub">Nada de anormal por agora. Continua a registar.</li>}
        </ul>
      </section>

      <Luck luck={d.luck} roi={d.s.roi} count={d.settled.length} maxDd={d.maxDd} fromPeak={d.fromPeak} fmt={fmt} you={!nick} />

      <div className="grid gap-5 md:grid-cols-2">
        <Table icon="chart" title="Por intervalo de odd" rows={d.odds} sg={sg} />
        <Table icon="target" title={`Por mercado (≥ ${MIN} apostas)`} rows={d.markets} sg={sg} />
        <Table icon="clock" title="Pré-jogo vs ao vivo" rows={d.moment} sg={sg} />
        <Table icon="layers" title="Por tipo" rows={d.types} sg={sg} />
        <Table icon="trendDown" title="Depois de perder" rows={[d.afterLoss, d.afterOther]} sg={sg} />
        <Table icon="calendar" title="Por dia da semana" rows={d.weekdays} sg={sg} />
        <Table icon="trophy" title={`Por competição (≥ ${MIN} apostas)`} rows={d.competitions} sg={sg} />
        <Table icon="wallet" title="Tamanho da stake" rows={d.sizes} sg={sg} />
        <Table icon="zap" title="Volume no dia" rows={d.volume} sg={sg} />
        {d.strategies.length > 0 && <Table icon="compass" title={`Por estratégia (≥ ${MIN} apostas)`} rows={d.strategies} sg={sg} />}
      </div>
    </>
  );
}

function row(key: string, list: Bet[]): RankRow {
  const profit = list.reduce((a, b) => a + b.profit, 0);
  const staked = list.reduce((a, b) => a + b.stake, 0);
  return { key, profit, staked, count: list.length, roi: staked ? (profit / staked) * 100 : 0 };
}

function Table({ icon, title, rows, sg }: { icon: IconName; title: string; rows: RankRow[]; sg: (v: number) => string }) {
  const max = Math.max(1, ...rows.map((r) => Math.abs(r.roi)));
  return (
    <section className="card card-hover overflow-hidden">
      <CardHeader title={title} icon={icon} right={<span className="eyebrow">Apostas · ROI</span>} />
      {rows.length === 0 && <p className="px-4 py-6 text-center text-sm text-sub">Amostra insuficiente.</p>}
      <ul className="divide-y divide-line text-sm">
        {rows.map((r) => (
          <li key={r.key} className={`grid grid-cols-[1fr_auto_auto] items-center gap-3 px-4 py-2.5 ${r.count ? '' : 'opacity-40'}`}>
            <span className="min-w-0">
              <span className="block truncate">{r.key}</span>
              <span className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-white/[0.06]">
                <span className={`block h-full rounded-full transition-[width] duration-500 ${r.roi >= 0 ? 'bg-win' : 'bg-loss'}`} style={{ width: `${(Math.abs(r.roi) / max) * 100}%` }} />
              </span>
            </span>
            <span className="nums text-xs text-dim">{r.count}</span>
            <span className="nums w-24 text-right">
              <span className={`block font-semibold ${toneOf(r.roi)}`}>{pct(r.roi)}</span>
              <span className={`block text-[11px] ${toneOf(r.profit)}`}>{sg(r.profit)}</span>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

type LuckData = { binary: number; expWins: number; realWins: number; z: number; ci: [number, number]; need: number | null };

/** Sorte ou mérito: o ROI com intervalo de confiança, vitórias reais contra as esperadas pelas odds, e o risco (drawdown). */
function Luck({ luck, roi, count, maxDd, fromPeak, fmt, you }: { luck: LuckData; roi: number; count: number; maxDd: number; fromPeak: number; fmt: (v: number) => string; you: boolean }) {
  const [lo, hi] = luck.ci;
  const verdict =
    lo > 0
      ? { tone: 'text-win', text: 'Lucro sólido: mesmo no pior cenário provável o ROI continua positivo.' }
      : hi < 0
        ? { tone: 'text-loss', text: 'Perda consistente: não é azar, a forma de apostar precisa de mudar.' }
        : {
            tone: 'text-sub',
            text: `Ainda pode ser variância.${luck.need && luck.need > count ? ` Com este ROI, ${you ? 'precisas' : 'precisa'} de ~${luck.need.toLocaleString('pt-PT')} apostas para ter certeza.` : ''}`,
          };
  // Escala do gráfico: simétrica à volta do zero e com folga para o intervalo.
  const span = Math.max(10, Math.ceil(Math.max(Math.abs(lo), Math.abs(hi)) / 10) * 10);
  const x = (v: number) => `${((Math.max(-span, Math.min(span, v)) + span) / (2 * span)) * 100}%`;
  const diff = luck.realWins - luck.expWins;

  return (
    <section className="card overflow-hidden">
      <CardHeader title="Sorte ou mérito?" icon="shield" right={<span className="eyebrow">Intervalo de confiança 95%</span>} />
      <div className="grid gap-5 p-4 lg:grid-cols-[1.4fr_1fr]">
        <div>
          <p className="text-sm text-sub">
            {you ? 'O teu ROI' : 'O ROI'} é <b className={`nums font-semibold ${toneOf(roi)}`}>{pct(roi)}</b>, mas com {count} apostas o valor real está, com 95% de probabilidade, entre{' '}
            <b className="nums font-semibold text-fg">{pct(lo)}</b> e <b className="nums font-semibold text-fg">{pct(hi)}</b>.
          </p>
          <div className="relative mt-5 h-10" role="img" aria-label={`ROI ${pct(roi)}, intervalo entre ${pct(lo)} e ${pct(hi)}`}>
            <div className="absolute inset-x-0 top-4 h-2 rounded-full bg-white/[0.06]" />
            <div className="absolute top-4 h-2 rounded-full bg-gradient-to-r from-loss/70 via-white/30 to-win/70" style={{ left: x(lo), right: `calc(100% - ${x(hi)})` }} />
            <div className="absolute top-2 h-6 w-px bg-white/40" style={{ left: '50%' }} />
            <div className="absolute top-[11px] h-3.5 w-3.5 -translate-x-1/2 rounded-full border-2 border-ink bg-amber shadow" style={{ left: x(roi) }} />
            <span className="nums absolute left-0 top-7 text-[10px] text-dim">
              {-span}%
            </span>
            <span className="nums absolute top-7 -translate-x-1/2 text-[10px] text-dim" style={{ left: '50%' }}>
              0
            </span>
            <span className="nums absolute right-0 top-7 text-[10px] text-dim">+{span}%</span>
          </div>
          <p className={`mt-2 text-sm font-medium ${verdict.tone}`}>{verdict.text}</p>
        </div>

        <dl className="grid grid-cols-2 gap-2 self-start">
          <div className="rounded-xl bg-white/[0.03] p-3">
            <dt className="text-[11px] font-medium uppercase tracking-wide text-sub">Vitórias</dt>
            <dd className="nums mt-1 font-bold">
              {luck.realWins} <span className="text-xs font-medium text-dim">/ {luck.expWins.toFixed(1)} esperadas</span>
            </dd>
            <dd className={`nums mt-0.5 text-[11px] ${Math.abs(luck.z) < 1 ? 'text-sub' : diff > 0 ? 'text-win' : 'text-loss'}`}>
              {Math.abs(luck.z) < 1 ? 'Dentro do normal' : `${diff > 0 ? '+' : ''}${diff.toFixed(1)} ${diff > 0 ? 'acima' : 'abaixo'} das odds`}
            </dd>
          </div>
          <div className="rounded-xl bg-white/[0.03] p-3">
            <dt className="text-[11px] font-medium uppercase tracking-wide text-sub">Pior queda</dt>
            <dd className="nums mt-1 font-bold text-loss">{maxDd > 0 ? `−${fmt(maxDd)}` : '—'}</dd>
            <dd className="mt-0.5 text-[11px] text-sub">{fromPeak > 0.005 ? `A ${fmt(fromPeak)} do pico` : 'No pico do lucro'}</dd>
          </div>
        </dl>
      </div>
    </section>
  );
}
