import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useData } from '../context/DataContext';
import { canPurchase } from '../lib/native';
import { PLAN_NAME } from '../lib/types';
import { Icon } from './Icon';
import { Modal } from './Modal';

const DAY = 86400000;
const seenKey = (id: string, until: string) => `stakely:plan-ended:${id}:${until}`;
function seen(k: string) {
  try {
    return localStorage.getItem(k) === '1';
  } catch {
    return false;
  }
}

/**
 * Aviso de fim do plano pago: aparece no momento em que acaba (mesmo a navegar) ou na próxima vez que a pessoa abre
 * a app, uma só vez por plano. O corte do acesso em si é feito pelo DataContext (relê o perfil quando o plano acaba).
 */
export function PlanEnded() {
  const { profile } = useData();
  const nav = useNavigate();
  const [, tick] = useState(0);
  const [closed, setClosed] = useState<string | null>(null);

  const until = profile?.pro_until;
  const end = until ? new Date(until).getTime() : 0;
  // Subscrição que renova: dá 2 minutos ao Stripe para mandar o novo período antes de dizer que acabou.
  const renewing = Boolean(profile?.stripe_customer_id && !profile?.pro_cancel_at);
  const showAt = end + (renewing ? 2 * 60000 : 0);

  useEffect(() => {
    if (!end) return;
    const ms = showAt - Date.now();
    if (ms <= 0 || ms > 2 ** 31 - 1) return;
    const t = setTimeout(() => tick((n) => n + 1), ms + 500);
    return () => clearTimeout(t);
  }, [end, showAt]);

  if (!profile?.onboarded || !until || profile.is_admin) return null;
  const now = Date.now();
  // Só planos que acabaram nos últimos 30 dias (quem já não tem plano há muito tempo não precisa do aviso).
  if (now < showAt || now - end > 30 * DAY) return null;
  const key = seenKey(profile.id, until);
  if (closed === key || seen(key)) return null;

  // Dias grátis das contas novas: o plano acaba exatamente N dias depois de a conta ser criada.
  const created = profile.created_at ? new Date(profile.created_at).getTime() : 0;
  const days = created ? Math.round((end - created) / DAY) : 0;
  const trial = !profile.stripe_customer_id && days >= 1 && Math.abs(end - created - days * DAY) < 10 * 60000;
  const plan = PLAN_NAME[profile.pro_plan ?? 'elite'];

  function close(go?: boolean) {
    try {
      localStorage.setItem(key, '1');
    } catch {
      /* armazenamento indisponível */
    }
    setClosed(key);
    if (go) nav('/pro');
  }

  return (
    <Modal title="O teu plano terminou" onClose={() => close()}>
      <div className="space-y-4 text-center">
        <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-gradient-to-br from-amber/30 to-amber/5 text-amber ring-1 ring-inset ring-amber/30">
          <Icon name="crown" className="h-6 w-6" />
        </span>
        <p className="text-lg font-bold leading-snug">
          {trial ? `Os teus ${days} ${days === 1 ? 'dia' : 'dias'} com o serviço premium (${plan}) acabaram!` : `O teu plano ${plan} terminou.`}
        </p>
        <p className="text-sm text-sub">
          {canPurchase
            ? 'Aproveita a promoção da aplicação e continua a explorar o que de melhor a aplicação tem.'
            : 'Continua a explorar a aplicação no plano gratuito.'}
        </p>
        <div className="flex flex-col gap-2 pt-1 sm:flex-row sm:justify-center">
          {canPurchase && (
            <button type="button" className="btn-primary min-h-[48px] px-6" onClick={() => close(true)}>
              <Icon name="gift" className="h-4 w-4" /> Ver a promoção
            </button>
          )}
          <button type="button" className="btn-ghost min-h-[48px]" onClick={() => close()}>
            Continuar no gratuito
          </button>
        </div>
      </div>
    </Modal>
  );
}
