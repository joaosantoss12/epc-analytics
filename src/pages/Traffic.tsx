import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Icon, type IconName } from '../components/Icon';
import { CardHeader, PageHeader, Segmented, SkeletonList } from '../components/ui';
import { useFilter } from '../lib/persist';
import { supabase } from '../lib/supabase';

// Paleta validada (CVD e contraste) para o fundo escuro dos cartões: visitantes e visualizações; o pico em âmbar vivo.
const C_VISITORS = '#BA8400';
const C_VIEWS = '#5B8DEF';
const C_PEAK = '#F5B300';
const AXIS = { fill: '#5E6878', fontSize: 11 };
const GRID = 'rgba(255,255,255,0.05)';

type KV = { k: string; n: number };
interface PageRow {
  path: string;
  views: number;
  visitors: number;
  secs: number;
  requests: number;
  stays: number;
}
interface Traffic {
  from: string;
  to: string;
  days: number;
  totals: { views: number; visitors: number; users: number; sessions: number };
  prev: { views: number; visitors: number; users: number; sessions: number; requests: number; secs: number | null };
  all_time: { views: number; visitors: number; since: string | null };
  requests: number;
  tracked_since: string | null;
  sessions: { bounce: number | null; pages: number | null; secs: number | null };
  daily: { day: string; views: number; visitors: number; users: number; new_visitors: number }[];
  monthly: { month: string; views: number; visitors: number; users: number }[];
  hours: { hour: number; views: number; visitors: number }[];
  weekdays: { dow: number; views: number }[];
  pages: PageRow[];
  referrers: { source: string; sessions: number }[];
  devices: KV[];
  os: KV[];
  browsers: KV[];
  apps: KV[];
  langs: KV[];
  returning: { new: number; returning: number };
}

/** Períodos: dias contados até hoje; "Ontem" é um dia com desvio de 1. */
const RANGES = [
  { value: 'hoje', label: 'Hoje', days: 1, offset: 0, prev: 'ontem' },
  { value: 'ontem', label: 'Ontem', days: 1, offset: 1, prev: 'anteontem' },
  { value: '3', label: '3 dias', days: 3, offset: 0, prev: 'os 3 dias antes' },
  { value: '7', label: '7 dias', days: 7, offset: 0, prev: 'os 7 dias antes' },
  { value: '30', label: '30 dias', days: 30, offset: 0, prev: 'os 30 dias antes' },
  { value: '90', label: '90 dias', days: 90, offset: 0, prev: 'os 90 dias antes' },
  { value: '365', label: '1 ano', days: 365, offset: 0, prev: 'o ano antes' },
] as const;
type RangeKey = (typeof RANGES)[number]['value'];

const WEEK = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'];
const MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const LABELS: Record<string, string> = { mobile: 'Telemóvel', desktop: 'Computador', tablet: 'Tablet', web: 'Site', pwa: 'App instalada (PWA)', android: 'App Android', ios: 'App iOS', '?': 'Desconhecido' };
const PAGE_NAMES: Record<string, string> = {
  '/': 'Início',
  '/banca': 'Banca',
  '/evolucao': 'Evolução Banca',
  '/premium': 'Premium',
  '/definicoes': 'Definições',
  '/jogos': 'Jogos',
  '/multiplas': 'Múltiplas',
  '/previsoes': 'Previsões',
  '/value-bets': 'Value Bets',
  '/construtor': 'Construtor de Múltiplas',
  '/live': 'Planeamento',
  '/planeamento-live': 'Planeamento Live',
  '/bots': 'Alertas',
  '/tips': 'Tips do modelo',
  '/diagnostico': 'Diagnóstico',
  '/admin/trafego': 'Admin · Tráfego',
  '/admin': 'Admin',
  '/apoio': 'Apoio',
  '/admin/apoio': 'Admin · Apoio',
  '/admin/utilizadores': 'Admin · Utilizadores',
  '/admin/precos': 'Admin · Preços',
  '/admin/tips': 'Admin · Tips',
  '/comunidade': 'Comunidade',
  '/pro': 'Planos PRO',
  '/craques': 'Craques',
  '/carreira': 'Carreira',
  '/login': 'Login',
  '/privacidade': 'Privacidade',
};
const pageName = (p: string) => PAGE_NAMES[p] ?? p;

const n = (v: number | null | undefined) => (v ?? 0).toLocaleString('pt-PT');
const dec = (v: number | null | undefined, d = 1) => (v == null ? '—' : v.toLocaleString('pt-PT', { maximumFractionDigits: d }));
const dayLabel = (d: string) => {
  const [, m, day] = d.split('-');
  return `${Number(day)} ${MONTHS[Number(m) - 1]}`;
};
const monthLabel = (m: string) => {
  const [y, mm] = m.split('-');
  return `${MONTHS[Number(mm) - 1]} ${y.slice(2)}`;
};
/** 75 → "1m 15s"; 5400 → "1h 30m". */
const duration = (s: number | null | undefined) => {
  if (!s) return '—';
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (h) return `${h}h ${m}m`;
  return m ? `${m}m ${Math.round(s % 60)}s` : `${Math.round(s)}s`;
};

/** Tráfego (só administradores): visitantes, páginas (visitas, tempo e pedidos), horas, origens e dispositivos. */
export default function Traffic() {
  const [range, setRange] = useFilter<RangeKey>('traffic:range', '30');
  const [data, setData] = useState<Traffic | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(true);
  const r = RANGES.find((x) => x.value === range)!;

  useEffect(() => {
    let off = false;
    setBusy(true);
    setErr(null);
    supabase.rpc('traffic_stats', { p_days: r.days, p_offset: r.offset }).then(({ data: d, error }) => {
      if (off) return;
      if (error) setErr(error.message);
      else setData(d as Traffic);
      setBusy(false);
    });
    return () => {
      off = true;
    };
  }, [r.days, r.offset]);

  const oneDay = (data?.days ?? r.days) === 1;
  // Um dia: a linha do tempo é por hora; mais dias: por dia.
  const timeline = useMemo(() => {
    if (!data) return [];
    if (oneDay) return Array.from({ length: 24 }, (_, h) => ({ label: `${h}h`, views: data.hours.find((x) => x.hour === h)?.views ?? 0, visitors: data.hours.find((x) => x.hour === h)?.visitors ?? 0 }));
    return data.daily.map((d) => ({ label: dayLabel(d.day), views: d.views, visitors: d.visitors }));
  }, [data, oneDay]);
  const hours = useMemo(() => Array.from({ length: 24 }, (_, h) => ({ label: `${h}h`, views: data?.hours.find((x) => x.hour === h)?.views ?? 0 })), [data]);
  const weekdays = useMemo(() => WEEK.map((label, i) => ({ label, views: data?.weekdays.find((x) => x.dow === i + 1)?.views ?? 0 })), [data]);
  const monthly = useMemo(() => (data?.monthly ?? []).map((m) => ({ ...m, label: monthLabel(m.month) })), [data]);
  const daily = useMemo(() => (data?.daily ?? []).map((d) => ({ label: dayLabel(d.day), views: d.new_visitors })), [data]);

  const top = useMemo(() => {
    const pages = data?.pages ?? [];
    const best = (f: (p: PageRow) => number) => pages.reduce<PageRow | null>((a, p) => (f(p) > 0 && (!a || f(p) > f(a)) ? p : a), null);
    return { visited: best((p) => p.visitors), time: best((p) => p.secs), requests: best((p) => p.requests) };
  }, [data]);

  const sessSecs = data?.sessions.secs ?? null;

  return (
    <div className="mx-auto max-w-[calc(24rem_+_70%)] space-y-5">
      <PageHeader
        icon="eye"
        title="Tráfego"
        subtitle="Visitas à EPC Analytics (site e apps). Visitante único = um browser ou dispositivo; horas e dias na hora de Lisboa."
        actions={<Segmented label="Período" value={range} onChange={setRange} options={RANGES.map(({ value, label }) => ({ value, label }))} />}
      />

      {err && (
        <div role="alert" className="flex items-center gap-2 rounded-xl border border-loss/30 bg-loss-soft px-4 py-3 text-sm text-loss">
          <Icon name="alert" className="h-4 w-4" /> {err}
        </div>
      )}

      {busy && !data ? (
        <SkeletonList rows={4} />
      ) : data ? (
        <div className={`space-y-5 transition-opacity ${busy ? 'opacity-60' : ''}`} aria-busy={busy}>
          {/* Destaques */}
          <div className="grid gap-3 md:grid-cols-3">
            <Highlight icon="trophy" title="Página mais visitada" page={top.visited} value={top.visited ? `${n(top.visited.visitors)} visitantes` : null} sub={top.visited ? `${n(top.visited.views)} visualizações` : undefined} />
            <Highlight
              icon="clock"
              title="Onde se passa mais tempo"
              page={top.time}
              value={top.time ? duration(top.time.secs) : null}
              sub={top.time ? `${duration(top.time.secs / Math.max(1, top.time.views))} por visita, em média` : undefined}
              empty="Ainda a medir: o tempo por página começou agora."
            />
            <Highlight
              icon="zap"
              title="Página com mais requests"
              page={top.requests}
              value={top.requests ? `${n(top.requests.requests)} pedidos` : null}
              sub={top.requests ? `${dec(top.requests.requests / Math.max(1, top.requests.views))} por visualização` : undefined}
              empty="Ainda a medir: os pedidos por página começaram agora."
            />
          </div>

          {/* Números do período, com a variação face ao período anterior */}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Kpi icon="users" label="Visitantes únicos" value={n(data.totals.visitors)} now={data.totals.visitors} before={data.prev.visitors} vs={r.prev} />
            <Kpi icon="eye" label="Visualizações" value={n(data.totals.views)} now={data.totals.views} before={data.prev.views} vs={r.prev} />
            <Kpi icon="layers" label="Sessões" value={n(data.totals.sessions)} now={data.totals.sessions} before={data.prev.sessions} vs={r.prev} sub={`${dec(data.sessions.pages, 2)} páginas por sessão`} />
            <Kpi icon="clock" label="Tempo por sessão" value={duration(sessSecs)} now={sessSecs ?? 0} before={data.prev.secs ?? 0} vs={r.prev} sub="Tempo com a página visível" />
            <Kpi icon="zap" label="Requests" value={n(data.requests)} now={data.requests} before={data.prev.requests} vs={r.prev} sub="Pedidos ao servidor" />
            <Kpi icon="user" label="Contas com sessão" value={n(data.totals.users)} now={data.totals.users} before={data.prev.users} vs={r.prev} />
            <Kpi icon="refresh" label="Novos / recorrentes" value={`${n(data.returning.new)} / ${n(data.returning.returning)}`} sub="Visitantes no período" />
            <Kpi icon="logout" label="Rejeição" value={data.sessions.bounce != null ? `${dec(data.sessions.bounce)}%` : '—'} sub="Sessões de uma só página" />
          </div>

          {/* Linha do tempo */}
          <div className="card">
            <CardHeader title={oneDay ? 'Por hora' : 'Por dia'} icon={oneDay ? 'clock' : 'calendar'} right={<Legend items={[[C_VISITORS, 'Visitantes'], [C_VIEWS, 'Visualizações']]} />} />
            <div className="h-72 p-4">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={timeline} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
                  <defs>
                    <linearGradient id="g-views" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor={C_VIEWS} stopOpacity={0.35} />
                      <stop offset="100%" stopColor={C_VIEWS} stopOpacity={0} />
                    </linearGradient>
                    <linearGradient id="g-visitors" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor={C_VISITORS} stopOpacity={0.4} />
                      <stop offset="100%" stopColor={C_VISITORS} stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid stroke={GRID} vertical={false} />
                  <XAxis dataKey="label" tick={AXIS} axisLine={false} tickLine={false} minTickGap={24} />
                  <YAxis tick={AXIS} axisLine={false} tickLine={false} allowDecimals={false} width={44} />
                  <Tooltip content={<ChartTip />} cursor={{ stroke: 'rgba(255,255,255,0.15)' }} />
                  <Area type="monotone" dataKey="views" name="Visualizações" stroke={C_VIEWS} strokeWidth={2} fill="url(#g-views)" activeDot={{ r: 4, strokeWidth: 2, stroke: '#171E2E' }} />
                  <Area type="monotone" dataKey="visitors" name="Visitantes" stroke={C_VISITORS} strokeWidth={2} fill="url(#g-visitors)" activeDot={{ r: 4, strokeWidth: 2, stroke: '#171E2E' }} />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>

          <Pages rows={data.pages} trackedSince={data.tracked_since} />

          <div className="grid gap-5 xl:grid-cols-2">
            <PeakBars title="Hora do dia" icon="clock" data={hours} unit="visualizações" interval={2} />
            <PeakBars title="Dia da semana" icon="calendar" data={weekdays} unit="visualizações" />
            {!oneDay && <PeakBars title="Novos visitantes por dia" icon="users" data={daily} unit="novos visitantes" />}
            <div className="card">
              <CardHeader title="Por mês (últimos 12)" icon="chart" right={<Legend items={[[C_VISITORS, 'Visitantes'], [C_VIEWS, 'Visualizações']]} />} />
              <div className="h-60 p-4">
                {monthly.length ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={monthly} margin={{ top: 8, right: 8, left: -12, bottom: 0 }} barGap={2}>
                      <CartesianGrid stroke={GRID} vertical={false} />
                      <XAxis dataKey="label" tick={AXIS} axisLine={false} tickLine={false} />
                      <YAxis tick={AXIS} axisLine={false} tickLine={false} allowDecimals={false} width={44} />
                      <Tooltip content={<ChartTip />} cursor={{ fill: 'rgba(255,255,255,0.04)' }} />
                      <Bar dataKey="visitors" name="Visitantes" fill={C_VISITORS} radius={[4, 4, 0, 0]} maxBarSize={22} />
                      <Bar dataKey="views" name="Visualizações" fill={C_VIEWS} radius={[4, 4, 0, 0]} maxBarSize={22} />
                    </BarChart>
                  </ResponsiveContainer>
                ) : (
                  <div className="grid h-full place-items-center text-sm text-dim">Ainda sem dados.</div>
                )}
              </div>
            </div>
          </div>

          <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
            <Ranking title="Origem das visitas" icon="external" rows={data.referrers.map((x) => ({ k: x.source, n: x.sessions }))} unit="sessões" />
            <Ranking title="Dispositivo" icon="tv" rows={data.devices} unit="visitantes" />
            <Ranking title="Site ou app" icon="download" rows={data.apps} unit="visitantes" />
            <Ranking title="Sistema" icon="settings" rows={data.os} unit="visitantes" />
            <Ranking title="Browser" icon="globe" rows={data.browsers} unit="visitantes" />
            <Ranking title="Idioma" icon="flag" rows={data.langs.map((l) => ({ ...l, k: l.k.toUpperCase() }))} unit="visitantes" />
          </div>
          <p className="text-center text-xs text-dim">
            Desde sempre: {n(data.all_time.visitors)} visitantes e {n(data.all_time.views)} visualizações.
          </p>
        </div>
      ) : null}
    </div>
  );
}

/** Cartão de destaque: a página que ganha numa métrica. */
function Highlight({ icon, title, page, value, sub, empty }: { icon: IconName; title: string; page: PageRow | null; value: string | null; sub?: string; empty?: string }) {
  return (
    <div className="card relative overflow-hidden p-5">
      <div aria-hidden className="pointer-events-none absolute -right-8 -top-8 h-28 w-28 rounded-full bg-amber/10 blur-2xl" />
      <p className="relative flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-sub">
        <span className="grid h-7 w-7 place-items-center rounded-lg bg-amber-soft text-amber">
          <Icon name={icon} className="h-4 w-4" />
        </span>
        {title}
      </p>
      {page && value ? (
        <div className="relative mt-3">
          <p className="truncate text-xl font-extrabold" title={page.path}>
            {pageName(page.path)}
          </p>
          <p className="truncate text-xs text-dim">{page.path}</p>
          <p className="nums mt-2 text-lg font-bold text-amber">{value}</p>
          {sub && <p className="text-xs text-sub">{sub}</p>}
        </div>
      ) : (
        <p className="relative mt-3 text-sm text-dim">{empty ?? 'Ainda sem dados.'}</p>
      )}
    </div>
  );
}

/** Número do período com a variação face ao período anterior (seta + texto, nunca só cor). */
function Kpi({ icon, label, value, now, before, vs, sub }: { icon: IconName; label: string; value: ReactNode; now?: number; before?: number; vs?: string; sub?: string }) {
  const has = now != null && before != null && before > 0;
  const pct = has ? Math.round(((now - before) / before) * 100) : null;
  return (
    <div className="card p-4">
      <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-sub">
        <Icon name={icon} className="h-3.5 w-3.5" />
        {label}
      </p>
      <p className="nums mt-1.5 text-xl font-bold sm:text-2xl">{value}</p>
      {pct != null ? (
        <p className={`nums mt-1 text-xs font-semibold ${pct > 0 ? 'text-win' : pct < 0 ? 'text-loss' : 'text-dim'}`} title={`Face a ${vs}: ${n(before)}`}>
          {pct > 0 ? '▲' : pct < 0 ? '▼' : '='} {pct > 0 ? '+' : ''}
          {pct}% <span className="font-normal text-dim">vs {vs}</span>
        </p>
      ) : (
        sub && <p className="mt-1 text-xs text-dim">{sub}</p>
      )}
      {pct != null && sub && <p className="mt-0.5 text-[11px] text-dim">{sub}</p>}
    </div>
  );
}

function Legend({ items }: { items: [string, string][] }) {
  return (
    <div className="flex items-center gap-3 text-xs text-sub">
      {items.map(([c, t]) => (
        <span key={t} className="inline-flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full" style={{ background: c }} /> {t}
        </span>
      ))}
    </div>
  );
}

/** Tooltip escuro e compacto, com o valor escrito em texto. */
type TipItem = { dataKey?: string | number; name?: string | number; value?: number | string; color?: string };
function ChartTip({ active, payload, label }: { active?: boolean; payload?: TipItem[]; label?: string | number }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-xl border border-line bg-panel px-3 py-2 text-xs shadow-[0_12px_30px_-10px_rgba(0,0,0,0.8)]">
      <p className="mb-1 font-semibold">{label}</p>
      {payload.map((p) => (
        <p key={String(p.dataKey)} className="flex items-center gap-2 text-sub">
          <span className="h-2 w-2 rounded-full" style={{ background: p.color }} />
          {p.name}: <b className="nums text-fg">{n(p.value as number)}</b>
        </p>
      ))}
    </div>
  );
}

/** Barras com o máximo destacado e escrito no cabeçalho. */
function PeakBars({ title, icon, data, unit, interval }: { title: string; icon: IconName; data: { label: string; views: number }[]; unit: string; interval?: number }) {
  const max = Math.max(0, ...data.map((d) => d.views));
  const peak = max > 0 ? data.find((d) => d.views === max) : null;
  return (
    <div className="card">
      <CardHeader
        title={title}
        icon={icon}
        right={
          peak && (
            <span className="inline-flex items-center gap-1.5 text-xs text-sub">
              <span className="h-2 w-2 rounded-full" style={{ background: C_PEAK }} /> Pico: <b className="text-fg">{peak.label}</b>
            </span>
          )
        }
      />
      <div className="h-56 p-4">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
            <CartesianGrid stroke={GRID} vertical={false} />
            <XAxis dataKey="label" tick={AXIS} axisLine={false} tickLine={false} interval={interval ?? 'preserveStartEnd'} minTickGap={8} />
            <YAxis tick={AXIS} axisLine={false} tickLine={false} allowDecimals={false} width={44} />
            <Tooltip content={<ChartTip />} cursor={{ fill: 'rgba(255,255,255,0.04)' }} />
            <Bar dataKey="views" name={unit[0].toUpperCase() + unit.slice(1)} radius={[4, 4, 0, 0]} maxBarSize={36}>
              {data.map((d) => (
                <Cell key={d.label} fill={d.views === max && max > 0 ? C_PEAK : C_VIEWS} fillOpacity={d.views === max ? 1 : 0.75} />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

type SortKey = 'visitors' | 'views' | 'secs' | 'avg' | 'requests';
const SORTS: { value: SortKey; label: string }[] = [
  { value: 'visitors', label: 'Visitantes' },
  { value: 'views', label: 'Visualizações' },
  { value: 'secs', label: 'Tempo total' },
  { value: 'avg', label: 'Tempo médio' },
  { value: 'requests', label: 'Requests' },
];

/** Páginas: ordena por visitas, tempo ou pedidos; a barra mostra a métrica escolhida e o resto fica escrito por baixo. */
function Pages({ rows, trackedSince }: { rows: PageRow[]; trackedSince: string | null }) {
  const [sort, setSort] = useState<SortKey>('visitors');
  const metric = (p: PageRow) => (sort === 'avg' ? p.secs / Math.max(1, p.views) : p[sort]);
  const fmt = (p: PageRow) =>
    sort === 'secs' || sort === 'avg' ? duration(metric(p)) : sort === 'requests' ? `${n(p.requests)} pedidos` : `${n(metric(p))} ${sort === 'visitors' ? 'visitantes' : 'visualizações'}`;
  const sorted = [...rows].sort((a, b) => metric(b) - metric(a));
  const max = Math.max(1, ...sorted.map(metric));
  return (
    <div className="card">
      <CardHeader title="Páginas" icon="list" />
      <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-3">
        <Segmented label="Ordenar páginas por" value={sort} onChange={setSort} options={SORTS} />
      </div>
      {sorted.length ? (
        <ol className="divide-y divide-line">
          {sorted.map((p, i) => (
            <li key={p.path} className="px-4 py-3">
              <div className="flex items-baseline justify-between gap-3">
                <span className="flex min-w-0 items-baseline gap-2">
                  <span className="nums w-5 shrink-0 text-right text-xs text-dim">{i + 1}</span>
                  <span className="truncate text-sm font-semibold" title={p.path}>
                    {pageName(p.path)}
                  </span>
                  <span className="hidden truncate text-xs text-dim sm:inline">{p.path}</span>
                </span>
                <span className="nums shrink-0 text-sm font-bold">{fmt(p)}</span>
              </div>
              <div className="ml-7 mt-1.5 h-1.5 overflow-hidden rounded-full bg-white/[0.05]">
                <div className="h-full rounded-full transition-[width] duration-300" style={{ width: `${(metric(p) / max) * 100}%`, background: i === 0 ? C_PEAK : C_VIEWS }} />
              </div>
              <p className="nums ml-7 mt-1 text-[11px] text-dim">
                {n(p.visitors)} visitantes · {n(p.views)} visualizações · {duration(p.secs / Math.max(1, p.views))} por visita · {n(p.requests)} requests
              </p>
            </li>
          ))}
        </ol>
      ) : (
        <p className="p-6 text-center text-sm text-dim">Ainda sem dados.</p>
      )}
      <p className="border-t border-line px-4 py-2.5 text-[11px] text-dim">
        Tempo = com a página visível (máx. 30 min por visita). Requests = pedidos da página ao servidor (dados, jogos, IA).
        {trackedSince ? ` Medido desde ${new Date(trackedSince).toLocaleDateString('pt-PT')}.` : ' A medir a partir de agora.'}
      </p>
    </div>
  );
}

/** Lista ordenada com barra proporcional (valor sempre escrito, a barra só ajuda a comparar). */
function Ranking({ title, icon, rows, unit }: { title: string; icon: IconName; rows: { k: string; n: number }[]; unit: string }) {
  const total = rows.reduce((a, r) => a + r.n, 0);
  const max = Math.max(1, ...rows.map((r) => r.n));
  return (
    <div className="card">
      <CardHeader title={title} icon={icon} />
      {rows.length ? (
        <ul className="space-y-2.5 p-4">
          {rows.map((r, i) => (
            <li key={r.k} title={`${n(r.n)} ${unit}`}>
              <div className="flex items-baseline justify-between gap-3 text-sm">
                <span className="truncate">{LABELS[r.k] ?? r.k}</span>
                <span className="nums shrink-0 text-sub">
                  {n(r.n)}
                  {total > 0 && <span className="ml-1.5 text-xs text-dim">{Math.round((r.n / total) * 100)}%</span>}
                </span>
              </div>
              <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-white/[0.05]">
                <div className="h-full rounded-full" style={{ width: `${(r.n / max) * 100}%`, background: i === 0 ? C_PEAK : C_VIEWS }} />
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="p-6 text-center text-sm text-dim">Ainda sem dados.</p>
      )}
    </div>
  );
}
