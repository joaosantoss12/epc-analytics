import type { ReactNode } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { useData } from '../context/DataContext';
import { canPurchase } from '../lib/native';
import { isPro } from '../lib/types';
import { Icon } from './Icon';

export function ProGate({ title, hint, children }: { title: string; hint: string; children: ReactNode }) {
  const { profile } = useData();
  if (isPro(profile)) return <>{children}</>;
  return (
    <div className="mx-auto max-w-xl py-12">
      <div className="card relative overflow-hidden px-6 py-12 text-center">
        <div className="pointer-events-none absolute inset-x-0 -top-24 mx-auto h-48 w-72 rounded-full bg-amber/15 blur-3xl" />
        <span className="relative mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-gradient-to-br from-amber/30 to-amber/5 text-amber ring-1 ring-inset ring-amber/30">
          <Icon name="lock" className="h-6 w-6" />
        </span>
        <span className="relative mt-5 inline-flex rounded-full bg-amber-soft px-3 py-1 text-[11px] font-bold tracking-wider text-amber">FERRAMENTA PRO</span>
        <h1 className="relative mt-3 text-2xl font-extrabold tracking-tight">{title}</h1>
        <p className="relative mx-auto mt-2 max-w-sm text-sub">{hint}</p>
        {canPurchase ? (
          <Link to="/pro" className="btn-primary relative mt-8 min-h-[48px] px-6">
            <Icon name="crown" className="h-4 w-4" /> Ver planos PRO
          </Link>
        ) : (
          <p className="relative mt-8 text-sm text-dim">Disponível para contas PRO.</p>
        )}
      </div>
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
