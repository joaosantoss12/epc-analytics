export function Logo({ size = 'md', compact = false }: { size?: 'md' | 'lg'; compact?: boolean }) {
  const box = size === 'lg' ? 'h-10 w-10' : 'h-8 w-8';
  return (
    <div className="flex items-center gap-2.5">
      <svg viewBox="0 0 64 64" className={box} aria-hidden>
        <rect x="0.75" y="0.75" width="62.5" height="62.5" rx="15" fill="#171E2E" stroke="rgba(255,255,255,0.08)" strokeWidth="1.5" />
        <rect x="13" y="35" width="10" height="16" rx="3" fill="#6B551A" />
        <rect x="27" y="25" width="10" height="26" rx="3" fill="#B0840C" />
        <rect x="41" y="13" width="10" height="38" rx="3" fill="#F5B300" />
      </svg>
      <span className={`${compact ? 'sr-only' : ''} font-extrabold tracking-tight ${size === 'lg' ? 'text-2xl' : 'text-lg'}`}>
        Stake<span className="text-amber">ly</span>
      </span>
    </div>
  );
}
