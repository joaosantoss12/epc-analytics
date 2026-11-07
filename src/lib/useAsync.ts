import { useCallback, useEffect, useRef, useState, type DependencyList } from 'react';

/** Corre `fn` quando as dependências mudam; ignora respostas de pedidos antigos. */
export function useAsync<T>(fn: () => Promise<T>, deps: DependencyList) {
  const [state, setState] = useState<{ data: T | null; loading: boolean }>({ data: null, loading: true });
  const run = useRef(0);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const exec = useCallback(fn, deps);

  const reload = useCallback(() => {
    const id = ++run.current;
    setState((s) => ({ ...s, loading: true }));
    exec().then((data) => id === run.current && setState({ data, loading: false }));
  }, [exec]);

  /** Volta a pedir sem mostrar "a carregar" (atualizações em segundo plano). */
  const refresh = useCallback(() => {
    const id = ++run.current;
    exec().then((data) => id === run.current && setState({ data, loading: false }));
  }, [exec]);

  useEffect(reload, [reload]);
  return { ...state, reload, refresh };
}
