import type { Session } from '@supabase/supabase-js';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { supabase } from '../lib/supabase';
import { syncTipLog } from '../lib/tipLog';

interface AuthState {
  session: Session | null;
  loading: boolean;
  /** Entrou por um link de "repor palavra-passe": falta escolher a nova. */
  recovery: boolean;
  endRecovery: () => void;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthState>({ session: null, loading: true, recovery: false, endRecovery: () => {}, signOut: async () => {} });

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [recovery, setRecovery] = useState(false);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setLoading(false);
    });
    const { data } = supabase.auth.onAuthStateChange((event, s) => {
      setSession(s);
      if (event === 'PASSWORD_RECOVERY') setRecovery(true);
      if (event === 'SIGNED_OUT') setRecovery(false);
    });
    return () => data.subscription.unsubscribe();
  }, []);

  // Histórico das tips do modelo: junta a conta com este dispositivo ao entrar (e solta-o ao sair).
  const uid = session?.user.id ?? null;
  useEffect(() => {
    void syncTipLog(uid);
  }, [uid]);

  const signOut = async () => {
    await supabase.auth.signOut();
  };

  return <AuthContext.Provider value={{ session, loading, recovery, endRecovery: () => setRecovery(false), signOut }}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);
