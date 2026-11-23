/** Marca da app: o símbolo da EPC e o nome. */
export function Logo({ size = 'md', compact = false }: { size?: 'md' | 'lg'; compact?: boolean }) {
  const box = size === 'lg' ? 'h-10' : 'h-8';
  return (
    <div className="flex items-center gap-2.5">
      <img src="/epc-logo-96.png" alt="" className={`${box} w-auto shrink-0`} />
      <span className={`${compact ? 'sr-only' : ''} font-extrabold tracking-tight ${size === 'lg' ? 'text-2xl' : 'text-lg'}`}>
        E<span className="text-amber">PC</span>
      </span>
    </div>
  );
}
