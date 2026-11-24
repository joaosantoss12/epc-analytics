/** Marca da app: o símbolo da EPC e o nome. `beta`: etiqueta de versão beta ao lado do nome (menu). */
export function Logo({ size = 'md', compact = false, beta = false }: { size?: 'md' | 'lg'; compact?: boolean; beta?: boolean }) {
  const box = size === 'lg' ? 'h-10' : 'h-8';
  return (
    <div className="flex items-center gap-2.5">
      <img src="/epc-logo-96.png" alt="" className={`${box} w-auto shrink-0`} />
      <span className={`${compact ? 'sr-only' : ''} font-extrabold tracking-tight ${size === 'lg' ? 'text-2xl' : 'text-lg'}`}>
        E<span className="text-amber">PC</span> <span className="font-semibold text-sub">Analytics</span>
      </span>
      {beta && !compact && (
        <span className="rounded-md border border-amber/40 bg-amber-soft px-1.5 py-0.5 text-[10px] font-bold uppercase leading-none tracking-wider text-amber" title="Versão beta">
          Beta
        </span>
      )}
    </div>
  );
}
