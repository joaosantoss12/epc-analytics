import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useData } from '../context/DataContext';
import { fmtDate, money } from '../lib/format';

/**
 * Eixo vertical ajustado à variação da banca (não começa em 0): numa banca de 10 000 € com stakes de 100 €, a partir de 0
 * a curva parecia uma reta. Margem de 25% da variação (pelo menos 1% do valor) acima e abaixo, arredondada a um passo
 * "redondo" para as marcas do eixo ficarem limpas.
 */
function yDomain(values: number[]): [number, number] {
  const min = Math.min(...values);
  const max = Math.max(...values);
  const pad = Math.max((max - min) * 0.25, Math.max(Math.abs(max), Math.abs(min)) * 0.01, 1);
  const raw = (max - min + 2 * pad) / 4;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = ([1, 2, 2.5, 5, 10].find((m) => m * mag >= raw) ?? 10) * mag;
  let lo = Math.floor((min - pad) / step) * step;
  if (min >= 0 && lo < 0) lo = 0;
  return [lo, Math.ceil((max + pad) / step) * step];
}

export function EvolutionChart({ data }: { data: { date: string; value: number }[] }) {
  const { profile } = useData();
  if (data.length < 2)
    return <div className="grid h-64 place-items-center text-sm text-dim">O gráfico aparece quando tiveres apostas fechadas em pelo menos 2 dias.</div>;
  const domain = yDomain(data.map((d) => d.value));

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
          <YAxis domain={domain} tickCount={5} allowDataOverflow={false} tickFormatter={(v) => money(v, profile)} tick={{ fill: '#5E6878', fontSize: 11 }} axisLine={false} tickLine={false} width={80} />
          <Tooltip
            contentStyle={{ background: '#121826', border: '1px solid rgba(255,255,255,0.08)', borderRadius: 12, fontSize: 12 }}
            labelFormatter={(d) => fmtDate(String(d))}
            formatter={(v) => [money(Number(v), profile), 'Banca']}
          />
          <Area type="monotone" dataKey="value" baseValue={domain[0]} stroke="#F5B300" strokeWidth={2} fill="url(#evo)" />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
