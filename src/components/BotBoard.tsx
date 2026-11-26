import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useData } from '../context/DataContext';
import { describe, marketName, type BotConfig } from '../lib/bots';
import { compName } from '../lib/football';
import { plainPct } from '../lib/format';
import { canPurchase } from '../lib/native';
import { supabase } from '../lib/supabase';
import { planRank } from '../lib/types';
import { useAsync } from '../lib/useAsync';
import { Icon } from './Icon';
import { EmptyState, Skeleton } from './ui';

interface BotRow {
  id: string;
  name: string;
  nickname: string;
  market: string;
  leagues: number[];
  config: Partial<BotConfig>;
  fires: number;
  wins: number;
  losses: number;
  hit_rate: number | null;
  clones: number;
  users: number;
  mine: boolean;
  cloned: boolean;
}

async function bots(from: string | null, to: string | null, min: number) {
  const { data, error } = await supabase.rpc('bot_leaderboard', { p_from: from, p_to: to, p_min: min });
  return { rows: ((data as BotRow[]) ?? []).map((r) => ({ ...r, hit_rate: r.hit_rate == null ? null : Number(r.hit_rate) })), error: error?.message };
}

function monthBounds() {
  const now = new Date();
  return {
    from: new Date(now.getFullYear(), now.getMonth(), 1).toISOString(),
    to: new Date(now.getFullYear(), now.getMonth() + 1, 1).toISOString(),
    label: now.toLocaleDateString('pt-PT', { month: 'long' }),
  };
}

/** Comunidade → Bots: o melhor bot do mês e o ranking de sempre, com cópia num clique para quem é MASTER ou ELITE. */
export function BotBoard() {
  const month = monthBounds();
  const [tick, setTick] = useState(0);
  const monthRes = useAsync(() => bots(month.from, month.to, 5), [month.from, tick]);
  const allRes = useAsync(() => bots(null, null, 10), [tick]);
  const best = monthRes.data?.rows[0];
  const rows = allRes.data?.rows ?? [];
  const error = monthRes.data?.error ?? allRes.data?.error;

  return (
    <div className="space-y-5">
      {error && (
        <p role="alert" className="flex items-center justify-center gap-2 rounded-xl border border-loss/30 bg-loss-soft px-4 py-3 text-sm text-loss">
          <Icon name="alert" className="h-4 w-4" /> {error}
        </p>
      )}

      <section aria-labelledby="bot-month" className="card relative overflow-hidden bg-gradient-to-br from-amber/15 to-transparent p-5">
        <div className="pointer-events-none absolute -right-10 -top-10 h-40 w-40 rounded-full bg-amber/10 blur-3xl" />
        <p id="bot-month" className="eyebrow relative flex items-center gap-1.5 text-amber">
          <Icon name="crown" className="h-3.5 w-3.5" /> Melhor bot de {month.label}
        </p>
        {monthRes.loading ? (
          <Skeleton className="mt-3 h-16 rounded-xl" />
        ) : best ? (
          <BotLine bot={best} big onCloned={() => setTick((t) => t + 1)} />
        ) : (
          <p className="relative mt-2 text-sm text-sub">Ainda nenhum bot tem 5 disparos liquidados este mês.</p>
        )}
      </section>

      <section className="card overflow-hidden">
        <p className="flex items-center gap-2 border-b border-line px-4 py-2.5 text-xs text-sub">
          <Icon name="info" className="h-3.5 w-3.5" /> Bots de bancas públicas, desde sempre. Mínimo de 10 disparos liquidados; ordenado pela % de acerto.
        </p>
        {allRes.loading && (
          <div className="divide-y divide-line" role="status" aria-label="A carregar">
            {Array.from({ length: 4 }, (_, i) => (
              <div key={i} className="px-4 py-4">
                <Skeleton className="h-4 w-1/3" />
                <Skeleton className="mt-2 h-3 w-2/3" />
              </div>
            ))}
          </div>
        )}
        {!allRes.loading && rows.length === 0 && !error && (
          <div className="p-4">
            <EmptyState icon="bell" title="Ainda sem bots no ranking">
              Cria um bot na página Bots com um mercado: quando tiver 10 disparos liquidados aparece aqui.
            </EmptyState>
          </div>
        )}
        <ol className="divide-y divide-line">
          {rows.map((b, i) => (
            <li key={b.id} className="flex gap-3 px-4 py-3.5">
              <span className="nums w-6 shrink-0 pt-0.5 text-center font-bold text-dim">{i + 1}</span>
              <div className="min-w-0 flex-1">
                <BotLine bot={b} onCloned={() => setTick((t) => t + 1)} />
              </div>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}

function BotLine({ bot: b, big = false, onCloned }: { bot: BotRow; big?: boolean; onCloned: () => void }) {
  const { profile } = useData();
  const pro = planRank(profile) >= 2;
  const nav = useNavigate();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const { when, live } = describe(b.config);

  async function clone() {
    setBusy(true);
    setErr(null);
    const { error } = await supabase.rpc('clone_bot', { p_id: b.id });
    setBusy(false);
    if (error) return setErr(error.message);
    onCloned();
    nav('/bots');
  }

  return (
    <div className={`relative flex flex-wrap items-start gap-x-4 gap-y-2 ${big ? 'mt-3' : ''}`}>
      <div className="min-w-0 flex-1">
        <p className={`flex flex-wrap items-center gap-2 font-semibold ${big ? 'text-lg' : 'text-sm'}`}>
          {b.name}
          <span className="rounded-md bg-amber-soft px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-amber">{marketName(b.market)}</span>
          {b.mine && <span className="rounded-md bg-amber px-1.5 py-0.5 text-[10px] font-bold text-ink">TEU</span>}
        </p>
        <p className="mt-0.5 truncate text-xs text-sub">
          de <b className="text-fg">{b.nickname}</b> · {b.leagues?.length ? b.leagues.map(compName).join(', ') : 'Todas as ligas'}
        </p>
        <p className="mt-1 text-[11px] text-dim">{[...when, ...live].join(' · ')}</p>
        <p className="nums mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-sub">
          <span>
            <b className={b.hit_rate != null && b.hit_rate >= 60 ? 'text-win' : 'text-fg'}>{b.hit_rate == null ? '—' : plainPct(b.hit_rate)}</b> acerto
          </span>
          <span>
            {b.wins}✓ {b.losses}✗ em {b.fires} disparos
          </span>
          <span title="Cópias feitas · utilizadores com a cópia ligada">
            <Icon name="users" className="mr-0.5 inline h-3.5 w-3.5 align-[-2px]" />
            {b.clones} {b.clones === 1 ? 'cópia' : 'cópias'} · {b.users} a usar
          </span>
        </p>
        {err && (
          <p role="alert" className="mt-1 text-xs text-loss">
            {err}
          </p>
        )}
      </div>
      {!b.mine &&
        (b.cloned ? (
          <Link to="/bots" className="btn-ghost btn-sm min-h-[40px] shrink-0">
            <Icon name="check" className="h-4 w-4 text-win" /> Já tens
          </Link>
        ) : pro ? (
          <button className={`${big ? 'btn-primary' : 'btn-ghost'} btn-sm min-h-[40px] shrink-0`} onClick={clone} disabled={busy}>
            <Icon name="layers" className="h-4 w-4" /> {busy ? 'A clonar…' : 'Clonar'}
          </button>
        ) : canPurchase ? (
          <Link to="/pro" className="btn-ghost btn-sm min-h-[40px] shrink-0" title="Clonar bots é dos planos MASTER e ELITE">
            <Icon name="lock" className="h-4 w-4" /> Clonar (MASTER)
          </Link>
        ) : (
          <span className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 text-xs text-dim">
            <Icon name="lock" className="h-4 w-4" /> Só MASTER
          </span>
        ))}
    </div>
  );
}
