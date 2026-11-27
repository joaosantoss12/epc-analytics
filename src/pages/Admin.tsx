import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate, useParams } from 'react-router-dom';
import { Icon } from '../components/Icon';
import { Modal } from '../components/Modal';
import { useLongPress } from '../components/BetMenu';
import { useFilter } from '../lib/persist';
import { PageHeader, PlanBadge, Segmented, SkeletonList } from '../components/ui';
import { useData } from '../context/DataContext';
import { adminBuyers, adminEmail, adminExtend, adminPrices, adminSetPrice, adminSetTrialDays, adminSetUser, adminTrialDays, adminUsers, type AdminUser } from '../lib/admin';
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
/** Fim do plano com hora e minutos (hora de Lisboa). */
const fmtUntil = (s: string) =>
  new Date(s).toLocaleString('pt-PT', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Lisbon' });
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

/** Soma horas ou dias a todos os membros ativos de um plano (compensação, oferta…). */
function ExtendPlan({ onDone }: { onDone: () => void }) {
  const [plan, setPlan] = useState<PaidPlan | 'all'>('all');
  const [val, setVal] = useState('1');
  const [unit, setUnit] = useState<'h' | 'd'>('d');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const n = Number(val);
  const hours = unit === 'd' ? n * 24 : n;
  const valid = Number.isInteger(n) && n >= 1 && hours <= 8760;
  const who = plan === 'all' ? 'todos os planos ativos' : `todos os ${PLAN_NAME[plan]} ativos`;
  const amount = `${n} ${unit === 'd' ? (n === 1 ? 'dia' : 'dias') : n === 1 ? 'hora' : 'horas'}`;

  async function go(e: React.FormEvent) {
    e.preventDefault();
    if (!valid || !window.confirm(`Adicionar ${amount} a ${who}? Quem paga no Stripe fica com a próxima cobrança adiada o mesmo tempo. Não dá para desfazer.`)) return;
    setBusy(true);
    setMsg(null);
    try {
      const r = await adminExtend(plan, hours);
      setMsg({
        ok: !r.failed.length,
        text: `${amount} a mais para ${r.n} ${r.n === 1 ? 'conta' : 'contas'}${r.stripe ? ` (${r.stripe} no Stripe)` : ''}.${r.failed.length ? ` Falharam ${r.failed.length}: ${r.failed.slice(0, 3).join('; ')}` : ''}`,
      });
      onDone();
    } catch (e2) {
      setMsg({ ok: false, text: (e2 as Error).message });
    }
    setBusy(false);
  }

  return (
    <form className="card space-y-3 p-4" onSubmit={go}>
      <p className="font-semibold">Adicionar tempo a um plano</p>
      <p className="text-xs text-sub">
        Soma tempo a todos os membros com o plano ativo (ex.: compensar uma falha). A quem paga no Stripe, a próxima cobrança passa para depois, o mesmo tempo. Quem está no gratuito não muda.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <select className="input w-auto" value={plan} onChange={(e) => setPlan(e.target.value as PaidPlan | 'all')} aria-label="Plano">
          <option value="all">Todos os planos</option>
          <option value="pro">{PLAN_NAME.pro}</option>
          <option value="master">{PLAN_NAME.master}</option>
          <option value="elite">{PLAN_NAME.elite}</option>
        </select>
        <input className="input w-24" type="number" inputMode="numeric" min={1} max={unit === 'd' ? 365 : 8760} step={1} value={val} onChange={(e) => setVal(e.target.value)} aria-label="Quanto tempo" />
        <select className="input w-auto" value={unit} onChange={(e) => setUnit(e.target.value as 'h' | 'd')} aria-label="Unidade">
          <option value="h">horas</option>
          <option value="d">dias</option>
        </select>
        <button className="btn-primary" type="submit" disabled={busy || !valid}>
          {busy ? 'A adicionar…' : 'Adicionar'}
        </button>
      </div>
      {msg && (
        <p role={msg.ok ? 'status' : 'alert'} className={`text-xs ${msg.ok ? 'text-win' : 'text-loss'}`}>
          {msg.text}
        </p>
      )}
    </form>
  );
}

const fileB64 = (f: File) =>
  new Promise<string>((ok, bad) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result).split(',')[1] ?? '');
    r.onerror = () => bad(new Error(`Não deu para ler ${f.name}.`));
    r.readAsDataURL(f);
  });
const MAX_ATT = 8 * 1024 * 1024;
const fmtSize = (b: number) => (b < 1024 * 1024 ? `${Math.max(1, Math.round(b / 1024))} KB` : `${(b / 1024 / 1024).toFixed(1)} MB`);

/** Email para as contas filtradas: sempre em BCC (ninguém vê os endereços dos outros), com assunto, texto e anexos. */
function EmailUsers({ users, onClose }: { users: AdminUser[]; onClose: () => void }) {
  const withMail = users.filter((u) => u.email);
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const size = files.reduce((s, f) => s + f.size, 0);
  const n = withMail.length;

  async function copy() {
    try {
      await navigator.clipboard.writeText(withMail.map((u) => u.email).join(', '));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setMsg({ ok: false, text: 'Não deu para copiar.' });
    }
  }

  // Sem servidor de email: abre o Gmail (da conta com sessão iniciada no browser) já com os destinatários em BCC.
  // O endereço tem limite de tamanho, por isso vai em grupos; os anexos juntam-se lá no Gmail.
  const GROUP = 80;
  const groups = Math.ceil(n / GROUP);
  const [opened, setOpened] = useState<number[]>([]);
  const gmail = (g: number) => {
    const p = new URLSearchParams({ view: 'cm', fs: '1', bcc: withMail.slice(g * GROUP, (g + 1) * GROUP).map((u) => u.email).join(','), su: subject.trim(), body });
    window.open(`https://mail.google.com/mail/?${p}`, '_blank', 'noopener');
    setOpened((o) => (o.includes(g) ? o : [...o, g]));
  };

  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (busy || !subject.trim() || !body.trim() || !n || size > MAX_ATT) return;
    if (!window.confirm(`Enviar "${subject.trim()}" a ${n} ${n === 1 ? 'pessoa' : 'pessoas'} (em BCC)?`)) return;
    setBusy(true);
    setMsg(null);
    try {
      const atts = await Promise.all(files.map(async (f) => ({ filename: f.name, content: await fileB64(f) })));
      const r = await adminEmail(
        withMail.map((u) => u.id),
        subject.trim(),
        body,
        atts,
      );
      const test = r.via === 'resend-test' ? ' Atenção: a Resend está em modo de teste (sem domínio verificado), só chega ao email da conta Resend.' : '';
      setMsg({
        ok: !r.failed.length && r.via !== 'resend-test',
        text: `Enviado a ${r.sent} de ${r.total}.${r.failed.length ? ` Falhou: ${r.failed.slice(0, 2).join('; ')}` : ''}${test}`,
      });
    } catch (e2) {
      setMsg({ ok: false, text: (e2 as Error).message });
    }
    setBusy(false);
  }

  return (
    <Modal title="Enviar email" onClose={onClose}>
      <form className="space-y-4" onSubmit={send}>
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line p-3 text-sm">
          <span>
            <b>{n}</b> {n === 1 ? 'destinatário' : 'destinatários'} <span className="text-sub">(em BCC: ninguém vê os outros)</span>
            {users.length > n && <span className="text-dim"> · {users.length - n} sem email</span>}
          </span>
          <button type="button" className="btn-ghost btn-sm min-h-[40px]" onClick={copy} disabled={!n}>
            <Icon name="copy" className="h-4 w-4" /> {copied ? 'Copiado' : 'Copiar emails'}
          </button>
        </div>
        <div>
          <label htmlFor="mail-subject" className="label">
            Assunto
          </label>
          <input id="mail-subject" className="input w-full" maxLength={200} value={subject} onChange={(e) => setSubject(e.target.value)} required />
        </div>
        <div>
          <label htmlFor="mail-body" className="label">
            Mensagem
          </label>
          <textarea id="mail-body" className="input min-h-[180px] w-full resize-y text-base sm:text-sm" maxLength={20000} value={body} onChange={(e) => setBody(e.target.value)} required />
          <p className="mt-1 text-xs text-dim">Texto simples: as quebras de linha mantêm-se e os links ficam clicáveis.</p>
        </div>
        <div>
          <label htmlFor="mail-files" className="label">
            Anexos <span className="text-dim">(até 8 MB no total)</span>
          </label>
          <input
            id="mail-files"
            type="file"
            multiple
            className="block w-full text-sm text-sub file:mr-3 file:min-h-[40px] file:rounded-lg file:border-0 file:bg-amber/10 file:px-3 file:font-semibold file:text-amber"
            onChange={(e) => {
              const add = [...(e.target.files ?? [])];
              setFiles((f) => [...f, ...add.filter((a) => !f.some((x) => x.name === a.name && x.size === a.size))]);
              e.target.value = '';
            }}
          />
          {files.length > 0 && (
            <ul className="mt-2 space-y-1">
              {files.map((f) => (
                <li key={f.name + f.size} className="flex items-center justify-between gap-2 rounded-lg border border-line px-3 py-1.5 text-sm">
                  <span className="truncate">
                    {f.name} <span className="text-dim">· {fmtSize(f.size)}</span>
                  </span>
                  <button type="button" className="min-h-[36px] px-2 text-xs font-semibold text-loss" onClick={() => setFiles((x) => x.filter((y) => y !== f))} aria-label={`Tirar ${f.name}`}>
                    Tirar
                  </button>
                </li>
              ))}
            </ul>
          )}
          {size > MAX_ATT && (
            <p role="alert" className="mt-1 text-xs text-loss">
              Os anexos têm {fmtSize(size)}: o máximo é 8 MB.
            </p>
          )}
        </div>
        {msg && (
          <p role={msg.ok ? 'status' : 'alert'} className={`text-sm ${msg.ok ? 'text-win' : 'text-loss'}`}>
            {msg.text}
          </p>
        )}
        <div className="space-y-2 rounded-xl border border-line p-3">
          <p className="text-sm font-semibold">Enviar pelo meu Gmail</p>
          <p className="text-xs text-sub">
            Abre o Gmail já com o assunto, a mensagem e os destinatários em BCC. Os anexos juntas lá. {groups > 1 ? `São ${groups} emails (até ${GROUP} pessoas cada): abre e envia um de cada vez.` : ''} O Gmail deixa enviar a ~500 pessoas por dia.
          </p>
          <div className="flex flex-wrap gap-2">
            {Array.from({ length: groups }, (_, g) => (
              <button key={g} type="button" className="btn-ghost btn-sm min-h-[40px]" disabled={!n || !subject.trim()} onClick={() => gmail(g)}>
                {opened.includes(g) && <Icon name="check" className="h-4 w-4 text-win" />}
                {groups > 1 ? `Gmail ${g + 1}/${groups} (${Math.min(GROUP, n - g * GROUP)})` : 'Abrir no Gmail'}
              </button>
            ))}
          </div>
        </div>
        <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
          <button type="button" className="btn-ghost min-h-[44px]" onClick={onClose}>
            Fechar
          </button>
          <button type="submit" className="btn-primary min-h-[44px] px-5" disabled={busy || !n || !subject.trim() || !body.trim() || size > MAX_ATT}>
            {busy ? 'A enviar…' : `Enviar pelo servidor a ${n}`}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function Users() {
  const [mailing, setMailing] = useState(false);
  const [tick, setTick] = useState(0);
  const [q, setQ] = useState('');
  const [all, setAll] = useState<AdminUser[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [kind, setKind] = useState<UserKind>('all');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [limit, setLimit] = useState(PAGE);

  // Todas as contas de uma vez (a base é pequena): contagens e filtros fazem-se aqui.
  useEffect(() => {
    let stop = false;
    adminUsers('', true)
      .then((u) => {
        if (stop) return;
        setAll(u.sort((a, b) => (b.created_at ?? '').localeCompare(a.created_at ?? '')));
        // Compras reais (Stripe) chegam depois: marcam "Compraram" / "Plano de oferta".
        adminBuyers()
          .then((spent) => !stop && setAll((l) => l?.map((x) => ({ ...x, spent_cents: spent[x.id] ?? 0 })) ?? null))
          .catch(() => {});
      })
      .catch((e: Error) => !stop && setErr(e.message));
    return () => {
      stop = true;
    };
  }, [tick]);

  // A resposta de "set-user" não traz email nem data de registo: ficam os que já havia.
  const put = (u: AdminUser) => setAll((l) => l?.map((x) => (x.id === u.id ? { ...x, ...u, email: u.email ?? x.email, created_at: x.created_at } : x)) ?? null);

  // Pesquisa e datas primeiro (as contagens dos chips respeitam-nas); depois o tipo.
  const base = useMemo(() => {
    const s = q.trim().toLowerCase();
    return (all ?? []).filter((u) => {
      const d = u.created_at?.slice(0, 10) ?? '';
      if (from && (!d || d < from)) return false;
      if (to && (!d || d > to)) return false;
      return !s || (u.email ?? '').toLowerCase().includes(s) || (u.nickname ?? '').toLowerCase().includes(s);
    });
  }, [all, q, from, to]);
  const counts = useMemo(() => {
    const c: Record<UserKind, number> = { all: base.length, paid: 0, bought: 0, gift: 0, free: 0, pro: 0, master: 0, elite: 0, admin: 0 };
    for (const u of base) {
      c[userKind(u)]++;
      if (userKind(u) !== 'free') c.paid++;
      if (u.spent_cents) c.bought++;
      else if (userKind(u) !== 'free') c.gift++;
      if (u.is_admin) c.admin++;
    }
    return c;
  }, [base]);
  const filtered = useMemo(
    () =>
      base.filter((u) =>
        kind === 'all'
          ? true
          : kind === 'admin'
            ? u.is_admin
            : kind === 'paid'
              ? userKind(u) !== 'free'
              : kind === 'bought'
                ? !!u.spent_cents
                : kind === 'gift'
                  ? !u.spent_cents && userKind(u) !== 'free'
                  : userKind(u) === kind,
      ),
    [base, kind],
  );
  useEffect(() => setLimit(PAGE), [q, from, to, kind]);
  const list = all ? filtered.slice(0, limit) : null;
  const { profile, reload } = useData();
  const [view, setView] = useFilter<UserView>('admin:users-view', 'cards');
  const [menu, setMenu] = useState<UserMenuState | null>(null);
  const closeMenu = useCallback(() => setMenu(null), []);
  const [editingId, setEditingId] = useState<string | null>(null);
  const editing = list?.find((u) => u.id === editingId) ?? null;
  const [flash, setFlash] = useState<{ ok: boolean; text: string } | null>(null);
  const openMenu = (u: AdminUser, x: number, y: number) => setMenu({ u, x, y });

  /** Ações rápidas do menu (sem abrir a edição). */
  async function quick(u: AdminUser, patch: Parameters<typeof adminSetUser>[1], ok: string) {
    setFlash(null);
    try {
      put(await adminSetUser(u.id, patch));
      if (profile?.id === u.id) void reload();
      setFlash({ ok: true, text: `${u.email ?? u.nickname ?? 'Utilizador'}: ${ok}` });
    } catch (e) {
      setFlash({ ok: false, text: (e as Error).message });
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader icon="users" title="Utilizadores" subtitle="Todas as contas: conta por plano, filtra pela data de registo e dá ou tira admin, planos e análises IA à mão." />
      <div className="grid gap-4 lg:grid-cols-2">
        <TrialDays />
        <ExtendPlan onDone={() => setTick((t) => t + 1)} />
      </div>

      <div className="card space-y-4 p-4">
        <div className="flex flex-wrap gap-2" role="group" aria-label="Filtrar por tipo">
          {KINDS.map((k) => {
            const on = kind === k.value;
            return (
              <button
                key={k.value}
                type="button"
                aria-pressed={on}
                onClick={() => setKind(k.value)}
                className={`flex min-h-[44px] min-w-[96px] flex-col items-start justify-center rounded-xl border px-3 py-1.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber ${
                  on ? 'border-amber/50 bg-amber/10' : 'border-line bg-white/[0.02] hover:border-amber/30'
                }`}
              >
                <span className={`text-[11px] font-semibold uppercase tracking-wider ${on ? 'text-amber' : 'text-dim'}`}>{k.label}</span>
                <span className="nums text-lg font-extrabold leading-tight">{all && ((k.value !== 'bought' && k.value !== 'gift') || all.some((u) => u.spent_cents !== undefined)) ? counts[k.value] : '…'}</span>
              </button>
            );
          })}
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <label className="flex min-w-[200px] flex-1 flex-col gap-1 text-xs text-sub">
            Pesquisar
            <input className="input" type="search" placeholder="Email ou nickname" value={q} onChange={(e) => setQ(e.target.value)} />
          </label>
          <label className="flex flex-col gap-1 text-xs text-sub">
            Registo desde
            <input className="input nums w-40" type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} />
          </label>
          <label className="flex flex-col gap-1 text-xs text-sub">
            até
            <input className="input nums w-40" type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} />
          </label>
          <div className="flex flex-wrap gap-1.5">
            {RANGES.map((r) => {
              const f = r.days == null ? '' : inDays(-r.days + 1);
              const on = from === f && to === '';
              return (
                <button
                  key={r.label}
                  type="button"
                  aria-pressed={on}
                  onClick={() => {
                    setFrom(f);
                    setTo('');
                  }}
                  className={`min-h-[40px] rounded-lg border px-3 text-xs font-semibold transition-colors ${on ? 'border-amber/50 bg-amber/10 text-amber' : 'border-line text-sub hover:text-fg'}`}
                >
                  {r.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <Segmented label="Vista" value={view} onChange={setView} options={USER_VIEWS} />
        {view !== 'cards' && <p className="text-xs text-dim">Clica para editar · botão direito, toque longo ou o menu para ações rápidas</p>}
      </div>
      {flash && (
        <p role={flash.ok ? 'status' : 'alert'} className={`text-sm ${flash.ok ? 'text-win' : 'text-loss'}`}>
          {flash.text}
        </p>
      )}
      {err && (
        <p role="alert" className="text-sm text-loss">
          {err}
        </p>
      )}
      {all && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-dim">
            {filtered.length === 1 ? '1 utilizador' : `${filtered.length} utilizadores`}
            {filtered.length > (list?.length ?? 0) ? ` · a mostrar ${list?.length}` : ''}
          </p>
          {filtered.length > 0 && (
            <button type="button" className="btn-ghost btn-sm min-h-[40px]" onClick={() => setMailing(true)}>
              <Icon name="mail" className="h-4 w-4" /> Enviar email a estes {filtered.length}
            </button>
          )}
        </div>
      )}
      {mailing && <EmailUsers users={filtered} onClose={() => setMailing(false)} />}
      {!list && !err ? (
        <SkeletonList rows={4} />
      ) : list?.length === 0 ? (
        <p className="text-sm text-sub">Nenhum utilizador com estes filtros.</p>
      ) : (
        list &&
        (view === 'table' ? (
          <UserTable list={list} onOpen={(u) => setEditingId(u.id)} onMenu={openMenu} />
        ) : view === 'compact' ? (
          <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
            {list.map((u) => (
              <UserCompact key={u.id} u={u} onOpen={() => setEditingId(u.id)} onMenu={(x, y) => openMenu(u, x, y)} />
            ))}
          </ul>
        ) : (
          <ul className="space-y-3">
            {list.map((u) => (
              <li key={u.id} className="card p-4">
                <UserEditor u={u} onSaved={put} />
              </li>
            ))}
          </ul>
        ))
      )}
      {all && filtered.length > limit && (
        <button type="button" className="btn-ghost min-h-[44px] w-full" onClick={() => setLimit((n) => n + PAGE)}>
          Mostrar mais ({filtered.length - limit})
        </button>
      )}
      {menu && (
        <UserMenu
          state={menu}
          me={profile?.id === menu.u.id}
          onClose={closeMenu}
          onEdit={(u) => setEditingId(u.id)}
          onQuick={quick}
          onCopied={(t) => setFlash({ ok: true, text: t })}
        />
      )}
      {editing && (
        <Modal title="Editar utilizador" onClose={() => setEditingId(null)} wide>
          <div className="p-5">
            <UserEditor u={editing} onSaved={put} />
          </div>
        </Modal>
      )}
    </div>
  );
}

type UserKind = 'all' | 'paid' | 'bought' | 'gift' | 'free' | PaidPlan | 'admin';
const PAGE = 60;
const KINDS: { value: UserKind; label: string }[] = [
  { value: 'all', label: 'Todos' },
  { value: 'paid', label: 'Com plano' },
  { value: 'bought', label: 'Compraram' },
  { value: 'gift', label: 'Plano de oferta' },
  { value: 'free', label: 'Gratuito' },
  { value: 'pro', label: PLAN_NAME.pro },
  { value: 'master', label: PLAN_NAME.master },
  { value: 'elite', label: PLAN_NAME.elite },
  { value: 'admin', label: 'Admins' },
];
const RANGES: { label: string; days: number | null }[] = [
  { label: 'Hoje', days: 1 },
  { label: '7 dias', days: 7 },
  { label: '30 dias', days: 30 },
  { label: 'Sempre', days: null },
];
/** Plano em vigor (gratuito se não tiver ou já tiver acabado). */
const userKind = (u: AdminUser): 'free' | PaidPlan => (active(u) ? (u.pro_plan ?? 'elite') : 'free');
const fmtShort = (s: string | null) => (s ? new Date(s).toLocaleDateString('pt-PT', { day: '2-digit', month: '2-digit', year: '2-digit' }) : '—');

type UserView = 'cards' | 'table' | 'compact';
const USER_VIEWS: { value: UserView; label: string; icon: 'layers' | 'list' | 'columns' }[] = [
  { value: 'cards', label: 'Cards', icon: 'layers' },
  { value: 'table', label: 'Tabela', icon: 'list' },
  { value: 'compact', label: 'Compactos', icon: 'columns' },
];
const planText = (u: AdminUser) => (active(u) ? `${PLAN_NAME[u.pro_plan ?? 'elite']} até ${fmtUntil(u.pro_until!)}${u.pro_cancel_at ? ' (cancelado)' : ''}` : 'Gratuito');
const MENU_BTN =
  'grid shrink-0 place-items-center rounded-lg border border-amber/40 bg-amber/10 text-amber transition-colors hover:border-amber/60 hover:bg-amber/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber';

function MenuButton({ onMenu, small }: { onMenu: (x: number, y: number) => void; small?: boolean }) {
  return (
    <button
      type="button"
      aria-label="Ações do utilizador"
      title="Ações rápidas (plano, admin, análises IA…)"
      className={`${MENU_BTN} ${small ? 'h-8 w-8' : 'h-9 w-9'}`}
      onClick={(e) => {
        e.stopPropagation();
        const r = e.currentTarget.getBoundingClientRect();
        onMenu(r.left, r.bottom + 4);
      }}
    >
      <Icon name="menu" className="h-4 w-4" />
    </button>
  );
}

function Badges({ u }: { u: AdminUser }) {
  return (
    <>
      {u.is_admin && <span className="rounded bg-amber px-1.5 py-0.5 text-[10px] font-bold text-ink">ADMIN</span>}
      {active(u) && <PlanBadge plan={u.pro_plan ?? 'elite'} className="rounded px-1.5 py-0.5 text-[10px]" />}
    </>
  );
}

/** Tabela: clica para editar; botão direito, toque longo ou o menu à esquerda para ações rápidas. */
function UserTable({ list, onOpen, onMenu }: { list: AdminUser[]; onOpen: (u: AdminUser) => void; onMenu: (u: AdminUser, x: number, y: number) => void }) {
  return (
    <div className="card overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="text-left text-[11px] uppercase tracking-wider text-dim">
          <tr className="border-b border-line">
            <th className="w-12 px-2 py-3">
              <span className="sr-only">Ações</span>
            </th>
            <th className="p-3">Email</th>
            <th className="p-3">Nickname</th>
            <th className="p-3">Plano</th>
            <th className="p-3">Registo</th>
            <th className="p-3 text-right">IA extra</th>
            <th className="p-3">Stripe</th>
          </tr>
        </thead>
        <tbody>
          {list.map((u) => (
            <UserTr key={u.id} u={u} onOpen={() => onOpen(u)} onMenu={(x, y) => onMenu(u, x, y)} />
          ))}
        </tbody>
      </table>
    </div>
  );
}

function UserTr({ u, onOpen, onMenu }: { u: AdminUser; onOpen: () => void; onMenu: (x: number, y: number) => void }) {
  const press = useLongPress(onMenu);
  return (
    <tr
      {...press.handlers}
      onClick={() => !press.fired.current && onOpen()}
      onContextMenu={(e) => {
        e.preventDefault();
        onMenu(e.clientX, e.clientY);
      }}
      className="cursor-pointer select-none border-b border-line/60 transition-colors last:border-0 hover:bg-white/[0.03] [-webkit-touch-callout:none]"
    >
      <td className="px-2 py-1.5">
        <MenuButton onMenu={onMenu} />
      </td>
      <td className="max-w-[280px] p-3">
        <span className="flex items-center gap-1.5">
          <span className="truncate font-medium">{u.email ?? 'sem email'}</span>
          <Badges u={u} />
        </span>
      </td>
      <td className="whitespace-nowrap p-3 text-sub">{u.nickname ?? '—'}</td>
      <td className={`whitespace-nowrap p-3 ${active(u) ? 'text-fg' : 'text-dim'}`}>{planText(u)}</td>
      <td className="nums whitespace-nowrap p-3 text-sub">{fmtShort(u.created_at)}</td>
      <td className="nums p-3 text-right">{u.ai_bonus ? <b>{u.ai_bonus}</b> : <span className="text-dim">0</span>}</td>
      <td className="p-3">{u.stripe ? <Icon name="check" className="h-4 w-4 text-win" /> : <span className="text-dim">—</span>}</td>
    </tr>
  );
}

/** Card compacto: só o essencial, em grelha. */
function UserCompact({ u, onOpen, onMenu }: { u: AdminUser; onOpen: () => void; onMenu: (x: number, y: number) => void }) {
  const press = useLongPress(onMenu);
  return (
    <li
      {...press.handlers}
      role="button"
      tabIndex={0}
      onClick={() => !press.fired.current && onOpen()}
      onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), onOpen())}
      onContextMenu={(e) => {
        e.preventDefault();
        onMenu(e.clientX, e.clientY);
      }}
      className="card flex cursor-pointer select-none items-center gap-2.5 p-2.5 transition-colors hover:border-amber/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber [-webkit-touch-callout:none]"
    >
      <MenuButton onMenu={onMenu} small />
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-1.5 text-[13px] font-semibold">
          <span className="truncate">{u.email ?? 'sem email'}</span>
          <Badges u={u} />
        </p>
        <p className="truncate text-[11px] text-dim">
          {[u.nickname, planText(u), `desde ${fmtShort(u.created_at)}`, u.ai_bonus ? `IA +${u.ai_bonus}` : null, u.stripe ? 'Stripe' : null].filter(Boolean).join(' · ')}
        </p>
      </div>
    </li>
  );
}

interface UserMenuState {
  u: AdminUser;
  x: number;
  y: number;
}

/** Menu rápido de um utilizador (como o do histórico de apostas). */
function UserMenu({
  state,
  me,
  onClose,
  onEdit,
  onQuick,
  onCopied,
}: {
  state: UserMenuState;
  me: boolean;
  onClose: () => void;
  onEdit: (u: AdminUser) => void;
  onQuick: (u: AdminUser, patch: Parameters<typeof adminSetUser>[1], ok: string) => Promise<void>;
  onCopied: (text: string) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: state.x, top: state.y });
  const { u } = state;

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const { width, height } = el.getBoundingClientRect();
    const left = Math.max(8, Math.min(state.x, window.innerWidth - width - 8));
    const top = state.y + height > window.innerHeight - 8 ? Math.max(8, state.y - height) : state.y;
    setPos({ left, top });
    el.querySelector<HTMLButtonElement>('button')?.focus();
  }, [state.x, state.y]);

  useEffect(() => {
    const close = (e: Event) => {
      if (ref.current?.contains(e.target as Node)) return;
      onClose();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const items = [...(ref.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? [])];
        const i = items.indexOf(document.activeElement as HTMLButtonElement);
        items[(i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]?.focus();
      }
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('touchstart', close);
    document.addEventListener('keydown', key);
    window.addEventListener('resize', onClose);
    window.addEventListener('scroll', onClose, true);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('touchstart', close);
      document.removeEventListener('keydown', key);
      window.removeEventListener('resize', onClose);
      window.removeEventListener('scroll', onClose, true);
    };
  }, [onClose]);

  const run = (fn: () => unknown) => () => {
    onClose();
    void fn();
  };
  const give = (p: PaidPlan) =>
    run(() => onQuick(u, { plan: p, until: new Date(`${inDays(30)}T23:59:59`).toISOString() }, `${PLAN_NAME[p]} até ${fmtDate(inDays(30))}.`));
  const item = 'flex min-h-[36px] w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-sm text-sub transition-colors hover:bg-white/[0.05] hover:text-fg focus-visible:bg-white/[0.05] focus-visible:outline-none disabled:cursor-default disabled:opacity-40';

  return createPortal(
    <div
      ref={ref}
      role="menu"
      aria-label="Ações do utilizador"
      style={{ left: pos.left, top: pos.top }}
      className="fixed z-[70] w-60 rounded-xl border border-line bg-panel p-1.5 shadow-2xl shadow-black/50"
      onContextMenu={(e) => e.preventDefault()}
    >
      <p className="truncate px-2.5 pb-1.5 pt-1 text-[11px] text-dim">{u.email ?? u.nickname ?? 'Utilizador'}</p>
      <p className="px-2.5 pb-1 text-[10px] font-bold uppercase tracking-wider text-dim">Dar plano · 30 dias</p>
      <div className="grid grid-cols-3 gap-1">
        {PLANS.map((p) => (
          <button key={p} role="menuitem" className="flex min-h-[36px] items-center justify-center rounded-lg transition-opacity hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber" onClick={give(p)}>
            <PlanBadge plan={p} className="rounded px-1.5 py-0.5 text-[10px]" />
          </button>
        ))}
      </div>
      <div className="my-1.5 h-px bg-line" />
      <button role="menuitem" className={item} onClick={run(() => onEdit(u))}>
        <Icon name="edit" className="h-4 w-4" /> Editar…
      </button>
      {active(u) && (
        <button role="menuitem" className={item} onClick={run(() => onQuick(u, { plan: null }, 'plano retirado.'))}>
          <Icon name="x" className="h-4 w-4" /> Retirar plano
        </button>
      )}
      <button role="menuitem" className={item} disabled={me && u.is_admin} onClick={run(() => onQuick(u, { is_admin: !u.is_admin }, u.is_admin ? 'admin retirado.' : 'agora é admin.'))}>
        <Icon name="shield" className="h-4 w-4" /> {u.is_admin ? 'Tirar admin' : 'Tornar admin'}
      </button>
      <button role="menuitem" className={item} disabled={(u.ai_bonus ?? 0) >= 1000} onClick={run(() => onQuick(u, { ai_add: 5 }, '+5 análises IA.'))}>
        <Icon name="sparkles" className="h-4 w-4" /> +5 análises IA
      </button>
      {(u.ai_bonus ?? 0) > 0 && (
        <button role="menuitem" className={item} onClick={run(() => onQuick(u, { ai_bonus: 0 }, 'saldo de análises a zero.'))}>
          <Icon name="trash" className="h-4 w-4" /> Zerar análises IA ({u.ai_bonus})
        </button>
      )}
      {u.email && (
        <button
          role="menuitem"
          className={item}
          onClick={run(() =>
            navigator.clipboard
              .writeText(u.email!)
              .then(() => onCopied('Email copiado.'))
              .catch(() => null),
          )}
        >
          <Icon name="layers" className="h-4 w-4" /> Copiar email
        </button>
      )}
    </div>,
    document.body,
  );
}

/** Edição completa de um utilizador (no card da vista Cards ou no modal das outras vistas). */
function UserEditor({ u, onSaved }: { u: AdminUser; onSaved: (u: AdminUser) => void }) {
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
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="min-w-0 truncate font-semibold">{u.email ?? 'sem email'}</span>
        {u.nickname && <span className="text-sm text-sub">· {u.nickname}</span>}
        {u.is_admin && <span className="rounded bg-amber px-1.5 py-0.5 text-[10px] font-bold text-ink">ADMIN</span>}
        {active(u) && <PlanBadge plan={u.pro_plan ?? 'elite'} className="rounded px-1.5 py-0.5 text-[10px]" />}
        <span className="ml-auto text-xs text-dim">
          {active(u) ? `${PLAN_NAME[u.pro_plan ?? 'elite']} até ${fmtUntil(u.pro_until!)}${u.pro_cancel_at ? ' (cancelado)' : ''}` : 'Plano gratuito'}
          {u.created_at && ` · registo ${fmtDate(u.created_at)}`}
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
    </div>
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

