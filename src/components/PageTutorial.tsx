// Tutorial de cada página: abre sozinho sempre que se entra na página até se marcar "Não voltar a mostrar";
// o botão "?" ao lado do título abre-o sempre.
import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { Figure, Steps } from './Guide';
import { Icon } from './Icon';
import { Modal } from './Modal';
import { TutorialVideo } from './TutorialVideo';
import { guideFor, type PageGuide } from './pageGuides';
import { UPDATES_SEEN_EVENT, updatesPending } from '../lib/updates';

const offKey = (id: string) => `stakely:guide-off:${id}`;
const get = (s: Storage, k: string) => {
  try {
    return s.getItem(k);
  } catch {
    return null;
  }
};
const set = (s: Storage, k: string, v: string | null) => {
  try {
    if (v == null) s.removeItem(k);
    else s.setItem(k, v);
  } catch {
    // Sem armazenamento (modo privado): o tutorial só não fica lembrado.
  }
};

/** Página → entrada (location.key) em que o tutorial já foi fechado. Só se marca ao fechar, para um cabeçalho que
 *  remonta (carregamentos, portões de plano) não engolir a abertura automática. */
const closedOn = new Map<string, string>();

export function TutorialButton() {
  const { pathname, key } = useLocation();
  const guide = guideFor(pathname);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!guide || get(localStorage, offKey(guide.id)) || closedOn.get(guide.id) === key) return;
    // Primeiro as novidades; o tutorial abre quando esse modal fechar.
    if (!updatesPending()) return setOpen(true);
    const after = () => setOpen(true);
    window.addEventListener(UPDATES_SEEN_EVENT, after, { once: true });
    return () => window.removeEventListener(UPDATES_SEEN_EVENT, after);
  }, [guide, key]);

  const close = () => {
    if (guide) closedOn.set(guide.id, key);
    setOpen(false);
  };

  if (!guide) return null;
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        title={`Como funciona: ${guide.title}`}
        aria-label={`Abrir o tutorial de ${guide.title}`}
        className="grid h-8 w-8 shrink-0 place-items-center rounded-full border border-line text-sm font-bold text-sub transition-colors hover:border-amber/40 hover:text-amber focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber"
      >
        ?
      </button>
      {open && <Tutorial guide={guide} onClose={close} />}
    </>
  );
}

export function Tutorial({ guide, onClose }: { guide: PageGuide; onClose: () => void }) {
  const [video, setVideo] = useState(false);
  const [off, setOff] = useState(() => !!get(localStorage, offKey(guide.id)));
  const toggle = (v: boolean) => {
    setOff(v);
    set(localStorage, offKey(guide.id), v ? '1' : null);
  };
  return (
    <Modal
      title={`Como funciona: ${guide.title}`}
      heading={
        <>
          <Icon name={guide.icon} className="h-5 w-5 shrink-0 text-amber" />
          <h2 className="truncate font-bold">Como funciona: {guide.title}</h2>
        </>
      }
      onClose={onClose}
      wide
    >
      <div className="space-y-4 p-5">
        <p className="text-sm leading-relaxed text-fg">{guide.intro}</p>
        {video ? (
          <TutorialVideo />
        ) : (
          <button type="button" onClick={() => setVideo(true)} className="btn-ghost min-h-[44px] w-full sm:w-auto">
            <Icon name="play" className="h-4 w-4 text-amber" /> Ver vídeo explicativo
          </button>
        )}
        <Steps steps={guide.steps} />
        {guide.shots.map((s) => (
          <Figure key={s.src} s={s} />
        ))}
      </div>
      <div className="sticky bottom-0 flex flex-wrap items-center justify-between gap-3 border-t border-line bg-panel px-5 py-3">
        <label className="flex min-h-[44px] cursor-pointer items-center gap-2.5 text-sm text-sub">
          <input type="checkbox" className="h-4 w-4 accent-amber" checked={off} onChange={(e) => toggle(e.target.checked)} />
          Não voltar a mostrar
        </label>
        <button type="button" onClick={onClose} className="btn-primary min-h-[44px] px-5">
          Percebi
        </button>
      </div>
    </Modal>
  );
}
