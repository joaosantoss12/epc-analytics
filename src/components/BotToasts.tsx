import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useData } from '../context/DataContext';
import { marketName } from '../lib/bots';
import { supabase } from '../lib/supabase';
import { planRank } from '../lib/types';
import { Icon } from './Icon';

interface Toast {
  id: string;
  rule: string;
  text: string;
  market: string | null;
}

/** Avisos ao vivo dos bots: `true` volta a ligá-los (e reativar o Realtime em alert_hits, ver 0023). */
const BOT_TOASTS = false;

/** Aviso dentro da app quando um bot dispara (Realtime em `alert_hits`). Desaparece ao fim de 8s. */
export function BotToasts() {
  const { session } = useAuth();
  const { profile } = useData();
  const [toasts, setToasts] = useState<Toast[]>([]);
  const uid = session?.user.id;
  const pro = planRank(profile) >= 2;

  useEffect(() => {
    // Desligado por agora (2026-11-24): o Realtime pesava demasiado na base de dados. Ver migração 0023.
    if (!BOT_TOASTS || !uid || !pro) return;
    const names = new Map<string, string>();
    supabase
      .from('alert_rules')
      .select('id, name')
      .then(({ data }) => data?.forEach((r) => names.set(r.id, r.name)));
    const ch = supabase
      .channel(`bot-hits-${uid}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'alert_hits', filter: `user_id=eq.${uid}` }, ({ new: h }) => {
        const p = h.payload as { home: string; away: string; score: string; minute: number | string | null };
        const minute = typeof p.minute === 'number' ? `${p.minute}'` : p.minute ?? '';
        const t: Toast = { id: h.id, rule: names.get(h.rule_id) ?? 'Alerta', text: `${p.home} ${p.score} ${p.away} · ${minute}`, market: h.market };
        setToasts((x) => [...x.slice(-2), t]);
        setTimeout(() => setToasts((x) => x.filter((y) => y.id !== t.id)), 8000);
      })
      .subscribe();
    return () => {
      supabase.removeChannel(ch);
    };
  }, [uid, pro]);

  if (!toasts.length) return null;
  return (
    <div aria-live="polite" className="pointer-events-none fixed inset-x-4 bottom-24 z-[60] flex flex-col items-end gap-2 sm:inset-x-auto sm:right-6 lg:bottom-6">
      {toasts.map((t) => (
        <div key={t.id} className="rise pointer-events-auto flex w-full max-w-sm items-start gap-3 rounded-xl border border-win/30 bg-panel p-3 shadow-[0_16px_40px_-16px_rgba(0,0,0,0.8)]">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-win-soft text-win">
            <Icon name="bell" className="h-4 w-4" />
          </span>
          <Link to="/bots" className="min-w-0 flex-1" onClick={() => setToasts((x) => x.filter((y) => y.id !== t.id))}>
            <p className="truncate text-sm font-bold">{t.rule}</p>
            <p className="nums truncate text-xs text-sub">{t.text}</p>
            {t.market && <p className="mt-0.5 text-[11px] font-semibold text-amber">{marketName(t.market)}</p>}
          </Link>
          <button
            className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-dim hover:bg-white/[0.06] hover:text-fg"
            onClick={() => setToasts((x) => x.filter((y) => y.id !== t.id))}
            aria-label="Fechar aviso"
          >
            <Icon name="x" className="h-4 w-4" />
          </button>
        </div>
      ))}
    </div>
  );
}
