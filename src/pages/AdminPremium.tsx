import { useEffect, useState } from 'react';
import { Icon } from '../components/Icon';
import { SkeletonList } from '../components/ui';
import { adminPremium, adminPremiumDelete, adminPremiumPrice, adminPremiumSave, type AdminPremium, type AdminPremiumTip, type PremiumDraft } from '../lib/admin';
import { eur, fmtKick, fmtTipDay, RESULT_LABEL, type PremiumResult } from '../lib/premium';

type Msg = { ok: boolean; text: string } | null;
const RESULTS: PremiumResult[] = ['pending', 'won', 'lost', 'void'];
const lisbonDay = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Lisbon' }).format(d);

/** "AAAA-MM-DD" + "HH:mm" na hora de Lisboa → ISO (UTC), com a hora de verão certa. */
function lisbonIso(day: string, time: string) {
  const [y, m, d] = day.split('-').map(Number);
  const [hh, mm] = time.split(':').map(Number);
  const guess = Date.UTC(y, m - 1, d, hh, mm);
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Lisbon', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
      .formatToParts(new Date(guess))
      .map((x) => [x.type, x.value]),
  );
  const shown = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute);
  return new Date(guess - (shown - guess)).toISOString();
}

const empty = (): PremiumDraft & { time: string } => ({ day: lisbonDay(), match: '', league: '', kickoff: null, time: '', pick: '', odd: '', analysis: '', result: 'pending' });

/** Admin → Apostas Premium: preço e a aposta de cada dia (1 por dia). */
export default function AdminPremiumTab() {
  const [data, setData] = useState<AdminPremium | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [form, setForm] = useState<(PremiumDraft & { time: string }) | null>(null);

  useEffect(() => {
    adminPremium().then(setData, (e: Error) => setErr(e.message));
  }, []);

  if (err) return <p className="card p-4 text-sm text-loss">{err}</p>;
  if (!data) return <SkeletonList rows={3} />;

  const today = lisbonDay();
  const hasToday = data.tips.some((t) => t.day === today);
  const total = data.tips.reduce((a, t) => ({ n: a.n + t.sales.n, cents: a.cents + t.sales.cents, unsent: a.unsent + t.sales.unsent }), { n: 0, cents: 0, unsent: 0 });
  const edit = (t: AdminPremiumTip) =>
    setForm({ id: t.id, day: t.day, match: t.match, league: t.league ?? '', kickoff: t.kickoff, time: t.kickoff ? fmtKick(t.kickoff) : '', pick: t.pick, odd: t.odd ?? '', analysis: t.analysis ?? '', result: t.result });

  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <PriceForm price={data.price} onSaved={setData} />
        <div className="card grid grid-cols-3 gap-2 p-4 text-center">
          {[
            ['Vendas', String(total.n)],
            ['Faturado', eur(total.cents / 100)],
            ['Emails por enviar', String(total.unsent)],
          ].map(([k, v]) => (
            <div key={k}>
              <p className="text-[11px] uppercase tracking-wider text-dim">{k}</p>
              <p className={`mt-1 text-lg font-bold tabular-nums ${k.startsWith('Emails') && total.unsent ? 'text-amber' : ''}`}>{v}</p>
            </div>
          ))}
        </div>
      </div>

      {form ? (
        <TipForm initial={form} onCancel={() => setForm(null)} onSaved={(d) => (setData(d), setForm(null))} />
      ) : (
        <button type="button" className="btn-primary min-h-[44px]" onClick={() => setForm({ ...empty(), day: hasToday ? lisbonDay(new Date(Date.now() + 86400000)) : today })}>
          <Icon name="plus" className="h-4 w-4" /> Nova aposta premium
        </button>
      )}
      {!hasToday && !form && <p className="text-sm text-amber">Ainda não há aposta premium para hoje: os clientes veem "ainda não foi publicada".</p>}

      <div className="space-y-2">
        {data.tips.length === 0 && <p className="card p-4 text-sm text-sub">Ainda não criaste nenhuma aposta premium.</p>}
        {data.tips.map((t) => (
          <TipRow key={t.id} t={t} today={today} onEdit={() => edit(t)} onSaved={setData} />
        ))}
      </div>
    </div>
  );
}

function PriceForm({ price, onSaved }: { price: number; onSaved: (d: AdminPremium) => void }) {
  const [val, setVal] = useState(String(price));
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  const n = Number(val.replace(',', '.'));
  const valid = n >= 1 && n <= 500;
  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!valid) return;
    setBusy(true);
    setMsg(null);
    try {
      onSaved(await adminPremiumPrice(n));
      setMsg({ ok: true, text: `Novo preço: ${eur(n)}.` });
    } catch (e2) {
      setMsg({ ok: false, text: (e2 as Error).message });
    }
    setBusy(false);
  }
  return (
    <form className="card space-y-3 p-4" onSubmit={save}>
      <p className="font-semibold">Preço da aposta premium</p>
      <p className="text-xs text-sub">Pagamento único por aposta (Stripe). Vale para as compras feitas a partir de agora.</p>
      <div className="flex flex-wrap items-center gap-2">
        <input className="input w-28" inputMode="decimal" value={val} onChange={(e) => setVal(e.target.value)} aria-label="Preço em euros" />
        <span className="text-sm text-sub">€</span>
        <button className="btn-primary" type="submit" disabled={busy || !valid || n === price}>
          {busy ? 'A guardar…' : 'Guardar'}
        </button>
        {msg && (
          <span role={msg.ok ? 'status' : 'alert'} className={`text-xs ${msg.ok ? 'text-win' : 'text-loss'}`}>
            {msg.text}
          </span>
        )}
      </div>
    </form>
  );
}

function TipForm({ initial, onCancel, onSaved }: { initial: PremiumDraft & { time: string }; onCancel: () => void; onSaved: (d: AdminPremium) => void }) {
  const [f, setF] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      const { time, ...tip } = f;
      const odd = typeof tip.odd === 'string' ? (tip.odd.trim() ? Number(tip.odd.replace(',', '.')) : null) : tip.odd;
      onSaved(await adminPremiumSave({ ...tip, odd, kickoff: time ? lisbonIso(tip.day, time) : null }));
    } catch (e2) {
      setMsg({ ok: false, text: (e2 as Error).message });
      setBusy(false);
    }
  }

  const label = (text: string, el: React.ReactNode, cls = '') => (
    <label className={`block space-y-1 ${cls}`}>
      <span className="text-xs font-semibold text-sub">{text}</span>
      {el}
    </label>
  );

  return (
    <form className="card space-y-4 p-4" onSubmit={save}>
      <p className="font-semibold">{f.id ? 'Editar aposta premium' : 'Nova aposta premium'}</p>
      <div className="grid gap-3 sm:grid-cols-3">
        {label('Dia', <input className="input w-full" type="date" required value={f.day} onChange={(e) => set('day', e.target.value)} />)}
        {label('Hora do jogo (Lisboa)', <input className="input w-full" type="time" value={f.time} onChange={(e) => set('time', e.target.value)} />)}
        {label('Odd', <input className="input w-full" inputMode="decimal" placeholder="1.85" value={f.odd ?? ''} onChange={(e) => set('odd', e.target.value)} />)}
        {label('Jogo', <input className="input w-full" required minLength={3} maxLength={120} placeholder="Benfica - Porto" value={f.match} onChange={(e) => set('match', e.target.value)} />, 'sm:col-span-2')}
        {label('Competição', <input className="input w-full" maxLength={80} placeholder="Liga Portugal" value={f.league ?? ''} onChange={(e) => set('league', e.target.value)} />)}
        {label('Aposta', <input className="input w-full" required minLength={2} maxLength={160} placeholder="Mais de 2,5 golos" value={f.pick} onChange={(e) => set('pick', e.target.value)} />, 'sm:col-span-2')}
        {label(
          'Resultado',
          <select className="input w-full" value={f.result} onChange={(e) => set('result', e.target.value as PremiumResult)}>
            {RESULTS.map((r) => (
              <option key={r} value={r}>
                {RESULT_LABEL[r]}
              </option>
            ))}
          </select>,
        )}
        {label('Análise (opcional)', <textarea className="input min-h-[120px] w-full" maxLength={4000} value={f.analysis ?? ''} onChange={(e) => set('analysis', e.target.value)} />, 'sm:col-span-3')}
      </div>
      <p className="text-xs text-dim">Antes da compra o cliente só vê a competição, a hora e a odd. A venda fecha à hora do jogo.</p>
      <div className="flex flex-wrap items-center gap-2">
        <button className="btn-primary" type="submit" disabled={busy}>
          <Icon name="save" className="h-4 w-4" /> {busy ? 'A guardar…' : 'Guardar'}
        </button>
        <button className="btn-ghost" type="button" onClick={onCancel} disabled={busy}>
          Cancelar
        </button>
        {msg && (
          <span role="alert" className="text-xs text-loss">
            {msg.text}
          </span>
        )}
      </div>
    </form>
  );
}

function TipRow({ t, today, onEdit, onSaved }: { t: AdminPremiumTip; today: string; onEdit: () => void; onSaved: (d: AdminPremium) => void }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  async function del() {
    if (!window.confirm(`Apagar a aposta de ${fmtTipDay(t.day)}?`)) return;
    setBusy(true);
    try {
      onSaved(await adminPremiumDelete(t.id));
    } catch (e) {
      setMsg((e as Error).message);
      setBusy(false);
    }
  }
  const tone = t.result === 'won' ? 'text-win' : t.result === 'lost' ? 'text-loss' : 'text-sub';
  return (
    <div className={`card p-4 ${t.day === today ? 'ring-1 ring-inset ring-amber/40' : ''}`}>
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-xs capitalize text-dim">
            {t.day === today && <span className="mr-1 font-bold uppercase text-amber">Hoje ·</span>}
            {fmtTipDay(t.day)}
            {t.kickoff && ` · ${fmtKick(t.kickoff)}`}
            {t.league && ` · ${t.league}`}
          </p>
          <p className="mt-0.5 font-semibold">{t.match}</p>
          <p className="text-sm text-sub">
            {t.pick}
            {t.odd != null && <span className="ml-1 font-mono text-amber">@{Number(t.odd).toFixed(2)}</span>}
          </p>
        </div>
        <div className="text-right text-xs">
          <p className={`font-bold ${tone}`}>{RESULT_LABEL[t.result]}</p>
          <p className="mt-1 tabular-nums text-sub">
            {t.sales.n} {t.sales.n === 1 ? 'venda' : 'vendas'} · {eur(t.sales.cents / 100)}
          </p>
          {t.sales.unsent > 0 && <p className="text-amber">{t.sales.unsent} email(s) por enviar</p>}
        </div>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button type="button" className="btn-ghost min-h-[40px]" onClick={onEdit}>
          <Icon name="edit" className="h-4 w-4" /> Editar
        </button>
        {t.sales.n === 0 && (
          <button type="button" className="btn-ghost min-h-[40px] text-loss" onClick={del} disabled={busy}>
            <Icon name="trash" className="h-4 w-4" /> Apagar
          </button>
        )}
        {msg && <span className="text-xs text-loss">{msg}</span>}
      </div>
    </div>
  );
}
