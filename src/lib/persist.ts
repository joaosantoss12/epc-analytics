import { useEffect, useState, useSyncExternalStore, type Dispatch, type SetStateAction } from 'react';

/** Dia local (AAAA-MM-DD): o que fica guardado só vale até à meia-noite. */
const today = () => new Date().toLocaleDateString('sv-SE');
const PREFIX = 'stakely_page:';

/** Lê um valor guardado hoje (ou `undefined` se não existe, é de outro dia ou o armazenamento falha). */
export function readToday<T>(key: string): T | undefined {
  try {
    const raw = localStorage.getItem(PREFIX + key);
    if (!raw) return undefined;
    const { d, v } = JSON.parse(raw) as { d: string; v: T };
    if (d === today()) return v;
    localStorage.removeItem(PREFIX + key);
  } catch {
    /* sem armazenamento: começa do zero */
  }
  return undefined;
}

export function writeToday<T>(key: string, v: T) {
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify({ d: today(), v }));
  } catch {
    /* cheio ou bloqueado: fica só em memória */
  }
}

/**
 * `useState` que sobrevive a mudar de página e a recarregar, mas só durante o dia:
 * no dia seguinte a página volta à configuração inicial (os jogos e as odds já são outros).
 */
export function usePersisted<T>(key: string, initial: T | (() => T)): [T, Dispatch<SetStateAction<T>>] {
  const [v, setV] = useState<T>(() => {
    const saved = readToday<T>(key);
    if (saved !== undefined) return saved;
    return typeof initial === 'function' ? (initial as () => T)() : initial;
  });
  useEffect(() => writeToday(key, v), [key, v]);
  return [v, setV];
}

// --- Filtros das páginas ------------------------------------------------------------------------

const FILTER = 'stakely_filter:';

interface Entry {
  page: string;
  changed: boolean;
  reset: () => void;
}
/** Filtros montados agora, por chave ("pagina:nome"), para o botão de limpar saber o que repor. */
const live = new Map<string, Entry>();
const subs = new Set<() => void>();
let version = 0;
const notify = () => {
  version++;
  subs.forEach((f) => f());
};
const subscribe = (f: () => void) => {
  subs.add(f);
  return () => void subs.delete(f);
};

/**
 * Filtro de uma página guardado de vez (sobrevive a recarregar e a mudar de dia). A chave é "pagina:nome" e a
 * primeira parte junta os filtros da mesma página para o "Limpar filtros". `fix` corrige o valor lido (por exemplo
 * datas que já passaram); `keep` deixa-o fora da limpeza (separadores, vistas).
 */
export function useFilter<T>(key: string, initial: T | (() => T), opts: { fix?: (v: T) => T; keep?: boolean } = {}): [T, Dispatch<SetStateAction<T>>] {
  const [init] = useState<T>(() => (typeof initial === 'function' ? (initial as () => T)() : initial));
  const [v, setV] = useState<T>(() => {
    let saved: T | undefined;
    try {
      const raw = localStorage.getItem(FILTER + key);
      if (raw != null) saved = JSON.parse(raw) as T;
    } catch {
      /* sem armazenamento: começa do zero */
    }
    // Guardado antes só para o dia: aproveita-se.
    saved ??= readToday<T>(key);
    if (saved === undefined) return init;
    return opts.fix ? opts.fix(saved) : saved;
  });
  useEffect(() => {
    try {
      localStorage.setItem(FILTER + key, JSON.stringify(v));
    } catch {
      /* cheio ou bloqueado: fica só em memória */
    }
    if (!opts.keep) {
      live.set(key, { page: key.split(':')[0], changed: JSON.stringify(v) !== JSON.stringify(init), reset: () => setV(init) });
      notify();
    }
  }, [key, v]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(
    () => () => {
      if (live.delete(key)) notify();
    },
    [key],
  );
  return [v, setV];
}

/** Quantos filtros da página estão mudados e como os repor todos. */
export function usePageFilters(page: string): { active: number; reset: () => void } {
  useSyncExternalStore(subscribe, () => version);
  const list = [...live.values()].filter((e) => e.page === page);
  return { active: list.filter((e) => e.changed).length, reset: () => list.forEach((e) => e.reset()) };
}
