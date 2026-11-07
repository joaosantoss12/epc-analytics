// Boletim da Múltipla, partilhado entre páginas (Jogos/Previsões/Value Bets → Múltiplas).
import { useSyncExternalStore } from 'react';

export interface SlipItem {
  id: string;
  match: string;
  market: string;
  odd: number;
  competition?: string;
  date?: string;
}

const KEY = 'stakely_slip';
let items: SlipItem[] = load();
const subs = new Set<() => void>();

function load(): SlipItem[] {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '[]');
  } catch {
    return [];
  }
}
function commit(next: SlipItem[]) {
  items = next;
  try {
    localStorage.setItem(KEY, JSON.stringify(items));
  } catch {
    /* sem storage: fica só em memória */
  }
  subs.forEach((f) => f());
}

export const slip = {
  add: (i: Omit<SlipItem, 'id'>) => commit([...items, { ...i, id: crypto.randomUUID() }]),
  update: (id: string, patch: Partial<SlipItem>) => commit(items.map((x) => (x.id === id ? { ...x, ...patch } : x))),
  remove: (id: string) => commit(items.filter((x) => x.id !== id)),
  clear: () => commit([]),
};

export function useSlip() {
  return useSyncExternalStore(
    (f) => (subs.add(f), () => subs.delete(f)),
    () => items,
  );
}
