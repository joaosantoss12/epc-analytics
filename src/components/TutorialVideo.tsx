// Vídeo tutorial da app no topo do Início. Começa sozinho e tenta com som; os browsers só deixam tocar com som
// depois de a pessoa mexer na página, por isso, se o som for bloqueado, toca sem som e mostra "Ligar o som".
import { useEffect, useRef, useState } from 'react';
import { Icon } from './Icon';

export function TutorialVideo() {
  const ref = useRef<HTMLVideoElement>(null);
  const [muted, setMuted] = useState(false);

  useEffect(() => {
    const v = ref.current;
    if (!v) return;
    v.muted = false;
    v.play().catch(() => {
      v.muted = true;
      setMuted(true);
      v.play().catch(() => null);
    });
  }, []);

  const unmute = () => {
    const v = ref.current;
    if (!v) return;
    v.muted = false;
    v.volume = 1;
    setMuted(false);
    if (v.paused) v.play().catch(() => null);
  };

  return (
    <section aria-label="Vídeo tutorial da app" className="card relative overflow-hidden p-0">
      <video
        ref={ref}
        src="/video/tutorial.mp4"
        poster="/video/tutorial-poster.jpg"
        controls
        autoPlay
        playsInline
        preload="auto"
        onVolumeChange={(e) => setMuted(e.currentTarget.muted)}
        className="block aspect-video w-full bg-black"
      >
        O teu browser não consegue mostrar este vídeo.
      </video>
      {muted && (
        <button
          type="button"
          onClick={unmute}
          className="btn-primary absolute left-3 top-3 min-h-[44px] px-4 shadow-lg"
        >
          <Icon name="volume" className="h-4 w-4" /> Ligar o som
        </button>
      )}
    </section>
  );
}
