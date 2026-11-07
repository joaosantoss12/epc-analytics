import { competitionById, flagUrl } from '../lib/competitions';
import { Icon } from './Icon';

/** Bandeira pequena e país, discretos. Competições internacionais (sem bandeira) mostram um globo. */
export function Flag({ src, country, label = true, className = '' }: { src: string | null | undefined; country: string; label?: boolean; className?: string }) {
  return (
    <span className={`inline-flex shrink-0 items-center gap-1 text-[11px] font-medium text-dim ${className}`} title={country}>
      {src ? (
        <img src={src} alt="" loading="lazy" className="h-2.5 w-[15px] rounded-[2px] object-cover ring-1 ring-white/10" />
      ) : (
        <Icon name="globe" className="h-3 w-3" />
      )}
      {label ? country : <span className="sr-only">{country}</span>}
    </span>
  );
}

/** Bandeira de uma competição do catálogo, pelo ID da API. */
export function LeagueFlag({ id, label = true, className }: { id: number | null | undefined; label?: boolean; className?: string }) {
  const c = id != null ? competitionById(id) : undefined;
  return c ? <Flag src={flagUrl(c.flag)} country={c.country} label={label} className={className} /> : null;
}
