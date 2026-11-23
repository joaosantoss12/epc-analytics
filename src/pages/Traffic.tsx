import { useEffect, useMemo, useState } from 'react';
import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Icon, type IconName } from '../components/Icon';
import { Stat } from '../components/Stat';
import { CardHeader, PageHeader, Segmented, SkeletonList } from '../components/ui';
import { supabase } from '../lib/supabase';

// Paleta validada (CVD e contraste) para o fundo escuro dos cartões: visitantes e visualizações.
const C_VISITORS = '#BA8400';
const C_VIEWS = '#5B8DEF';
const AXIS = { fill: '#5E6878', fontSize: 11 };
const GRID = 'rgba(255,255,255,0.05)';
const TIP = { background: '#121826', border: '1px solid rgba(255,255,255,0.08)', borderRadius: 12, fontSize: 12 };

type KV = { k: string; n: number };
interface Traffic {
  totals: { views: number; visitors: number; users: number; sessions: number };
  all_time: { views: number; visitors: number; since: string | null };
  today: { views: number; visitors: number };
  sessions: { bounce: number | null; pages: number | null; secs: number | null };
  daily: { day: string; views: number; visitors: number; users: number; new_visitors: number }[];
  monthly: { month: string; views: number; visitors: number; users: number }[];
  hours: { hour: number; views: number }[];
  weekdays: { dow: number; views: number }[];
  pages: { path: string; views: number; visitors: number }[];
  referrers: { source: string; sessions: number }[];
  devices: KV[];
  os: KV[];
  browsers: KV[];
  apps: KV[];
  langs: KV[];
  returning: { new: number; returning: number };
}

const RANGES = [
  { value: 7, label: '7 dias' },
  { value: 30, label: '30 dias' },
  { value: 90, label: '90 dias' },
  { value: 365, label: '1 ano' },
];
const WEEK = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'];
const MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const LABELS: Record<string, string> = { mobile: 'Telemóvel', desktop: 'Computador', tablet: 'Tablet', web: 'Site', pwa: 'App instalada (PWA)', android: 'App Android', ios: 'App iOS', '?': 'Desconhecido' };

const n = (v: number | null | undefined) => (v ?? 0).toLocaleString('pt-PT');
const dayLabel = (d: string) => {
  const [, m, day] = d.split('-');
  return `${Number(day)} ${MONTHS[Number(m) - 1]}`;
};
const monthLabel = (m: string) => {
  const [y, mm] = m.split('-');
  return `${MONTHS[Number(mm) - 1]} ${y.slice(2)}`;
};
const duration = (s: number | null) => {
  if (!s) return '—';
  const m = Math.floor(s / 60);
  return m ? `${m}m ${Math.round(s % 60)}s` : `${Math.round(s)}s`;
};

/** Tráfego (só administradores): visitantes únicos, visitas por dia/mês, páginas, origens e dispositivos. */
export default function Traffic() {
  const [days, setDays] = useState(30);
  const [data, setData] = useState<Traffic | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(true);

  useEffect(() => {
    let off = false;
    setBusy(true);
    setErr(null);
    supabase.rpc('traffic_stats', { p_days: days }).then(({ data: d, error }) => {
      if (off) return;
      if (error) setErr(error.message);
      else setData(d as Traffic);
      setBusy(false);
    });
    return () => {
      off = true;
    };
  }, [days]);

  const hours = useMemo(() => Array.from({ length: 24 }, (_, h) => ({ hour: `${h}h`, views: data?.hours.find((x) => x.hour === h)?.views ?? 0 })), [data]);
  const weekdays = useMemo(() => WEEK.map((label, i) => ({ label, views: data?.weekdays.find((x) => x.dow === i + 1)?.views ?? 0 })), [data]);
  const daily = useMemo(() => (data?.daily ?? []).map((d) => ({ ...d, label: dayLabel(d.day) })), [data]);
  const monthly = useMemo(() => (data?.monthly ?? []).map((m) => ({ ...m, label: monthLabel(m.month) })), [data]);

  return (
    <div className="mx-auto max-w-[calc(24rem_+_70%)] space-y-5">
      <PageHeader
        icon="eye"
        title="Tráfego"
        subtitle="Visitas ao Stakely (site e apps). Visitante único = um browser ou dispositivo; horas e dias na hora de Lisboa."
        actions={<Segmented label="Período" value={days} onChange={setDays} options={RANGES} />}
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
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat icon="users" label="Visitantes únicos" value={n(data.totals.visitors)} sub={`Hoje: ${n(data.today.visitors)}`} />
            <Stat icon="eye" label="Visualizações" value={n(data.totals.views)} sub={`Hoje: ${n(data.today.views)}`} />
            <Stat icon="user" label="Contas com sessão" value={n(data.totals.users)} sub={`${n(data.totals.sessions)} sessões`} />
            <Stat icon="globe" label="Desde sempre" value={n(data.all_time.visitors)} sub={`${n(data.all_time.views)} visualizações`} />
            <Stat icon="refresh" label="Novos / recorrentes" value={`${n(data.returning.new)} / ${n(data.returning.returning)}`} sub="Visitantes no período" />
            <Stat icon="layers" label="Páginas por sessão" value={data.sessions.pages != null ? String(data.sessions.pages).replace('.', ',') : '—'} />
            <Stat icon="clock" label="Tempo médio" value={duration(data.sessions.secs)} sub="Sessões com mais de 1 página" />
            <Stat icon="logout" label="Rejeição" value={data.sessions.bounce != null ? `${String(data.sessions.bounce).replace('.', ',')}%` : '—'} sub="Sessões de uma só página" />
          </div>

          <div className="card">
            <CardHeader title="Por dia" icon="calendar" />
            <div className="h-72 p-4">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={daily} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
                  <CartesianGrid stroke={GRID} vertical={false} />
                  <XAxis dataKey="label" tick={AXIS} axisLine={false} tickLine={false} minTickGap={24} />
                  <YAxis tick={AXIS} axisLine={false} tickLine={false} allowDecimals={false} width={44} />
                  <Tooltip contentStyle={TIP} cursor={{ stroke: 'rgba(255,255,255,0.15)' }} />
                  <Legend iconType="circle" wrapperStyle={{ fontSize: 12, color: '#98A2B3' }} />
                  <Line type="monotone" dataKey="visitors" name="Visitantes" stroke={C_VISITORS} strokeWidth={2} dot={false} activeDot={{ r: 4, strokeWidth: 2, stroke: '#171E2E' }} />
                  <Line type="monotone" dataKey="views" name="Visualizações" stroke={C_VIEWS} strokeWidth={2} dot={false} activeDot={{ r: 4, strokeWidth: 2, stroke: '#171E2E' }} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="grid gap-5 xl:grid-cols-2">
            <div className="card">
              <CardHeader title="Por mês (últimos 12)" icon="chart" />
              <div className="h-64 p-4">
                {monthly.length ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={monthly} margin={{ top: 8, right: 8, left: -12, bottom: 0 }} barGap={2}>
                      <CartesianGrid stroke={GRID} vertical={false} />
                      <XAxis dataKey="label" tick={AXIS} axisLine={false} tickLine={false} />
                      <YAxis tick={AXIS} axisLine={false} tickLine={false} allowDecimals={false} width={44} />
                      <Tooltip contentStyle={TIP} cursor={{ fill: 'rgba(255,255,255,0.04)' }} />
                      <Legend iconType="circle" wrapperStyle={{ fontSize: 12, color: '#98A2B3' }} />
                      <Bar dataKey="visitors" name="Visitantes" fill={C_VISITORS} radius={[4, 4, 0, 0]} maxBarSize={22} />
                      <Bar dataKey="views" name="Visualizações" fill={C_VIEWS} radius={[4, 4, 0, 0]} maxBarSize={22} />
                    </BarChart>
                  </ResponsiveContainer>
                ) : (
                  <Empty />
                )}
              </div>
            </div>
            <div className="card">
              <CardHeader title="Novos visitantes por dia" icon="users" />
              <div className="h-64 p-4">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={daily} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
                    <CartesianGrid stroke={GRID} vertical={false} />
                    <XAxis dataKey="label" tick={AXIS} axisLine={false} tickLine={false} minTickGap={24} />
                    <YAxis tick={AXIS} axisLine={false} tickLine={false} allowDecimals={false} width={44} />
                    <Tooltip contentStyle={TIP} cursor={{ fill: 'rgba(255,255,255,0.04)' }} />
                    <Bar dataKey="new_visitors" name="Novos visitantes" fill={C_VISITORS} radius={[4, 4, 0, 0]} maxBarSize={18} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
            <div className="card">
              <CardHeader title="Hora do dia" icon="clock" />
              <div className="h-56 p-4">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={hours} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
                    <CartesianGrid stroke={GRID} vertical={false} />
                    <XAxis dataKey="hour" tick={AXIS} axisLine={false} tickLine={false} interval={2} />
                    <YAxis tick={AXIS} axisLine={false} tickLine={false} allowDecimals={false} width={44} />
                    <Tooltip contentStyle={TIP} cursor={{ fill: 'rgba(255,255,255,0.04)' }} />
                    <Bar dataKey="views" name="Visualizações" fill={C_VIEWS} radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
            <div className="card">
              <CardHeader title="Dia da semana" icon="calendar" />
              <div className="h-56 p-4">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={weekdays} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
                    <CartesianGrid stroke={GRID} vertical={false} />
                    <XAxis dataKey="label" tick={AXIS} axisLine={false} tickLine={false} />
                    <YAxis tick={AXIS} axisLine={false} tickLine={false} allowDecimals={false} width={44} />
                    <Tooltip contentStyle={TIP} cursor={{ fill: 'rgba(255,255,255,0.04)' }} />
                    <Bar dataKey="views" name="Visualizações" fill={C_VIEWS} radius={[4, 4, 0, 0]} maxBarSize={36} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          <div className="grid gap-5 xl:grid-cols-2">
            <Ranking title="Páginas mais vistas" icon="list" rows={data.pages.map((p) => ({ k: p.path, n: p.views, sub: `${n(p.visitors)} visitantes` }))} unit="visualizações" />
            <Ranking title="Origem das visitas" icon="external" rows={data.referrers.map((r) => ({ k: r.source, n: r.sessions }))} unit="sessões" />
          </div>
          <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
            <Ranking title="Dispositivo" icon="tv" rows={data.devices} unit="visitantes" />
            <Ranking title="Site ou app" icon="download" rows={data.apps} unit="visitantes" />
            <Ranking title="Sistema" icon="settings" rows={data.os} unit="visitantes" />
            <Ranking title="Browser" icon="globe" rows={data.browsers} unit="visitantes" />
            <Ranking title="Idioma" icon="flag" rows={data.langs.map((l) => ({ ...l, k: l.k.toUpperCase() }))} unit="visitantes" />
          </div>
        </div>
      ) : null}
    </div>
  );
}

function Empty() {
  return <div className="grid h-full place-items-center text-sm text-dim">Ainda sem dados.</div>;
}

/** Lista ordenada com barra proporcional (valor sempre escrito, a barra só ajuda a comparar). */
function Ranking({ title, icon, rows, unit }: { title: string; icon: IconName; rows: { k: string; n: number; sub?: string }[]; unit: string }) {
  const total = rows.reduce((a, r) => a + r.n, 0);
  const max = Math.max(1, ...rows.map((r) => r.n));
  return (
    <div className="card">
      <CardHeader title={title} icon={icon} />
      {rows.length ? (
        <ul className="space-y-2.5 p-4">
          {rows.map((r) => (
            <li key={r.k} title={`${n(r.n)} ${unit}`}>
              <div className="flex items-baseline justify-between gap-3 text-sm">
                <span className="truncate">{LABELS[r.k] ?? r.k}</span>
                <span className="nums shrink-0 text-sub">
                  {n(r.n)}
                  {total > 0 && <span className="ml-1.5 text-xs text-dim">{Math.round((r.n / total) * 100)}%</span>}
                </span>
              </div>
              <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-white/[0.05]">
                <div className="h-full rounded-full" style={{ width: `${(r.n / max) * 100}%`, background: C_VIEWS }} />
              </div>
              {r.sub && <p className="mt-0.5 text-[11px] text-dim">{r.sub}</p>}
            </li>
          ))}
        </ul>
      ) : (
        <p className="p-6 text-center text-sm text-dim">Ainda sem dados.</p>
      )}
    </div>
  );
}
