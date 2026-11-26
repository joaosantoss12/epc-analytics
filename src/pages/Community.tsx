import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { BetMatch } from '../components/BetMatch';
import { Icon, type IconName } from '../components/Icon';
import { Crest } from '../components/LogoSelect';
import { Modal } from '../components/Modal';
import { BotBoard } from '../components/BotBoard';
import { EmptyState, PageHeader, Segmented, Skeleton } from '../components/ui';
import { useData } from '../context/DataContext';
import { fmtDate, odd, pct, plainPct, toneOf } from '../lib/format';
import { teamLogo } from '../lib/leagues';
import { summarize } from '../lib/stats';
import { supabase } from '../lib/supabase';
import { BET_TYPE_LABEL, planRank, STATUS_LABEL, STATUS_STYLE, type Bet, type BetStatus, type BetType } from '../lib/types';
import { analyze, DiagnosisReport } from './Diagnosis';
import { useAsync } from '../lib/useAsync';

interface Leader {
  nickname: string;
  favorite_team: string | null;
  favorite_league: string | null;
  bets: number;
  wins: number;
  losses: number;
  roi: number | null;
  growth: number | null;
  hit_rate: number | null;
}

const iso = (d: Date) => d.toLocaleDateString('sv-SE');

function monthRange() {
  const now = new Date();
  const from = new Date(now.getFullYear(), now.getMonth(), 1);
  const to = new Date(now.getFullYear(), now.getMonth() + 1, 0);
  return { from: iso(from), to: iso(to), label: now.toLocaleDateString('pt-PT', { month: 'long', year: 'numeric' }), daysLeft: to.getDate() - now.getDate() };
}

async function leaderboard(from: string | null, to: string | null, min: number) {
  const { data, error } = await supabase.rpc('community_leaderboard', { p_from: from, p_to: to, p_min_bets: min });
  return { rows: ((data as Leader[]) ?? []).map((r) => ({ ...r, roi: r.roi == null ? null : Number(r.roi), growth: r.growth == null ? null : Number(r.growth), hit_rate: r.hit_rate == null ? null : Number(r.hit_rate) })), error: error?.message };
}

export default function Community() {
  const [tab, setTab] = useState<'ranking' | 'challenge' | 'bots' | 'trophies'>('ranking');
  const { profile } = useData();
  const month = monthRange();

  return (
    <div className="mx-auto max-w-[calc(24rem_+_70%)] space-y-5">
      <PageHeader icon="users" title="Comunidade" subtitle="Só percentagens: os valores em euros de ninguém são partilhados." />

      {!profile?.is_public && (
        <div className="flex items-start gap-3 rounded-xl border border-wait/30 bg-wait-soft px-4 py-3 text-sm text-wait">
          <Icon name="lock" className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            A tua banca é privada, por isso não apareces nos rankings. Ativa a{' '}
            <Link to="/definicoes" className="font-semibold underline">
              banca pública
            </Link>{' '}
            para competir.
          </span>
        </div>
      )}

      <Segmented
        label="Secção"
        value={tab}
        onChange={setTab}
        options={[
          { value: 'ranking', label: 'Ranking', icon: 'trophy' },
          { value: 'challenge', label: 'Desafio do mês', icon: 'flame' },
          { value: 'bots', label: 'Bots', icon: 'bell' },
          { value: 'trophies', label: 'Troféus', icon: 'medal' },
        ]}
      />

      {tab === 'ranking' && <Ranking from={null} to={null} min={20} hint="Mínimo de 20 apostas fechadas. Ordenado por ROI." me={profile?.nickname} />}
      {tab === 'challenge' && (
        <>
          <div className="card relative flex flex-wrap items-center gap-4 overflow-hidden bg-gradient-to-br from-amber/15 to-transparent p-5">
            <div className="pointer-events-none absolute -right-10 -top-10 h-40 w-40 rounded-full bg-amber/10 blur-3xl" />
            <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-amber-soft text-amber ring-1 ring-inset ring-amber/30">
              <Icon name="flame" className="h-6 w-6" />
            </span>
            <div className="relative flex-1">
              <p className="eyebrow text-amber">Desafio de {month.label}</p>
              <p className="mt-1 font-bold">Maior ROI do mês com pelo menos 10 apostas.</p>
              <p className="text-sm text-sub">Só contam apostas com data deste mês.</p>
            </div>
            <div className="relative rounded-xl border border-amber/30 bg-ink/40 px-4 py-2 text-center">
              <p className="nums text-2xl font-extrabold text-amber">{month.daysLeft}</p>
              <p className="text-[11px] text-sub">{month.daysLeft === 1 ? 'dia restante' : 'dias restantes'}</p>
            </div>
          </div>
          <Ranking from={month.from} to={month.to} min={10} hint="Ranking atualizado em tempo real." me={profile?.nickname} />
        </>
      )}
      {tab === 'bots' && <BotBoard />}
      {tab === 'trophies' && <Trophies />}
    </div>
  );
}

function Ranking({ from, to, min, hint, me }: { from: string | null; to: string | null; min: number; hint: string; me?: string | null }) {
  const res = useAsync(() => leaderboard(from, to, min), [from, to, min]);
  const rows = res.data?.rows ?? [];
  const [open, setOpen] = useState<Leader | null>(null);
  return (
    <section className="card overflow-hidden">
      {open && <PublicBankroll who={open} onClose={() => setOpen(null)} />}
      <p className="flex items-center gap-2 border-b border-line px-4 py-2.5 text-xs text-sub">
        <Icon name="info" className="h-3.5 w-3.5" /> {hint}
      </p>
      {res.loading && (
        <div className="divide-y divide-line" role="status" aria-label="A carregar">
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} className="flex items-center gap-3 px-4 py-3">
              <Skeleton className="h-7 w-7 rounded-full" />
              <Skeleton className="h-3 w-1/3" />
              <Skeleton className="ml-auto h-4 w-14" />
            </div>
          ))}
        </div>
      )}
      {res.data?.error && (
        <p role="alert" className="flex items-center justify-center gap-2 px-4 py-8 text-center text-sm text-loss">
          <Icon name="alert" className="h-4 w-4" /> {res.data.error}
        </p>
      )}
      {!res.loading && rows.length === 0 && !res.data?.error && (
        <div className="p-4">
          <EmptyState icon="trophy" title="Ranking vazio">
            Ainda ninguém tem apostas suficientes. Sê o primeiro!
          </EmptyState>
        </div>
      )}
      <ol className="divide-y divide-line">
        {rows.map((r, i) => (
          <li key={r.nickname + i}>
            <button
              onClick={() => setOpen(r)}
              aria-label={`Ver apostas de ${r.nickname}`}
              className={`group grid w-full grid-cols-[32px_1fr_auto_auto_16px] items-center gap-3 px-4 py-3 text-left text-sm transition-colors hover:bg-white/[0.03] focus-visible:bg-white/[0.04] focus-visible:outline-none ${r.nickname === me ? 'bg-amber-soft shadow-[inset_3px_0_0_#F5B300]' : ''}`}
            >
            {i < 3 ? (
              <span className={`grid h-8 w-8 place-items-center rounded-full ring-1 ring-inset ${MEDALS[i]}`} aria-label={`${i + 1}º lugar`}>
                <Icon name="medal" className="h-4 w-4" />
              </span>
            ) : (
              <span className="nums text-center font-bold text-dim">{i + 1}</span>
            )}
            <span className="flex min-w-0 items-center gap-2">
              {r.favorite_team && <Crest src={teamLogo(r.favorite_team, r.favorite_league ?? undefined)} size="sm" />}
              <span className="truncate font-semibold">{r.nickname}</span>
              {r.nickname === me && <span className="rounded-md bg-amber px-1.5 py-0.5 text-[10px] font-bold text-ink">TU</span>}
            </span>
            <span className="nums hidden text-right text-xs text-sub sm:block">
              {r.bets} apostas · {r.hit_rate == null ? '—' : plainPct(r.hit_rate)} acerto
              {r.growth != null && <span className={`block ${toneOf(r.growth)}`}>banca {pct(r.growth)}</span>}
            </span>
            <span className={`nums w-20 text-right font-bold ${toneOf(r.roi ?? 0)}`}>{r.roi == null ? '—' : pct(r.roi)}</span>
            <Icon name="chevronRight" className="h-4 w-4 text-dim transition-colors group-hover:text-fg" />
            </button>
          </li>
        ))}
      </ol>
    </section>
  );
}

interface PublicBet {
  id: string;
  event_date: string;
  sport: string;
  competition: string | null;
  home: string | null;
  away: string | null;
  market: string | null;
  selection: string | null;
  player: string | null;
  odd: number;
  bet_type: BetType;
  moment: 'pre' | 'live';
  status: BetStatus;
  roi: number | null;
  stake_pct: number | null;
}

/**
 * As apostas públicas no formato que o Diagnóstico usa. Sem euros: a stake vem em % da banca inicial,
 * por isso 1 u = 1% da banca inicial e o lucro sai nessa unidade. Vêm da mais recente para a mais antiga.
 */
function asBets(rows: PublicBet[]): Bet[] {
  return rows.map((b, i) => {
    const stake = b.stake_pct ?? 1;
    return {
      ...b,
      bankroll_id: '',
      stake,
      profit: b.roi == null ? 0 : (b.roi / 100) * stake,
      bookmaker: null,
      strategy: null,
      cashout_amount: null,
      note: null,
      created_at: String(1e6 - i).padStart(7, '0'),
    } as Bet;
  });
}

const units = (v: number) => `${v.toLocaleString('pt-PT', { maximumFractionDigits: 2 })} u`;

/** Diagnóstico de outra pessoa a partir da banca pública (PRO, como o teu). */
function PublicDiagnosis({ rows, nick }: { rows: PublicBet[]; nick: string }) {
  const { profile } = useData();
  const d = useMemo(() => analyze(asBets(rows)), [rows]);
  if (planRank(profile) < 1 && !profile?.is_admin)
    return (
      <EmptyState
        icon="lock"
        title="Diagnóstico é PRO"
        action={
          <Link to="/pro" className="btn-primary">
            Ver planos <Icon name="arrowRight" className="h-4 w-4" />
          </Link>
        }
      >
        Com o PRO vês onde {nick} ganha, onde perde e se entra em tilt, tal como no teu Diagnóstico.
      </EmptyState>
    );
  if (d.settled.length < 10)
    return (
      <EmptyState icon="stethoscope" title="Ainda sem diagnóstico">
        São precisas pelo menos 10 apostas fechadas; {nick} tem {d.settled.length}.
      </EmptyState>
    );
  return (
    <div className="space-y-4">
      <DiagnosisReport d={d} fmt={units} nick={nick} />
      <p className="text-[11px] text-dim">
        Feito com as últimas {rows.length} apostas públicas. Sem euros: 1 u = 1% da banca inicial de {nick}.
      </p>
    </div>
  );
}

/** Banca pública de outra pessoa: apostas ativas, histórico e diagnóstico, só em percentagens (sem euros). */
function PublicBankroll({ who, onClose }: { who: Leader; onClose: () => void }) {
  const [tab, setTab] = useState<'active' | 'history' | 'diagnosis'>('active');
  const res = useAsync(async () => {
    const { data, error } = await supabase.rpc('community_bets', { p_nickname: who.nickname });
    const rows = ((data as PublicBet[]) ?? []).map((b) => ({
      ...b,
      odd: Number(b.odd),
      roi: b.roi == null ? null : Number(b.roi),
      stake_pct: b.stake_pct == null ? null : Number(b.stake_pct),
    }));
    return { rows, error: error?.message };
  }, [who.nickname]);
  const all = res.data?.rows ?? [];
  const active = all.filter((b) => b.status === 'pending');
  const history = all.filter((b) => b.status !== 'pending');
  const list = tab === 'active' ? active : history;
  const stats: [string, string, string][] = [
    ['ROI', who.roi == null ? '—' : pct(who.roi), toneOf(who.roi ?? 0)],
    ['Banca', who.growth == null ? '—' : pct(who.growth), toneOf(who.growth ?? 0)],
    ['Acerto', who.hit_rate == null ? '—' : plainPct(who.hit_rate), ''],
    ['Apostas', String(who.bets), ''],
  ];

  return (
    <Modal
      title={`Banca de ${who.nickname}`}
      onClose={onClose}
      wide
      heading={
        <>
          {who.favorite_team && <Crest src={teamLogo(who.favorite_team, who.favorite_league ?? undefined)} size="sm" />}
          <h2 className="truncate font-bold">{who.nickname}</h2>
        </>
      }
    >
      <div className="space-y-4">
        <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {stats.map(([k, v, tone]) => (
            <div key={k} className="rounded-xl border border-line bg-white/[0.02] px-3 py-2.5">
              <dt className="text-[11px] font-semibold text-dim">{k}</dt>
              <dd className={`nums mt-0.5 text-lg font-bold ${tone}`}>{v}</dd>
            </div>
          ))}
        </dl>

        <Segmented
          label="Apostas"
          value={tab}
          onChange={setTab}
          options={[
            { value: 'active', label: `Ativas (${active.length})`, icon: 'clock' },
            { value: 'history', label: `Histórico (${history.length})`, icon: 'book' },
            { value: 'diagnosis', label: 'Diagnóstico', icon: 'stethoscope' },
          ]}
        />

        {tab === 'diagnosis' && !res.loading && !res.data?.error && <PublicDiagnosis rows={all} nick={who.nickname} />}

        {res.loading && (
          <div className="space-y-2" role="status" aria-label="A carregar">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-14 rounded-xl" />
            ))}
          </div>
        )}
        {res.data?.error && (
          <p role="alert" className="flex items-center gap-2 text-sm text-loss">
            <Icon name="alert" className="h-4 w-4" /> {res.data.error}
          </p>
        )}
        {tab !== 'diagnosis' && !res.loading && !res.data?.error && list.length === 0 && (
          <EmptyState icon={tab === 'active' ? 'clock' : 'book'} title={tab === 'active' ? 'Sem apostas ativas' : 'Sem histórico'}>
            {tab === 'active' ? 'Não tem apostas por resolver neste momento.' : 'Ainda não fechou nenhuma aposta.'}
          </EmptyState>
        )}
        {tab !== 'diagnosis' && !res.loading && list.length > 0 && (
          <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line">
            {list.map((b) => (
              <li key={b.id} className="grid grid-cols-[1fr_auto] items-center gap-3 px-3 py-2.5 text-sm">
                <span className="min-w-0">
                  <BetMatch b={b} className="font-medium" />
                  <span className="mt-0.5 block truncate text-xs text-dim">
                    {[fmtDate(b.event_date), b.market, b.competition, b.bet_type !== 'single' && BET_TYPE_LABEL[b.bet_type], b.moment === 'live' && 'Ao vivo']
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                </span>
                <span className="text-right">
                  <span className="nums block font-semibold">@{odd(b.odd)}</span>
                  <span className="mt-0.5 flex items-center justify-end gap-1.5">
                    {b.stake_pct != null && (
                      <span className="nums text-[11px] text-dim" title="Stake em % da banca">
                        {plainPct(b.stake_pct)}
                      </span>
                    )}
                    <span className={`rounded-md px-1.5 py-0.5 text-[11px] font-semibold ${STATUS_STYLE[b.status]}`}>
                      {STATUS_LABEL[b.status]}
                      {b.roi != null && b.status !== 'void' && <span className="nums"> {pct(b.roi)}</span>}
                    </span>
                  </span>
                </span>
              </li>
            ))}
          </ul>
        )}
        {tab !== 'diagnosis' && <p className="text-[11px] text-dim">Sem valores em euros: stake em % da banca inicial e resultado em % da stake.</p>}
      </div>
    </Modal>
  );
}

const MEDALS = ['bg-amber-soft text-amber ring-amber/40', 'bg-white/[0.08] text-fg ring-white/20', 'bg-[rgba(205,127,50,0.15)] text-[#E09A5B] ring-[#E09A5B]/40'];

interface Trophy {
  icon: IconName;
  name: string;
  hint: string;
  progress: number; // 0–1
  detail: string;
}

function longestGreen(bets: Bet[]) {
  let best = 0;
  let cur = 0;
  for (const b of bets) {
    if (b.profit > 0) best = Math.max(best, ++cur);
    else if (b.profit < 0) cur = 0;
  }
  return best;
}

function Trophies() {
  const { bets, bankrolls, movements, profile } = useData();
  const list = useMemo<Trophy[]>(() => {
    const settled = bets.filter((b) => b.status !== 'pending' && b.status !== 'void').sort((a, b) => a.event_date.localeCompare(b.event_date) || a.created_at.localeCompare(b.created_at));
    const s = summarize(bets, bankrolls, movements);
    const streak = longestGreen(settled);
    const bigOdd = settled.filter((b) => b.profit > 0).reduce((m, b) => Math.max(m, b.odd), 0);
    const multiWins = settled.filter((b) => b.bet_type === 'multiple' && b.profit > 0).length;
    const months = new Map<string, number>();
    for (const b of settled) months.set(b.event_date.slice(0, 7), (months.get(b.event_date.slice(0, 7)) ?? 0) + b.profit);
    const greenMonths = [...months.values()].filter((v) => v > 0).length;
    const markets = new Set(settled.map((b) => b.market).filter(Boolean)).size;
    const growth = s.initial ? (s.profit / s.initial) * 100 : 0;
    const t = (icon: IconName, name: string, hint: string, value: number, goal: number, unit = ''): Trophy => ({
      icon,
      name,
      hint,
      progress: Math.min(1, Math.max(0, value / goal)),
      detail: `${Math.min(value, goal).toFixed(unit === '%' || unit === 'x' ? 1 : 0)}${unit} / ${goal}${unit}`,
    });
    return [
      t('target', 'Primeira aposta', 'Regista a tua primeira aposta.', bets.length, 1),
      t('book', 'Disciplinado', 'Regista 100 apostas.', bets.length, 100),
      t('shield', 'Veterano', 'Regista 500 apostas.', bets.length, 500),
      t('flame', 'Em chamas', '5 apostas ganhas seguidas.', streak, 5),
      t('zap', 'Imparável', '10 apostas ganhas seguidas.', streak, 10),
      t('star', 'Zebra', 'Ganha uma aposta com odd 5.00 ou mais.', bigOdd, 5, 'x'),
      t('layers', 'Construtor', 'Ganha 10 múltiplas.', multiWins, 10),
      t('trendUp', 'No verde', 'ROI positivo com pelo menos 50 apostas fechadas.', settled.length >= 50 && s.roi > 0 ? 1 : 0, 1),
      t('gem', 'Sharp', 'ROI de 10% ou mais com 100 apostas fechadas.', settled.length >= 100 ? s.roi : 0, 10, '%'),
      t('rocket', 'Banca dobrada', 'Lucro igual à banca inicial.', growth, 100, '%'),
      t('calendar', 'Consistente', '3 meses no verde.', greenMonths, 3),
      t('compass', 'Explorador', 'Aposta em 8 mercados diferentes.', markets, 8),
      t('globe', 'Social', 'Torna a banca pública.', profile?.is_public ? 1 : 0, 1),
    ];
  }, [bets, bankrolls, movements, profile]);

  const done = list.filter((t) => t.progress >= 1).length;
  return (
    <section className="space-y-3">
      <div className="card flex items-center gap-4 p-4">
        <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-amber-soft text-amber">
          <Icon name="trophy" className="h-5 w-5" />
        </span>
        <div className="flex-1">
          <p className="text-sm text-sub">
            Desbloqueaste <b className="nums text-fg">{done}</b> de {list.length} troféus
          </p>
          <div className="mt-2 h-2 overflow-hidden rounded-full bg-white/[0.06]">
            <div className="h-full rounded-full bg-gradient-to-r from-amber/70 to-amber transition-[width] duration-500" style={{ width: `${(done / list.length) * 100}%` }} />
          </div>
        </div>
        <span className="nums text-xl font-extrabold text-amber">{Math.round((done / list.length) * 100)}%</span>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        {list.map((t) => {
          const ok = t.progress >= 1;
          return (
            <div key={t.name} className={`card card-hover flex gap-3 p-4 ${ok ? 'border-amber/40 bg-gradient-to-br from-amber/[0.08] to-transparent' : ''}`}>
              <span
                className={`grid h-11 w-11 shrink-0 place-items-center rounded-xl ring-1 ring-inset ${ok ? 'bg-amber-soft text-amber ring-amber/30' : 'bg-white/[0.04] text-dim ring-line'}`}
                aria-hidden
              >
                <Icon name={ok ? t.icon : 'lock'} className="h-5 w-5" />
              </span>
              <div className="min-w-0 flex-1">
                <p className={`flex items-center gap-1.5 font-semibold ${ok ? 'text-amber' : ''}`}>
                  {t.name} {ok && <Icon name="check" className="h-4 w-4" strokeWidth={2.4} />}
                </p>
                <p className="text-xs text-sub">{t.hint}</p>
                {!ok && (
                  <div className="mt-2 flex items-center gap-2">
                    <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/[0.06]">
                      <div className="h-full rounded-full bg-amber" style={{ width: `${t.progress * 100}%` }} />
                    </div>
                    <span className="nums text-[11px] text-dim">{t.detail}</span>
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
