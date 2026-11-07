import { Icon } from './Icon';

/** APK do Android (TWA gerada com o Bubblewrap, em STAKELY-ANDROID). */
export const APK_URL = '/stakely.apk';
const APK_SIZE = '1 MB';

type Platform = 'android' | 'ios' | 'other';

function platform(): Platform {
  const ua = navigator.userAgent;
  if (/android/i.test(ua)) return 'android';
  if (/iphone|ipad|ipod/i.test(ua) || (/macintosh/i.test(ua) && navigator.maxTouchPoints > 1)) return 'ios';
  return 'other';
}

/** Já a correr como app (APK, ou PWA no ecrã principal)? */
function installed() {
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
          <p className="text-sm text-sub">Estás a usar o Stakely como app neste dispositivo.</p>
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
      <a href={APK_URL} download="Stakely.apk" className={`${highlight ? 'btn-primary' : 'btn-ghost'} mt-3 min-h-[44px] w-full`}>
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

function IosSteps({ highlight }: { highlight: boolean }) {
  return (
    <div className="bg-card p-5">
      <p className="font-semibold">iPhone e iPad</p>
      {highlight && <p className="mt-1 text-xs text-dim">Tem de ser no Safari.</p>}
      <Steps
        items={[
          'Abre o Stakely no Safari.',
          'Toca em Partilhar (o quadrado com a seta para cima).',
          'Escolhe “Adicionar ao Ecrã Principal” e depois Adicionar.',
        ]}
      />
      <p className="mt-3 text-xs text-dim">As notificações no iPhone só funcionam com a app aberta a partir do ecrã principal (iOS 16.4 ou mais recente).</p>
    </div>
  );
}
