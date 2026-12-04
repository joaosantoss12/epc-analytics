import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Figure, shot, Steps, type Shot } from '../components/Guide';
import { Icon, type IconName } from '../components/Icon';
import { ThemeMenu } from '../components/ThemeMenu';
import { Modal } from '../components/Modal';
import { useData } from '../context/DataContext';
import { fetchPrices, openBilling, PERIOD_MONTHS, SALES_OPEN, syncBilling, type BillingPeriod, type PlanPrice } from '../lib/billing';
import { Segmented } from '../components/ui';
import { canPurchase } from '../lib/native';
import { isPro, PLAN_NAME, planOf, type PaidPlan } from '../lib/types';

// Planos mensais com renovação automática (preços de Black Friday). O valor cobrado é o do preço no Stripe.
const PLANS: { id: PaidPlan; name: string; price: number; was: number; ai: number; perks: string[]; hero?: boolean }[] = [
  { id: 'pro', name: 'PRO', price: 7.99, was: 10.99, ai: 1, perks: ['Diagnóstico da banca', 'Construtor de múltiplas'] },
  { id: 'master', name: 'MASTER', price: 10.99, was: 14.99, ai: 3, perks: ['Tudo do PRO', 'Bots de alertas ao vivo', 'Clonar bots da Comunidade'], hero: true },
  { id: 'elite', name: 'ELITE', price: 20.99, was: 27.99, ai: 5, perks: ['Tudo do MASTER', 'Previsões e Value Bets', 'Planeamento e Planeamento Live', 'Todas as novidades e prioridade no suporte'] },
];
const eur = (n: number) => `${n.toFixed(2).replace('.', ',')}€`;

const PERIOD_TEXT: Record<BillingPeriod, { tab: string; unit: string; every: string; adj: string }> = {
  month: { tab: 'Mensal', unit: 'mês', every: 'todos os meses', adj: 'mensal' },
  quarter: { tab: 'Trimestral', unit: 'trimestre', every: 'a cada 3 meses', adj: 'trimestral' },
  year: { tab: 'Anual', unit: 'ano', every: 'todos os anos', adj: 'anual' },
};
/** Preço de um plano num período. */
interface Offer {
  /** Cobrado por período. */
  eur: number;
  /** Por mês (para comparar períodos). */
  month: number;
  /** Preço riscado por mês, se houver. */
  was: number | null;
}
/** O do Stripe; sem resposta do servidor, o mensal da tabela. */
function offerOf(prices: PlanPrice[] | null, plan: (typeof PLANS)[number], period: BillingPeriod): Offer | null {
  if (!prices) return period === 'month' ? { eur: plan.price, month: plan.price, was: plan.was } : null;
  const p = prices.find((x) => x.plan === plan.id && x.period === period);
  if (!p) return null;
  const n = PERIOD_MONTHS[period];
  const monthly = prices.find((x) => x.plan === plan.id && x.period === 'month');
  // Riscado: o definido no painel; nos períodos longos, sem ele, o mensal (mostra a poupança face ao mensal).
  const was = p.was ? p.was / n : period === 'month' ? plan.was : (monthly?.eur ?? null);
  return { eur: p.eur, month: p.eur / n, was: was && was > p.eur / n ? was : null };
}
const longDate = (d: string | Date) => new Date(d).toLocaleDateString('pt-PT', { day: 'numeric', month: 'long', year: 'numeric' });

/** O que cada plano desbloqueia, no estilo do guia do Início: explicação, passos e capturas (dados fictícios). */
interface Feature {
  id: string;
  icon: IconName;
  title: string;
  min: PaidPlan;
  intro: string;
  steps: string[];
  shots: Shot[];
}

const FEATURES: Feature[] = [
  {
    id: 'f-previsoes',
    icon: 'sparkles',
    title: 'Previsões',
    min: 'elite',
    intro: 'Um modelo estatístico (Dixon-Coles) calcula a probabilidade de cada resultado e a odd justa de cada mercado dos próximos jogos.',
    steps: [
      'Filtra por ligas e período; alterna entre Próximos jogos, Equipas e Árbitros.',
      'Cada cartão mostra 1X2, golos esperados e as apostas com mais confiança, com a odd da tua casa ao lado da odd justa.',
      'O acerto do modelo nos jogos já analisados aparece no topo, para saberes quanto confiar.',
    ],
    shots: [shot('previsoes', 'Cartões de previsão com probabilidades e apostas sugeridas')],
  },
  {
    id: 'f-ao-vivo',
    icon: 'zap',
    title: 'Previsão ao vivo e análise com IA',
    min: 'pro',
    intro: 'Dentro de cada jogo, a Previsão acompanha o jogo minuto a minuto: pressão, remates, cantos, cartões e o perfil de golos das equipas por intervalo de tempo.',
    steps: [
      'Abre um jogo em Jogos: ao lado tens Resumo, Ao vivo, Jogadores, Mercados e Histórico.',
      '“Golo até ao minuto” dá a probabilidade de sair golo até cada minuto e o ponto a partir do qual a odd tem valor.',
      '“Melhor aposta agora” escolhe o mercado com mais confiança, com a odd mínima a pedir à casa.',
      'A Antevisão e a Análise com IA leem o jogo e escolhem até 4 apostas com o porquê: 1 por dia no PRO, 3 no MASTER e 5 no ELITE.',
      'Em Mercados pedes à IA para avaliar só um mercado; uma análise recente de outra pessoa ao mesmo jogo não gasta a tua.',
    ],
    shots: [shot('jogo', 'Jogo ao vivo com a Previsão, golo até ao minuto e melhor aposta', 650)],
  },
  {
    id: 'f-value-bets',
    icon: 'gem',
    title: 'Value Bets',
    min: 'elite',
    intro: 'As odds que estão acima da odd justa do modelo, ou seja, onde a casa paga mais do que devia.',
    steps: [
      'Define o valor mínimo e o intervalo de odds com os controlos deslizantes.',
      'Cada sugestão traz o valor (%), a stake recomendada (¼ Kelly) e a confiança.',
      '“+ Múltipla” leva a seleção para o boletim.',
    ],
    shots: [shot('value-bets', 'Lista de value bets com valor e stake')],
  },
  {
    id: 'f-planeamento',
    icon: 'activity',
    title: 'Planeamento e Planeamento Live',
    min: 'elite',
    intro: 'Encontra os jogos certos para entrar ao vivo em golos, amarelos e cantos, com base no que as equipas fazem esta época.',
    steps: [
      'Ajusta os filtros (mais de 2.5, ambas marcam, golo na 1.ª parte, cantos, cartões do árbitro…).',
      'Os jogos que passam em todos os filtros aparecem em baixo com as percentagens de cada equipa.',
      'O Planeamento Live ordena os jogos do dia pelo melhor perfil para entrar ao vivo em golos, amarelos ou cantos.',
      'Guarda as combinações que usas mais em “Guardar filtro”.',
    ],
    shots: [shot('live', 'Filtros de planeamento e jogos encontrados'), shot('planeamento-live', 'Planeamento Live com os melhores jogos para entrar ao vivo')],
  },
  {
    id: 'f-construtor',
    icon: 'layers',
    title: 'Construtor de Múltiplas',
    min: 'pro',
    intro: 'Gera múltiplas com critérios reais em três passos, em vez de juntar jogos ao acaso.',
    steps: [
      'Começa por um perfil rápido (Segura, Golos, Cantos e cartões, Odd alta) ou define tudo à mão.',
      'Escolhe as competições, quando são os jogos e quantos jogos queres na múltipla.',
      '“Gerar 3 múltiplas” mostra alternativas com probabilidade, odd combinada e critérios usados.',
    ],
    shots: [shot('construtor', 'Passos do construtor de múltiplas'), shot('construtor-res', 'Múltiplas geradas com probabilidade e odd')],
  },
  {
    id: 'f-diagnostico',
    icon: 'stethoscope',
    title: 'Diagnóstico da banca',
    min: 'pro',
    intro: 'Lê as tuas apostas fechadas e diz-te onde ganhas, onde perdes e quando entras em tilt.',
    steps: [
      'Usa as apostas que registas na Banca; quantas mais, mais fiáveis são as conclusões.',
      'Os pontos fortes e os pontos “a corrigir” vêm com os números que os justificam (mercados, odds, stakes, dias).',
      'No topo: ROI, taxa de acerto, melhor sequência e sequência atual.',
      '“Sorte ou mérito?” mostra o intervalo onde o teu ROI real deve estar (95% de confiança), vitórias reais vs esperadas e a pior queda desde o pico.',
      'Abaixo, o ROI partido por odd, mercado, pré-jogo/ao vivo, tipo, depois de perder, dia da semana, competição, tamanho da stake, volume no dia e estratégia.',
    ],
    shots: [
      shot('diagnostico', 'Resumo (ROI, acerto, sequências) e conclusões'),
      shot('diagnostico-sorte', 'Sorte ou mérito? Intervalo de confiança, vitórias esperadas e pior queda'),
      shot('diagnostico-tabelas', 'Por intervalo de odd, por mercado, pré-jogo vs ao vivo e por tipo'),
      shot('diagnostico-tabelas2', 'Depois de perder, por dia da semana, por competição e tamanho da stake'),
      shot('diagnostico-tabelas3', 'Volume no dia e por estratégia'),
    ],
  },
  {
    id: 'f-alertas',
    icon: 'bell',
    title: 'Bots de alertas ao vivo',
    min: 'master',
    intro: 'Bots que vigiam todos os jogos ao vivo com as tuas regras e te avisam na app, no telemóvel e no Telegram.',
    steps: [
      '“Novo bot”: define as regras (minuto, resultado, pressão, ligas, mercado…).',
      'Em “Últimos disparos” vês os jogos que acionaram cada bot e como acabaram.',
      'Na Comunidade vês o ranking dos bots partilhados e clonas os melhores para a tua conta.',
    ],
    shots: [shot('alertas', 'Lista de bots de alertas')],
  },
];

export default function Pro() {
  const { profile, reload } = useData();
  const [params, setParams] = useSearchParams();
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<PaidPlan | null>(null);
  const [period, setPeriod] = useState<BillingPeriod>('month');
  const [prices, setPrices] = useState<PlanPrice[] | null>(null);
  useEffect(() => {
    if (canPurchase) void fetchPrices().then(setPrices);
  }, []);
  const periods = (['month', 'quarter', 'year'] as BillingPeriod[]).filter((d) => d === 'month' || prices?.some((x) => x.period === d));
  const pro = isPro(profile);
  const plan = planOf(profile);
  const fromStripe = Boolean(profile?.pro_plan);
  // Subscrição a renovar (os outros com plano do Stripe pagaram de uma vez ou cancelaram: podem prolongar).
  const renewing = fromStripe && !profile?.pro_cancel_at;
  const back = params.has('ok') || params.has('changed');
  const once = params.has('unico');
  const sid = params.get('sid');

  // Ao voltar do Stripe: acerta já o perfil (o webhook também o faz) e recarrega algumas vezes até o plano aparecer.
  useEffect(() => {
    if (!back) return;
    let stop = false;
    (async () => {
      for (let i = 0; i < 4 && !stop; i++) {
        await syncBilling(sid);
        if (stop) return;
        await reload();
        await new Promise((r) => setTimeout(r, 2500));
      }
    })();
    return () => {
      stop = true;
    };
  }, [back, reload, sid]);

  async function go(body: Parameters<typeof openBilling>[0], key: string) {
    setBusy(key);
    setErr(null);
    const e = await openBilling(body);
    if (e) {
      setErr(e);
      setBusy(null);
    }
  }

  // Sem subscrição: primeiro a escolha (renovação automática ou pagamento único). Com subscrição: o Stripe mostra a mudança de plano.
  const choose = (id: PaidPlan) => (renewing ? go({ action: 'checkout', plan: id, period }, id) : setConfirm(id));
  const chosen = PLANS.find((p) => p.id === confirm);
  const chosenOffer = chosen ? offerOf(prices, chosen, period) : null;

  return (
    <div className="mx-auto max-w-[calc(24rem_+_70%)] space-y-10">
      <div className="relative text-center">
        <ThemeMenu className="!absolute right-0 top-0 z-10 hidden text-left lg:block" />
        <div className="pointer-events-none absolute inset-x-0 -top-10 mx-auto h-40 w-[28rem] max-w-full rounded-full bg-amber/10 blur-3xl" />
        <span className="relative inline-flex items-center gap-1.5 rounded-full bg-amber-soft px-3 py-1 text-xs font-bold tracking-wider text-amber ring-1 ring-inset ring-amber/25">
          <Icon name="crown" className="h-3.5 w-3.5" /> EPC PRO
        </span>
        <h1 className="relative mt-4 text-3xl font-extrabold tracking-tight sm:text-5xl">
          Aposta com dados,
          <br className="sm:hidden" /> <span className="text-amber">não com palpites.</span>
        </h1>
        <p className="relative mx-auto mt-4 max-w-xl text-sub">
          Todas as ferramentas de análise, alertas ao vivo e o diagnóstico da tua banca.{canPurchase && ' Sem fidelização: cancela quando quiseres.'}
        </p>
      </div>

      {back && (
        <div role="status" className="flex items-center justify-center gap-2 rounded-xl border border-win/30 bg-win-soft px-4 py-3 text-center text-sm text-win">
          <Icon name="check" className="h-4 w-4 shrink-0" />
          {once
            ? pro && plan && profile?.pro_until
              ? `Plano ${PLAN_NAME[plan]} ativo até ${longDate(profile.pro_until)}. Obrigado!`
              : 'Pagamento recebido! O plano fica ativo dentro de segundos. Com Multibanco, ativa assim que o pagamento for confirmado.'
            : pro && plan
              ? `Subscrição ativa: plano ${PLAN_NAME[plan]}. Obrigado!`
              : 'Pagamento recebido! O plano fica ativo dentro de segundos.'}
        </div>
      )}
      {params.has('cancelado') && (
        <div role="status" className="flex flex-wrap items-center justify-center gap-2 rounded-xl border border-line bg-white/[0.03] px-4 py-3 text-center text-sm text-sub">
          <Icon name="info" className="h-4 w-4 shrink-0" /> Pagamento não concluído: não foi cobrado nada.
          <button className="font-semibold underline hover:text-fg" onClick={() => setParams({}, { replace: true })}>
            Fechar
          </button>
        </div>
      )}
      {err && (
        <div role="alert" className="flex items-center justify-center gap-2 rounded-xl border border-loss/30 bg-loss-soft px-4 py-3 text-center text-sm text-loss">
          <Icon name="alert" className="h-4 w-4 shrink-0" /> {err}
        </div>
      )}

      {pro && <Status busy={busy === 'portal'} onManage={() => go({ action: 'portal' }, 'portal')} />}
      {canPurchase && !SALES_OPEN ? (
        <div role="status" className="card mx-auto flex max-w-md flex-col items-center gap-2 p-6 text-center">
          <Icon name="info" className="h-5 w-5 text-amber" />
          <p className="font-bold">Planos indisponíveis de momento</p>
          <p className="text-sm text-sub">As compras de planos estão fechadas. {pro ? 'O teu plano continua ativo até ao fim do período.' : 'Volta em breve.'}</p>
        </div>
      ) : canPurchase ? (
        <>
          <BillingNotice />
          {periods.length > 1 && (
            <div className="flex justify-center">
              <Segmented label="Período de cobrança" value={period} onChange={setPeriod} options={periods.map((d) => ({ value: d, label: PERIOD_TEXT[d].tab }))} />
            </div>
          )}
          <PlanGrid current={plan} fromStripe={fromStripe} extend={fromStripe && !renewing} busy={busy} onChoose={choose} period={period} prices={prices} />
        </>
      ) : !pro ? (
        <div className="card mx-auto max-w-md p-6 text-center text-sm text-sub">A tua conta está no plano gratuito.</div>
      ) : null}

      <Included />
      <p className="flex items-center justify-center gap-1.5 text-center text-xs text-dim">
        <Icon name="shield" className="h-3.5 w-3.5 shrink-0" />
        {canPurchase && SALES_OPEN && 'Pagamento seguro via Stripe: renovação automática ou pagamento único com MB WAY / Multibanco. '}As previsões são estimativas estatísticas e não garantem lucro. Aposta com responsabilidade (18+).
      </p>

      {SALES_OPEN && chosen && chosenOffer && (
        <ConfirmSubscribe
          plan={chosen}
          offer={chosenOffer}
          period={period}
          busy={busy === chosen.id}
          onClose={() => setConfirm(null)}
          onGo={(mode) => go({ action: mode === 'once' ? 'buy' : 'checkout', plan: chosen.id, period }, chosen.id)}
        />
      )}
    </div>
  );
}

/** Plano ativo: quando renova (e quanto) ou até quando dura, se foi cancelado. */
function Status({ busy, onManage }: { busy: boolean; onManage: () => void }) {
  const { profile } = useData();
  const plan = planOf(profile);
  if (!profile || !plan) return null;
  const cancelled = profile.pro_cancel_at;
  return (
    <div className="card mx-auto max-w-md p-8 text-center">
      <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-gradient-to-br from-amber/30 to-amber/5 text-amber ring-1 ring-inset ring-amber/30">
        <Icon name="crown" className="h-6 w-6" />
      </span>
      <p className="mt-4 flex items-center justify-center gap-1.5 text-lg font-bold text-amber">
        Plano {PLAN_NAME[plan]} <Icon name="check" className="h-5 w-5" strokeWidth={2.4} />
      </p>
      {!profile.pro_plan ? (
        <p className="mt-1 text-sm text-sub">Acesso ativo até {longDate(profile.pro_until!)}.</p>
      ) : cancelled ? (
        <p className="mt-1 text-sm text-sub">
          Sem renovação automática: não voltas a ser cobrado. O acesso mantém-se até <b className="text-fg">{longDate(cancelled)}</b>. Podes prolongar em baixo (MB WAY, Multibanco ou cartão).
        </p>
      ) : (
        <p className="mt-1 text-sm text-sub">
          Renova automaticamente a <b className="text-fg">{longDate(profile.pro_until!)}</b>, com a cobrança do teu período (mensal, trimestral ou anual).
        </p>
      )}
      {canPurchase && profile.stripe_customer_id && (
        <>
          <button className="btn-ghost mt-6 min-h-[44px]" disabled={busy} onClick={onManage}>
            <Icon name="settings" className="h-4 w-4" /> {busy ? 'A abrir…' : cancelled ? 'Retomar ou gerir subscrição' : 'Gerir subscrição'}
          </button>
          <p className="mt-2 text-xs text-dim">Cancelar, mudar de plano, trocar o cartão ou ver faturas.</p>
        </>
      )}
    </div>
  );
}

/** O aviso da cobrança mensal, sempre à vista por cima dos planos. */
function BillingNotice() {
  return (
    <div className="mx-auto flex max-w-2xl items-start gap-3 rounded-xl border border-amber/30 bg-amber-soft px-4 py-3 text-sm text-sub">
      <Icon name="refresh" className="mt-0.5 h-4 w-4 shrink-0 text-amber" />
      <p>
        <b className="text-fg">Pagamento automático.</b> Ao subscrever, o valor do plano é cobrado logo e depois <b className="text-fg">no início de cada período</b> (mês, trimestre ou ano,
        conforme escolheres), no método de pagamento que usares, até cancelares. Sem fidelização: cancelas quando quiseres e o acesso continua até ao fim do período já pago.{' '}
        <b className="text-fg">Preferes MB WAY ou Multibanco?</b> Escolhe "Pagamento único": pagas só o período escolhido, sem renovação.
      </p>
    </div>
  );
}

/** Antes do Stripe: o que vai ser cobrado e quando, e um visto obrigatório a confirmar que percebeu. */
function ConfirmSubscribe({
  plan,
  offer,
  period,
  busy,
  onClose,
  onGo,
}: {
  plan: (typeof PLANS)[number];
  offer: Offer;
  period: BillingPeriod;
  busy: boolean;
  onClose: () => void;
  onGo: (mode: 'sub' | 'once') => void;
}) {
  const { profile } = useData();
  const [agree, setAgree] = useState(false);
  const [mode, setMode] = useState<'sub' | 'once'>('sub');
  const t = PERIOD_TEXT[period];
  const next = new Date();
  next.setMonth(next.getMonth() + PERIOD_MONTHS[period]);
  // Pagamento único: soma ao que ainda falta do plano atual.
  const left = profile?.pro_until ? new Date(profile.pro_until).getTime() : 0;
  const onceUntil = new Date(Math.max(Date.now(), left));
  onceUntil.setMonth(onceUntil.getMonth() + PERIOD_MONTHS[period]);
  const n = PERIOD_MONTHS[period];
  const span = n === 1 ? '1 mês' : n === 12 ? '1 ano' : `${n} meses`;
  const modes = [
    { id: 'sub' as const, icon: 'refresh' as IconName, title: 'Renovação automática', sub: `Cartão, Apple Pay ou Google Pay · ${t.every}` },
    { id: 'once' as const, icon: 'wallet' as IconName, title: 'Pagamento único', sub: `MB WAY, Multibanco ou cartão · ${span}, sem renovação` },
  ];
  return (
    <Modal title={`Plano ${plan.name} (${t.adj})`} onClose={onClose}>
      <div className="space-y-4 text-sm">
        <div className="flex items-baseline justify-between rounded-xl border border-line bg-white/[0.03] px-4 py-3">
          <span className="font-bold">EPC {plan.name}</span>
          <span>
            <b className="nums text-xl">{eur(offer.eur)}</b> <span className="text-sub">/{t.unit}</span>
          </span>
        </div>
        <div role="radiogroup" aria-label="Forma de pagamento" className="grid gap-2 sm:grid-cols-2">
          {modes.map((m) => (
            <button
              key={m.id}
              type="button"
              role="radio"
              aria-checked={mode === m.id}
              onClick={() => setMode(m.id)}
              className={`flex min-h-[44px] items-start gap-2.5 rounded-xl border px-3 py-2.5 text-left transition-colors ${mode === m.id ? 'border-amber/60 bg-amber-soft' : 'border-line hover:border-amber/40'}`}
            >
              <Icon name={m.icon} className={`mt-0.5 h-4 w-4 shrink-0 ${mode === m.id ? 'text-amber' : 'text-dim'}`} />
              <span>
                <b className="block text-fg">{m.title}</b>
                <span className="text-xs text-sub">{m.sub}</span>
              </span>
            </button>
          ))}
        </div>
        {mode === 'once' ? (
          <ul className="space-y-3 text-sub">
            <li className="flex gap-2.5">
              <Icon name="calendar" className="mt-0.5 h-4 w-4 shrink-0 text-amber" />
              <span>
                Pagas <b className="nums text-fg">{eur(offer.eur)}</b> uma vez e o plano fica ativo até <b className="nums text-fg">{longDate(onceUntil)}</b>
                {left > Date.now() && ' (somado ao tempo que ainda tens)'}.
              </span>
            </li>
            <li className="flex gap-2.5">
              <Icon name="x" className="mt-0.5 h-4 w-4 shrink-0 text-amber" />
              <span>Não há cobranças automáticas. Quando acabar, voltas ao plano gratuito, a não ser que pagues outro período.</span>
            </li>
            <li className="flex gap-2.5">
              <Icon name="shield" className="mt-0.5 h-4 w-4 shrink-0 text-amber" />
              <span>Com MB WAY confirmas no telemóvel. Com Multibanco recebes uma referência e o plano ativa quando o pagamento for confirmado.</span>
            </li>
          </ul>
        ) : (
        <ul className="space-y-3 text-sub">
          <li className="flex gap-2.5">
            <Icon name="calendar" className="mt-0.5 h-4 w-4 shrink-0 text-amber" />
            <span>
              Pagas <b className="nums text-fg">{eur(offer.eur)}</b> hoje. Depois, <b className="text-fg">{t.every}</b> sai automaticamente o mesmo valor do método de pagamento que
              escolheres (a próxima cobrança é a <span className="nums text-fg">{longDate(next)}</span>).
            </span>
          </li>
          <li className="flex gap-2.5">
            <Icon name="x" className="mt-0.5 h-4 w-4 shrink-0 text-amber" />
            <span>
              Cancelas quando quiseres em <b className="text-fg">Definições → Subscrição</b> ou nesta página. Depois de cancelar não há mais cobranças e o acesso fica até ao fim do {t.unit} pago.
            </span>
          </li>
          <li className="flex gap-2.5">
            <Icon name="shield" className="mt-0.5 h-4 w-4 shrink-0 text-amber" />
            <span>O pagamento é feito no Stripe: o EPC nunca vê os dados do cartão. O recibo de cada cobrança chega ao teu email.</span>
          </li>
        </ul>
        )}
        {mode === 'sub' && (
        <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-line px-4 py-3 hover:border-amber/40">
          <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} className="mt-0.5 h-4 w-4 shrink-0 accent-amber" />
          <span>
            Percebi que vou ser cobrado <b className="nums text-fg">{eur(offer.eur)}</b> {t.every} até cancelar.
          </span>
        </label>
        )}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button className="btn-ghost min-h-[44px]" onClick={onClose}>
            Voltar
          </button>
          <button className="btn-primary min-h-[44px]" disabled={(mode === 'sub' && !agree) || busy} onClick={() => onGo(mode)}>
            <Icon name="lock" className="h-4 w-4" /> {busy ? 'A abrir o pagamento…' : 'Continuar para o pagamento'}
          </button>
        </div>
      </div>
    </Modal>
  );
}

/** Os três planos mensais. Com subscrição: o atual fica marcado e os outros mudam de plano no Stripe. */
function PlanGrid({
  current,
  fromStripe,
  extend,
  busy,
  onChoose,
  period,
  prices,
}: {
  current: PaidPlan | null;
  fromStripe: boolean;
  /** Plano sem renovação (pagamento único ou cancelado): pode pagar mais tempo. */
  extend: boolean;
  busy: string | null;
  onChoose: (p: PaidPlan) => void;
  period: BillingPeriod;
  prices: PlanPrice[] | null;
}) {
  const t = PERIOD_TEXT[period];
  // PRO dado à mão (sem subscrição): não há nada para comprar.
  const manual = current != null && !fromStripe;
  return (
    <div>
      <p className="mb-4 flex items-center justify-center gap-2 text-center text-sm font-semibold text-amber">
        <Icon name="tag" className="h-4 w-4" /> Preços Black Friday · {t.adj}
      </p>
      <div className="grid items-stretch gap-4 md:grid-cols-3">
        {PLANS.map((p) => {
          const o = offerOf(prices, p, period);
          if (!o) return null;
          const mine = current === p.id;
          const label = busy === p.id ? 'A abrir…' : mine ? (extend ? `Prolongar ${p.name}` : 'Plano atual') : manual ? 'Já tens acesso' : current ? `Mudar para ${p.name}` : `Subscrever ${p.name}`;
          return (
            <div
              key={p.id}
              className={`card relative flex flex-col p-6 ${p.hero ? 'border-amber/50 shadow-[0_20px_60px_-25px_rgba(245,179,0,0.45)] md:-translate-y-2' : ''} ${mine ? 'ring-2 ring-amber/60' : ''}`}
            >
              {mine ? (
                <span className="absolute -top-3 left-6 rounded-full bg-win px-2.5 py-0.5 text-[11px] font-bold text-ink">O teu plano</span>
              ) : (
                p.hero && <span className="absolute -top-3 left-6 rounded-full bg-amber px-2.5 py-0.5 text-[11px] font-bold text-ink">Mais escolhido</span>
              )}
              <p className="font-extrabold tracking-wide">{p.name}</p>
              <p className="mt-4 flex items-baseline gap-2">
                <span className="nums text-4xl font-extrabold tracking-tight">{eur(o.month)}</span>
                <span className="text-sub">/mês</span>
              </p>
              <p className="nums mt-1 min-h-[1rem] text-xs text-dim">
                {o.was != null && (
                  <>
                    <span className="line-through">{eur(o.was)}</span> · poupas {Math.round((1 - o.month / o.was) * 100)}%
                  </>
                )}
              </p>
              <ul className="mt-5 flex-1 space-y-2 text-sm text-sub">
                <li className="flex items-center gap-2 font-semibold text-fg">
                  <Icon name="sparkles" className="h-4 w-4 text-amber" /> {p.ai} {p.ai === 1 ? 'análise diária' : 'análises diárias'} com IA
                </li>
                {p.perks.map((t) => (
                  <li key={t} className="flex items-center gap-2">
                    <Icon name="check" className="h-4 w-4 text-win" strokeWidth={2.2} /> {t}
                  </li>
                ))}
              </ul>
              <button
                className={`${p.hero && !mine && !manual ? 'btn-primary' : 'btn-ghost'} mt-6 min-h-[48px] w-full`}
                disabled={(mine && !extend) || manual || busy != null}
                onClick={() => onChoose(p.id)}
              >
                {label}
              </button>
              <p className="mt-2 text-center text-[11px] text-dim">
                {eur(o.eur)} {t.every} ou pagamento único (MB WAY, Multibanco)
              </p>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** "O que está incluído": um índice e cada ferramenta explicada com passos e capturas, como o guia do Início. */
function Included() {
  const go = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  return (
    <section aria-labelledby="incluido-t" className="space-y-8">
      <div className="text-center">
        <h2 id="incluido-t" className="text-2xl font-extrabold tracking-tight">
          O que está incluído
        </h2>
        <p className="mx-auto mt-1 max-w-xl text-sm text-sub">Cada ferramenta explicada, com capturas das páginas.</p>
      </div>
      <nav aria-label="Ferramentas incluídas" className="flex flex-wrap justify-center gap-2">
        {FEATURES.map((f) => (
          <button
            key={f.id}
            type="button"
            onClick={() => go(f.id)}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-line px-2.5 text-sm text-sub hover:border-amber/40 hover:text-fg"
          >
            <Icon name={f.icon} className="h-4 w-4" /> {f.title}
            {f.min !== 'pro' && <PlanTag plan={f.min} />}
          </button>
        ))}
      </nav>
      <div className="space-y-12">
        {FEATURES.map((f) => (
          <section key={f.id} id={f.id} className="scroll-mt-20 space-y-4 lg:scroll-mt-6" aria-labelledby={`${f.id}-t`}>
            <header className="flex items-start gap-3">
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-amber-soft text-amber">
                <Icon name={f.icon} className="h-5 w-5" />
              </span>
              <div className="min-w-0">
                <h3 id={`${f.id}-t`} className="flex flex-wrap items-center gap-2 text-xl font-extrabold">
                  {f.title} <PlanTag plan={f.min} />
                </h3>
                <p className="mt-0.5 max-w-2xl text-sm leading-relaxed text-sub">{f.intro}</p>
              </div>
            </header>
            <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)] lg:items-start">
              <div className="card p-4">
                <p className="mb-3 text-xs font-bold uppercase tracking-widest text-dim">Como funciona</p>
                <Steps steps={f.steps} />
              </div>
              <div className="space-y-3">
                {f.shots.map((s) => (
                  <Figure key={s.src} s={s} />
                ))}
              </div>
            </div>
          </section>
        ))}
      </div>
      <p className="text-center text-xs text-dim">As imagens usam dados fictícios.</p>
    </section>
  );
}

/** Em que planos está a ferramenta. */
function PlanTag({ plan }: { plan: PaidPlan }) {
  return (
    <span className="rounded-md bg-amber-soft px-1.5 py-0.5 text-[10px] font-bold tracking-wider text-amber">{plan === 'pro' ? 'TODOS OS PLANOS' : plan === 'elite' ? 'SÓ ELITE' : `${PLAN_NAME[plan]} E ELITE`}</span>
  );
}
