import { useData } from '../context/DataContext';

export function BankrollSelect() {
  const { bankrolls, activeBankroll, setActiveBankroll } = useData();
  if (bankrolls.length < 2) return null;
  return (
    <select
      className="input w-auto py-2"
      value={activeBankroll ?? ''}
      onChange={(e) => setActiveBankroll(e.target.value || null)}
      aria-label="Banca"
    >
      <option value="">Todas as bancas</option>
      {bankrolls.map((b) => (
        <option key={b.id} value={b.id}>
          {b.name}
        </option>
      ))}
    </select>
  );
}
