import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { norm } from '../lib/competitions';
import { supabase } from '../lib/supabase';
import { splitMarket, type Bankroll, type Bet, type BetInput, type Favorite, type FavKind, type ListItem, type ListKind, type Movement, type Profile } from '../lib/types';
import { useAuth } from './AuthContext';

interface DataState {
  loading: boolean;
  profile: Profile | null;
  bankrolls: Bankroll[];
  movements: Movement[];
  bets: Bet[];
  lists: ListItem[];
  favorites: Favorite[];
  isFavorite: (kind: FavKind, id: number) => boolean;
  /** Equipa favorita pelo ID ou pelo nome (as favoritas antigas guardam IDs da API-Football; os jogos têm os da Sportmonks). */
  isFavoriteTeam: (id: number, name?: string) => boolean;
  toggleFavorite: (kind: FavKind, ref: { id: number; name: string; logo?: string | null }) => Promise<void>;
  /** Banca selecionada; null = todas. */
  activeBankroll: string | null;
  setActiveBankroll: (id: string | null) => void;
  reload: () => Promise<void>;
  saveProfile: (patch: Partial<Profile>) => Promise<string | null>;
  saveBet: (input: BetInput, id?: string) => Promise<string | null>;
  deleteBets: (ids: string[]) => Promise<void>;
  setBetStatus: (ids: string[], status: Bet['status']) => Promise<void>;
  saveBankroll: (b: Partial<Bankroll> & { name: string }) => Promise<string | null>;
  deleteBankroll: (id: string) => Promise<void>;
  addMovement: (m: Omit<Movement, 'id'>) => Promise<void>;
  deleteMovement: (id: string) => Promise<void>;
  addListItem: (kind: ListKind, name: string) => Promise<void>;
  deleteListItem: (id: string) => Promise<void>;
}

const DataContext = createContext<DataState | null>(null);

/**
 * Ecrã dividido: a segunda página é um iframe com o seu próprio DataProvider. Depois de cada alteração
 * avisa-se o outro lado para recarregar, e a banca ativa segue a do outro lado via evento `storage`.
 */
const bus = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('stakely-data') : null;
const MUTATIONS = [
  'toggleFavorite', 'saveProfile', 'saveBet', 'deleteBets', 'setBetStatus', 'saveBankroll',
  'deleteBankroll', 'addMovement', 'deleteMovement', 'addListItem', 'deleteListItem',
] as const satisfies readonly (keyof DataState)[];

function announcing(state: DataState): DataState {
  if (!bus) return state;
  const out = { ...state } as Record<string, unknown>;
  for (const k of MUTATIONS) {
    const fn = state[k] as (...a: unknown[]) => Promise<unknown>;
    out[k] = async (...a: unknown[]) => {
      const r = await fn(...a);
      bus.postMessage('changed');
      return r;
    };
  }
  return out as unknown as DataState;
}

/** O PostgREST devolve `numeric` como texto ("10000.00"); somado em JS dava concatenação. */
function nums<T>(row: T, keys: (keyof T)[]): T {
  const out = { ...row };
  for (const k of keys) if (out[k] != null) out[k] = Number(out[k]) as T[keyof T];
  return out;
}

export function DataProvider({ children }: { children: ReactNode }) {
  const { session } = useAuth();
  const userId = session?.user.id;
  const [loading, setLoading] = useState(true);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [bankrolls, setBankrolls] = useState<Bankroll[]>([]);
  const [movements, setMovements] = useState<Movement[]>([]);
  const [bets, setBets] = useState<Bet[]>([]);
  const [lists, setLists] = useState<ListItem[]>([]);
  const [favorites, setFavorites] = useState<Favorite[]>([]);
  const [activeBankroll, setActiveBankrollState] = useState<string | null>(() => {
    try {
      return localStorage.getItem('stakely_bankroll');
    } catch {
      return null;
    }
  });

  const setActiveBankroll = (id: string | null) => {
    setActiveBankrollState(id);
    try {
      if (id) localStorage.setItem('stakely_bankroll', id);
      else localStorage.removeItem('stakely_bankroll');
    } catch {
      /* armazenamento indisponível */
    }
  };

  const retry = useRef<{ n: number; timer?: ReturnType<typeof setTimeout> }>({ n: 0 });
  const reload = useCallback(async (): Promise<void> => {
    if (!userId) return;
    clearTimeout(retry.current.timer);
    const [p, b, m, bt, l, fv] = await Promise.all([
      supabase.from('profiles').select('*').eq('id', userId).maybeSingle(),
      supabase.from('bankrolls').select('*').order('created_at'),
      supabase.from('bankroll_movements').select('*').order('happened_on'),
      supabase.from('bets').select('*').order('event_date', { ascending: false }).order('created_at', { ascending: false }),
      supabase.from('user_lists').select('id, kind, name').order('name'),
      supabase.from('favorites').select('id, kind, ref_id, name, logo').order('name'),
    ]);
    // Um pedido que falhou (servidor lento, timeout) não apaga o que já estava carregado: o perfil vazio escondia
    // o plano e o admin, e as listas vazias pareciam apostas perdidas. Tenta-se de novo com espera crescente.
    if (!p.error) setProfile(p.data ? nums(p.data as Profile, ['unit_value']) : null);
    if (!b.error) setBankrolls(((b.data as Bankroll[]) ?? []).map((r) => nums(r, ['initial_amount', 'goal'])));
    if (!m.error) setMovements(((m.data as Movement[]) ?? []).map((r) => nums(r, ['amount'])));
    if (!bt.error) setBets(((bt.data as Bet[]) ?? []).map((r) => ({ ...nums(r, ['odd', 'stake', 'cashout_amount', 'profit']), ...cleanMarket(r) })));
    if (!l.error) setLists((l.data as ListItem[]) ?? []);
    if (!fv.error) setFavorites((fv.data as Favorite[]) ?? []);
    const failed = [p, b, m, bt, l, fv].some((r) => r.error);
    if (failed && retry.current.n < 5) {
      const wait = 2000 * 2 ** retry.current.n++;
      retry.current.timer = setTimeout(() => void reload(), wait);
      return;
    }
    retry.current.n = 0;
    setLoading(false);
  }, [userId]);

  useEffect(() => {
    if (!userId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    retry.current.n = 0;
    void reload();
    return () => clearTimeout(retry.current.timer);
  }, [userId, reload]);

  // O plano acaba a meio da navegação: no segundo em que termina relê-se o perfil (renovação do Stripe já lá está;
  // senão o acesso pago corta logo). O setTimeout aguenta até ~24 dias; acima disso relê-se ao abrir a app.
  const proUntil = profile?.pro_until;
  useEffect(() => {
    if (!proUntil) return;
    const ms = new Date(proUntil).getTime() - Date.now();
    if (ms <= 0 || ms > 2 ** 31 - 1) return;
    const t = setTimeout(() => void reload(), ms + 500);
    return () => clearTimeout(t);
  }, [proUntil, reload]);

  // Banca guardada que já não existe → volta a "todas".
  useEffect(() => {
    if (activeBankroll && bankrolls.length && !bankrolls.some((b) => b.id === activeBankroll)) setActiveBankroll(null);
  }, [activeBankroll, bankrolls]);

  const favKeys = useMemo(() => new Set(favorites.map((f) => `${f.kind}:${f.ref_id}`)), [favorites]);
  const favTeamNames = useMemo(() => new Set(favorites.filter((f) => f.kind === 'team' && f.name).map((f) => norm(f.name!))), [favorites]);

  const raw = useMemo<DataState>(
    () => ({
      loading,
      profile,
      bankrolls,
      movements,
      bets,
      lists,
      favorites,
      isFavorite: (kind, id) => favKeys.has(`${kind}:${id}`),
      isFavoriteTeam: (id, name) => favKeys.has(`team:${id}`) || (!!name && favTeamNames.has(norm(name))),
      async toggleFavorite(kind, ref) {
        // Otimista: a estrela muda logo; se o servidor falhar, volta atrás.
        const existing = favorites.find((f) => f.kind === kind && f.ref_id === ref.id);
        if (existing) {
          setFavorites((prev) => prev.filter((f) => f !== existing));
          // Pela chave (kind, ref_id) e não pelo id: o favorito acabado de criar ainda pode ter o id temporário.
          const { error } = await supabase.from('favorites').delete().eq('kind', kind).eq('ref_id', ref.id);
          if (error) setFavorites((prev) => [...prev, existing]);
          return;
        }
        const temp: Favorite = { id: `tmp-${kind}-${ref.id}`, kind, ref_id: ref.id, name: ref.name, logo: ref.logo ?? null };
        setFavorites((prev) => [...prev, temp].sort((a, b) => a.name.localeCompare(b.name, 'pt')));
        const { data, error } = await supabase
          .from('favorites')
          .upsert({ user_id: userId, kind, ref_id: ref.id, name: ref.name, logo: ref.logo ?? null }, { onConflict: 'user_id,kind,ref_id' })
          .select('id, kind, ref_id, name, logo')
          .single();
        setFavorites((prev) => (error ? prev.filter((f) => f !== temp) : prev.map((f) => (f === temp ? (data as Favorite) : f))));
      },
      activeBankroll,
      setActiveBankroll,
      reload,
      async saveProfile(patch) {
        const { error } = await supabase.from('profiles').update(patch).eq('id', userId!);
        if (error) return error.code === '23505' ? 'Esse nickname já está a ser usado.' : error.message;
        setProfile((prev) => (prev ? { ...prev, ...patch } : prev));
        return null;
      },
      async saveBet(input, id) {
        // Ao editar, o formulário parte da aposta lida da BD: tirar as colunas que não se escrevem
        // (profit é gerada; id/created_at/user_id não mudam).
        const { profit: _p, id: _i, created_at: _c, user_id: _u, ...data } = input as BetInput & Partial<Bet> & { user_id?: string };
        const row = { ...data, user_id: userId };
        const { error } = id
          ? await supabase.from('bets').update(row).eq('id', id)
          : await supabase.from('bets').insert(row);
        if (error) return error.message;
        await rememberListItems(input);
        await reload();
        return null;
      },
      async deleteBets(ids) {
        await supabase.from('bets').delete().in('id', ids);
        setBets((prev) => prev.filter((b) => !ids.includes(b.id)));
      },
      async setBetStatus(ids, status) {
        await supabase.from('bets').update({ status }).in('id', ids);
        await reload();
      },
      async saveBankroll(b) {
        const { error } = b.id
          ? await supabase.from('bankrolls').update({ name: b.name, initial_amount: b.initial_amount, goal: b.goal }).eq('id', b.id)
          : await supabase.from('bankrolls').insert({ ...b, user_id: userId });
        if (error) return error.message;
        await reload();
        return null;
      },
      async deleteBankroll(id) {
        await supabase.from('bankrolls').delete().eq('id', id);
        await reload();
      },
      async addMovement(m) {
        await supabase.from('bankroll_movements').insert({ ...m, user_id: userId });
        await reload();
      },
      async deleteMovement(id) {
        await supabase.from('bankroll_movements').delete().eq('id', id);
        setMovements((prev) => prev.filter((m) => m.id !== id));
      },
      async addListItem(kind, name) {
        if (!name.trim()) return;
        await supabase.from('user_lists').upsert({ user_id: userId, kind, name: name.trim() }, { ignoreDuplicates: true, onConflict: 'user_id,kind,name' });
        await reload();
      },
      async deleteListItem(id) {
        await supabase.from('user_lists').delete().eq('id', id);
        setLists((prev) => prev.filter((l) => l.id !== id));
      },
    }),
    [loading, profile, bankrolls, movements, bets, lists, favorites, favKeys, favTeamNames, activeBankroll, reload, userId],
  );
  const value = useMemo(() => announcing(raw), [raw]);

  useEffect(() => {
    if (!bus) return;
    const onMsg = () => void reload();
    const onStorage = (e: StorageEvent) => e.key === 'stakely_bankroll' && setActiveBankrollState(e.newValue);
    bus.addEventListener('message', onMsg);
    window.addEventListener('storage', onStorage);
    return () => {
      bus.removeEventListener('message', onMsg);
      window.removeEventListener('storage', onStorage);
    };
  }, [reload]);

  // Casas, estratégias e competições novas escritas numa aposta ficam guardadas para a próxima.
  async function rememberListItems(input: BetInput) {
    const rows = (
      [
        ['bookmaker', input.bookmaker],
        ['strategy', input.strategy],
        ['competition', input.competition],
        ['market', input.market],
      ] as const
    )
      .filter(([, name]) => name?.trim())
      .map(([kind, name]) => ({ user_id: userId, kind, name: name!.trim() }));
    if (rows.length) await supabase.from('user_lists').upsert(rows, { ignoreDuplicates: true, onConflict: 'user_id,kind,name' });
  }

  return <DataContext.Provider value={value}>{children}</DataContext.Provider>;
}

/** Mercado sem o "PRE |" / "LIVE -" escrito à mão; o prefixo passa para o momento. */
function cleanMarket(b: Pick<Bet, 'market' | 'moment'>) {
  const { market, moment } = splitMarket(b.market, b.moment);
  return { market: market || null, moment };
}

export function useData() {
  const ctx = useContext(DataContext);
  if (!ctx) throw new Error('useData fora do DataProvider');
  return ctx;
}

/** Jogo favorito, ou com liga ou equipa favorita. */
export function useFavoriteFixture() {
  const { isFavorite, isFavoriteTeam } = useData();
  return useCallback(
    (f: { fixture?: { id: number }; league: { id: number }; teams: { home: { id: number; name?: string }; away: { id: number; name?: string } } }) =>
      (f.fixture ? isFavorite('fixture', f.fixture.id) : false) ||
      isFavorite('league', f.league.id) ||
      isFavoriteTeam(f.teams.home.id, f.teams.home.name) ||
      isFavoriteTeam(f.teams.away.id, f.teams.away.name),
    [isFavorite, isFavoriteTeam],
  );
}

/** Apostas, movimentos e bancas filtrados pela banca ativa. */
export function useScoped() {
  const { bets, movements, bankrolls, activeBankroll } = useData();
  return useMemo(() => {
    if (!activeBankroll) return { bets, movements, bankrolls };
    return {
      bets: bets.filter((b) => b.bankroll_id === activeBankroll),
      movements: movements.filter((m) => m.bankroll_id === activeBankroll),
      bankrolls: bankrolls.filter((b) => b.id === activeBankroll),
    };
  }, [bets, movements, bankrolls, activeBankroll]);
}
