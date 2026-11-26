import { lazy, Suspense, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Icon } from '../components/Icon';
import { PageHeader, PlanBadge, Segmented, SkeletonList } from '../components/ui';
import { useData } from '../context/DataContext';
import { adminPrices, adminSetPrice, adminSetTrialDays, adminSetUser, adminTrialDays, adminUsers, type AdminUser } from '../lib/admin';
import { PERIOD_MONTHS, type BillingPeriod, type PlanPrice } from '../lib/billing';
import { PLAN_NAME, type PaidPlan } from '../lib/types';
import { SupportThread } from '../components/SupportThread';
import { allTickets, type Ticket, type TicketStatus } from '../lib/support';
import { TicketFilter, TicketList } from './Support';

const TipStats = lazy(() => import('./TipStats'));
const Traffic = lazy(() => import('./Traffic'));
const AdminPremium = lazy(() => import('./AdminPremium'));

type Tab = 'utilizadores' | 'apoio' | 'precos' | 'premium' | 'tips' | 'trafego';
const TABS: { value: Tab; label: string; icon: 'users' | 'send' | 'coins' | 'ticket' | 'chart' | 'eye' }[] = [
  { value: 'utilizadores', label: 'Utilizadores', icon: 'users' },
  { value: 'apoio', label: 'Apoio', icon: 'send' },
  { value: 'precos', label: 'Preços', icon: 'coins' },
  { value: 'premium', label: 'Premium', icon: 'ticket' },
  { value: 'tips', label: 'Tips do modelo', icon: 'chart' },
  { value: 'trafego', label: 'Tráfego', icon: 'eye' },
];

/** Páginas internas: utilizadores e planos, preços do Stripe, tips do modelo e tráfego. Cada tab tem o seu URL. */
export default function Admin() {
  const { tab: raw } = useParams();
  const nav = useNavigate();
  const tab: Tab = TABS.some((t) => t.value === raw) ? (raw as Tab) : 'utilizadores';
  return (
    <div className="mx-auto max-w-[calc(24rem_+_70%)] space-y-6">
      <Segmented label="Secções de admin" value={tab} onChange={(t) => nav(`/admin/${t}`)} options={TABS} />
      <Suspense fallback={<SkeletonList rows={4} />}>
        {tab === 'utilizadores' && <Users />}
        {tab === 'apoio' && <SupportAdmin />}
        {tab === 'precos' && <Prices />}
        {tab === 'premium' && <AdminPremium />}
        {tab === 'tips' && <TipStats />}
        {tab === 'trafego' && <Traffic />}
      </Suspense>
    </div>
  );
}

const PLANS: PaidPlan[] = ['pro', 'master', 'elite'];
const fmtDate = (s: string) => new Date(s).toLocaleDateString('pt-PT', { day: 'numeric', month: 'short', year: 'numeric' });
const inDays = (n: number) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const active = (u: AdminUser) => Boolean(u.pro_until && new Date(u.pro_until) > new Date());

// ───────────── Utilizadores ─────────────
/** Dias grátis de ELITE para contas novas (só as criadas depois de guardar). */
function TrialDays() {
  const [days, setDays] = useState<number | null>(null);
  const [val, setVal] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => {
    adminTrialDays().then(
      (d) => {
        setDays(d);
        setVal(String(d));
      },
      (e: Error) => setMsg({ ok: false, text: e.message }),
    );
  }, []);
  const n = Number(val);
  const valid = val.trim() !== '' && Number.isInteger(n) && n >= 0 && n <= 365;

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!valid) return;
    setBusy(true);
    setMsg(null);
    try {
      await adminSetTrialDays(n);
      setDays(n);
      setMsg({ ok: true, text: n > 0 ? `Contas novas ficam com ${PLAN_NAME.elite} durante ${n} ${n === 1 ? 'dia' : 'dias'}.` : 'Desligado: contas novas começam sem plano.' });
    } catch (e2) {
      setMsg({ ok: false, text: (e2 as Error).message });
    }
    setBusy(false);
  }

  return (
    <form className="card space-y-3 p-4" onSubmit={save}>
      <div className="flex flex-wrap items-center gap-2">
        <p className="flex-1 font-semibold">Dias grátis para contas novas</p>
        {days != null && (
          <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ring-1 ring-inset ${days > 0 ? 'bg-win-soft text-win ring-win/30' : 'bg-white/[0.05] text-dim ring-line'}`}>
            {days > 0 ? `Ativo · ${days} ${days === 1 ? 'dia' : 'dias'}` : 'Desligado'}
          </span>
        )}
      </div>
      <p className="text-xs text-sub">
        Cada conta criada depois de guardar fica com o plano {PLAN_NAME.elite} durante estes dias; no fim volta ao gratuito (a não ser que subscreva). Não mexe nas contas que já
        existem. 0 desliga.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <input
          className="input w-28"
          type="number"
          inputMode="numeric"
          min={0}
          max={365}
          step={1}
          value={val}
          disabled={days == null}
          onChange={(e) => setVal(e.target.value)}
          aria-label="Dias grátis"
        />
        <span className="text-sm text-sub">dias</span>
        <button className="btn-primary" type="submit" disabled={busy || !valid || n === days}>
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

function Users() {
  const [q, setQ] = useState('');
  const [search, setSearch] = useState('');
  const [list, setList] = useState<AdminUser[] | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    let stop = false;
    setList(null);
    setErr(null);
    adminUsers(search)
      .then((u) => !stop && setList(u))
      .catch((e: Error) => !stop && setErr(e.message));
    return () => {
      stop = true;
    };
  }, [search]);

  const put = (u: AdminUser) => setList((l) => l?.map((x) => (x.id === u.id ? u : x)) ?? null);

  return (
    <div className="space-y-5">
      <PageHeader icon="users" title="Utilizadores" subtitle="Dá ou tira admin e planos à mão. Sem pesquisa mostra os admins e quem tem plano ativo." />
      <TrialDays />
      <form
        className="flex max-w-xl gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          setSearch(q.trim());
        }}
      >
        <input className="input flex-1" type="search" placeholder="Email ou nickname" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Pesquisar utilizador" />
        <button className="btn-primary" type="submit">
          <Icon name="search" className="h-4 w-4" /> Pesquisar
        </button>
      </form>
      {err && (
        <p role="alert" className="text-sm text-loss">
          {err}
        </p>
      )}
      {!list && !err ? (
        <SkeletonList rows={4} />
      ) : list?.length === 0 ? (
        <p className="text-sm text-sub">Nenhum utilizador encontrado.</p>
      ) : (
        <ul className="space-y-3">
          {list?.map((u) => <UserRow key={u.id} u={u} onSaved={put} />)}
        </ul>
      )}
    </div>
  );
}

function UserRow({ u, onSaved }: { u: AdminUser; onSaved: (u: AdminUser) => void }) {
  const { profile, reload } = useData();
  const me = profile?.id === u.id;
  const [plan, setPlan] = useState<PaidPlan | ''>(active(u) ? (u.pro_plan ?? 'elite') : '');
  const [until, setUntil] = useState(active(u) && u.pro_until ? u.pro_until.slice(0, 10) : inDays(30));
  const [bonus, setBonus] = useState('5');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const bonusN = Number(bonus);
  const bonusOk = bonus.trim() !== '' && Number.isInteger(bonusN) && bonusN >= 1 && bonusN <= 1000;
  const saldo = u.ai_bonus ?? 0;

  async function save(patch: Parameters<typeof adminSetUser>[1], ok: string) {
    setBusy(true);
    setMsg(null);
    try {
      const n = await adminSetUser(u.id, patch);
      onSaved(n);
      if (me) void reload();
      setMsg({ ok: true, text: ok });
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    }
    setBusy(false);
  }

  return (
    <li className="card space-y-3 p-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className="min-w-0 truncate font-semibold">{u.email ?? 'sem email'}</span>
        {u.nickname && <span className="text-sm text-sub">· {u.nickname}</span>}
        {u.is_admin && <span className="rounded bg-amber px-1.5 py-0.5 text-[10px] font-bold text-ink">ADMIN</span>}
        {active(u) && <PlanBadge plan={u.pro_plan ?? 'elite'} className="rounded px-1.5 py-0.5 text-[10px]" />}
        <span className="ml-auto text-xs text-dim">
          {active(u) ? `${PLAN_NAME[u.pro_plan ?? 'elite']} até ${fmtDate(u.pro_until!)}${u.pro_cancel_at ? ' (cancelado)' : ''}` : 'Plano gratuito'}
        </span>
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 text-xs text-sub">
          Plano
          <select className="input w-36" value={plan} onChange={(e) => setPlan(e.target.value as PaidPlan | '')}>
            <option value="">Nenhum</option>
            {PLANS.map((p) => (
              <option key={p} value={p}>
                {PLAN_NAME[p]}
              </option>
            ))}
          </select>
        </label>
        {plan && (
          <label className="flex flex-col gap-1 text-xs text-sub">
            Até
            <input className="input nums w-40" type="date" min={inDays(1)} value={until} onChange={(e) => setUntil(e.target.value)} />
          </label>
        )}
        <button
          className="btn-primary min-h-[40px]"
          disabled={busy || (plan !== '' && !until)}
          onClick={() =>
            plan ? save({ plan, until: new Date(`${until}T23:59:59`).toISOString() }, `Plano ${PLAN_NAME[plan]} até ${fmtDate(until)}.`) : save({ plan: null }, 'Plano retirado.')
          }
        >
          <Icon name="save" className="h-4 w-4" /> Guardar plano
        </button>
        <button className="btn-ghost min-h-[40px]" disabled={busy || (me && u.is_admin)} onClick={() => save({ is_admin: !u.is_admin }, u.is_admin ? 'Admin retirado.' : 'Agora é admin.')}>
          <Icon name="shield" className="h-4 w-4" /> {u.is_admin ? 'Tirar admin' : 'Tornar admin'}
        </button>
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 text-xs text-sub">
          Adicionar análises IA
          <input
            className="input nums w-36"
            type="number"
            inputMode="numeric"
            min={1}
            max={1000}
            step={1}
            value={bonus}
            onChange={(e) => setBonus(e.target.value)}
          />
        </label>
        <button
          className="btn-ghost min-h-[40px]"
          disabled={busy || !bonusOk || saldo >= 1000}
          onClick={() => save({ ai_add: bonusN }, `+${bonusN} ${bonusN === 1 ? 'análise adicionada' : 'análises adicionadas'} agora.`)}
        >
          <Icon name="sparkles" className="h-4 w-4" /> Adicionar agora
        </button>
        {saldo > 0 && (
          <button className="btn-ghost min-h-[40px]" disabled={busy} onClick={() => save({ ai_bonus: 0 }, 'Saldo de análises extra a zero.')}>
            <Icon name="trash" className="h-4 w-4" /> Zerar
          </button>
        )}
        <span className="pb-2.5 text-xs text-dim">
          Saldo extra: <b className="nums text-fg">{saldo}</b>. Ficam disponíveis já e não renovam: gastam-se depois das análises do plano do dia.
        </span>
      </div>
      {u.stripe && (
        <p className="flex items-center gap-1.5 text-xs text-dim">
          <Icon name="info" className="h-3.5 w-3.5 shrink-0" /> Tem conta no Stripe: se tiver subscrição viva, a próxima renovação volta a escrever o plano pago.
        </p>
      )}
      {msg && <p className={`text-xs ${msg.ok ? 'text-win' : 'text-loss'}`}>{msg.text}</p>}
    </li>
  );
}

// ───────────── Preços ─────────────
const PERIODS: { id: BillingPeriod; label: string; unit: string }[] = [
  { id: 'month', label: 'Mensal', unit: 'mês' },
  { id: 'quarter', label: 'Trimestral', unit: 'trimestre' },
  { id: 'year', label: 'Anual', unit: 'ano' },
];
const eur = (n: number) => `${n.toFixed(2).replace('.', ',')}€`;

function Prices() {
  const [prices, setPrices] = useState<PlanPrice[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    adminPrices().then(setPrices, (e: Error) => setErr(e.message));
  }, []);

  return (
    <div className="space-y-5">
      <PageHeader
        icon="coins"
        title="Preços dos planos"
        subtitle="Valor cobrado por período, no Stripe. Mudar um preço cria um preço novo: quem já subscreveu continua a pagar o antigo; os novos subscritores pagam o novo. Trimestral e anual só aparecem na página de planos quando têm preço."
      />
      {err && (
        <p role="alert" className="text-sm text-loss">
          {err}
        </p>
      )}
      {!prices && !err ? (
        <SkeletonList rows={3} />
      ) : (
        prices && (
          <div className="grid gap-4 lg:grid-cols-3">
            {PLANS.map((plan) => (
              <div key={plan} className="card space-y-4 p-5">
                <p className="flex items-center gap-2 font-extrabold">
                  <PlanBadge plan={plan} className="rounded px-1.5 py-0.5 text-[10px]" /> {PLAN_NAME[plan]}
                </p>
                {PERIODS.map((d) => (
                  <PriceCell key={d.id} plan={plan} period={d} current={prices.find((x) => x.plan === plan && x.period === d.id)} onSaved={setPrices} />
                ))}
              </div>
            ))}
          </div>
        )
      )}
    </div>
  );
}

function PriceCell({ plan, period, current, onSaved }: { plan: PaidPlan; period: (typeof PERIODS)[number]; current?: PlanPrice; onSaved: (p: PlanPrice[]) => void }) {
  const [val, setVal] = useState(current ? String(current.eur) : '');
  const [was, setWas] = useState(current?.was ? String(current.was) : '');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const n = Number(val.replace(',', '.'));
  const w = was.trim() ? Number(was.replace(',', '.')) : null;
  const changed = n !== (current?.eur ?? NaN) || (w ?? null) !== (current?.was ?? null);
  const valid = n >= 0.5 && n <= 1000 && (w == null || w > 0);

  async function save(eurValue: number | null) {
    setBusy(true);
    setMsg(null);
    try {
      const list = await adminSetPrice(plan, period.id, eurValue, eurValue == null ? null : w);
      onSaved(list);
      setMsg({ ok: true, text: eurValue == null ? 'Tirado de venda.' : 'Preço novo em vigor.' });
      if (eurValue == null) {
        setVal('');
        setWas('');
      }
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    }
    setBusy(false);
  }

  return (
    <div className="space-y-2 border-t border-line pt-3 first:border-0 first:pt-0">
      <p className="flex items-baseline justify-between text-sm font-semibold">
        {period.label}
        <span className="nums text-xs font-normal text-dim">
          {current ? `${eur(current.eur)}/${period.unit}${period.id !== 'month' ? ` · ${eur(current.eur / PERIOD_MONTHS[period.id])}/mês` : ''}` : 'Não está à venda'}
        </span>
      </p>
      <div className="flex flex-wrap items-end gap-2">
        <label className="flex flex-col gap-1 text-[11px] text-sub">
          Preço (€)
          <input className="input nums w-24" inputMode="decimal" value={val} placeholder="0,00" onChange={(e) => setVal(e.target.value)} />
        </label>
        <label className="flex flex-col gap-1 text-[11px] text-sub">
          Riscado (€)
          <input className="input nums w-24" inputMode="decimal" value={was} placeholder="opcional" onChange={(e) => setWas(e.target.value)} />
        </label>
        <button className="btn-primary min-h-[40px]" disabled={busy || !valid || !changed} onClick={() => save(n)}>
          {busy ? 'A guardar…' : 'Guardar'}
        </button>
        {current && period.id !== 'month' && (
          <button className="btn-ghost min-h-[40px]" disabled={busy} onClick={() => save(null)} title="Tirar este período de venda">
            <Icon name="x" className="h-4 w-4" />
          </button>
        )}
      </div>
      {msg && <p className={`text-xs ${msg.ok ? 'text-win' : 'text-loss'}`}>{msg.text}</p>}
    </div>
  );
}

// ───────────── Apoio ─────────────
function SupportAdmin() {
  const [list, setList] = useState<Ticket[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [filter, setFilter] = useState<'all' | TicketStatus>('waiting');
  const [sel, setSel] = useState<string | null>(null);
  const load = () => allTickets().then(setList, (e: Error) => setErr(e.message));
  useEffect(() => {
    void load();
  }, []);
  const shown = (list ?? []).filter((t) => filter === 'all' || t.status === filter);
  const ticket = list?.find((t) => t.id === sel) ?? null;

  return (
    <div className="space-y-6">
      <PageHeader icon="send" title="Apoio" subtitle="Pedidos de todos os utilizadores. As respostas saem como Apoio EPC." />
      {err && (
        <p role="alert" className="text-sm text-loss">
          {err}
        </p>
      )}
      {!list && !err ? (
        <SkeletonList rows={4} />
      ) : (
        list && (
          <div className="space-y-3">
          <TicketFilter list={list} value={filter} onChange={setFilter} />
          <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
            <div className="space-y-3">
              {shown.length > 0 && <TicketList list={shown} selected={sel} onSelect={setSel} staff />}
            </div>
            {ticket ? (
              <SupportThread key={ticket.id} ticket={ticket} staff onChange={() => void load()} />
            ) : (
              <div className="card grid min-h-[200px] place-items-center p-6 text-center text-sm text-sub">Escolhe um pedido para responder.</div>
            )}
          </div>
          </div>
        )
      )}
    </div>
  );
}

