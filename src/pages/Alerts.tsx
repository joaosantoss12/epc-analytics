import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Icon, type IconName } from '../components/Icon';
import { LeaguePicker } from '../components/LeaguePicker';
import { Modal } from '../components/Modal';
import { CardHeader, DualRange, PageHeader } from '../components/ui';
import {
  type BotConfig,
  DEFAULT_CONFIG,
  type DiffChip,
  type GoalChip,
  MARKETS,
  type Period,
  type RedChip,
  type ScoreState,
  describe,
  marketName,
  matches,
} from '../lib/bots';
import { type Fixture, compName, football } from '../lib/football';
import { isNative } from '../lib/native';
import { type PushState, disablePush, enablePush, needsInstall, pushState } from '../lib/push';
import { supabase } from '../lib/supabase';
import { useData } from '../context/DataContext';
import { useAsync } from '../lib/useAsync';

interface Rule {
  id: string;
  name: string;
  active: boolean;
  leagues: number[];
  market: string;
  config: Partial<BotConfig>;
  push: boolean;
  telegram: boolean;
  /** Aparece no ranking de bots da Comunidade (se a banca for pública). */
  shared: boolean;
  /** Bot original de onde esta cópia veio (clonado da Comunidade). */
  cloned_from: string | null;
}
type Draft = Omit<Rule, 'id' | 'config'> & { id?: string; config: BotConfig };
interface Hit {
  id: string;
  rule_id: string;
  created_at: string;
  market: string | null;
  result: 'win' | 'loss' | 'void' | null;
  payload: { league: string; home: string; away: string; score: string; minute: number | string | null };
}

const TEMPLATES: { name: string; hint: string; market: string; config: Partial<BotConfig> }[] = [
  { name: 'Golo antes do intervalo', hint: "0-0 entre 25' e 40'", market: 'ht_o05', config: { period: '1h', minFrom: 25, minTo: 40, goals: '0' } },
  { name: '0-0 ao intervalo', hint: 'Golo na 2ª parte', market: '2h_o05', config: { period: 'ht', goals: '0' } },
  { name: 'Over tardio', hint: "1 golo ou menos aos 65'–80'", market: 'next_goal', config: { period: '2h', minFrom: 65, minTo: 80, goals: '-1' } },
  { name: 'Favorito a perder', hint: "Casa a perder depois dos 55'", market: 'next_goal', config: { period: '2h', minFrom: 55, minTo: 80, score: 'away' } },
];

const blank = (): Draft => ({ name: '', active: true, leagues: [], market: 'none', config: { ...DEFAULT_CONFIG }, push: true, telegram: false, shared: true, cloned_from: null });
const toDraft = (r: Rule): Draft => ({ ...r, config: { ...DEFAULT_CONFIG, ...r.config } });

/** % de acerto dos disparos já liquidados (anulados não contam). */
function hitRate(hits: Hit[]) {
  const w = hits.filter((h) => h.result === 'win').length;
  const l = hits.filter((h) => h.result === 'loss').length;
  return { w, l, pending: hits.filter((h) => h.market && !h.result).length, pct: w + l ? Math.round((w / (w + l)) * 100) : null };
}

export default function Alerts() {
  const [rules, setRules] = useState<Rule[]>([]);
  const [hits, setHits] = useState<Hit[]>([]);
  const [loading, setLoading] = useState(true);
  const [edit, setEdit] = useState<Draft | null>(null);

  async function load() {
    setLoading(true);
    const [r, h] = await Promise.all([
      supabase.from('alert_rules').select('id, name, active, leagues, market, config, push, telegram, shared, cloned_from').order('created_at'),
      supabase.from('alert_hits').select('id, rule_id, created_at, market, result, payload').order('created_at', { ascending: false }).limit(500),
    ]);
    setRules((r.data as Rule[]) ?? []);
    setHits((h.data as Hit[]) ?? []);
    setLoading(false);
  }
  useEffect(() => {
    load();
  }, []);

  // Jogos ao vivo: o mesmo pedido partilhado (cache de 60s no servidor) que a página Jogos usa.
  const anyActive = rules.some((r) => r.active);
  const live = useAsync(() => (anyActive ? football<Fixture>('fixtures', { live: 'all' }) : Promise.resolve(null)), [anyActive]);
  useEffect(() => {
    if (!anyActive) return;
    const t = setInterval(() => document.visibilityState === 'visible' && live.reload(), 60_000);
    return () => clearInterval(t);
  }, [anyActive, live.reload]);
  const liveGames = live.data?.response ?? [];

  async function toggle(r: Rule) {
    await supabase.from('alert_rules').update({ active: !r.active }).eq('id', r.id);
    setRules((p) => p.map((x) => (x.id === r.id ? { ...x, active: !x.active } : x)));
  }
  async function remove(r: Rule) {
    if (!confirm(`Apagar o bot "${r.name}"? Os disparos dele também são apagados.`)) return;
    await supabase.from('alert_rules').delete().eq('id', r.id);
    load();
  }

  const active = rules.filter((r) => r.active).length;
  const overall = hitRate(hits);

  return (
    <div className="mx-auto max-w-[calc(24rem_+_70%)] space-y-5">
      <PageHeader
        icon="bell"
        title="Bots de alertas"
        plan="master"
        subtitle="Vigiam os jogos ao vivo pelo marcador e pelo minuto e avisam-te na app e no telemóvel quando as tuas condições se cumprem."
        actions={
          <button className="btn-primary min-h-[44px]" onClick={() => setEdit(blank())}>
            <Icon name="plus" className="h-4 w-4" strokeWidth={2.2} /> Novo bot
          </button>
        }
      />

      <PushCard />

      <div className="grid items-start gap-5 lg:grid-cols-[1fr_340px]">
        <section className="space-y-3">
          {rules.length > 0 && (
            <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-sm text-sub">
              <span>
                <b className="nums text-fg">{active}</b> de <span className="nums">{rules.length}</span> bots ativos
              </span>
              {overall.pct != null && (
                <span>
                  Acerto global <b className={`nums ${overall.pct >= 50 ? 'text-win' : 'text-loss'}`}>{overall.pct}%</b>{' '}
                  <span className="nums text-dim">
                    ({overall.w}/{overall.w + overall.l})
                  </span>
                </span>
              )}
              {anyActive && (
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 animate-pulse rounded-full bg-win" />
                  <span className="nums">{liveGames.length}</span> jogos ao vivo
                </span>
              )}
            </div>
          )}

          {loading && rules.length === 0 && [0, 1].map((i) => <div key={i} className="skeleton h-36 rounded-2xl" />)}

          {!loading && rules.length === 0 && (
            <div className="card border-dashed p-6 text-center">
              <span className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-white/[0.04] text-sub ring-1 ring-inset ring-line">
                <Icon name="bell" className="h-6 w-6" />
              </span>
              <p className="mt-4 font-semibold">Ainda não tens bots</p>
              <p className="mt-1 text-sm text-sub">Começa por um modelo e ajusta ao teu gosto:</p>
              <div className="mt-5 grid gap-2 sm:grid-cols-2">
                {TEMPLATES.map((t) => (
                  <button
                    key={t.name}
                    className="card-hover rounded-xl border border-line bg-white/[0.02] p-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber"
                    onClick={() => setEdit({ ...blank(), name: t.name, market: t.market, config: { ...DEFAULT_CONFIG, ...t.config } })}
                  >
                    <Icon name="zap" className="h-4 w-4 text-amber" />
                    <p className="mt-2 text-sm font-semibold">{t.name}</p>
                    <p className="mt-0.5 text-xs text-dim">
                      {t.hint} · {marketName(t.market)}
                    </p>
                  </button>
                ))}
              </div>
            </div>
          )}

          {rules.map((r) => (
            <BotCard
              key={r.id}
              rule={r}
              hits={hits.filter((h) => h.rule_id === r.id)}
              liveNow={r.active ? liveGames.filter((f) => matches(r.config, r.leagues, f)) : []}
              onToggle={() => toggle(r)}
              onEdit={() => setEdit(toDraft(r))}
              onCopy={() => setEdit({ ...toDraft(r), id: undefined, cloned_from: null, name: `${r.name} (cópia)`.slice(0, 60) })}
              onRemove={() => remove(r)}
            />
          ))}
        </section>

        <aside className="card overflow-hidden lg:sticky lg:top-6">
          <CardHeader
            title="Últimos disparos"
            icon="zap"
            right={
              <button className="grid h-8 w-8 place-items-center rounded-lg text-sub transition-colors hover:bg-white/[0.06] hover:text-fg" onClick={load} aria-label="Atualizar">
                <Icon name="refresh" className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
              </button>
            }
          />
          {hits.length === 0 && (
            <div className="px-4 py-10 text-center">
              <Icon name="clock" className="mx-auto h-6 w-6 text-dim" />
              <p className="mt-2 text-sm text-sub">Ainda nada disparou.</p>
            </div>
          )}
          <ul className="max-h-[560px] divide-y divide-line overflow-y-auto text-sm">
            {hits.slice(0, 60).map((h) => (
              <li key={h.id} className="px-4 py-3">
                <p className="flex items-center justify-between gap-2 text-[11px] text-dim">
                  <span className="truncate font-semibold text-amber">{rules.find((r) => r.id === h.rule_id)?.name ?? 'Bot'}</span>
                  <span className="nums shrink-0">{new Date(h.created_at).toLocaleString('pt-PT', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</span>
                </p>
                <p className="mt-1 flex items-center gap-2 font-semibold">
                  <span className="truncate">{h.payload.home}</span>
                  <span className="nums shrink-0 rounded-md bg-white/[0.06] px-1.5 text-fg">{h.payload.score}</span>
                  <span className="truncate">{h.payload.away}</span>
                </p>
                <p className="mt-0.5 flex items-center gap-2 text-xs text-sub">
                  <span className="nums font-semibold text-win">{typeof h.payload.minute === 'number' ? `${h.payload.minute}'` : h.payload.minute}</span>
                  <span className="truncate">· {h.payload.league}</span>
                  {h.market && <ResultBadge market={h.market} result={h.result} />}
                </p>
              </li>
            ))}
          </ul>
        </aside>
      </div>

      {edit && (
        <BotForm
          rule={edit}
          liveGames={liveGames}
          onClose={() => setEdit(null)}
          onSaved={() => {
            setEdit(null);
            load();
          }}
        />
      )}
    </div>
  );
}

function ResultBadge({ market, result }: { market: string; result: Hit['result'] }) {
  const s = {
    win: { cls: 'bg-win-soft text-win', icon: 'check' as IconName, t: 'Certo' },
    loss: { cls: 'bg-loss-soft text-loss', icon: 'x' as IconName, t: 'Falhou' },
    void: { cls: 'bg-white/[0.06] text-dim', icon: 'undo' as IconName, t: 'Anulado' },
  }[result ?? 'void'];
  return (
    <span
      className={`ml-auto inline-flex shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-semibold ${result ? s.cls : 'bg-white/[0.04] text-sub'}`}
      title={result ? s.t : 'À espera do fim do jogo'}
    >
      <Icon name={result ? s.icon : 'clock'} className="h-3 w-3" />
      {marketName(market)}
    </span>
  );
}

function BotCard({
  rule: r,
  hits,
  liveNow,
  onToggle,
  onEdit,
  onCopy,
  onRemove,
}: {
  rule: Rule;
  hits: Hit[];
  liveNow: Fixture[];
  onToggle: () => void;
  onEdit: () => void;
  onCopy: () => void;
  onRemove: () => void;
}) {
  const { when, live } = describe(r.config);
  const rate = hitRate(hits);
  const logic = r.config.logic === 'or' ? 'OU' : 'E';
  return (
    <article className={`card rise overflow-hidden transition-opacity ${r.active ? '' : 'opacity-60'}`}>
      <div className="flex items-start gap-3 p-4">
        <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${r.active ? 'bg-win-soft text-win' : 'bg-white/[0.05] text-dim'}`}>
          <Icon name="bell" className="h-5 w-5" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-2 font-semibold">
            {r.name}
            <span className="rounded-md bg-amber-soft px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-amber">{marketName(r.market)}</span>
            {r.cloned_from && (
              <span className="inline-flex items-center gap-1 rounded-md bg-white/[0.06] px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-sub" title="Copiado do ranking de bots da Comunidade">
                <Icon name="layers" className="h-3 w-3" /> Clonado
              </span>
            )}
            {!r.cloned_from && r.shared && (
              <span className="inline-flex items-center gap-1 rounded-md bg-white/[0.06] px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-sub" title="Aparece no ranking de bots da Comunidade (com a banca pública)">
                <Icon name="users" className="h-3 w-3" /> Partilhado
              </span>
            )}
          </p>
          <p className="mt-0.5 flex items-center gap-1.5 text-xs text-sub">
            <Icon name="trophy" className="h-3.5 w-3.5" />
            <span className="truncate">{r.leagues.length ? r.leagues.map(compName).join(', ') : 'Todas as ligas'}</span>
          </p>
          <div className="mt-3 flex flex-wrap gap-1.5">
            {when.map((t) => (
              <Tag key={t} icon="clock">
                {t}
              </Tag>
            ))}
            {live.map((t, i) => (
              <Tag key={t} icon="target">
                {i > 0 && <b className="mr-0.5 text-amber">{logic}</b>}
                {t}
              </Tag>
            ))}
            {r.config.refire ? <Tag icon="refresh">Reenvia após {r.config.refire} min</Tag> : null}
          </div>
        </div>
        <button
          role="switch"
          aria-checked={r.active}
          aria-label={`${r.active ? 'Desativar' : 'Ativar'} ${r.name}`}
          onClick={onToggle}
          className={`relative mt-1 h-6 w-11 shrink-0 rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber focus-visible:ring-offset-2 focus-visible:ring-offset-card ${
            r.active ? 'bg-win' : 'bg-white/15'
          }`}
        >
          <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-[left] ${r.active ? 'left-[22px]' : 'left-0.5'}`} />
        </button>
      </div>

      <div className="grid grid-cols-3 border-t border-line text-center">
        <Stat label="Acerto" value={rate.pct != null ? `${rate.pct}%` : '—'} tone={rate.pct == null ? '' : rate.pct >= 50 ? 'text-win' : 'text-loss'} hint={r.market === 'none' ? 'Sem mercado' : `${rate.w}/${rate.w + rate.l}${rate.pending ? ` · ${rate.pending} a decorrer` : ''}`} />
        <Stat label="Disparos" value={String(hits.length)} hint={hits[0] ? new Date(hits[0].created_at).toLocaleDateString('pt-PT', { day: '2-digit', month: '2-digit' }) : 'nenhum'} />
        <Stat
          label="A bater agora"
          value={String(liveNow.length)}
          tone={liveNow.length ? 'text-win' : ''}
          hint={liveNow[0] ? `${liveNow[0].teams.home.name} – ${liveNow[0].teams.away.name}` : r.active ? 'nenhum jogo' : 'desligado'}
        />
      </div>

      <div className="flex border-t border-line text-xs">
        <CardAction icon="edit" onClick={onEdit}>
          Editar
        </CardAction>
        <span className="w-px bg-line" />
        <CardAction icon="layers" onClick={onCopy}>
          Duplicar
        </CardAction>
        <span className="w-px bg-line" />
        <CardAction icon="trash" onClick={onRemove} danger>
          Apagar
        </CardAction>
      </div>
    </article>
  );
}

const Tag = ({ icon, children }: { icon: IconName; children: ReactNode }) => (
  <span className="inline-flex items-center gap-1 rounded-lg border border-line bg-white/[0.03] px-2 py-1 text-xs text-sub">
    <Icon name={icon} className="h-3 w-3 text-dim" />
    {children}
  </span>
);

const Stat = ({ label, value, hint, tone = '' }: { label: string; value: string; hint: string; tone?: string }) => (
  <div className="min-w-0 border-r border-line px-2 py-2.5 last:border-r-0">
    <p className="text-[10px] font-semibold uppercase tracking-wider text-dim">{label}</p>
    <p className={`nums text-lg font-bold leading-tight ${tone}`}>{value}</p>
    <p className="truncate text-[10px] text-dim">{hint}</p>
  </div>
);

const CardAction = ({ icon, onClick, danger, children }: { icon: IconName; onClick: () => void; danger?: boolean; children: ReactNode }) => (
  <button
    className={`inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 text-sub transition-colors ${danger ? 'hover:bg-loss-soft hover:text-loss' : 'hover:bg-white/[0.03] hover:text-fg'}`}
    onClick={onClick}
  >
    <Icon name={icon} className="h-3.5 w-3.5" /> {children}
  </button>
);

// ───────── Notificações push ─────────

function PushCard() {
  const [state, setState] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    pushState().then(setState);
  }, []);
  // Na app nativa ainda não há push: os alertas chegam pelo Telegram.
  if (isNative || !state || state === 'unconfigured') return null;

  const ios = needsInstall();
  const on = state === 'on';
  async function flip() {
    setBusy(true);
    setErr(null);
    if (on) await disablePush();
    else setErr(await enablePush());
    setState(await pushState());
    setBusy(false);
  }

  return (
    <div className={`flex flex-wrap items-center gap-3 rounded-xl border px-4 py-3 text-sm ${on ? 'border-win/30 bg-win-soft' : 'border-wait/30 bg-wait-soft'}`}>
      <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-lg ${on ? 'bg-win/15 text-win' : 'bg-wait/15 text-wait'}`}>
        <Icon name={on ? 'check' : 'bell'} className="h-4 w-4" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="font-semibold text-fg">{on ? 'Notificações ligadas neste dispositivo' : 'Recebe os alertas no telemóvel'}</p>
        <p className="text-xs text-sub">
          {state === 'unsupported'
            ? ios
              ? 'No iPhone: Partilhar → Adicionar ao ecrã principal, abre a EPC Analytics a partir daí e volta aqui.'
              : 'Este browser não suporta notificações push.'
            : state === 'denied'
              ? 'Bloqueaste as notificações deste site. Ativa-as nas definições do browser.'
              : on
                ? 'Liga também no telemóvel e no computador: cada dispositivo ativa-se à parte.'
                : 'Mesmo com a app fechada, como uma mensagem.'}
        </p>
        {err && (
          <p role="alert" className="mt-1 text-xs text-loss">
            {err}
          </p>
        )}
      </div>
      {(state === 'on' || state === 'off') && (
        <button className={`${on ? 'btn-ghost' : 'btn-primary'} btn-sm min-h-[40px]`} onClick={flip} disabled={busy}>
          {busy ? 'Aguarda…' : on ? 'Desligar' : 'Ativar notificações'}
        </button>
      )}
    </div>
  );
}

// ───────── Formulário do bot ─────────

const PERIODS: [Period, string][] = [
  ['any', 'Qualquer'],
  ['1h', '1ª Parte'],
  ['ht', 'Intervalo'],
  ['2h', '2ª Parte'],
];
const MINUTE_PRESETS: [string, number, number][] = [
  ["20'–40'", 20, 40],
  ["60'–80'", 60, 80],
  ['Reta final', 75, 90],
  ['Jogo todo', 0, 90],
];
const SCORES: [ScoreState, string][] = [
  ['any', 'Qualquer'],
  ['draw', 'Empate'],
  ['home', 'Casa a ganhar'],
  ['away', 'Fora a ganhar'],
];
const GOALS: [GoalChip, string][] = [
  ['any', 'Qualquer'],
  ['0', '0'],
  ['1', '1'],
  ['2', '2'],
  ['-1', '≤ 1'],
  ['1+', '1+'],
  ['2+', '2+'],
  ['3+', '3+'],
];
const DIFFS: [DiffChip, string][] = [
  ['any', 'Qualquer'],
  ['0', '0'],
  ['1', '1'],
  ['2+', '2+'],
];
const REDS: [RedChip, string][] = [
  ['any', 'Qualquer'],
  ['0', 'Nenhum'],
  ['1+', '1 ou mais'],
];
const COOLDOWNS = [5, 10, 15, 30];

function Chips<T extends string>({ value, options, onChange, label }: { value: T; options: [T, string][]; onChange: (v: T) => void; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-1.5">
      {options.map(([k, l]) => (
        <button key={k} role="radio" aria-checked={value === k} className={`chip ${value === k ? 'chip-on' : ''}`} onClick={() => onChange(k)}>
          {l}
        </button>
      ))}
    </div>
  );
}

function Section({ n, title, hint, children }: { n: number; title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="space-y-4 rounded-2xl border border-line bg-white/[0.015] p-4">
      <header className="flex items-start gap-3">
        <span className="nums grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-amber-soft text-xs font-bold text-amber">{n}</span>
        <div>
          <h3 className="text-sm font-bold">{title}</h3>
          {hint && <p className="text-xs text-dim">{hint}</p>}
        </div>
      </header>
      {children}
    </section>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <span className="label">{label}</span>
      {children}
    </div>
  );
}

function Switch({ on, onChange, label, hint, icon, disabled }: { on: boolean; onChange: (v: boolean) => void; label: string; hint?: string; icon: IconName; disabled?: boolean }) {
  return (
    <label className={`flex min-h-[48px] items-center gap-3 rounded-xl border border-line bg-white/[0.02] px-3 py-2 text-sm ${disabled ? 'opacity-50' : 'cursor-pointer'}`}>
      <Icon name={icon} className="h-4 w-4 shrink-0 text-sub" />
      <span className="min-w-0 flex-1">
        <span className="block font-medium">{label}</span>
        {hint && <span className="block text-xs text-dim">{hint}</span>}
      </span>
      <input type="checkbox" className="h-4 w-4 accent-amber" checked={on} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
    </label>
  );
}

function BotForm({ rule, liveGames, onClose, onSaved }: { rule: Draft; liveGames: Fixture[]; onClose: () => void; onSaved: () => void }) {
  const [r, setR] = useState(rule);
  const linked = Boolean(useData().profile?.telegram_chat_id);
  const [err, setErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const c = r.config;
  const set = (patch: Partial<BotConfig>) => setR((p) => ({ ...p, config: { ...p.config, ...patch } }));
  const summary = describe(c);
  const now = useMemo(() => liveGames.filter((f) => matches(c, r.leagues, f)), [liveGames, c, r.leagues]);
  const liveCount = [c.goals, c.diff, c.goals1h, c.goals2h, c.reds].filter((x) => x !== 'any').length;

  async function save() {
    if (!r.name.trim()) return setErr('Dá um nome ao bot.');
    setSaving(true);
    const row = { name: r.name.trim().slice(0, 60), active: r.active, leagues: r.leagues, market: r.market, config: r.config, conditions: [], push: r.push, telegram: r.telegram, shared: r.shared };
    const { error } = r.id ? await supabase.from('alert_rules').update(row).eq('id', r.id) : await supabase.from('alert_rules').insert(row);
    setSaving(false);
    if (error) return setErr(error.message);
    onSaved();
  }

  const groups = [...new Set(MARKETS.map((m) => m.group))];

  return (
    <Modal title={r.id ? 'Editar bot' : 'Novo bot'} onClose={onClose} wide>
      <div className="grid gap-5 p-1 md:grid-cols-[1fr_230px]">
        <div className="min-w-0 space-y-4">
          <Section n={1} title="Bot e mercado" hint="O mercado serve para medir a % de acerto do bot.">
            {!r.id && (
              <div className="flex flex-wrap gap-1.5">
                {TEMPLATES.map((t) => (
                  <button key={t.name} className="chip" onClick={() => setR((p) => ({ ...p, name: t.name, market: t.market, config: { ...DEFAULT_CONFIG, ...t.config } }))}>
                    <Icon name="zap" className="h-3 w-3 text-amber" /> {t.name}
                  </button>
                ))}
              </div>
            )}
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Nome">
                <input className="input min-h-[44px]" value={r.name} maxLength={60} onChange={(e) => setR({ ...r, name: e.target.value })} placeholder="Ex.: Over tardio" />
              </Field>
              <Field label="Mercado">
                <select className="input min-h-[44px]" value={r.market} onChange={(e) => setR({ ...r, market: e.target.value })}>
                  {groups.map((g) => (
                    <optgroup key={g} label={g}>
                      {MARKETS.filter((m) => m.group === g).map((m) => (
                        <option key={m.key} value={m.key}>
                          {m.label}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
              </Field>
            </div>
          </Section>

          <Section n={2} title="Onde e quando">
            <Field label="Ligas · nenhuma = todas">
              <LeaguePicker multi value={r.leagues} onChange={(leagues) => setR({ ...r, leagues })} />
            </Field>
            <Field label="Período">
              <div role="radiogroup" aria-label="Período" className="grid grid-cols-4 gap-1 rounded-xl border border-line bg-white/[0.02] p-1">
                {PERIODS.map(([k, l]) => (
                  <button
                    key={k}
                    role="radio"
                    aria-checked={c.period === k}
                    onClick={() => set(k === '1h' ? { period: k, minTo: Math.min(c.minTo, 45) } : k === '2h' ? { period: k, minFrom: Math.max(c.minFrom, 45) } : { period: k })}
                    className={`min-h-[36px] rounded-lg text-xs font-semibold transition-colors ${c.period === k ? 'bg-amber text-ink' : 'text-sub hover:bg-white/[0.04] hover:text-fg'}`}
                  >
                    {l}
                  </button>
                ))}
              </div>
            </Field>
            {c.period === 'ht' ? (
              <p className="flex items-center gap-2 rounded-xl bg-white/[0.03] px-3 py-2 text-xs text-sub">
                <Icon name="info" className="h-3.5 w-3.5 shrink-0" /> Dispara durante o intervalo; o minuto não conta.
              </p>
            ) : (
              <div className="space-y-2">
                <DualRange label="Minuto" value={[c.minFrom, c.minTo]} min={0} max={90} format={(v) => (v >= 90 ? "90'+" : `${v}'`)} onChange={([minFrom, minTo]) => set({ minFrom, minTo })} />
                <div className="flex flex-wrap gap-1.5">
                  {MINUTE_PRESETS.map(([l, a, b]) => (
                    <button key={l} className={`chip ${c.minFrom === a && c.minTo === b ? 'chip-on' : ''}`} onClick={() => set({ minFrom: a, minTo: b })}>
                      {l}
                    </button>
                  ))}
                </div>
              </div>
            )}
            <Field label="Marcador">
              <Chips label="Marcador" value={c.score} options={SCORES} onChange={(score) => set({ score })} />
            </Field>
          </Section>

          <Section n={3} title="Ao vivo" hint="Só com marcador e minuto: sem estatísticas nem odds ao vivo.">
            <div className="flex items-center justify-between gap-3">
              <span className="text-xs text-sub">{liveCount > 1 ? 'Como se juntam as condições abaixo' : 'Com mais de uma condição, escolhe como se juntam'}</span>
              <div role="radiogroup" aria-label="Lógica" className="flex rounded-lg border border-line p-0.5">
                {(['and', 'or'] as const).map((k) => (
                  <button
                    key={k}
                    role="radio"
                    aria-checked={c.logic === k}
                    onClick={() => set({ logic: k })}
                    className={`min-h-[32px] rounded-md px-3 text-xs font-bold ${c.logic === k ? 'bg-amber-soft text-amber' : 'text-sub hover:text-fg'}`}
                    title={k === 'and' ? 'Todas têm de bater' : 'Basta uma'}
                  >
                    {k === 'and' ? 'E' : 'OU'}
                  </button>
                ))}
              </div>
            </div>
            <Field label="Golos no jogo">
              <Chips label="Golos no jogo" value={c.goals} options={GOALS} onChange={(goals) => set({ goals })} />
            </Field>
            <Field label="Diferença no marcador">
              <Chips label="Diferença" value={c.diff} options={DIFFS} onChange={(diff) => set({ diff })} />
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Golos 1ª parte">
                <Chips label="Golos 1ª parte" value={c.goals1h} options={GOALS.filter(([k]) => !['2', '3+'].includes(k))} onChange={(goals1h) => set({ goals1h })} />
              </Field>
              <Field label="Golos 2ª parte">
                <Chips label="Golos 2ª parte" value={c.goals2h} options={GOALS.filter(([k]) => !['2', '3+'].includes(k))} onChange={(goals2h) => set({ goals2h })} />
              </Field>
            </div>
            <Field label="Cartões vermelhos">
              <Chips label="Cartões vermelhos" value={c.reds} options={REDS} onChange={(reds) => set({ reds })} />
            </Field>
          </Section>

          <Section n={4} title="Notificações" hint="Na app recebes sempre; o resto escolhes aqui.">
            <div className="grid gap-2 sm:grid-cols-2">
              <Switch icon="bell" label="Push no telemóvel/browser" hint="Ativa no topo da página" on={r.push} onChange={(push) => setR({ ...r, push })} />
              <Switch icon="eye" label="Modo silencioso" hint="Notifica sem som" on={c.silent} onChange={(silent) => set({ silent })} disabled={!r.push} />
              <Switch icon="refresh" label="Reenviar no mesmo jogo" hint="Se voltar a bater depois do intervalo de espera" on={c.refire != null} onChange={(v) => set({ refire: v ? 10 : null })} />
              <Switch
                icon="send"
                label="Telegram"
                hint={linked ? 'Recebes os alertas no bot do Telegram' : 'Liga primeiro o Telegram nas Definições'}
                on={linked && r.telegram}
                onChange={(telegram) => setR({ ...r, telegram })}
                disabled={!linked}
              />
              {!r.cloned_from && (
                <Switch
                  icon="users"
                  label="Partilhar na Comunidade"
                  hint="Entra no ranking de bots (com a banca pública) e outros PRO podem cloná-lo"
                  on={r.shared}
                  onChange={(shared) => setR({ ...r, shared })}
                />
              )}
            </div>
            {c.refire != null && (
              <Field label="Esperar antes de reenviar">
                <Chips label="Espera" value={String(c.refire)} options={COOLDOWNS.map((m) => [String(m), `${m} min`] as [string, string])} onChange={(v) => set({ refire: Number(v) })} />
              </Field>
            )}
          </Section>
        </div>

        <aside className="space-y-3 md:sticky md:top-16 md:self-start">
          <p className="eyebrow">Pré-visualização</p>
          <div className="rounded-xl border border-line bg-ink/60 p-3 shadow-inner">
            <div className="flex items-start gap-2.5">
              <img src="/icon-192.png" alt="" className="h-8 w-8 rounded-lg" />
              <div className="min-w-0 flex-1">
                <p className="flex items-center justify-between text-[10px] text-dim">
                  EPC <span>agora</span>
                </p>
                <p className="truncate text-sm font-bold">{r.name.trim() || 'O teu bot'}</p>
                <p className="nums text-xs text-sub">
                  {now[0] ? `${now[0].teams.home.name} ${now[0].goals.home ?? 0}-${now[0].goals.away ?? 0} ${now[0].teams.away.name}` : 'Equipa A 0-0 Equipa B'} ·{' '}
                  {c.period === 'ht' ? 'Int.' : `${now[0]?.fixture.status.elapsed ?? Math.max(c.minFrom, 1)}'`}
                  {r.market !== 'none' && ` · ${marketName(r.market)}`}
                </p>
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-line p-3 text-xs">
            <p className="mb-2 font-bold text-fg">Resumo</p>
            <ul className="space-y-1.5 text-sub">
              <li className="flex gap-2">
                <Icon name="trophy" className="mt-0.5 h-3.5 w-3.5 shrink-0 text-dim" />
                {r.leagues.length ? `${r.leagues.length} liga${r.leagues.length > 1 ? 's' : ''}` : 'Todas as ligas'}
              </li>
              {summary.when.map((t) => (
                <li key={t} className="flex gap-2">
                  <Icon name="clock" className="mt-0.5 h-3.5 w-3.5 shrink-0 text-dim" />
                  {t}
                </li>
              ))}
              {summary.live.map((t, i) => (
                <li key={t} className="flex gap-2">
                  <Icon name="target" className="mt-0.5 h-3.5 w-3.5 shrink-0 text-dim" />
                  <span>
                    {i > 0 && <b className="mr-1 text-amber">{c.logic === 'or' ? 'OU' : 'E'}</b>}
                    {t}
                  </span>
                </li>
              ))}
              <li className="flex gap-2">
                <Icon name="percent" className="mt-0.5 h-3.5 w-3.5 shrink-0 text-dim" />
                {r.market === 'none' ? 'Sem mercado (não conta acerto)' : `Mercado: ${marketName(r.market)}`}
              </li>
              <li className="flex gap-2">
                <Icon name="bell" className="mt-0.5 h-3.5 w-3.5 shrink-0 text-dim" />
                {['App', r.push && (c.silent ? 'push silencioso' : 'push')].filter(Boolean).join(' + ')}
                {c.refire ? ` · reenvia após ${c.refire} min` : ' · 1 vez por jogo'}
              </li>
            </ul>
          </div>

          <div className={`rounded-xl border p-3 text-xs ${now.length ? 'border-win/30 bg-win-soft' : 'border-line'}`}>
            <p className="flex items-center gap-1.5 font-bold">
              <span className={`h-2 w-2 rounded-full ${now.length ? 'animate-pulse bg-win' : 'bg-white/20'}`} />
              <span className="nums">{now.length}</span> {now.length === 1 ? 'jogo bate' : 'jogos batem'} agora
            </p>
            <ul className="mt-1.5 space-y-0.5 text-sub">
              {now.slice(0, 4).map((f) => (
                <li key={f.fixture.id} className="nums truncate">
                  {f.fixture.status.short === 'HT' ? 'Int.' : `${f.fixture.status.elapsed}'`} {f.teams.home.name} {f.goals.home}-{f.goals.away} {f.teams.away.name}
                </li>
              ))}
              {!liveGames.length && <li className="text-dim">Sem jogos ao vivo carregados.</li>}
            </ul>
          </div>

          <p className="flex gap-2 text-[11px] leading-snug text-dim">
            <Icon name="info" className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            Sem backtest: a API só dá os golos por minuto jogo a jogo, e testar centenas de jogos gastava a quota. A % de acerto vai-se construindo com os disparos reais.
          </p>
        </aside>
      </div>

      {err && (
        <p role="alert" className="mt-4 flex items-center gap-2 text-sm text-loss">
          <Icon name="alert" className="h-4 w-4" /> {err}
        </p>
      )}
      <div className="sticky bottom-0 -mx-5 -mb-5 mt-5 flex justify-end gap-2 border-t border-line bg-panel px-5 py-3">
        <button className="btn-ghost" onClick={onClose}>
          Cancelar
        </button>
        <button className="btn-primary" onClick={save} disabled={saving}>
          <Icon name="check" className="h-4 w-4" strokeWidth={2.2} /> {saving ? 'A guardar…' : r.id ? 'Guardar' : 'Criar bot'}
        </button>
      </div>
    </Modal>
  );
}
