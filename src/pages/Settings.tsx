import { TutorialButton } from '../components/PageTutorial';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { DeleteAccount } from '../components/DeleteAccount';
import { FavoritesManager } from '../components/FavoritesManager';
import { InstallApp } from '../components/InstallApp';
import { LeagueTeamSelect } from '../components/LeagueTeamSelect';
import { useAuth } from '../context/AuthContext';
import { useData } from '../context/DataContext';
import { openBilling } from '../lib/billing';
import { canPurchase, isNative } from '../lib/native';
import { BOOKMAKERS, DEFAULT_BOOKMAKER } from '../lib/odds';
import { supabase } from '../lib/supabase';
import { THEMES, useTheme } from '../lib/theme';
import { DEFAULT_MARKETS, isPro, PLAN_NAME, planOf, type ListKind } from '../lib/types';

const fmtLong = (d: string) => new Date(d).toLocaleDateString('pt-PT', { day: 'numeric', month: 'long', year: 'numeric' });

const BOT = import.meta.env.VITE_TELEGRAM_BOT as string | undefined;

const LIST_SECTIONS: { kind: ListKind; title: string; hint: string; placeholder: string }[] = [
  { kind: 'bookmaker', title: '🏦 Casas de apostas', hint: 'Aparecem como sugestão ao registar uma aposta.', placeholder: 'Nome da casa' },
  { kind: 'strategy', title: '🏷️ Estratégias', hint: 'Marca padrões teus (ex.: "Favorito em casa") e filtra por eles na Banca.', placeholder: 'Favorito em casa' },
  { kind: 'competition', title: '🏆 Competições', hint: 'Ligas ou taças que usas com frequência.', placeholder: 'Liga Portugal' },
];

export default function Settings() {
  const { session, signOut } = useAuth();
  const { profile, saveProfile, lists, addListItem, deleteListItem, reload } = useData();
  const [billingErr, setBillingErr] = useState<string | null>(null);
  const [form, setForm] = useState({
    nickname: profile?.nickname ?? '',
    favorite_team: profile?.favorite_team ?? '',
    favorite_league: profile?.favorite_league ?? '',
  });
  const [msg, setMsg] = useState<string | null>(null);

  if (!profile) return null;

  return (
    <div className="mx-auto max-w-[calc(24rem_+_70%)] space-y-5">
      <h1 className="flex items-center gap-2 text-2xl font-extrabold">
        Definições
        <TutorialButton />
      </h1>

      <section className="card space-y-4 p-5">
        <h2 className="font-bold">👤 Perfil</h2>
        <p className="text-sm text-sub">{session?.user.email}</p>
        <label className="block">
          <span className="label">Nickname</span>
          <input className="input" value={form.nickname} onChange={(e) => setForm({ ...form, nickname: e.target.value })} />
        </label>
        <LeagueTeamSelect
          league={form.favorite_league}
          team={form.favorite_team}
          onChange={(favorite_league, favorite_team) => setForm({ ...form, favorite_league, favorite_team })}
        />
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
          {msg && <span className="text-sm text-sub">{msg}</span>}
        </div>
      </section>

      <FavoritesManager />

      <section className="card space-y-3 p-5">
        <h2 className="font-bold">🌍 Banca pública</h2>
        <p className="text-sm text-sub">
          Quando ativa, o teu nickname, ROI, lucro em % e acerto aparecem na Comunidade. Os valores em euros nunca são mostrados.
        </p>
        <Toggle on={profile.is_public} onChange={(v) => saveProfile({ is_public: v })} label={profile.is_public ? 'Ativa' : 'Desativada'} />
      </section>

      <section className="card space-y-3 p-5">
        <h2 className="font-bold">🎯 Casa das odds</h2>
        <p className="text-sm text-sub">As odds das Value Bets, Previsões e detalhe do jogo vêm sempre desta casa.</p>
        <select
          className="input w-auto min-w-[220px]"
          aria-label="Casa das odds"
          value={profile.odds_bookmaker ?? DEFAULT_BOOKMAKER}
          onChange={(e) => void saveProfile({ odds_bookmaker: Number(e.target.value) })}
        >
          <optgroup label="Disponíveis em Portugal">
            {BOOKMAKERS.filter((b) => b.pt).map((b) => (
              <option key={b.id} value={b.id}>{b.name}</option>
            ))}
          </optgroup>
          <optgroup label="Outras casas">
            {BOOKMAKERS.filter((b) => !b.pt).map((b) => (
              <option key={b.id} value={b.id}>{b.name}</option>
            ))}
          </optgroup>
        </select>
      </section>

      <section className="card space-y-3 p-5">
        <h2 className="font-bold">💶 Mostrar valores em</h2>
        <p className="text-sm text-sub">Tudo continua guardado em euros; isto só muda o que vês no ecrã.</p>
        <div className="flex flex-wrap items-center gap-2">
          <button className={`chip ${profile.display_mode === 'eur' ? 'chip-on' : ''}`} onClick={() => saveProfile({ display_mode: 'eur' })}>
            € Euros
          </button>
          <button className={`chip ${profile.display_mode === 'units' ? 'chip-on' : ''}`} onClick={() => saveProfile({ display_mode: 'units' })}>
            Unidades
          </button>
          {profile.display_mode === 'units' && (
            <label className="ml-2 flex items-center gap-2 text-sm text-sub">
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
      </section>

      <ThemeSection />

      <section className="card space-y-3 p-5">
        <h2 className="font-bold">⭐ Subscrição</h2>
        {isPro(profile) ? (
          <>
            <p className="text-sm text-sub">
              Plano <b className="text-fg">{PLAN_NAME[planOf(profile)!]}</b>
              {!profile.pro_plan ? (
                <> ativo até <b className="text-fg">{fmtLong(profile.pro_until!)}</b>.</>
              ) : profile.pro_cancel_at ? (
                <>
                  : subscrição cancelada, sem mais cobranças. Acesso até <b className="text-fg">{fmtLong(profile.pro_cancel_at)}</b>.
                </>
              ) : (
                <>
                  : mensalidade com renovação automática. A próxima cobrança é a <b className="text-fg">{fmtLong(profile.pro_until!)}</b> e repete-se todos os meses no
                  método de pagamento guardado, até cancelares.
                </>
              )}
            </p>
            {canPurchase && profile.stripe_customer_id && (
              <div>
                <button className="btn-ghost min-h-[44px]" onClick={async () => setBillingErr(await openBilling({ action: 'portal' }))}>
                  {profile.pro_cancel_at ? 'Retomar ou gerir subscrição' : 'Gerir subscrição'}
                </button>
                <p className="mt-1.5 text-xs text-dim">Cancelar, mudar de plano, trocar o cartão ou ver faturas.</p>
              </div>
            )}
          </>
        ) : (
          <>
            <p className="text-sm text-sub">
              Plano gratuito. O PRO desbloqueia o Diagnóstico e o Construtor de Múltiplas, o MASTER junta os Bots ao vivo e o ELITE tem tudo, incluindo Previsões, Value Bets, Planeamento e Planeamento Live
              {canPurchase && ', com mensalidade cobrada automaticamente todos os meses (cancela quando quiseres)'}.
            </p>
            {canPurchase && (
              <Link to="/pro" className="btn-primary">
                Ver planos
              </Link>
            )}
          </>
        )}
        {billingErr && <p className="text-sm text-loss">{billingErr}</p>}
      </section>

      <section className="card space-y-3 p-5">
        <h2 className="font-bold">✈️ Telegram</h2>
        {profile.telegram_chat_id ? (
          <>
            <p className="text-sm text-sub">Ligado. Os teus alertas chegam ao Telegram.</p>
            <button
              className="btn-ghost text-loss"
              onClick={async () => {
                await supabase.rpc('telegram_unlink');
                await reload();
              }}
            >
              Desligar
            </button>
          </>
        ) : BOT ? (
          <>
            <p className="text-sm text-sub">Abre o bot e carrega em “Iniciar”. Depois volta aqui e carrega em “Já liguei”.</p>
            <div className="flex flex-wrap gap-2">
              <a className="btn-primary" href={`https://t.me/${BOT}?start=${profile.telegram_link_code}`} target="_blank" rel="noreferrer">
                Abrir @{BOT}
              </a>
              <button className="btn-ghost" onClick={() => reload()}>
                Já liguei
              </button>
            </div>
          </>
        ) : (
          <p className="text-sm text-sub">O bot de Telegram ainda não está configurado.</p>
        )}
      </section>

      {LIST_SECTIONS.map((s) => (
        <ListSection
          key={s.kind}
          {...s}
          items={lists.filter((l) => l.kind === s.kind)}
          onAdd={(name) => addListItem(s.kind, name)}
          onDelete={deleteListItem}
        />
      ))}

      <MarketsSection />

      {!isNative && <InstallApp />}

      <DeleteAccount />

      <button onClick={signOut} className="btn-ghost w-full text-loss">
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

function ListSection({
  title,
  hint,
  placeholder,
  items,
  onAdd,
  onDelete,
}: {
  title: string;
  hint: string;
  placeholder: string;
  items: { id: string; name: string }[];
  onAdd: (name: string) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}) {
  const [name, setName] = useState('');
  return (
    <section className="card space-y-3 p-5">
      <h2 className="font-bold">{title}</h2>
      <p className="text-sm text-sub">{hint}</p>
      <form
        className="flex gap-2"
        onSubmit={async (e) => {
          e.preventDefault();
          await onAdd(name);
          setName('');
        }}
      >
        <input className="input" placeholder={placeholder} value={name} onChange={(e) => setName(e.target.value)} />
        <button className="btn-ghost">Adicionar</button>
      </form>
      {items.length > 0 && (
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
      )}
    </section>
  );
}

/** Tema sazonal: só decoração, guardado neste dispositivo. */
function ThemeSection() {
  const [choice, active, setTheme] = useTheme();
  const cur = THEMES.find((t) => t.value === choice);
  return (
    <section className="card space-y-3 p-5">
      <h2 className="font-bold">🎨 Tema</h2>
      <p className="text-sm text-sub">Decoração sazonal. Não tapa nada nem bloqueia cliques; fica guardado neste dispositivo.</p>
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
    </section>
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
    <section className="card space-y-4 p-5">
      <div>
        <h2 className="font-bold">🎯 Mercados</h2>
        <p className="mt-1 text-sm text-sub">
          Aparecem como sugestão ao registar uma aposta. Os que escreves numa aposta ficam guardados aqui. Tira os predefinidos que não usas para ficares só com os teus.
        </p>
      </div>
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
    </section>
  );
}
