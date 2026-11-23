import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';

const GAP = 32; // espaço entre o fim do texto e a repetição (px)
const SPEED = 28; // px por segundo

/**
 * Texto numa só linha. Se não couber, em vez de cortar com reticências desliza em contínuo, como o rodapé de um noticiário
 * (pára com o rato por cima; com "reduzir movimento" fica parado e esbatido na ponta).
 */
export function Ticker({ children, className = '' }: { children: ReactNode; className?: string }) {
  const box = useRef<HTMLSpanElement>(null);
  const text = useRef<HTMLSpanElement>(null);
  const [width, setWidth] = useState(0); // largura do texto quando não cabe; 0 = cabe

  useLayoutEffect(() => {
    const b = box.current;
    const t = text.current;
    if (!b || !t) return;
    const check = () => {
      const w = t.scrollWidth - (t.dataset.pad ? GAP : 0);
      setWidth(w > b.clientWidth + 1 ? w : 0);
    };
    check();
    const ro = new ResizeObserver(check);
    ro.observe(b);
    return () => ro.disconnect();
  }, [children]);

  const run = width > 0;
  return (
    <span
      ref={box}
      className={`ticker min-w-0 overflow-hidden whitespace-nowrap ${className}`}
      data-run={run ? '' : undefined}
      style={run ? ({ '--ticker-d': `${((width + GAP) / SPEED).toFixed(1)}s` } as CSSProperties) : undefined}
    >
      <span className="ticker-track inline-flex">
        <span ref={text} data-pad={run ? '' : undefined} style={run ? { paddingRight: GAP } : undefined}>
          {children}
        </span>
        {run && (
          <span aria-hidden className="ticker-copy" style={{ paddingRight: GAP }}>
            {children}
          </span>
        )}
      </span>
    </span>
  );
}
