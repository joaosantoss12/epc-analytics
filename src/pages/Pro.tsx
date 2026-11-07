import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Icon, type IconName } from '../components/Icon';
import { useData } from '../context/DataContext';
import { openBilling, type Plan } from '../lib/billing';
import { canPurchase } from '../lib/native';
import { isPro } from '../lib/types';

const PLANS: { id: Plan; name: string; price: number; per: string; months: number; tag?: string }[] = [
  { id: 'monthly', name: 'Mensal', price: 15, per: '/mês', months: 1 },
  { id: 'quarterly', name: 'Trimestral', price: 36, per: '/3 meses', months: 3, tag: 'Poupa 20%' },
  { id: 'yearly', name: 'Anual', price: 120, per: '/ano', months: 12, tag: 'Melhor valor' },
];

const FEATURES: [IconName, string, string][] = [
  ['sparkles', 'Previsões', 'Probabilidades de Poisson para cada mercado dos próximos jogos.'],
  ['gem', 'Value Bets', 'Odds das casas acima da odd justa do modelo, ordenadas por valor.'],
  ['activity', 'Planeamento Live', 'Filtra os jogos do dia pelo perfil de golos das equipas.'],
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
      ) : !canPurchase ? (
        <div className="card mx-auto max-w-md p-6 text-center text-sm text-sub">A tua conta está no plano gratuito.</div>
      ) : (
        <div className="grid items-stretch gap-4 md:grid-cols-3">
          {PLANS.map((p) => {
            const hero = p.id === 'yearly';
            return (
              <div
                key={p.id}
                className={`card relative flex flex-col p-6 ${hero ? 'border-amber/50 shadow-[0_20px_60px_-25px_rgba(245,179,0,0.45)] md:-translate-y-2' : ''}`}
              >
                {p.tag && (
                  <span className={`absolute -top-3 left-6 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${hero ? 'bg-amber text-ink' : 'bg-white/10 text-fg'}`}>{p.tag}</span>
                )}
                <p className="font-semibold">{p.name}</p>
                <p className="mt-4 flex items-baseline gap-1">
                  <span className="nums text-4xl font-extrabold tracking-tight">{p.price}€</span>
                  <span className="text-sub">{p.per}</span>
                </p>
                <p className="nums mt-1 text-xs text-dim">{(p.price / p.months).toFixed(2).replace('.', ',')}€ por mês</p>
                <ul className="mt-5 space-y-2 text-sm text-sub">
                  {['Todas as ferramentas PRO', 'Alertas ilimitados', 'Cancela quando quiseres'].map((t) => (
                    <li key={t} className="flex items-center gap-2">
                      <Icon name="check" className="h-4 w-4 text-win" strokeWidth={2.2} /> {t}
                    </li>
                  ))}
                </ul>
                <button className={`${hero ? 'btn-primary' : 'btn-ghost'} mt-6 min-h-[48px] w-full`} disabled={!!busy} onClick={() => go({ action: 'checkout', plan: p.id }, p.id)}>
                  {busy === p.id ? 'A abrir…' : 'Escolher'}
                  {busy !== p.id && <Icon name="arrowRight" className="h-4 w-4" />}
                </button>
              </div>
            );
          })}
        </div>
      )}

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
