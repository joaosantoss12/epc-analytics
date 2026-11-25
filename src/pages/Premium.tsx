import { useEffect, useState } from 'react';
import { Navigate, useSearchParams } from 'react-router-dom';
import { Icon } from '../components/Icon';
import { PageHeader, SkeletonList } from '../components/ui';
import { canPurchase } from '../lib/native';
import {
  eur,
  fmtKick,
  fmtTipDay,
  premiumCheckout,
  premiumConfirm,
  premiumState,
  RESULT_LABEL,
  type PremiumResult,
  type PremiumState,
  type PremiumTip,
} from '../lib/premium';

const TELEGRAM_FREE = 'https://t.me/+JmHiwEn_RLw5MTlk';
const RESULT_CLS: Record<PremiumResult, string> = {
  pending: 'bg-white/[0.05] text-sub ring-line',
  won: 'bg-win-soft text-win ring-win/30',
  lost: 'bg-loss-soft text-loss ring-loss/30',
  void: 'bg-white/[0.05] text-dim ring-line',
};

function ResultBadge({ r }: { r: PremiumResult }) {
  return <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ring-1 ring-inset ${RESULT_CLS[r]}`}>{RESULT_LABEL[r]}</span>;
}

/** A aposta completa (comprada). */
function TipBody({ t }: { t: PremiumTip }) {
  return (
    <div className="space-y-3">
      <div>
        <p className="text-lg font-bold leading-snug">{t.match}</p>
        <p className="text-sm text-sub">{[t.league, t.kickoff ? `${fmtKick(t.kickoff)}` : null].filter(Boolean).join(' · ')}</p>
      </div>
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-amber/30 bg-amber-soft px-4 py-3">
        <Icon name="target" className="h-5 w-5 shrink-0 text-amber" />
        <p className="min-w-0 flex-1 font-semibold">{t.pick}</p>
        {t.odd != null && <span className="font-mono text-lg font-bold tabular-nums text-amber">@{Number(t.odd).toFixed(2)}</span>}
      </div>
      {t.analysis && <p className="whitespace-pre-line text-sm leading-relaxed text-sub">{t.analysis}</p>}
    </div>
  );
}

/** Apostas Premium EPC: 1 aposta por dia, desbloqueada com um pagamento único (Stripe). */
export default function Premium() {
  const [params, setParams] = useSearchParams();
  const [st, setSt] = useState<PremiumState | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [show, setShow] = useState(false);

  useEffect(() => {
    if (!canPurchase) return;
    const session = params.get('session_id');
    const cancelled = params.has('cancelado');
    if (session || cancelled) setParams({}, { replace: true });
    if (cancelled) setNote({ ok: false, text: 'Pagamento cancelado. Não foi cobrado nada.' });
    let alive = true;
    (async () => {
      try {
        if (!session) return void (alive && setSt(await premiumState()));
        // O Stripe pode demorar uns segundos a dar o pagamento como feito.
        for (let i = 0; i < 4; i++) {
          const s = await premiumConfirm(session);
          if (!alive) return;
          setSt(s);
          if (s.paid) {
            setShow(true);
            setNote({ ok: true, text: `Pagamento confirmado! A aposta de hoje está desbloqueada${s.email ? ' e também segue para o teu email' : ''}.` });
            return;
          }
          await new Promise((r) => setTimeout(r, 2500));
        }
        setNote({ ok: false, text: 'O pagamento ainda está a ser processado (ex.: Multibanco). A aposta aparece aqui assim que ficar pago.' });
      } catch (e) {
        if (alive) setErr((e as Error).message);
      }
    })();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!canPurchase) return <Navigate to="/" replace />;

  async function buy() {
    setBusy(true);
    setNote(null);
    try {
      await premiumCheckout();
    } catch (e) {
      setNote({ ok: false, text: (e as Error).message });
      setBusy(false);
    }
  }

  const t = st?.today;
  const mineToday = t?.bought ? st!.purchases.find((p) => p.day === t.day) : undefined;
  const past = (st?.purchases ?? []).filter((p) => p !== mineToday);

  return (
    <div className="mx-auto max-w-[calc(24rem_+_70%)] space-y-6">
      <PageHeader icon="ticket" title="Apostas Premium EPC" subtitle="Uma aposta por dia, escolhida e explicada pela equipa EPC." />

      {note && (
        <p role={note.ok ? 'status' : 'alert'} className={`card flex items-start gap-2 p-4 text-sm ${note.ok ? 'text-win' : 'text-sub'}`}>
          <Icon name={note.ok ? 'check' : 'info'} className="mt-0.5 h-4 w-4 shrink-0" /> {note.text}
        </p>
      )}
      {err && (
        <p role="alert" className="card p-4 text-sm text-loss">
          {err}
        </p>
      )}

      {!st && !err ? (
        <SkeletonList rows={1} className="h-64" />
      ) : st && !t ? (
        <div className="card relative overflow-hidden px-6 py-12 text-center">
          <div className="pointer-events-none absolute inset-x-0 -top-16 mx-auto h-48 w-[30rem] max-w-full rounded-full bg-amber/10 blur-3xl" />
          <span className="relative mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-gradient-to-br from-amber/30 to-amber/5 text-amber ring-1 ring-inset ring-amber/30">
            <Icon name="clock" className="h-6 w-6" />
          </span>
          <h2 className="relative mt-5 text-xl font-extrabold tracking-tight sm:text-2xl">A aposta de hoje ainda não foi publicada</h2>
          <p className="relative mx-auto mt-2 max-w-md text-sub">Volta mais logo. Enquanto isso, junta-te ao grupo grátis no Telegram.</p>
          <a href={TELEGRAM_FREE} target="_blank" rel="noopener noreferrer" className="btn-ghost relative mt-5 inline-flex min-h-[44px]">
            <Icon name="send" className="h-4 w-4" /> Grupo Grátis EPC
          </a>
        </div>
      ) : (
        t && (
          <section className="card relative overflow-hidden p-5 sm:p-6" aria-label="Aposta premium de hoje">
            <div className="pointer-events-none absolute -right-20 -top-24 h-56 w-56 rounded-full bg-amber/10 blur-3xl" />
            <div className="relative flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-soft px-3 py-1 text-xs font-bold tracking-wider text-amber ring-1 ring-inset ring-amber/25">
                <Icon name="star" className="h-3.5 w-3.5" /> APOSTA DE HOJE
              </span>
              <span className="text-sm capitalize text-sub">{fmtTipDay(t.day)}</span>
              {mineToday && <span className="ml-auto"><ResultBadge r={mineToday.result} /></span>}
            </div>

            {mineToday ? (
              <div className="relative mt-5">
                {show ? (
                  <TipBody t={mineToday} />
                ) : (
                  <button type="button" className="btn-primary min-h-[48px] w-full sm:w-auto" onClick={() => setShow(true)}>
                    <Icon name="eye" className="h-4 w-4" /> Ver a aposta de hoje
                  </button>
                )}
                <p className="mt-4 text-xs text-dim">
                  {mineToday.emailed ? 'Também a enviámos para o teu email. ' : ''}Fica aqui disponível sempre que quiseres.
                </p>
              </div>
            ) : (
              <div className="relative mt-5 space-y-5">
                <dl className="grid grid-cols-3 gap-2 text-center">
                  {[
                    ['Competição', t.league ?? '—'],
                    ['Hora', t.kickoff ? fmtKick(t.kickoff) : '—'],
                    ['Odd', t.odd != null ? Number(t.odd).toFixed(2) : '—'],
                  ].map(([k, v]) => (
                    <div key={k} className="rounded-xl border border-line bg-white/[0.02] px-2 py-3">
                      <dt className="text-[11px] uppercase tracking-wider text-dim">{k}</dt>
                      <dd className="mt-1 truncate font-bold tabular-nums">{v}</dd>
                    </div>
                  ))}
                </dl>
                <div className="relative overflow-hidden rounded-xl border border-line px-4 py-5" aria-hidden>
                  <div className="select-none space-y-2 blur-[6px]">
                    <p className="font-bold">Equipa da casa - Equipa de fora</p>
                    <p className="text-sm text-sub">Mercado escolhido pela equipa EPC com a análise completa do jogo, forma das equipas e porquê.</p>
                  </div>
                  <span className="absolute inset-0 grid place-items-center">
                    <Icon name="lock" className="h-6 w-6 text-amber" />
                  </span>
                </div>
                {t.onSale ? (
                  <div className="flex flex-wrap items-center gap-3">
                    <button type="button" className="btn-primary min-h-[48px] px-6" onClick={buy} disabled={busy}>
                      <Icon name="lock" className="h-4 w-4" /> {busy ? 'A abrir o pagamento…' : `Desbloquear por ${eur(st!.price)}`}
                    </button>
                    <p className="text-xs text-dim">Pagamento único e seguro (Stripe). A aposta fica logo aqui{st!.email ? ' e chega-te por email' : ''}.</p>
                  </div>
                ) : (
                  <p className="text-sm text-sub">O jogo de hoje já começou: a venda desta aposta fechou. Volta amanhã.</p>
                )}
              </div>
            )}
          </section>
        )
      )}

      {past.length > 0 && (
        <section className="space-y-3" aria-label="As tuas apostas premium">
          <h2 className="font-bold">As tuas apostas premium</h2>
          {past.map((p) => (
            <details key={p.id} className="card group p-4">
              <summary className="flex min-h-[44px] cursor-pointer list-none items-center gap-3">
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold">{p.match}</span>
                  <span className="block text-xs capitalize text-dim">{fmtTipDay(p.day)}</span>
                </span>
                <ResultBadge r={p.result} />
                <Icon name="menu" className="h-4 w-4 text-dim" />
              </summary>
              <div className="mt-4 border-t border-line pt-4">
                <TipBody t={p} />
              </div>
            </details>
          ))}
        </section>
      )}
    </div>
  );
}
