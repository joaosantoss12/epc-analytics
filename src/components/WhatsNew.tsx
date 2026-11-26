// Modal "Novidades": ao entrar, mostra o que saiu desde a última vez que o utilizador o fechou. Depois de fechado,
// essas não voltam; quando houver novas, aparecem só as novas.
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useData } from '../context/DataContext';
import { chatUi } from '../lib/chat';
import { markUpdatesSeen, unseenUpdates, type AppUpdate } from '../lib/updates';
import { Icon } from './Icon';
import { Modal } from './Modal';

const fmtDay = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString('pt-PT', { day: 'numeric', month: 'long' });

export function WhatsNew() {
  const { profile } = useData();
  const navigate = useNavigate();
  const [items, setItems] = useState<AppUpdate[] | null>(null);

  useEffect(() => {
    if (!profile || items) return;
    const list = unseenUpdates();
    // Conta acabada de criar: não há "enquanto estiveste fora"; começa a contar a partir daqui.
    if (!profile.onboarded || !list.length) {
      markUpdatesSeen();
      setItems([]);
      return;
    }
    setItems(list);
  }, [profile, items]);

  if (!items?.length) return null;

  const close = () => {
    markUpdatesSeen();
    setItems([]);
  };
  const go = (u: AppUpdate) => {
    close();
    if (u.to === 'chat') chatUi.open();
    else if (u.to) navigate(u.to);
  };

  return (
    <Modal
      title="Novidades"
      heading={
        <>
          <Icon name="gift" className="h-5 w-5 shrink-0 text-amber" />
          <h2 className="truncate font-bold">Novidades desde a última visita</h2>
        </>
      }
      onClose={close}
      wide
    >
      <div className="space-y-2.5 p-5">
        <p className="text-sm text-sub">
          {items.length === 1 ? 'Há 1 novidade' : `Há ${items.length} novidades`} desde que cá estiveste.
        </p>
        <ul className="grid gap-2.5 sm:grid-cols-2">
          {items.map((u) => (
            <li key={u.id} className="flex flex-col gap-2 rounded-xl border border-line bg-white/[0.02] p-3.5">
              <div className="flex items-start gap-3">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg border border-amber/30 bg-amber/10 text-amber">
                  <Icon name={u.icon} className="h-[18px] w-[18px]" />
                </span>
                <div className="min-w-0">
                  <p className="font-bold leading-snug">{u.title}</p>
                  <p className="text-[11px] text-dim">{fmtDay(u.date)}</p>
                </div>
              </div>
              <p className="text-sm leading-relaxed text-sub">
                {u.body}
                {u.hintIcon && (
                  <span className="ml-1.5 inline-grid h-6 w-6 place-items-center rounded-full border border-line align-middle text-fg" aria-label="ícone">
                    <Icon name={u.hintIcon} className="h-3.5 w-3.5" />
                  </span>
                )}
              </p>
              {u.to && (
                <button type="button" onClick={() => go(u)} className="mt-auto inline-flex min-h-[36px] items-center gap-1 self-start rounded-lg px-2 text-sm font-semibold text-amber hover:bg-amber/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber">
                  Ver <Icon name="external" className="h-3.5 w-3.5" />
                </button>
              )}
            </li>
          ))}
        </ul>
      </div>
      <div className="sticky bottom-0 flex justify-end border-t border-line bg-panel px-5 py-3">
        <button type="button" onClick={close} className="btn-primary min-h-[44px] px-5">
          Percebi
        </button>
      </div>
    </Modal>
  );
}
