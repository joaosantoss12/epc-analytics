import { TutorialButton } from '../components/PageTutorial';
import { ThemeMenu } from '../components/ThemeMenu';
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { DeleteAccount } from '../components/DeleteAccount';
import { FavoritesManager } from '../components/FavoritesManager';
import { Icon, type IconName } from '../components/Icon';
import { InstallApp } from '../components/InstallApp';
import { LeagueTeamSelect } from '../components/LeagueTeamSelect';
import { useAuth } from '../context/AuthContext';
import { useData } from '../context/DataContext';
import { openBilling, setRenewal } from '../lib/billing';
import { canPurchase, isNative } from '../lib/native';
import { BOOKMAKERS, DEFAULT_BOOKMAKER } from '../lib/odds';
import { supabase } from '../lib/supabase';
import { THEMES, useTheme } from '../lib/theme';
import { DEFAULT_MARKETS, isPro, PLAN_NAME, planOf, type ListKind } from '../lib/types';

const fmtLong = (d: string) => new Date(d).toLocaleDateString('pt-PT', { day: 'numeric', month: 'long', year: 'numeric' });

const BOT = import.meta.env.VITE_TELEGRAM_BOT as string | undefined;

const LIST_SECTIONS: { kind: ListKind; icon: IconName; title: string; hint: string; placeholder: string }[] = [
  { kind: 'bookmaker', icon: 'wallet', title: 'Casas de apostas', hint: 'Aparecem como sugestão ao registar uma aposta.', placeholder: 'Nome da casa' },
  { kind: 'strategy', icon: 'tag', title: 'Estratégias', hint: 'Marca padrões teus e filtra por eles na Banca.', placeholder: 'Favorito em casa' },
  { kind: 'competition', icon: 'trophy', title: 'Competições', hint: 'Ligas ou taças que usas com frequência.', placeholder: 'Liga Portugal' },
];

/** Cabeçalho comum das secções: ícone num quadrado âmbar, título e descrição curta. */
function Head({ icon, title, hint, right }: { icon: IconName; title: string; hint?: ReactNode; right?: ReactNode }) {
  return (
    <div className="flex items-start gap-3">
      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-amber/10 text-amber" aria-hidden>
        <Icon name={icon} className="h-[18px] w-[18px]" />
      </span>
      <div className="min-w-0 flex-1">
        <h2 className="font-bold leading-tight">{title}</h2>
        {hint && <p className="mt-1 text-sm leading-relaxed text-sub">{hint}</p>}
      </div>
      {right}
    </div>
  );
}

function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <section className={`card min-w-0 space-y-4 p-5 ${className}`}>{children}</section>;
}

/** Título de grupo (Preferências, Conta e pagamentos…). */
function Group({ children }: { children: ReactNode }) {
  return <h2 className="eyebrow !mt-8 first:!mt-0">{children}</h2>;
}

export default function Settings() {
  const { session, signOut } = useAuth();
  const { profile, saveProfile, lists, addListItem, deleteListItem, reload } = useData();
  const [form, setForm] = useState({
    nickname: profile?.nickname ?? '',
    favorite_team: profile?.favorite_team ?? '',
    favorite_league: profile?.favorite_league ?? '',
  });
  const [msg, setMsg] = useState<string | null>(null);

  if (!profile) return null;

  return (
    <div className="mx-auto max-w-[calc(24rem_+_70%)] space-y-5">
      <div className="flex items-start justify-between gap-3">
        <h1 className="flex items-center gap-2 text-2xl font-extrabold">
          Definições
          <TutorialButton />
        </h1>
        <ThemeMenu className="hidden lg:block" />
      </div>

      <Card>
        <Head icon="user" title="Perfil" hint={session?.user.email} />
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
          <label className="block">
            <span className="label">Nickname</span>
            <input className="input" value={form.nickname} onChange={(e) => setForm({ ...form, nickname: e.target.value })} />
          </label>
          <LeagueTeamSelect
            league={form.favorite_league}
            team={form.favorite_team}
            onChange={(favorite_league, favorite_team) => setForm({ ...form, favorite_league, favorite_team })}
          />
        </div>
        <div className="flex items-center gap-3">
          <button
            className="btn-primary"
            onClick={async () => {
              const err = await saveProfile({
                nickname: form.nickname.trim() || null,
                favorite_team: form.favorite_team.trim() || null,
                favorite_league: form.favorite_league.trim() || null,
              });
              setMsg(err ?? 'Guardado ✓');
            }}
          >
            Guardar
          </button>
          {msg && (
            <span className="text-sm text-sub" role="status">
              {msg}
            </span>
          )}
        </div>
      </Card>

      <FavoritesManager />

      <Group>Preferências</Group>
      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <Head icon="globe" title="Banca pública" hint="Quando ativa, o teu nickname, ROI, lucro em % e acerto aparecem na Comunidade. Os valores em euros nunca são mostrados." />
          <Toggle on={profile.is_public} onChange={(v) => saveProfile({ is_public: v })} label={profile.is_public ? 'Ativa' : 'Desativada'} />
        </Card>

        <Card>
          <Head icon="target" title="Casa das odds" hint="As odds das Value Bets, Previsões e detalhe do jogo vêm sempre desta casa." />
          <select
            className="input w-full sm:w-auto sm:min-w-[220px]"
            aria-label="Casa das odds"
            value={profile.odds_bookmaker ?? DEFAULT_BOOKMAKER}
            onChange={(e) => void saveProfile({ odds_bookmaker: Number(e.target.value) })}
          >
            <optgroup label="Disponíveis em Portugal">
              {BOOKMAKERS.filter((b) => b.pt).map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </optgroup>
            <optgroup label="Outras casas">
              {BOOKMAKERS.filter((b) => !b.pt).map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </optgroup>
          </select>
        </Card>

        <Card>
          <Head icon="coins" title="Mostrar valores em" hint="Tudo continua guardado em euros; isto só muda o que vês no ecrã." />
          <div className="flex flex-wrap items-center gap-2">
            <button className={`chip ${profile.display_mode === 'eur' ? 'chip-on' : ''}`} aria-pressed={profile.display_mode === 'eur'} onClick={() => saveProfile({ display_mode: 'eur' })}>
              € Euros
            </button>
            <button className={`chip ${profile.display_mode === 'units' ? 'chip-on' : ''}`} aria-pressed={profile.display_mode === 'units'} onClick={() => saveProfile({ display_mode: 'units' })}>
              Unidades
            </button>
            {profile.display_mode === 'units' && (
              <label className="ml-1 flex items-center gap-2 text-sm text-sub">
                1 unidade =
                <input
                  className="input nums w-24"
                  inputMode="decimal"
                  defaultValue={profile.unit_value}
                  onBlur={(e) => {
                    const v = Number(e.target.value.replace(',', '.'));
                    if (v > 0) void saveProfile({ unit_value: v });
                  }}
                />
                €
              </label>
            )}
          </div>
        </Card>

        <ThemeSection />
      </div>

      <Group>Conta e notificações</Group>
      <div className="grid gap-5 lg:grid-cols-2">
        <SubscriptionSection />

        <Card>
          <Head
            icon="send"
            title="Telegram"
            hint={profile.telegram_chat_id ? 'Ligado. Os teus alertas chegam ao Telegram.' : BOT ? 'Abre o bot e carrega em “Iniciar”. Depois volta aqui e carrega em “Já liguei”.' : 'O bot de Telegram ainda não está configurado.'}
            right={profile.telegram_chat_id ? <span className="shrink-0 rounded-full bg-win/10 px-2 py-0.5 text-xs font-semibold text-win">Ligado</span> : undefined}
          />
          {profile.telegram_chat_id ? (
            <button
              className="btn-ghost text-loss"
              onClick={async () => {
                await supabase.rpc('telegram_unlink');
                await reload();
              }}
            >
              Desligar
            </button>
          ) : (
            BOT && (
              <div className="flex flex-wrap gap-2">
                <a className="btn-primary" href={`https://t.me/${BOT}?start=${profile.telegram_link_code}`} target="_blank" rel="noreferrer">
                  Abrir @{BOT}
                </a>
                <button className="btn-ghost" onClick={() => reload()}>
                  Já liguei
                </button>
              </div>
            )
          )}
        </Card>
      </div>

      <Group>Sugestões ao registar apostas</Group>
      <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
        {LIST_SECTIONS.map((s) => (
          <ListSection
            key={s.kind}
            {...s}
            items={lists.filter((l) => l.kind === s.kind)}
            onAdd={(name) => addListItem(s.kind, name)}
            onDelete={deleteListItem}
          />
        ))}
      </div>

      <MarketsSection />

      {!isNative && <InstallApp />}

      <Group>Zona de perigo</Group>
      <DeleteAccount />

      <button onClick={signOut} className="btn-ghost w-full text-loss">
        <Icon name="logout" className="mr-2 inline h-4 w-4" />
        Terminar sessão
      </button>
      <p className="text-center text-xs text-dim">
        <Link to="/privacidade" className="underline underline-offset-2 hover:text-amber">
          Privacidade e termos
        </Link>
      </p>
    </div>
  );
}

/** Plano atual, cancelar / retomar a renovação automática e o portal do Stripe (cartão, faturas, mudar de plano). */
function SubscriptionSection() {
  const { profile, reload } = useData();
  const [err, setErr] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!profile) return null;
  const canManage = canPurchase && !!profile.stripe_customer_id;
  const recurring = isPro(profile) && !!profile.pro_plan;

  async function renewal(action: 'cancel' | 'resume') {
    setBusy(true);
    setErr(null);
    setOk(null);
    const e = await setRenewal(action);
    setBusy(false);
    if (e) return setErr(e);
    setConfirm(false);
    setOk(action === 'cancel' ? 'Renovação cancelada. Não vais ser cobrado outra vez.' : 'Renovação retomada.');
    await reload();
  }

  return (
    <Card>
      <Head
        icon="crown"
        title="Subscrição"
        right={
          isPro(profile) ? (
            <span className="shrink-0 rounded-full bg-amber/15 px-2 py-0.5 text-xs font-bold text-amber">{PLAN_NAME[planOf(profile)!]}</span>
          ) : (
            <span className="shrink-0 rounded-full bg-white/[0.06] px-2 py-0.5 text-xs font-semibold text-sub">Grátis</span>
          )
        }
      />
      {isPro(profile) ? (
        <>
          <p className="text-sm leading-relaxed text-sub">
            Plano <b className="text-fg">{PLAN_NAME[planOf(profile)!]}</b>
            {!profile.pro_plan ? (
              <>
                {' '}
                ativo até <b className="text-fg">{fmtLong(profile.pro_until!)}</b>.
              </>
            ) : profile.pro_cancel_at ? (
              <>
                : renovação cancelada, sem mais cobranças. Acesso até <b className="text-fg">{fmtLong(profile.pro_cancel_at)}</b>.
              </>
            ) : (
              <>
                : renova sozinho todos os meses. A próxima cobrança é a <b className="text-fg">{fmtLong(profile.pro_until!)}</b>, no método de pagamento guardado.
              </>
            )}
          </p>

          {canManage && recurring && confirm && (
            <div className="space-y-3 rounded-xl border border-loss/30 bg-loss/[0.06] p-4" role="alertdialog" aria-labelledby="cancel-title" aria-describedby="cancel-desc">
              <p id="cancel-title" className="font-semibold">
                Cancelar a renovação?
              </p>
              <p id="cancel-desc" className="text-sm text-sub">
                Não há mais cobranças. Mantens o {PLAN_NAME[planOf(profile)!]} até <b className="text-fg">{fmtLong(profile.pro_until!)}</b> e podes retomar antes dessa data.
              </p>
              <div className="flex flex-wrap gap-2">
                <button className="btn-danger min-h-[44px] disabled:opacity-50" disabled={busy} onClick={() => renewal('cancel')}>
                  {busy ? 'A cancelar…' : 'Sim, cancelar'}
                </button>
                <button className="btn-ghost min-h-[44px]" disabled={busy} onClick={() => setConfirm(false)}>
                  Manter subscrição
                </button>
              </div>
            </div>
          )}

          {canManage && (
            <div className="flex flex-wrap gap-2">
              {recurring && !profile.pro_cancel_at && !confirm && (
                <button className="btn-ghost min-h-[44px] text-loss" onClick={() => setConfirm(true)}>
                  Cancelar subscrição
                </button>
              )}
              {recurring && profile.pro_cancel_at && (
                <button className="btn-primary min-h-[44px] disabled:opacity-50" disabled={busy} onClick={() => renewal('resume')}>
                  {busy ? 'A retomar…' : 'Retomar renovação'}
                </button>
              )}
              <button className="btn-ghost min-h-[44px]" onClick={async () => setErr(await openBilling({ action: 'portal' }))}>
                Gerir pagamento
              </button>
            </div>
          )}
          {canManage && <p className="text-xs text-dim">Em “Gerir pagamento” mudas de plano, trocas o cartão ou vês as faturas.</p>}
        </>
      ) : (
        <>
          <p className="text-sm leading-relaxed text-sub">
            O PRO desbloqueia o Diagnóstico e o Construtor de Múltiplas, o MASTER junta os Bots ao vivo e o ELITE tem tudo, incluindo Previsões, Value Bets, Planeamento e Planeamento Live
            {canPurchase && ', com mensalidade cobrada automaticamente todos os meses (cancela quando quiseres)'}.
          </p>
          {canPurchase && (
            <Link to="/pro" className="btn-primary self-start">
              Ver planos
            </Link>
          )}
        </>
      )}
      {ok && (
        <p className="text-sm text-win" role="status">
          {ok}
        </p>
      )}
      {err && (
        <p className="text-sm text-loss" role="alert">
          {err}
        </p>
      )}
    </Card>
  );
}

function ListSection({
  icon,
  title,
  hint,
  placeholder,
  items,
  onAdd,
  onDelete,
}: {
  icon: IconName;
  title: string;
  hint: string;
  placeholder: string;
  items: { id: string; name: string }[];
  onAdd: (name: string) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}) {
  const [name, setName] = useState('');
  return (
    <Card>
      <Head icon={icon} title={title} hint={hint} />
      <form
        className="flex gap-2"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!name.trim()) return;
          await onAdd(name);
          setName('');
        }}
      >
        <input className="input min-w-0" placeholder={placeholder} value={name} onChange={(e) => setName(e.target.value)} aria-label={`Adicionar a ${title}`} />
        <button className="btn-ghost shrink-0" aria-label={`Adicionar a ${title}`}>
          <Icon name="plus" className="h-4 w-4" />
        </button>
      </form>
      {items.length > 0 ? (
        <div className="flex flex-wrap gap-1.5">
          {items.map((i) => (
            <span key={i.id} className="chip flex items-center gap-1.5">
              {i.name}
              <button onClick={() => onDelete(i.id)} className="text-dim hover:text-loss" aria-label={`Remover ${i.name}`}>
                ✕
              </button>
            </span>
          ))}
        </div>
      ) : (
        <p className="text-xs text-dim">Ainda vazio.</p>
      )}
    </Card>
  );
}


/** Tema sazonal: só decoração, guardado neste dispositivo. */
function ThemeSection() {
  const [choice, active, setTheme] = useTheme();
  const cur = THEMES.find((t) => t.value === choice);
  return (
    <Card>
      <Head icon="sparkles" title="Tema" hint="Decoração sazonal. Não tapa nada nem bloqueia cliques; fica guardado neste dispositivo." />
      <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Tema">
        {THEMES.map((t) => (
          <button
            key={t.value}
            role="radio"
            aria-checked={choice === t.value}
            className={`chip ${choice === t.value ? 'chip-on' : ''}`}
            onClick={() => setTheme(t.value)}
          >
            {t.label}
          </button>
        ))}
      </div>
      {cur && (
        <p className="text-xs text-dim">
          {cur.hint}
          {choice === 'auto' && ` · Agora: ${active === 'none' ? 'sem tema' : THEMES.find((t) => t.value === active)?.label}`}
        </p>
      )}
    </Card>
  );
}

function Toggle({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button onClick={() => onChange(!on)} className="flex items-center gap-3 text-sm" role="switch" aria-checked={on}>
      <span className={`relative h-6 w-11 rounded-full transition-colors ${on ? 'bg-amber' : 'bg-white/10'}`}>
        <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white transition-all ${on ? 'left-[22px]' : 'left-0.5'}`} />
      </span>
      {label}
    </button>
  );
}

/**
 * Mercados das sugestões: os teus (escritos numa aposta ou aqui) e os predefinidos da app.
 * Os predefinidos não se apagam da BD: ficam escondidos em profiles.hidden_markets, e dá para os repor.
 */
function MarketsSection() {
  const { profile, saveProfile, lists, addListItem, deleteListItem } = useData();
  const [name, setName] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const own = lists.filter((l) => l.kind === 'market');
  const ownNames = new Set(own.map((l) => l.name));
  const hidden = new Set(profile?.hidden_markets ?? []);
  // Um predefinido que também escreveste já aparece nos teus.
  const defaults = DEFAULT_MARKETS.filter((m) => !ownNames.has(m));
  const shown = defaults.filter((m) => !hidden.has(m));

  async function setHidden(next: string[]) {
    setErr(null);
    const e = await saveProfile({ hidden_markets: next });
    if (e) setErr('Não foi possível guardar. Tenta outra vez.');
  }

  return (
    <Card>
      <Head
        icon="list"
        title="Mercados"
        hint="Os que escreves numa aposta ficam guardados aqui. Tira os predefinidos que não usas para ficares só com os teus."
      />
      <form
        className="flex gap-2"
        onSubmit={async (e) => {
          e.preventDefault();
          await addListItem('market', name);
          setName('');
        }}
      >
        <input className="input" placeholder="Over 9.5 cantos" value={name} onChange={(e) => setName(e.target.value)} aria-label="Novo mercado" />
        <button className="btn-ghost">Adicionar</button>
      </form>

      <div>
        <h3 className="label">Os teus ({own.length})</h3>
        {own.length ? (
          <div className="flex flex-wrap gap-1.5">
            {own.map((i) => (
              <span key={i.id} className="chip flex items-center gap-1.5">
                {i.name}
                <button onClick={() => deleteListItem(i.id)} className="text-dim hover:text-loss" aria-label={`Remover ${i.name}`}>
                  ✕
                </button>
              </span>
            ))}
          </div>
        ) : (
          <p className="text-sm text-dim">Ainda não tens mercados teus. Escreve um numa aposta ou adiciona-o aqui.</p>
        )}
      </div>

      <div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="label !mb-0">
            Predefinidos ({shown.length}/{defaults.length})
          </h3>
          <div className="flex gap-3 text-xs font-semibold">
            {shown.length > 0 && (
              <button onClick={() => setHidden([...hidden, ...shown])} className="text-sub hover:text-loss">
                Remover todos
              </button>
            )}
            {hidden.size > 0 && (
              <button onClick={() => setHidden([])} className="text-sub hover:text-amber">
                Repor todos
              </button>
            )}
          </div>
        </div>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {defaults.map((m) =>
            hidden.has(m) ? (
              <button
                key={m}
                onClick={() => setHidden([...hidden].filter((h) => h !== m))}
                className="chip border-dashed text-dim line-through decoration-dim/60 hover:text-sub hover:no-underline"
                aria-label={`Repor ${m}`}
                title="Repor"
              >
                {m}
              </button>
            ) : (
              <span key={m} className="chip flex items-center gap-1.5">
                {m}
                <button onClick={() => setHidden([...hidden, m])} className="text-dim hover:text-loss" aria-label={`Remover ${m}`}>
                  ✕
                </button>
              </span>
            ),
          )}
        </div>
        {err && <p className="mt-2 text-sm text-loss">{err}</p>}
      </div>
    </Card>
  );
}
