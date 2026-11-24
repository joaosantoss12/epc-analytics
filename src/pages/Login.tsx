import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Icon } from '../components/Icon';
import { PlanBadge } from '../components/ui';
import type { PaidPlan } from '../lib/types';
import { APK_URL, InstallSheet, installed } from '../components/InstallApp';
import { authRedirect, canPurchase, isIOSApp, isNative } from '../lib/native';
import { appleNative, googleNative, onAuthResult } from '../lib/nativeAuth';
import { supabase } from '../lib/supabase';

type Mode = 'login' | 'signup' | 'magic' | 'reset';

/** Tudo o que a plataforma tem (as grátis primeiro). As Apostas Premium só aparecem onde se pode comprar. */
const FEATURES: { icon: string; title: string; text: string; pro: boolean; plan?: PaidPlan; buy?: boolean }[] = [
  { icon: '📒', title: 'Gestão de Banca', text: 'Lucro, ROI e evolução da banca; regista, filtra e exporta as tuas apostas. Grátis.', pro: false },
  { icon: '📈', title: 'Evolução da Banca', text: 'O gráfico da tua banca ao longo do tempo, aposta a aposta.', pro: false },
  { icon: '📖', title: 'Guia e tutoriais', text: 'Cada página e funcionalidade explicada passo a passo, com exemplos.', pro: false },
  { icon: '⚽', title: 'Jogos', text: 'Médias de golos, BTTS e forma das principais ligas.', pro: false },
  { icon: '🧮', title: 'Múltiplas', text: 'Combinações geradas a partir de estatística real.', pro: false },
  { icon: '👥', title: 'Comunidade', text: 'Bancas públicas e o ranking dos melhores bots. Só percentagens, nunca euros.', pro: false },
  { icon: '🃏', title: 'Craques', text: 'Jogo de cartas: abre packs, monta o teu onze e joga online.', pro: false },
  { icon: '🧑‍💼', title: 'Carreira', text: 'Modo treinador: plantel, mercado de transferências e temporadas.', pro: false },
  { icon: '🎯', title: 'Previsões', text: 'O resultado mais provável em cada mercado, com um modelo estatístico.', pro: true, plan: 'elite' as const },
  { icon: '💎', title: 'Value Bets', text: 'Odds acima da probabilidade estimada.', pro: true, plan: 'elite' as const },
  { icon: '📋', title: 'Planeamento', text: 'Os jogos que batem nos teus filtros, com base no que as equipas fazem esta época.', pro: true, plan: 'elite' as const },
  { icon: '⚡', title: 'Planeamento Live', text: 'Os melhores jogos para entrar ao vivo em golos, amarelos e cantos.', pro: true, plan: 'elite' as const },
  { icon: '🏗️', title: 'Construtor de Múltiplas', text: 'Múltiplas com critérios reais, odds da tua casa e probabilidades do modelo.', pro: true },
  { icon: '🔔', title: 'Alertas ao vivo', text: 'Bots com as tuas regras, avisos no telemóvel e Telegram.', pro: true, plan: 'master' as const },
  { icon: '🩺', title: 'Diagnóstico', text: 'O que as tuas apostas dizem sobre a forma como apostas.', pro: true },
  { icon: '🎟️', title: 'Apostas Premium EPC', text: 'As apostas premium do dia, escolhidas e explicadas pela equipa EPC.', pro: false, buy: true },
].filter((f) => !f.buy || canPurchase);

/** Separador do plano: as Apostas Premium (compra à parte) ficam com as pagas. */
const inPlan = (f: (typeof FEATURES)[number], plan: 'free' | 'pro') => (plan === 'pro' ? f.pro || !!f.buy : !f.pro && !f.buy);

export default function Login() {
  const [mode, setMode] = useState<Mode>('login');
  const [plan, setPlan] = useState<'free' | 'pro'>('free');
  const shown = FEATURES.filter((f) => inPlan(f, plan));
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [adult, setAdult] = useState(false);
  const [busy, setBusy] = useState(false);
  const [iosHelp, setIosHelp] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const needsConsent = mode === 'signup';

  // Erros que chegam pelo link de retorno à app (Google, emails).
  useEffect(() => onAuthResult((e) => e && setMsg({ ok: false, text: e })), []);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (needsConsent && !adult) return setMsg({ ok: false, text: 'Confirma que tens 18 anos ou mais.' });
    setBusy(true);
    setMsg(null);
    const redirectTo = authRedirect();
    const res =
      mode === 'login'
        ? await supabase.auth.signInWithPassword({ email, password })
        : mode === 'signup'
          ? await supabase.auth.signUp({ email, password, options: { emailRedirectTo: redirectTo } })
          : mode === 'magic'
            ? await supabase.auth.signInWithOtp({ email, options: { emailRedirectTo: redirectTo } })
            : await supabase.auth.resetPasswordForEmail(email, { redirectTo });
    setBusy(false);
    if (res.error) return setMsg({ ok: false, text: res.error.message });
    if (mode === 'signup') setMsg({ ok: true, text: 'Conta criada. Confirma o email para entrar.' });
    if (mode === 'magic') setMsg({ ok: true, text: 'Enviámos-te um link de acesso por email.' });
    if (mode === 'reset') setMsg({ ok: true, text: 'Enviámos-te um email para repores a palavra-passe.' });
  }

  async function google() {
    if (!adult) return setMsg({ ok: false, text: 'Confirma que tens 18 anos ou mais.' });
    setMsg(null);
    if (isNative) {
      const e = await googleNative();
      if (e) setMsg({ ok: false, text: e });
      return;
    }
    await supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: window.location.origin } });
  }

  async function apple() {
    if (!adult) return setMsg({ ok: false, text: 'Confirma que tens 18 anos ou mais.' });
    setMsg(null);
    setBusy(true);
    const e = await appleNative();
    setBusy(false);
    if (e) setMsg({ ok: false, text: e });
  }

  return (
    <div className="min-h-screen bg-[radial-gradient(900px_500px_at_80%_-10%,rgba(245,179,0,0.10),transparent)] pb-[env(safe-area-inset-bottom)] pt-[env(safe-area-inset-top)]">
      <div className="mx-auto grid max-w-[calc(21.6rem_+_70%)] gap-8 px-4 py-10 lg:grid-cols-[1.1fr_0.9fr] lg:grid-rows-[auto_1fr] lg:gap-x-10 lg:gap-y-10 lg:py-20">
        {/* Telemóvel: título → login → funcionalidades. Computador: título e funcionalidades à esquerda, login à direita. */}
        <header className="lg:col-start-1 lg:row-start-1 lg:flex lg:items-center lg:justify-between lg:gap-8">
          <div className="min-w-0">
            <div className="flex items-center gap-4">
              {/* Telemóvel/tablet: símbolo ao lado do nome. Computador: vai em grande para a direita do título. */}
              <img
                src="/epc-logo.png"
                alt=""
                width={183}
                height={160}
                className="h-24 w-auto shrink-0 drop-shadow-[0_6px_28px_rgba(245,179,0,0.28)] sm:h-32 lg:hidden"
              />
              <div>
                <p className="text-3xl font-extrabold tracking-tight sm:text-4xl">
                  E<span className="text-amber">PC</span>
                </p>
                <p className="mt-0.5 text-[11px] font-semibold uppercase tracking-[0.2em] text-dim">El Pedrito Company</p>
              </div>
            </div>
            <h1 className="mt-8 text-4xl font-extrabold leading-tight tracking-tight sm:text-5xl">
              Aposta com números,
              <br />
              <span className="text-amber">não com palpites.</span>
            </h1>
            <p className="mt-4 max-w-lg text-sub">
              A tua banca organizada, estatística dos jogos e alertas ao vivo — num só sítio, em qualquer dispositivo.
            </p>
          </div>
          <img
            src="/epc-logo.png"
            alt="EPC — El Pedrito Company"
            width={366}
            height={320}
            className="hidden h-auto w-[min(17rem,30%)] shrink-0 drop-shadow-[0_10px_48px_rgba(245,179,0,0.30)] lg:block xl:w-72"
          />
        </header>

        <section aria-label="Funcionalidades" className="order-last lg:order-none lg:col-start-1 lg:row-start-2">
          <div role="tablist" aria-label="Plano" className="mb-3 inline-flex gap-1 rounded-xl border border-line bg-white/[0.02] p-1 text-sm font-semibold">
            {(
              [
                ['free', 'Gratuito'],
                ['pro', 'Pro'],
              ] as const
            ).map(([v, label]) => (
              <button
                key={v}
                type="button"
                role="tab"
                aria-selected={plan === v}
                onClick={() => setPlan(v)}
                className={`flex min-h-[40px] items-center gap-1.5 rounded-lg px-4 transition-colors ${plan === v ? (v === 'pro' ? 'bg-amber text-black' : 'bg-white/10 text-white') : 'text-sub hover:text-white'}`}
              >
                {label}
                <span className={`nums rounded px-1.5 text-[11px] ${plan === v ? 'bg-black/15' : 'bg-white/[0.06]'}`}>{FEATURES.filter((f) => inPlan(f, v)).length}</span>
              </button>
            ))}
          </div>
          <p className="mb-3 text-xs text-dim">
            {plan === 'free' ? 'Tudo isto sem pagar nada: basta criar conta.' : 'Com uma subscrição PRO, MASTER ou ELITE (mensal, cancelas quando quiseres).'}
          </p>
          <div role="tabpanel" className="grid gap-3 sm:grid-cols-2">
            {shown.map((f) => (
              <div key={f.title} className="card p-4">
                <div className="flex items-center gap-2">
                  <span className="text-lg">{f.icon}</span>
                  <span className="font-semibold">{f.title}</span>
                  {f.pro && <PlanBadge plan={f.plan ?? 'pro'} className="ml-auto rounded px-1.5 py-0.5 text-[10px]" />}
                </div>
                <p className="mt-1.5 text-sm text-sub">{f.text}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="card h-fit p-6 sm:p-8 lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:self-start">
          <div className="mb-6 grid grid-cols-2 rounded-xl bg-ink p-1 text-sm font-semibold">
            {(['login', 'signup'] as const).map((m) => (
              <button
                key={m}
                onClick={() => (setMode(m), setMsg(null))}
                className={`rounded-lg py-2 ${mode === m || (m === 'login' && (mode === 'magic' || mode === 'reset')) ? 'bg-card text-fg' : 'text-sub'}`}
              >
                {m === 'login' ? 'Entrar' : 'Criar conta'}
              </button>
            ))}
          </div>

          <label className="mb-5 flex items-start gap-2.5 text-xs text-sub">
            <input type="checkbox" checked={adult} onChange={(e) => setAdult(e.target.checked)} className="mt-0.5 accent-amber" />
            <span>
              Confirmo que tenho 18 anos ou mais e aceito os{' '}
              <Link to="/privacidade" className="text-fg underline underline-offset-2 hover:text-amber">
                Termos e a Política de Privacidade
              </Link>
              .
            </span>
          </label>

          {isIOSApp && (
            <button onClick={apple} disabled={busy} className="btn-apple mb-2.5 w-full">
              <AppleIcon /> Continuar com a Apple
            </button>
          )}
          <button onClick={google} className="btn-ghost min-h-[44px] w-full">
            <GoogleIcon /> Continuar com Google
          </button>
          <div className="my-5 flex items-center gap-3 text-xs text-dim">
            <div className="h-px flex-1 bg-line" /> ou com email <div className="h-px flex-1 bg-line" />
          </div>

          <form onSubmit={submit} className="space-y-3">
            <input className="input" type="email" required placeholder="email@exemplo.com" value={email} onChange={(e) => setEmail(e.target.value)} />
            {(mode === 'login' || mode === 'signup') && (
              <input className="input" type="password" required minLength={6} placeholder="Palavra-passe" value={password} onChange={(e) => setPassword(e.target.value)} />
            )}
            <button className="btn-primary w-full" disabled={busy}>
              {busy ? 'Um momento…' : { login: 'Entrar', signup: 'Criar conta', magic: 'Enviar link', reset: 'Repor palavra-passe' }[mode]}
            </button>
          </form>

          {msg && <p className={`mt-3 text-sm ${msg.ok ? 'text-win' : 'text-loss'}`}>{msg.text}</p>}

          <div className="mt-5 flex justify-between text-xs text-sub">
            <button onClick={() => setMode(mode === 'magic' ? 'login' : 'magic')} className="hover:text-amber">
              {mode === 'magic' ? 'Usar palavra-passe' : 'Entrar com link por email'}
            </button>
            <button onClick={() => setMode('reset')} className="hover:text-amber">
              Esqueci-me da palavra-passe
            </button>
          </div>
          {!isNative && !installed() && (
            <div className="mt-6 border-t border-line pt-4">
              <p className="text-xs text-sub">Também há app (grátis):</p>
              <div className="mt-2 grid grid-cols-2 gap-2">
                <a href={APK_URL} download="EPC.apk" className="btn-ghost min-h-[44px] text-sm">
                  <Icon name="download" className="h-4 w-4" /> Android
                </a>
                <button type="button" onClick={() => setIosHelp(true)} className="btn-ghost min-h-[44px] text-sm" aria-haspopup="dialog">
                  <Icon name="addSquare" className="h-4 w-4" /> iPhone
                </button>
              </div>
            </div>
          )}
          {iosHelp && <InstallSheet show="ios" onClose={() => setIosHelp(false)} />}
          <p className="mt-3 text-xs text-dim">
            A gestão de banca é grátis para sempre. A EPC Analytics não é uma casa de apostas e não processa apostas. +18
          </p>
        </section>
      </div>
    </div>
  );
}

function AppleIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
      <path d="M16.37 12.6c-.02-2.3 1.88-3.4 1.96-3.46-1.07-1.56-2.73-1.78-3.32-1.8-1.41-.14-2.76.83-3.47.83-.72 0-1.82-.81-2.99-.79-1.54.02-2.96.9-3.75 2.27-1.6 2.78-.41 6.89 1.15 9.14.76 1.1 1.67 2.34 2.86 2.3 1.15-.05 1.58-.74 2.97-.74 1.38 0 1.78.74 2.99.72 1.24-.02 2.02-1.12 2.77-2.23.87-1.28 1.23-2.52 1.25-2.58-.03-.01-2.4-.92-2.42-3.66zM14.1 5.86c.63-.77 1.06-1.83.94-2.89-.91.04-2.01.61-2.67 1.37-.58.67-1.1 1.76-.96 2.8 1.02.08 2.06-.52 2.69-1.28z" />
    </svg>
  );
}

function GoogleIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 48 48" aria-hidden>
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
  );
}
