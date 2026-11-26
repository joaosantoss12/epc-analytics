import { useState, type ReactNode } from 'react';
import { isNative } from '../lib/native';
import { Ticker } from './Ticker';
import { Icon } from './Icon';
import { Modal } from './Modal';

/** APK do Android (TWA gerada com o Bubblewrap, em STAKELY-ANDROID). */
export const APK_URL = '/stakely.apk';
const APK_SIZE = '1 MB';

type Platform = 'android' | 'ios' | 'other';

export function platform(): Platform {
  const ua = navigator.userAgent;
  if (/android/i.test(ua)) return 'android';
  if (/iphone|ipad|ipod/i.test(ua) || (/macintosh/i.test(ua) && navigator.maxTouchPoints > 1)) return 'ios';
  return 'other';
}

/** Já a correr como app (APK, ou PWA no ecrã principal)? */
export function installed() {
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true ||
    document.referrer.startsWith('android-app://')
  );
}

/** Secção "Instalar app" das Definições: APK para Android, ecrã principal no iPhone. */
export function InstallApp() {
  const p = platform();
  if (installed())
    return (
      <section className="card flex items-center gap-3 p-5">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-win-soft text-win">
          <Icon name="check" className="h-[18px] w-[18px]" />
        </span>
        <div>
          <h2 className="font-bold">App instalada</h2>
          <p className="text-sm text-sub">Estás a usar a EPC Analytics como app neste dispositivo.</p>
        </div>
      </section>
    );

  const android = <AndroidSteps key="a" highlight={p === 'android'} />;
  const ios = <IosSteps key="i" highlight={p === 'ios'} />;
  return (
    <section className="card overflow-hidden">
      <header className="flex items-center gap-2.5 border-b border-line px-5 py-4">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-amber-soft text-amber">
          <Icon name="download" className="h-[18px] w-[18px]" />
        </span>
        <div>
          <h2 className="font-bold">Instalar app</h2>
          <p className="text-xs text-sub">Abre em ecrã inteiro, com ícone próprio e notificações. A conta e os dados são os mesmos do site.</p>
        </div>
      </header>
      <div className="grid gap-px bg-line sm:grid-cols-2">{p === 'ios' ? [ios, android] : [android, ios]}</div>
    </section>
  );
}

function Steps({ items }: { items: string[] }) {
  return (
    <ol className="mt-3 space-y-1.5 text-sm text-sub">
      {items.map((t, i) => (
        <li key={t} className="flex gap-2.5">
          <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-white/[0.06] text-[11px] font-bold tabular-nums text-fg">{i + 1}</span>
          <span>{t}</span>
        </li>
      ))}
    </ol>
  );
}

function AndroidSteps({ highlight }: { highlight: boolean }) {
  return (
    <div className="bg-card p-5">
      <p className="font-semibold">Android</p>
      <a href={APK_URL} download="EPC.apk" className={`${highlight ? 'btn-primary' : 'btn-ghost'} mt-3 min-h-[44px] w-full`}>
        <Icon name="download" className="h-4 w-4" /> Descarregar APK <span className="font-normal opacity-70">· {APK_SIZE}</span>
      </a>
      <Steps
        items={[
          'Abre o ficheiro descarregado (na notificação ou em Transferências).',
          'Se pedir, permite “Instalar apps desconhecidas” para o browser.',
          'Toca em Instalar.',
        ]}
      />
      <p className="mt-3 text-xs text-dim">Se o Play Protect avisar, é normal em apps fora da Play Store: “Mais detalhes” → “Instalar mesmo assim”.</p>
    </div>
  );
}

/** No iPhone só o Safari (e browsers recentes com menu Partilhar) adicionam ao ecrã principal; os browsers dentro de apps não. */
function iosInApp() {
  return /instagram|fban|fbav|fb_iab|line\/|tiktok|musical_ly|bytedance|snapchat|twitter|linkedinapp|gsa\//i.test(navigator.userAgent);
}

function CopyLink() {
  const [ok, setOk] = useState(false);
  return (
    <button
      type="button"
      className="btn-ghost mt-3 min-h-[44px] w-full"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(location.origin);
          setOk(true);
        } catch {
          window.prompt('Copia o link:', location.origin);
        }
      }}
    >
      <Icon name={ok ? 'check' : 'external'} className="h-4 w-4" /> {ok ? 'Link copiado — cola no Safari' : 'Copiar link para abrir no Safari'}
    </button>
  );
}

function IosSteps({ highlight }: { highlight: boolean }) {
  const inApp = highlight && iosInApp();
  return (
    <div className="bg-card p-5">
      <p className="font-semibold">iPhone e iPad</p>
      {inApp ? (
        <>
          <p className="mt-2 rounded-lg bg-amber-soft px-3 py-2 text-sm text-amber">Estás dentro de outra app. Abre a EPC Analytics no Safari para o poderes instalar.</p>
          <CopyLink />
        </>
      ) : (
        highlight && <p className="mt-1 text-xs text-dim">Faz isto no Safari.</p>
      )}
      <ol className="mt-3 space-y-2 text-sm text-sub">
        <IosStep n={1} icon="share">
          Toca em <b className="text-fg">Partilhar</b> na barra do Safari (em baixo no iPhone, em cima no iPad).
        </IosStep>
        <IosStep n={2} icon="addSquare">
          Desce e escolhe <b className="text-fg">Adicionar ao Ecrã Principal</b>.
        </IosStep>
        <IosStep n={3} icon="check">
          Toca em <b className="text-fg">Adicionar</b>. A EPC Analytics fica com ícone próprio no ecrã principal.
        </IosStep>
      </ol>
      <p className="mt-3 text-xs text-dim">As notificações no iPhone só funcionam com a app aberta a partir do ecrã principal (iOS 16.4 ou mais recente).</p>
    </div>
  );
}

function IosStep({ n, icon, children }: { n: number; icon: 'share' | 'addSquare' | 'check'; children: ReactNode }) {
  return (
    <li className="flex items-start gap-2.5">
      <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-white/[0.06] text-[11px] font-bold tabular-nums text-fg">{n}</span>
      <span className="flex-1">{children}</span>
      <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-white/[0.06] text-[#0a84ff]">
        <Icon name={icon} className="h-4 w-4" />
      </span>
    </li>
  );
}

/** Painel com as instruções (a plataforma atual primeiro). */
export function InstallSheet({ onClose, show }: { onClose: () => void; show?: Platform }) {
  const p = show ?? platform();
  const android = <AndroidSteps key="a" highlight={p === 'android'} />;
  const ios = <IosSteps key="i" highlight={p === 'ios'} />;
  const only = p === 'ios' ? [ios] : p === 'android' ? [android] : [android, ios];
  return (
    <Modal title="Instalar a app EPC Analytics" onClose={onClose}>
      <p className="-mt-1 mb-4 text-sm text-sub">Abre em ecrã inteiro, com ícone próprio e notificações. A conta e os dados são os mesmos do site.</p>
      <div className={`grid gap-px overflow-hidden rounded-xl border border-line bg-line ${only.length > 1 ? 'sm:grid-cols-2' : ''}`}>{only}</div>
      {p !== 'other' && (
        <p className="mt-3 text-center text-xs text-dim">{p === 'ios' ? 'Tens Android? A app também existe em APK nas Definições.' : 'Tens iPhone? Nas Definições explicamos como adicionar ao ecrã principal.'}</p>
      )}
    </Modal>
  );
}

/**
 * Botão "Instalar app" (só no browser, escondido quando já está instalada).
 * Android: descarrega o APK logo. iPhone/computador: abre o painel com os passos.
 */
export function InstallButton({
  variant,
  className,
  narrow,
}: {
  variant: 'header' | 'side' | 'inline';
  /** Classes do item do menu lateral (variant "side"). */
  className?: string;
  /** Menu lateral encolhido: só o ícone. */
  narrow?: boolean;
}) {
  const [open, setOpen] = useState(false);
  if (isNative || installed()) return null;
  const p = platform();
  const label = p === 'ios' ? 'Adicionar ao iPhone' : p === 'android' ? 'Descarregar app' : 'Instalar app';
  const cls = {
    header:
      'inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-amber-soft px-3 text-xs max-[419px]:px-2.5 font-semibold text-amber ring-1 ring-inset ring-amber/25 hover:bg-amber/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber',
    side: className ?? '',
    inline: 'font-semibold text-amber hover:underline',
  }[variant];
  const content =
    variant === 'inline' ? (
      label
    ) : (
      <>
        <Icon name="download" className={variant === 'header' ? 'h-4 w-4' : undefined} />{' '}
        {variant === 'side' && !narrow ? (
          <Ticker>{label}</Ticker>
        ) : (
          <span className={variant === 'side' ? 'sr-only' : variant === 'header' ? 'whitespace-nowrap max-[419px]:sr-only' : undefined}>{variant === 'header' ? 'Instalar app' : label}</span>
        )}
      </>
    );
  const title = narrow ? label : undefined;

  if (p === 'android')
    return (
      <a href={APK_URL} download="EPC.apk" className={cls} title={title} aria-label={`${label} (APK para Android)`}>
        {content}
      </a>
    );
  return (
    <>
      <button type="button" className={cls} title={title} onClick={() => setOpen(true)} aria-haspopup="dialog">
        {content}
      </button>
      {open && <InstallSheet onClose={() => setOpen(false)} />}
    </>
  );
}
