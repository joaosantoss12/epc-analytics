/** Períodos rápidos da Banca e da Evolução Banca (data de início em AAAA-MM-DD; '' = sempre). */
export const PERIODS = [
  { key: 'all', label: 'Sempre' },
  { key: '7', label: '7 dias' },
  { key: '30', label: '30 dias' },
  { key: 'month', label: 'Este mês' },
  { key: 'year', label: 'Este ano' },
] as const;
export type PeriodKey = (typeof PERIODS)[number]['key'];

export function periodStart(key: PeriodKey) {
  const now = new Date();
  if (key === 'all') return '';
  if (key === 'month') return new Date(now.getFullYear(), now.getMonth(), 1).toLocaleDateString('sv-SE');
  if (key === 'year') return `${now.getFullYear()}-01-01`;
  return new Date(now.getTime() - Number(key) * 86400000).toLocaleDateString('sv-SE');
}
