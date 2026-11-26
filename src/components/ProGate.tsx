import { useState, type ReactNode } from 'react';
import { Link, Navigate, useLocation } from 'react-router-dom';
import { useData } from '../context/DataContext';
import { canPurchase } from '../lib/native';
import { planRank } from '../lib/types';
import { Icon } from './Icon';
import { Tutorial } from './PageTutorial';
import { guideFor } from './pageGuides';

/** `min`: plano mínimo (1 PRO, 2 MASTER, 3 ELITE). */
export function ProGate({ title, hint, min = 1, children }: { title: string; hint: string; min?: 1 | 2 | 3; children: ReactNode }) {
  const { profile } = useData();
  const { pathname } = useLocation();
  const [help, setHelp] = useState(false);
  if (planRank(profile) >= min) return <>{children}</>;
  const guide = guideFor(pathname);
  const need = min === 3 ? 'ELITE' : min === 2 ? 'MASTER' : 'PRO';
  return (
    <div className="mx-auto max-w-xl py-12">
      <div className="card relative overflow-hidden px-6 py-12 text-center">
        <div className="pointer-events-none absolute inset-x-0 -top-24 mx-auto h-48 w-72 rounded-full bg-amber/15 blur-3xl" />
        <span className="relative mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-gradient-to-br from-amber/30 to-amber/5 text-amber ring-1 ring-inset ring-amber/30">
          <Icon name="lock" className="h-6 w-6" />
        </span>
        <span className="relative mt-5 inline-flex rounded-full bg-amber-soft px-3 py-1 text-[11px] font-bold tracking-wider text-amber">{min === 3 ? 'SÓ NO PLANO ELITE' : min === 2 ? 'PLANOS MASTER E ELITE' : 'PLANOS PRO, MASTER E ELITE'}</span>
        <h1 className="relative mt-3 text-2xl font-extrabold tracking-tight">{title}</h1>
        <p className="relative mx-auto mt-2 max-w-sm text-sub">{hint}</p>
        <div className="relative mt-8 flex flex-col items-center justify-center gap-2 sm:flex-row">
          {canPurchase ? (
            <Link to="/pro" className="btn-primary min-h-[48px] px-6">
              <Icon name="crown" className="h-4 w-4" /> Ver planos
            </Link>
          ) : (
            <p className="text-sm text-dim">Disponível para contas {need}{min < 3 ? ' ou superior' : ''}.</p>
          )}
          {guide && (
            <button type="button" onClick={() => setHelp(true)} className="btn-ghost min-h-[48px] px-5">
              <Icon name="book" className="h-4 w-4" /> Ver como funciona
            </button>
          )}
        </div>
      </div>
      {help && guide && <Tutorial guide={guide} onClose={() => setHelp(false)} />}
    </div>
  );
}

/** Páginas internas: só administradores (os outros vão para o início). */
export function AdminGate({ children }: { children: ReactNode }) {
  const { profile, loading } = useData();
  if (loading && !profile) return null;
  if (!profile?.is_admin) return <Navigate to="/" replace />;
  return <>{children}</>;
}
