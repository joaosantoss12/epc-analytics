import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Icon, type IconName } from '../components/Icon';
import { useData } from '../context/DataContext';
import { openBilling } from '../lib/billing';
import { canPurchase } from '../lib/native';
import { isPro } from '../lib/types';

// Planos mensais (preços de Black Friday). Por agora só a apresentação: a compra abre quando os planos estiverem ligados ao Stripe.
const PLANS: { id: string; name: string; price: number; was: number; ai: number; perks: string[]; hero?: boolean }[] = [
  { id: 'pro', name: 'PRO', price: 7.99, was: 10.99, ai: 1, perks: ['Diagnóstico da banca', 'Construtor de múltiplas', 'Previsões, Value Bets e Planeamento'] },
  { id: 'master', name: 'MASTER', price: 10.99, was: 14.99, ai: 3, perks: ['Tudo do PRO', 'Bots de alertas ao vivo', 'Clonar bots da Comunidade'], hero: true },
  { id: 'elite', name: 'ELITE', price: 20.99, was: 27.99, ai: 5, perks: ['Tudo do MASTER', 'Todas as ferramentas e novidades', 'Prioridade no suporte'] },
];
const eur = (n: number) => `${n.toFixed(2).replace('.', ',')}€`;

const FEATURES: [IconName, string, string][] = [
  ['sparkles', 'Previsões', 'Probabilidades de Poisson para cada mercado dos próximos jogos.'],
  ['gem', 'Value Bets', 'Odds das casas acima da odd justa do modelo, ordenadas por valor.'],
  ['activity', 'Planeamento', 'Filtra os jogos do dia pelo perfil de golos das equipas.'],
  ['bell', 'Alertas no Telegram', 'Bots que vigiam os jogos ao vivo com as tuas regras.'],
  ['stethoscope', 'Diagnóstico', 'Descobre onde ganhas, onde perdes e quando entras em tilt.'],
];

export default function Pro() {
  const { profile } = useData();
  const [params] = useSearchParams();
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const pro = isPro(profile);

  async function go(body: Parameters<typeof openBilling>[0], key: string) {
    setBusy(key);
    setErr(null);
    const e = await openBilling(body);
    if (e) {
      setErr(e);
      setBusy(null);
    }
  }

  return (
    <div className="mx-auto max-w-[calc(19.2rem_+_70%)] space-y-10">
      <div className="relative text-center">
        <div className="pointer-events-none absolute inset-x-0 -top-10 mx-auto h-40 w-[28rem] max-w-full rounded-full bg-amber/10 blur-3xl" />
        <span className="relative inline-flex items-center gap-1.5 rounded-full bg-amber-soft px-3 py-1 text-xs font-bold tracking-wider text-amber ring-1 ring-inset ring-amber/25">
          <Icon name="crown" className="h-3.5 w-3.5" /> STAKELY PRO
        </span>
        <h1 className="relative mt-4 text-3xl font-extrabold tracking-tight sm:text-5xl">
          Aposta com dados,
          <br className="sm:hidden" /> <span className="text-amber">não com palpites.</span>
        </h1>
        <p className="relative mx-auto mt-4 max-w-xl text-sub">
          Todas as ferramentas de análise, alertas ao vivo e o diagnóstico da tua banca.{canPurchase && ' Cancela quando quiseres.'}
        </p>
      </div>

      {params.get('ok') && (
        <div role="status" className="flex items-center justify-center gap-2 rounded-xl border border-win/30 bg-win-soft px-4 py-3 text-center text-sm text-win">
          <Icon name="check" className="h-4 w-4" /> Pagamento recebido! O PRO fica ativo em poucos segundos. Se não aparecer, recarrega a página.
        </div>
      )}
      {err && (
        <div role="alert" className="flex items-center justify-center gap-2 rounded-xl border border-loss/30 bg-loss-soft px-4 py-3 text-center text-sm text-loss">
          <Icon name="alert" className="h-4 w-4" /> {err}
        </div>
      )}

      {pro ? (
        <div className="card mx-auto max-w-md p-8 text-center">
          <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-gradient-to-br from-amber/30 to-amber/5 text-amber ring-1 ring-inset ring-amber/30">
            <Icon name="crown" className="h-6 w-6" />
          </span>
          <p className="mt-4 flex items-center justify-center gap-1.5 text-lg font-bold text-amber">
            És PRO <Icon name="check" className="h-5 w-5" strokeWidth={2.4} />
          </p>
          <p className="mt-1 text-sm text-sub">Ativo até {new Date(profile!.pro_until!).toLocaleDateString('pt-PT', { day: 'numeric', month: 'long', year: 'numeric' })}.</p>
          {canPurchase && profile?.stripe_customer_id && (
            <button className="btn-ghost mt-6" disabled={busy === 'portal'} onClick={() => go({ action: 'portal' }, 'portal')}>
              <Icon name="settings" className="h-4 w-4" /> {busy === 'portal' ? 'A abrir…' : 'Gerir subscrição'}
            </button>
          )}
        </div>
      ) : null}
      {canPurchase ? (
        <PlanGrid pro={pro} />
      ) : !pro ? (
        <div className="card mx-auto max-w-md p-6 text-center text-sm text-sub">A tua conta está no plano gratuito.</div>
      ) : null}

      <div>
        <p className="eyebrow mb-4 text-center">O que está incluído</p>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map(([icon, name, text]) => (
            <div key={name} className="card card-hover p-5">
              <span className="grid h-10 w-10 place-items-center rounded-xl bg-gradient-to-br from-amber/25 to-amber/5 text-amber ring-1 ring-inset ring-amber/25">
                <Icon name={icon} className="h-5 w-5" />
              </span>
              <p className="mt-3 font-semibold">{name}</p>
              <p className="mt-1 text-sm leading-relaxed text-sub">{text}</p>
            </div>
          ))}
        </div>
      </div>
      <p className="flex items-center justify-center gap-1.5 text-center text-xs text-dim">
        <Icon name="shield" className="h-3.5 w-3.5" />
        {canPurchase && 'Pagamento seguro via Stripe. '}As previsões são estimativas estatísticas e não garantem lucro. Aposta com responsabilidade (18+).
      </p>
    </div>
  );
}

/** Os três planos mensais. Quem já é PRO vê os botões desativados. */
function PlanGrid({ pro }: { pro: boolean }) {
  return (
    <div>
      <p className="mb-4 flex items-center justify-center gap-2 text-center text-sm font-semibold text-amber">
        <Icon name="tag" className="h-4 w-4" /> Preços Black Friday · plano mensal
      </p>
      <div className="grid items-stretch gap-4 md:grid-cols-3">
        {PLANS.map((p) => (
          <div key={p.id} className={`card relative flex flex-col p-6 ${p.hero ? 'border-amber/50 shadow-[0_20px_60px_-25px_rgba(245,179,0,0.45)] md:-translate-y-2' : ''}`}>
            {p.hero && <span className="absolute -top-3 left-6 rounded-full bg-amber px-2.5 py-0.5 text-[11px] font-bold text-ink">Mais escolhido</span>}
            <p className="font-extrabold tracking-wide">{p.name}</p>
            <p className="mt-4 flex items-baseline gap-2">
              <span className="nums text-4xl font-extrabold tracking-tight">{eur(p.price)}</span>
              <span className="text-sub">/mês</span>
            </p>
            <p className="nums mt-1 text-xs text-dim">
              <span className="line-through">{eur(p.was)}</span> · poupas {Math.round((1 - p.price / p.was) * 100)}%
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
            <button className={`${p.hero ? 'btn-primary' : 'btn-ghost'} mt-6 min-h-[48px] w-full`} disabled>
              {pro ? 'Já és PRO' : 'Em breve'}
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
