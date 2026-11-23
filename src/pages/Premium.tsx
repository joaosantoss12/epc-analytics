import { Navigate } from 'react-router-dom';
import { Icon } from '../components/Icon';
import { PageHeader } from '../components/ui';
import { canPurchase } from '../lib/native';

/** Apostas Premium EPC: página principal das apostas premium do dia (conteúdo ainda por lançar). */
export default function Premium() {
  if (!canPurchase) return <Navigate to="/" replace />;
  return (
    <div className="mx-auto max-w-[calc(19.2rem_+_70%)] space-y-6">
      <PageHeader icon="ticket" title="Apostas Premium EPC" subtitle="As apostas premium do dia, escolhidas e explicadas pela equipa EPC." />
      <div className="card relative overflow-hidden px-6 py-14 text-center">
        <div className="pointer-events-none absolute inset-x-0 -top-16 mx-auto h-48 w-[30rem] max-w-full rounded-full bg-amber/10 blur-3xl" />
        <span className="relative mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-gradient-to-br from-amber/30 to-amber/5 text-amber ring-1 ring-inset ring-amber/30">
          <Icon name="ticket" className="h-6 w-6" />
        </span>
        <p className="relative mt-5 inline-flex items-center gap-1.5 rounded-full bg-amber-soft px-3 py-1 text-xs font-bold tracking-wider text-amber ring-1 ring-inset ring-amber/25">
          <Icon name="clock" className="h-3.5 w-3.5" /> EM BREVE
        </p>
        <h2 className="relative mt-4 text-2xl font-extrabold tracking-tight sm:text-3xl">As apostas premium estão quase a chegar</h2>
        <p className="relative mx-auto mt-3 max-w-lg text-sub">
          Todos os dias, as melhores entradas da equipa EPC com a análise por trás de cada uma. Enquanto isso, junta-te ao grupo grátis no Telegram.
        </p>
        <a href="https://t.me/+JmHiwEn_RLw5MTlk" target="_blank" rel="noopener noreferrer" className="btn-primary relative mt-6 inline-flex min-h-[48px]">
          <Icon name="send" className="h-4 w-4" /> Grupo Grátis EPC
        </a>
      </div>
    </div>
  );
}
