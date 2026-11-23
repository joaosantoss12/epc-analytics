import { useEffect, useState, type Dispatch, type SetStateAction } from 'react';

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
