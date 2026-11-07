import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useData } from '../context/DataContext';
import { fmtDate, money } from '../lib/format';

export function EvolutionChart({ data }: { data: { date: string; value: number }[] }) {
  const { profile } = useData();
  if (data.length < 2)
    return <div className="grid h-64 place-items-center text-sm text-dim">O gráfico aparece quando tiveres apostas fechadas em pelo menos 2 dias.</div>;

  return (
    <div className="h-64">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
          <defs>
            <linearGradient id="evo" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#F5B300" stopOpacity={0.35} />
              <stop offset="100%" stopColor="#F5B300" stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid stroke="rgba(255,255,255,0.05)" vertical={false} />
          <XAxis dataKey="date" tickFormatter={fmtDate} tick={{ fill: '#5E6878', fontSize: 11 }} axisLine={false} tickLine={false} minTickGap={30} />
          <YAxis tickFormatter={(v) => money(v, profile)} tick={{ fill: '#5E6878', fontSize: 11 }} axisLine={false} tickLine={false} width={80} />
          <Tooltip
            contentStyle={{ background: '#121826', border: '1px solid rgba(255,255,255,0.08)', borderRadius: 12, fontSize: 12 }}
            labelFormatter={(d) => fmtDate(String(d))}
            formatter={(v) => [money(Number(v), profile), 'Banca']}
          />
          <Area type="monotone" dataKey="value" stroke="#F5B300" strokeWidth={2} fill="url(#evo)" />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
