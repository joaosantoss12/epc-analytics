import { useState } from 'react';
import { Icon, type IconName } from './Icon';

/** Sites da família El Pedrito (abrem noutra tab). */
export const OTHER_LINKS: { label: string; hint: string; href: string; icon: IconName }[] = [
  { label: 'VIP do Pedrito', hint: 'Grupo VIP no Telegram', href: 'https://www.vipedrito.com', icon: 'crown' },
  { label: 'Apostas premium', hint: 'Compra as apostas do dia', href: 'https://elpedritoapostas.vercel.app', icon: 'ticket' },
  { label: 'Tipster do Pedrito', hint: 'Apostas do tipster', href: 'https://tipsterbuybet.vercel.app', icon: 'target' },
  { label: 'Planilhas', hint: 'Resultados das apostas', href: 'https://www.elpedritohub.com', icon: 'chart' },
  { label: 'El Pedrito Hub', hint: 'Área de membros', href: 'https://www.elpedritohub.com', icon: 'home' },
  { label: 'Twitch & Reels', hint: 'Lives e vídeos', href: 'https://twitch-el-pedrito.vercel.app', icon: 'tv' },
];

const KEY = 'stakely:other-links';

/** Bloco "Outros links" do menu: aberto por defeito, encolhe e lembra a escolha neste browser. */
export function OtherLinks({ compact = false }: { compact?: boolean }) {
  const [open, setOpen] = useState(() => {
    try {
      return localStorage.getItem(KEY) !== '0';
    } catch {
      return true;
    }
  });
  const toggle = () => {
    setOpen((o) => {
      try {
        localStorage.setItem(KEY, o ? '0' : '1');
      } catch {
        /* sem armazenamento */
      }
      return !o;
    });
  };

  return (
    <div className="mt-6">
      <button
        onClick={toggle}
        aria-expanded={open}
        aria-label={compact ? 'Outros links' : undefined}
        title={compact ? 'Outros links' : undefined}
        className={`flex min-h-[32px] w-full items-center gap-2 rounded-lg text-[11px] font-semibold uppercase tracking-wider text-dim transition-colors hover:text-sub focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber ${
          compact ? 'justify-center' : 'px-3'
        }`}
      >
        {!compact && 'Outros links'}
        <Icon name="chevronRight" className={`h-3.5 w-3.5 transition-transform ${compact ? '' : 'ml-auto'} ${open ? 'rotate-90' : ''}`} />
      </button>
      {open && (
        <ul className="mt-1 space-y-0.5">
          {OTHER_LINKS.map((l) => (
            <li key={l.label}>
              <a
                href={l.href}
                target="_blank"
                rel="noopener noreferrer"
                title={compact ? `${l.label} — ${l.hint}` : l.hint}
                aria-label={compact ? l.label : undefined}
                className={`group flex min-h-[40px] items-center gap-3 rounded-xl py-2 ${compact ? 'justify-center' : 'px-3'} text-sm font-medium text-sub transition-colors hover:bg-white/[0.04] hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber`}
              >
                <Icon name={l.icon} />
                <span className={compact ? 'sr-only' : 'min-w-0 flex-1 truncate'}>{l.label}</span>
                {!compact && <Icon name="external" className="h-3.5 w-3.5 text-dim opacity-0 transition-opacity group-hover:opacity-100" />}
              </a>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
