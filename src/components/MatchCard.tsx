import type { ReactNode } from 'react';
import { kickoff, type Fixture } from '../lib/football';
import { ColumnsPicker, type Cols } from './Columns';
import { FavStar } from './FavStar';
import { Icon, type IconName } from './Icon';
import { Crest } from './LogoSelect';

/** Cabeçalho comum dos cards de jogo (Previsões, Value Bets, Planeamento Live): data, equipas e um extra por equipa. */
export function MatchHead({ f, onOpen, aside, league }: { f: Fixture; onOpen: () => void; aside?: (s: 'home' | 'away') => ReactNode; league?: boolean }) {
  return (
    <button onClick={onOpen} className="group w-full rounded-lg text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber">
      <p className="flex min-w-0 items-center gap-1.5 text-xs text-dim">
        {league ? (
          <>
            <Crest src={f.league.logo} size="xs" />
            <span className="min-w-0 truncate">{f.league.name}</span>
            <span aria-hidden>·</span>
          </>
        ) : (
          <Icon name="clock" className="h-3.5 w-3.5 shrink-0" />
        )}
        <span className="shrink-0 capitalize">{new Date(f.fixture.date).toLocaleDateString('pt-PT', { weekday: 'short', day: '2-digit', month: '2-digit' })}</span>
        <span className="nums shrink-0 font-semibold text-sub">{kickoff(f)}</span>
        <FavStar kind="fixture" id={f.fixture.id} name={`${f.teams.home.name} vs ${f.teams.away.name}`} logo={f.league.logo} size="xs" className="-my-1 ml-auto" />
        <Icon name="chevronRight" className="h-4 w-4 shrink-0 opacity-0 transition-opacity group-hover:opacity-100" />
      </p>
      <div className="mt-3 space-y-2">
        {(['home', 'away'] as const).map((s) => (
          <p key={s} className="flex items-center gap-2.5 text-sm font-semibold">
            <Crest src={f.teams[s].logo} size="sm" />
            <span className="min-w-0 truncate">{f.teams[s].name}</span>
            <FavStar kind="team" id={f.teams[s].id} name={f.teams[s].name} logo={f.teams[s].logo} size="xs" className="-my-1" />
            <span className="flex-1" />
            {aside?.(s)}
          </p>
        ))}
      </div>
    </button>
  );
}

/** Card de filtros comum: barra de cima (período, favoritos… e cards por linha) e controlos da página por baixo. */
export function FilterCard({ top, cols, onCols, children, footer }: { top: ReactNode; cols?: Cols; onCols?: (n: Cols) => void; children?: ReactNode; footer?: ReactNode }) {
  return (
    <div className="card overflow-hidden">
      <div className={`flex flex-wrap items-center gap-3 px-4 py-3 sm:px-5 ${children || footer ? 'border-b border-line' : ''}`}>
        {top}
        {cols && onCols && (
          <span className="ml-auto">
            <ColumnsPicker value={cols} onChange={onCols} />
          </span>
        )}
      </div>
      {children}
      {footer && <div className="flex flex-wrap items-center gap-2 border-t border-line bg-white/[0.015] px-4 py-3 sm:px-5">{footer}</div>}
    </div>
  );
}

/** Resumo em pílula por cima da grelha (nº de jogos, médias, melhor valor…). */
export function InfoPill({ icon, label, value, tone = 'text-fg' }: { icon: IconName; label: string; value: ReactNode; tone?: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-white/[0.02] px-3 py-1.5 text-sub">
      <Icon name={icon} className="h-3.5 w-3.5" />
      {label}
      <span className={`nums font-semibold ${tone}`}>{value}</span>
    </span>
  );
}
