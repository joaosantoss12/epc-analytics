import { useEffect, useRef } from 'react';
import { useTheme, type Theme } from '../lib/theme';

/**
 * Decoração do tema sazonal. Tudo fica com pointer-events: none e aria-hidden, por isso nunca tapa cliques
 * nem é lido por leitores de ecrã. O cenário fica atrás do conteúdo (z -10); as partículas por cima, mas
 * pequenas e translúcidas, e abaixo da barra de topo, da navegação e dos modais.
 * Com "reduzir movimento" as partículas ficam paradas e o Pai Natal/morcegos não voam.
 */
export function Seasonal({ left = 0 }: { left?: number }) {
  const [, theme] = useTheme();
  if (theme === 'none') return null;
  return (
    <>
      <Scene theme={theme} left={left} />
      <Particles theme={theme} />
    </>
  );
}

/* ───────────────────────── Partículas (canvas) ───────────────────────── */

type P = { x: number; y: number; r: number; vy: number; vx: number; a: number; ph: number; c: string };

function Particles({ theme }: { theme: Theme }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const cv = ref.current;
    const ctx = cv?.getContext('2d');
    if (!cv || !ctx) return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const halloween = theme === 'halloween';
    let w = 0;
    let h = 0;
    let ps: P[] = [];
    let raf = 0;
    let last = 0;

    const make = (fresh: boolean): P => {
      if (halloween) {
        // Brasas a subir devagar, laranja e roxo.
        return {
          x: Math.random() * w,
          y: fresh ? Math.random() * h : h + 10,
          r: 0.8 + Math.random() * 1.8,
          vy: -(0.15 + Math.random() * 0.35),
          vx: 0,
          a: 0.25 + Math.random() * 0.45,
          ph: Math.random() * Math.PI * 2,
          c: Math.random() < 0.7 ? '249,115,22' : '167,139,250',
        };
      }
      const gold = theme === 'christmas' && Math.random() < 0.12;
      return {
        x: Math.random() * w,
        y: fresh ? Math.random() * h : -10,
        r: gold ? 1 + Math.random() * 1.2 : 0.9 + Math.random() * 2.3,
        vy: 0.25 + Math.random() * 0.6,
        vx: (Math.random() - 0.5) * 0.15,
        a: gold ? 0.7 : 0.3 + Math.random() * 0.5,
        ph: Math.random() * Math.PI * 2,
        c: gold ? '252,211,77' : '255,255,255',
      };
    };

    const size = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = window.innerWidth;
      h = window.innerHeight;
      cv.width = w * dpr;
      cv.height = h * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      // Densidade pela área, com teto: poucos flocos no telemóvel, nunca uma tempestade.
      const n = Math.round(Math.min(halloween ? 28 : 75, (w * h) / (halloween ? 40000 : 16000)));
      ps = Array.from({ length: n }, () => make(true));
    };

    const draw = (t: number) => {
      ctx.clearRect(0, 0, w, h);
      for (const p of ps) {
        const flicker = halloween ? 0.6 + 0.4 * Math.sin(t / 400 + p.ph) : 1;
        ctx.beginPath();
        ctx.fillStyle = `rgba(${p.c},${p.a * flicker})`;
        if (halloween) {
          ctx.shadowColor = `rgba(${p.c},0.8)`;
          ctx.shadowBlur = 6;
        }
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.shadowBlur = 0;
    };

    const step = (t: number) => {
      const dt = Math.min(3, last ? (t - last) / 16.7 : 1);
      last = t;
      for (let i = 0; i < ps.length; i++) {
        const p = ps[i];
        p.y += p.vy * dt;
        p.x += (p.vx + Math.sin(t / 1800 + p.ph) * (halloween ? 0.25 : 0.35)) * dt;
        if (p.y > h + 12 || p.y < -14 || p.x < -14 || p.x > w + 14) ps[i] = make(false);
      }
      draw(t);
      raf = requestAnimationFrame(step);
    };

    const start = () => {
      cancelAnimationFrame(raf);
      last = 0;
      if (reduce) draw(0);
      else raf = requestAnimationFrame(step);
    };
    const onVis = () => (document.hidden ? cancelAnimationFrame(raf) : start());
    const onResize = () => {
      size();
      start();
    };

    size();
    start();
    window.addEventListener('resize', onResize);
    document.addEventListener('visibilitychange', onVis);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', onResize);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [theme]);

  return <canvas ref={ref} aria-hidden className="pointer-events-none fixed inset-0 z-[25] h-full w-full" />;
}

/* ───────────────────────── Cenário de fundo (SVG) ───────────────────────── */

function Scene({ theme, left }: { theme: Theme; left: number }) {
  // No telemóvel o fundo começa acima da navegação inferior.
  const bottom = 'bottom-[calc(60px+env(safe-area-inset-bottom))] lg:bottom-0';
  const leftStyle = { left: left + 12 };
  // Atrás do conteúdo: chão, lua, luzes. À frente (mas pequenas, translúcidas e sem receber cliques): as figuras,
  // senão os cartões tapavam-nas. À direita no telemóvel fica o botão do chat, por isso lá só há figuras à esquerda.
  const back = 'season-scene pointer-events-none fixed inset-0 -z-10 overflow-hidden';
  const front = 'season-scene pointer-events-none fixed inset-0 z-[24] overflow-hidden';
  return (
    <>
      <div aria-hidden className={back}>
        {(theme === 'snow' || theme === 'christmas') && <Drifts className={`absolute inset-x-0 ${bottom} h-16 w-full lg:h-24`} />}
        {theme === 'halloween' && (
          <>
            <Moon className="absolute -top-6 right-6 h-40 w-40 opacity-70 lg:right-16 lg:h-56 lg:w-56" />
            <Web className="absolute right-0 top-0 hidden h-40 w-40 opacity-30 md:block" />
            <Hills className={`absolute inset-x-0 ${bottom} h-14 w-full lg:h-20`} />
          </>
        )}
      </div>
      <div aria-hidden className={front}>
        {theme === 'snow' && (
          <>
            <Snowman className={`absolute ${bottom} h-20 w-14 opacity-40 lg:h-28 lg:w-20 lg:opacity-50`} style={leftStyle} />
            <Pine className={`absolute right-44 ${bottom} hidden h-24 w-14 opacity-30 lg:block`} />
            <Snowman className={`absolute right-[5.5rem] ${bottom} hidden h-28 w-20 opacity-50 lg:block`} flip scarf="#38BDF8" />
          </>
        )}
        {theme === 'christmas' && (
          <>
            <Sweets className={`absolute ${bottom} h-14 w-24 opacity-40 lg:h-20 lg:w-32 lg:opacity-55`} style={leftStyle} />
            <Gifts className={`absolute right-44 ${bottom} hidden h-12 w-20 opacity-55 lg:block`} />
            <Tree className={`absolute right-[5.5rem] ${bottom} hidden h-32 w-20 opacity-60 lg:block`} />
            <Lights className="absolute inset-x-0 top-0 h-5 w-full opacity-60" />
            <div className="season-fly absolute top-[12%] w-[min(260px,50vw)] opacity-75">
              <Sleigh className="season-bob h-auto w-full" />
            </div>
          </>
        )}
        {theme === 'halloween' && (
          <>
            <Pumpkins className={`absolute ${bottom} h-12 w-24 opacity-50 lg:h-16 lg:w-32 lg:opacity-65`} style={leftStyle} />
            <Graves className={`absolute right-[5.5rem] ${bottom} hidden h-14 w-28 opacity-45 lg:block`} />
            <div className="season-float absolute bottom-28 right-6 hidden w-12 opacity-35 lg:block">
              <Ghost className="h-auto w-full" />
            </div>
            <div className="season-fly season-fly-bats absolute top-[18%] w-[min(160px,40vw)] opacity-60">
              <Bats className="h-auto w-full" />
            </div>
            <div className="season-spider absolute right-[8%] top-0 hidden w-4 opacity-50 sm:block">
              <Spider className="h-auto w-full" />
            </div>
          </>
        )}
      </div>
    </>
  );
}

type SvgProps = { className?: string; style?: React.CSSProperties };

function Drifts({ className }: SvgProps) {
  return (
    <svg className={className} viewBox="0 0 1200 100" preserveAspectRatio="none">
      <path d="M0 60 C150 30 260 70 420 48 S700 20 860 50 S1100 30 1200 46 V100 H0Z" fill="#E6EEF8" opacity=".1" />
      <path d="M0 78 C180 58 320 88 520 70 S860 56 1000 74 S1150 66 1200 70 V100 H0Z" fill="#E6EEF8" opacity=".16" />
    </svg>
  );
}

function Snowman({ className, style, flip, scarf = '#EF4444' }: SvgProps & { flip?: boolean; scarf?: string }) {
  return (
    <svg className={className} style={style} viewBox="0 0 120 170">
      <g transform={flip ? 'translate(120 0) scale(-1 1)' : undefined}>
        <ellipse cx="60" cy="164" rx="46" ry="5" fill="#000" opacity=".25" />
        {/* braços de galho */}
        <path d="M34 92 L8 74 M15 79 L10 70 M86 92 L110 70 M104 75 L112 76" stroke="#7C5A3A" strokeWidth="3" strokeLinecap="round" fill="none" />
        <circle cx="60" cy="130" r="34" fill="#EEF3FA" />
        <circle cx="60" cy="88" r="25" fill="#F5F8FC" />
        <circle cx="60" cy="52" r="19" fill="#FAFCFF" />
        <path d="M30 140 a34 34 0 0 0 60 6" stroke="#B9C6D8" strokeWidth="4" fill="none" opacity=".5" />
        {/* botões */}
        <circle cx="60" cy="80" r="2.6" fill="#1F2937" />
        <circle cx="60" cy="92" r="2.6" fill="#1F2937" />
        <circle cx="60" cy="122" r="3" fill="#1F2937" />
        {/* cara */}
        <circle cx="53" cy="48" r="2.4" fill="#111827" />
        <circle cx="67" cy="48" r="2.4" fill="#111827" />
        <path d="M60 54 L80 58 L60 58Z" fill="#F97316" />
        <path d="M52 61 q8 5 16 0" stroke="#111827" strokeWidth="2" strokeLinecap="round" fill="none" strokeDasharray="0.1 4" />
        {/* cachecol */}
        <path d="M40 68 q20 9 40 0 v7 q-20 9 -40 0Z" fill={scarf} />
        <path d="M70 72 l6 22 h-9 l-3 -20Z" fill={scarf} />
        {/* chapéu */}
        <rect x="40" y="31" width="40" height="5" rx="2" fill="#111827" />
        <rect x="46" y="10" width="28" height="23" rx="2" fill="#111827" />
        <rect x="46" y="26" width="28" height="4" fill={scarf} />
      </g>
    </svg>
  );
}

function Pine({ className }: SvgProps) {
  return (
    <svg className={className} viewBox="0 0 80 140">
      <rect x="36" y="118" width="8" height="18" fill="#3F2E21" />
      <path d="M40 4 L70 54 H52 L76 92 H54 L78 124 H2 L26 92 H4 L28 54 H10Z" fill="#14532D" />
      <path d="M40 4 L56 30 Q40 36 24 30Z M28 54 Q40 62 52 54 L58 64 Q40 72 22 64Z M26 92 Q40 100 54 92 L60 102 Q40 110 20 102Z" fill="#F1F5F9" opacity=".85" />
    </svg>
  );
}

function Tree({ className }: SvgProps) {
  const balls: [number, number, string][] = [
    [44, 60, '#EF4444'], [70, 72, '#FCD34D'], [56, 96, '#38BDF8'], [36, 112, '#FCD34D'],
    [82, 112, '#EF4444'], [60, 132, '#A78BFA'], [28, 146, '#EF4444'], [92, 146, '#38BDF8'], [52, 156, '#FCD34D'],
  ];
  return (
    <svg className={className} viewBox="0 0 120 190">
      <rect x="52" y="164" width="16" height="22" fill="#5B3A23" />
      <path d="M60 18 L88 62 H74 L100 104 H82 L112 150 H8 L38 104 H20 L46 62 H32Z" fill="#166534" />
      <path d="M60 18 L88 62 H74 L100 104 H82 L112 150 H60Z" fill="#14532D" opacity=".6" />
      {/* fita */}
      <path d="M40 70 Q62 82 84 66 M30 112 Q62 128 96 108" stroke="#FCD34D" strokeWidth="2.5" fill="none" opacity=".8" />
      {balls.map(([x, y, c], i) => (
        <circle key={i} className="season-twinkle" style={{ animationDelay: `${i * 0.37}s` }} cx={x} cy={y} r="4.5" fill={c} />
      ))}
      {/* estrela */}
      <path className="season-twinkle" d="M60 2 l4.5 9.5 10.5 1.2 -7.8 7.1 2.2 10.3 -9.4 -5.3 -9.4 5.3 2.2 -10.3 -7.8 -7.1 10.5 -1.2Z" fill="#FCD34D" />
    </svg>
  );
}

function Gifts({ className }: SvgProps) {
  return (
    <svg className={className} viewBox="0 0 140 80">
      <rect x="6" y="30" width="44" height="46" rx="3" fill="#DC2626" />
      <rect x="25" y="30" width="7" height="46" fill="#FCD34D" />
      <rect x="6" y="46" width="44" height="7" fill="#FCD34D" />
      <path d="M28 30 q-14 -14 -16 -2 q2 6 16 2 q14 -14 16 -2 q-2 6 -16 2Z" fill="#FCD34D" />
      <rect x="56" y="44" width="40" height="32" rx="3" fill="#16A34A" />
      <rect x="72" y="44" width="7" height="32" fill="#F8FAFC" />
      <path d="M75 44 q-10 -11 -13 -1 q2 4 13 1 q10 -11 13 -1 q-2 4 -13 1Z" fill="#F8FAFC" />
      <rect x="102" y="20" width="32" height="56" rx="3" fill="#2563EB" />
      <rect x="114" y="20" width="7" height="56" fill="#F472B6" />
      <path d="M117 20 q-9 -10 -12 -1 q2 4 12 1 q9 -10 12 -1 q-2 4 -12 1Z" fill="#F472B6" />
    </svg>
  );
}

function Sweets({ className, style }: SvgProps) {
  return (
    <svg className={className} style={style} viewBox="0 0 200 120">
      <defs>
        <pattern id="season-cane" width="10" height="10" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <rect width="10" height="10" fill="#F8FAFC" />
          <rect width="5" height="10" fill="#DC2626" />
        </pattern>
      </defs>
      {/* bengala de açúcar */}
      <path d="M30 116 V38 a16 16 0 0 1 32 0 v8" stroke="url(#season-cane)" strokeWidth="10" strokeLinecap="round" fill="none" />
      {/* homem de gengibre */}
      <g transform="translate(78 44)">
        <circle cx="24" cy="12" r="12" fill="#B45309" />
        <path d="M10 26 h28 l14 10 -4 6 -10 -6 v14 l10 22 -8 4 -12 -20 -12 20 -8 -4 10 -22 v-14 l-10 6 -4 -6Z" fill="#B45309" />
        <circle cx="20" cy="10" r="1.6" fill="#1F2937" />
        <circle cx="28" cy="10" r="1.6" fill="#1F2937" />
        <path d="M19 16 q5 4 10 0" stroke="#F8FAFC" strokeWidth="1.6" fill="none" strokeLinecap="round" />
        <circle cx="24" cy="34" r="2.2" fill="#EF4444" />
        <circle cx="24" cy="44" r="2.2" fill="#22C55E" />
        <path d="M-4 30 l6 0 M46 30 l6 0" stroke="#F8FAFC" strokeWidth="1.6" strokeLinecap="round" />
      </g>
      {/* chupa-chupa */}
      <line x1="170" y1="60" x2="170" y2="118" stroke="#E2E8F0" strokeWidth="3" />
      <circle cx="170" cy="44" r="18" fill="#F472B6" />
      <path d="M170 44 m0 -12 a12 12 0 1 1 -12 12 a8 8 0 1 1 8 -8 a4 4 0 1 1 4 4" stroke="#F8FAFC" strokeWidth="3" fill="none" />
    </svg>
  );
}

function Sleigh({ className }: SvgProps) {
  const deer = (x: number) => (
    <g transform={`translate(${x} 0)`}>
      <path d="M8 34 q-2 -10 10 -12 h22 q10 0 10 8 v4 q-2 6 -10 6 h-24 q-8 0 -8 -6Z" fill="#92400E" />
      <path d="M12 40 l-4 14 M20 40 l2 14 M36 40 l-2 14 M44 38 l6 12" stroke="#78350F" strokeWidth="3" strokeLinecap="round" />
      <path d="M46 26 q4 -10 10 -10 q6 0 6 6 q0 6 -8 8Z" fill="#92400E" />
      <path d="M54 16 l-4 -10 M54 16 l2 -11 M50 9 l-5 -3 M56 9 l5 -3" stroke="#D6B48A" strokeWidth="2" strokeLinecap="round" />
      <circle cx="59" cy="21" r="1.4" fill="#111" />
    </g>
  );
  return (
    <svg className={className} viewBox="0 0 340 90">
      {/* rédeas */}
      <path d="M118 52 Q160 44 196 52 M50 36 Q90 30 118 36" stroke="#FCD34D" strokeWidth="1.5" fill="none" opacity=".8" />
      <g transform="scale(-1 1) translate(-122 6)">{deer(0)}</g>
      <g transform="scale(-1 1) translate(-196 14)">{deer(0)}</g>
      {/* nariz vermelho da rena da frente */}
      <circle className="season-twinkle" cx="62" cy="27" r="3" fill="#EF4444" />
      {/* trenó */}
      <path d="M206 44 h96 q10 0 12 -14 l4 -6 q4 26 -14 34 h-92 q-10 0 -10 -8Z" fill="#B91C1C" />
      <path d="M200 70 h104 q16 0 20 -12" stroke="#FCD34D" strokeWidth="3" fill="none" strokeLinecap="round" />
      <path d="M220 58 v12 M290 58 v12" stroke="#FCD34D" strokeWidth="2.5" />
      {/* saco */}
      <path d="M276 44 q-6 -22 10 -26 q16 2 12 26Z" fill="#7C2D12" />
      {/* Pai Natal */}
      <circle cx="246" cy="30" r="13" fill="#DC2626" />
      <circle cx="244" cy="14" r="8" fill="#FDE2C8" />
      <path d="M236 16 q8 14 16 0 q0 10 -8 12 q-8 -2 -8 -12Z" fill="#F8FAFC" />
      <path d="M236 10 q8 -12 18 -4 l8 8" stroke="#DC2626" strokeWidth="7" strokeLinecap="round" fill="none" />
      <circle cx="263" cy="15" r="3" fill="#F8FAFC" />
      <rect x="235" y="8" width="18" height="4" rx="2" fill="#F8FAFC" />
      <path d="M234 32 q-10 4 -16 12" stroke="#DC2626" strokeWidth="6" strokeLinecap="round" fill="none" />
    </svg>
  );
}

function Lights({ className }: SvgProps) {
  const cols = ['#EF4444', '#FCD34D', '#22C55E', '#38BDF8', '#F472B6'];
  return (
    <svg className={className} viewBox="0 0 1200 24" preserveAspectRatio="none">
      <path d="M0 4 Q30 14 60 4 T120 4 T180 4 T240 4 T300 4 T360 4 T420 4 T480 4 T540 4 T600 4 T660 4 T720 4 T780 4 T840 4 T900 4 T960 4 T1020 4 T1080 4 T1140 4 T1200 4" stroke="#334155" strokeWidth="1.5" fill="none" />
      {Array.from({ length: 20 }, (_, i) => (
        <ellipse key={i} className="season-twinkle" style={{ animationDelay: `${(i % 5) * 0.45}s` }} cx={30 + i * 60} cy="13" rx="3" ry="5" fill={cols[i % 5]} />
      ))}
    </svg>
  );
}

function Moon({ className }: SvgProps) {
  return (
    <svg className={className} viewBox="0 0 200 200">
      <defs>
        <radialGradient id="season-moon">
          <stop offset="0" stopColor="#FDE68A" stopOpacity=".35" />
          <stop offset="1" stopColor="#FDE68A" stopOpacity="0" />
        </radialGradient>
      </defs>
      <circle cx="100" cy="100" r="98" fill="url(#season-moon)" />
      <circle cx="100" cy="100" r="46" fill="#FEF3C7" />
      <circle cx="84" cy="88" r="8" fill="#FDE68A" />
      <circle cx="114" cy="112" r="11" fill="#FDE68A" />
      <circle cx="112" cy="80" r="5" fill="#FDE68A" />
    </svg>
  );
}

function Web({ className }: SvgProps) {
  return (
    <svg className={className} viewBox="0 0 160 160" fill="none" stroke="#E2E8F0" strokeWidth="1">
      <path d="M160 0 L0 0 M160 0 L20 60 M160 0 L60 110 M160 0 L110 150 M160 0 L160 160" />
      <path d="M126 0 Q130 10 146 14 Q152 26 160 30" />
      <path d="M92 0 Q100 22 128 30 Q138 50 160 62" />
      <path d="M58 0 Q70 34 112 48 Q124 76 160 92" />
      <path d="M24 0 Q40 46 96 66 Q110 102 160 124" />
    </svg>
  );
}

function Hills({ className }: SvgProps) {
  return (
    <svg className={className} viewBox="0 0 1200 100" preserveAspectRatio="none">
      <path d="M0 64 C200 30 380 76 560 52 S900 30 1200 56 V100 H0Z" fill="#1E1B2E" opacity=".8" />
      <path d="M0 82 C220 66 420 94 640 78 S1000 70 1200 80 V100 H0Z" fill="#151324" />
    </svg>
  );
}

function Graves({ className, style }: SvgProps) {
  return (
    <svg className={className} style={style} viewBox="0 0 200 100">
      <path d="M20 100 V46 a24 24 0 0 1 48 0 V100Z" fill="#374151" />
      <path d="M36 58 h16 M44 50 v18" stroke="#1F2937" strokeWidth="3" />
      <path d="M86 100 V60 q0 -16 18 -16 q18 0 18 16 V100Z" fill="#4B5563" />
      <text x="104" y="74" textAnchor="middle" fontSize="10" fontWeight="700" fill="#1F2937" fontFamily="Inter, sans-serif">RIP</text>
      <path d="M140 100 l6 -40 l8 -6 l8 6 l6 40Z" fill="#374151" />
      <path d="M150 64 h8 M154 60 v12" stroke="#1F2937" strokeWidth="2" />
      <path d="M0 100 q40 -10 80 -2 t120 -4 V100Z" fill="#151324" />
    </svg>
  );
}

function Pumpkins({ className, style }: SvgProps) {
  const pumpkin = (x: number, y: number, s: number, face: boolean) => (
    <g transform={`translate(${x} ${y}) scale(${s})`}>
      <path d="M38 6 q2 -8 10 -8" stroke="#4D7C0F" strokeWidth="5" strokeLinecap="round" fill="none" />
      <ellipse cx="22" cy="34" rx="20" ry="24" fill="#EA580C" />
      <ellipse cx="56" cy="34" rx="20" ry="24" fill="#EA580C" />
      <ellipse cx="39" cy="34" rx="20" ry="26" fill="#F97316" />
      <path d="M39 10 v48 M24 12 q-6 22 0 44 M54 12 q6 22 0 44" stroke="#C2410C" strokeWidth="1.5" fill="none" opacity=".6" />
      {face && (
        <g className="season-glow" fill="#FDE047">
          <path d="M24 26 l7 -8 l7 8Z M42 26 l7 -8 l7 8Z" />
          <path d="M22 40 q17 16 34 0 l-5 4 l-3 -4 l-4 5 l-5 -5 l-5 5 l-4 -5 l-3 4Z" />
        </g>
      )}
    </g>
  );
  return (
    <svg className={className} style={style} viewBox="0 0 220 110">
      <ellipse cx="110" cy="104" rx="100" ry="6" fill="#000" opacity=".35" />
      {pumpkin(0, 46, 0.85, false)}
      {pumpkin(64, 26, 1.15, true)}
      {pumpkin(152, 52, 0.75, true)}
    </svg>
  );
}

function Ghost({ className }: SvgProps) {
  return (
    <svg className={className} viewBox="0 0 80 100">
      <path d="M8 44 a32 32 0 0 1 64 0 V92 l-8 -8 l-8 8 l-8 -8 l-8 8 l-8 -8 l-8 8 l-8 -8 l-8 8Z" fill="#F1F5F9" />
      <ellipse cx="29" cy="42" rx="5" ry="7" fill="#1E1B2E" />
      <ellipse cx="51" cy="42" rx="5" ry="7" fill="#1E1B2E" />
      <ellipse cx="40" cy="60" rx="6" ry="8" fill="#1E1B2E" />
    </svg>
  );
}

function Bats({ className }: SvgProps) {
  const bat = (x: number, y: number, s: number, d: number) => (
    <g transform={`translate(${x} ${y}) scale(${s})`}>
      <g className="season-flap" style={{ animationDelay: `${d}s` }}>
        <path d="M0 10 q8 -10 16 -2 q4 -6 8 0 q4 -6 8 0 q8 -8 16 2 q-10 -2 -14 6 q-4 -4 -10 0 q-6 -4 -10 0 q-4 -8 -14 -6Z" fill="#0F0A1A" />
        <circle cx="22" cy="6" r="1" fill="#F97316" />
        <circle cx="26" cy="6" r="1" fill="#F97316" />
      </g>
    </g>
  );
  return (
    <svg className={className} viewBox="0 0 220 80">
      {bat(0, 30, 1.4, 0)}
      {bat(90, 6, 1, 0.15)}
      {bat(150, 44, 0.8, 0.3)}
    </svg>
  );
}

function Spider({ className }: SvgProps) {
  return (
    <svg className={className} viewBox="0 0 30 200" overflow="visible">
      <line x1="15" y1="-400" x2="15" y2="180" stroke="#94A3B8" strokeWidth="0.8" />
      <g transform="translate(0 176)">
        <path d="M6 6 l-6 -4 M6 10 l-6 2 M6 14 l-5 6 M24 6 l6 -4 M24 10 l6 2 M24 14 l5 6" stroke="#111827" strokeWidth="1.6" strokeLinecap="round" />
        <ellipse cx="15" cy="12" rx="9" ry="10" fill="#111827" />
        <circle cx="12" cy="9" r="1.5" fill="#F97316" />
        <circle cx="18" cy="9" r="1.5" fill="#F97316" />
      </g>
    </svg>
  );
}
