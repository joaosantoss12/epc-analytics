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

// Aposta simples: o mesmo item, mas abre logo o formulário de registo na banca (um só formulário, montado no App).
let pending: Omit<SlipItem, 'id'> | null = null;
const singleSubs = new Set<() => void>();
// "Partilhar no chat": corre o mesmo clique do botão "Simples", mas o item vai para aqui em vez do formulário.
let capture: ((i: Omit<SlipItem, 'id'>) => void) | null = null;
export function captureSingle(run: () => void, sink: (i: Omit<SlipItem, 'id'>) => void) {
  capture = sink;
  try {
    run();
  } finally {
    capture = null;
  }
}
export const singleBet = {
  open: (i: Omit<SlipItem, 'id'>) => {
    if (capture) return capture(i);
    pending = i;
    singleSubs.forEach((f) => f());
  },
  close: () => {
    pending = null;
    singleSubs.forEach((f) => f());
  },
};
export function useSingleBet() {
  return useSyncExternalStore(
    (f) => (singleSubs.add(f), () => singleSubs.delete(f)),
    () => pending,
  );
}

/** Junta à múltipla ou, com `single`, abre o registo como aposta simples. */
export const addBet = (i: Omit<SlipItem, 'id'>, single?: boolean) => (single ? singleBet.open(i) : slip.add(i));
