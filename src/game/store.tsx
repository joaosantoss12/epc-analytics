import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { call, GameError, type CardRow, type Daily, type Delta, type MatchFull, type MatchLite, type PackRow, type PoolStatus, type Profile } from './api';
import type { Card, Player } from './core';
import { fmt } from './util';

// Estado do jogo na app: o que o `state` do servidor devolve, mais as respostas de cada ação aplicadas por cima
// (cada uma traz só o que mudou). Os ecrãs não falam com o servidor para escrever: usam `act`, que mostra os erros,
// abre os packs e os jogos que vierem na resposta e impede dois pedidos ao mesmo tempo.

export interface OpenedCard extends Card {
  /** Jogador que ainda não estava na coleção (as repetidas vendem-se logo no fim). */
  fresh: boolean;
}
export interface Opening {
  kind: string;
  cards: OpenedCard[];
}
export interface Toast {
  id: number;
  msg: string;
  tone: 'ok' | 'err' | 'info';
}

interface State {
  loaded: boolean;
  error: string | null;
  pool: PoolStatus | null;
  profile: Profile | null;
  cards: CardRow[];
  players: Map<number, Player>;
  packs: PackRow[];
  inbox: MatchLite[];
  daily: Daily | null;
  today: string;
}

interface GameCtx extends State {
  collection: Card[];
  cardById: Map<number, Card>;
  /** Cartas do onze guardado (não se podem vender). */
  inXI: Set<number>;
  busy: string | null;
  /** Sobe depois de cada jogo: as listas pedidas à parte (adversários, histórico) voltam a ser lidas. */
  version: number;
  refresh: (quiet?: boolean) => Promise<void>;
  act: (key: string, action: string, body?: Record<string, unknown>) => Promise<Delta | null>;
  opening: Opening | null;
  closeOpening: () => void;
  watching: { match: MatchFull; replay: boolean } | null;
  watch: (match: MatchFull, replay?: boolean) => void;
  closeWatch: () => void;
  toasts: Toast[];
  toast: (msg: string, tone?: Toast['tone']) => void;
}

const Ctx = createContext<GameCtx | null>(null);

const EMPTY: State = { loaded: false, error: null, pool: null, profile: null, cards: [], players: new Map(), packs: [], inbox: [], daily: null, today: '' };

function merge(s: State, d: Delta): State {
  const n: State = { ...s };
  if (d.pool) n.pool = d.pool;
  if (d.profile !== undefined) n.profile = d.profile;
  if (d.coins !== undefined && n.profile) n.profile = { ...n.profile, coins: d.coins };
  if (d.cards) n.cards = d.cards;
  if (d.addCards?.length) {
    const have = new Set(n.cards.map((c) => c.id));
    n.cards = [...n.cards, ...d.addCards.filter((c) => !have.has(c.id))];
  }
  if (d.removeCards?.length) {
    const gone = new Set(d.removeCards);
    n.cards = n.cards.filter((c) => !gone.has(c.id));
  }
  if (d.players?.length) {
    n.players = new Map(s.players);
    for (const p of d.players) n.players.set(p.id, p);
  }
  if (d.packs) n.packs = d.packs;
  if (d.inbox) n.inbox = d.inbox;
  if (d.daily !== undefined) n.daily = d.daily;
  if (d.today) n.today = d.today;
  return n;
}

const message = (e: unknown) => (e instanceof GameError ? e.message : 'Algo correu mal. Tenta outra vez.');

export function GameProvider({ children }: { children: ReactNode }) {
  const [s, setS] = useState<State>(EMPTY);
  const [busy, setBusy] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const [opening, setOpening] = useState<Opening | null>(null);
  const [watching, setWatching] = useState<GameCtx['watching']>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const busyRef = useRef<string | null>(null);
  const live = useRef(s);
  const lastLoad = useRef(0);
  const toastId = useRef(0);
  useEffect(() => {
    live.current = s;
  });

  const toast = useCallback((msg: string, tone: Toast['tone'] = 'info') => {
    const id = ++toastId.current;
    setToasts((t) => [...t.slice(-2), { id, msg, tone }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4500);
  }, []);

  const refresh = useCallback(async (quiet = false) => {
    lastLoad.current = Date.now();
    try {
      const d = await call<Delta>('state');
      // O `state` traz a coleção inteira: os jogadores substituem os que havia (podem ter sido refeitos esta semana).
      setS((p) => ({ ...merge(p, { ...d, players: undefined }), players: new Map((d.players ?? []).map((x) => [x.id, x])), loaded: true, error: null }));
    } catch (e) {
      if (!quiet) setS((p) => ({ ...p, loaded: true, error: message(e) }));
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // Enquanto o mercado abre, espreita de 30 em 30 segundos (só com o separador à vista). Cada leitura deixa o
  // servidor dar mais um passo no pool, que tem os seus próprios tetos de chamadas à API.
  const poolReady = s.pool?.ready ?? true;
  useEffect(() => {
    if (poolReady) return;
    const t = setInterval(() => {
      if (document.visibilityState === 'visible') void refresh(true);
    }, 30_000);
    return () => clearInterval(t);
  }, [poolReady, refresh]);

  // De volta ao separador depois de um bocado: pode haver resultados de quem te desafiou entretanto.
  useEffect(() => {
    const onShow = () => {
      if (document.visibilityState === 'visible' && Date.now() - lastLoad.current > 120_000) void refresh(true);
    };
    document.addEventListener('visibilitychange', onShow);
    return () => document.removeEventListener('visibilitychange', onShow);
  }, [refresh]);

  const act = useCallback(
    async (key: string, action: string, body: Record<string, unknown> = {}) => {
      if (busyRef.current) return null;
      busyRef.current = key;
      setBusy(key);
      const before = live.current;
      const owned = new Set(before.cards.map((c) => c.pid));
      try {
        const d = await call<Delta>(action, body);
        setS((p) => merge(p, d));
        if (d.opened) {
          const ps = new Map((d.players ?? []).map((p) => [p.id, p]));
          const rows = new Map((d.addCards ?? []).map((c) => [c.id, c]));
          const seen = new Set<number>();
          const cards = d.opened.cards.flatMap((id) => {
            const r = rows.get(id);
            const p = r && (ps.get(r.pid) ?? before.players.get(r.pid));
            if (!r || !p) return [];
            const fresh = !owned.has(p.id) && !seen.has(p.id);
            seen.add(p.id);
            return [{ id, at: r.at, p, fresh }];
          });
          if (cards.length) setOpening({ kind: d.opened.kind, cards });
        }
        if (d.match) {
          setWatching({ match: d.match, replay: false });
          setVersion((v) => v + 1);
        }
        if (d.claimed) toast(`Prémio do dia ${d.claimed.streak}: +${fmt(d.claimed.reward)} fichas${d.claimed.pack ? ' e um pack Estádio' : ''}.`, 'ok');
        if (d.sold !== undefined) {
          const n = d.removeCards?.length ?? 0;
          toast(n ? `Vendeste ${n} ${n === 1 ? 'carta' : 'cartas'} por ${fmt(d.sold)} fichas.` : 'Essas cartas já tinham sido vendidas.', n ? 'ok' : 'info');
        }
        return d;
      } catch (e) {
        const m = message(e);
        toast(m, 'err');
        // O clube ou o mercado mudaram por trás (outra janela, pool a abrir): volta a ler tudo.
        if (e instanceof GameError && e.status === 409 && /clube\.|mercado/.test(m)) void refresh(true);
        return null;
      } finally {
        busyRef.current = null;
        setBusy(null);
      }
    },
    [refresh, toast],
  );

  const collection = useMemo(
    () =>
      s.cards.flatMap((c) => {
        const p = s.players.get(c.pid);
        return p ? [{ id: c.id, at: c.at, p }] : [];
      }),
    [s.cards, s.players],
  );
  const cardById = useMemo(() => new Map(collection.map((c) => [c.id, c])), [collection]);
  const inXI = useMemo(() => new Set((s.profile?.squad?.slots ?? []).filter((x): x is number => typeof x === 'number')), [s.profile]);

  const value: GameCtx = {
    ...s,
    collection,
    cardById,
    inXI,
    busy,
    version,
    refresh,
    act,
    opening,
    closeOpening: useCallback(() => setOpening(null), []),
    watching,
    watch: useCallback((match: MatchFull, replay = true) => setWatching({ match, replay }), []),
    closeWatch: useCallback(() => setWatching(null), []),
    toasts,
    toast,
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useGame() {
  const c = useContext(Ctx);
  if (!c) throw new Error('useGame fora do GameProvider');
  return c;
}
