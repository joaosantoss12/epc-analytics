import { useEffect, useRef, useState, type PointerEvent as RPointerEvent } from 'react';
import { Icon } from '../components/Icon';
import { CardHeader, PageHeader, Segmented } from '../components/ui';
import { supabase } from '../lib/supabase';

type Pt = { x: number; y: number };
interface Token extends Pt {
  id: string;
  side: 'home' | 'away' | 'ball';
  label: string;
}
interface Shape {
  kind: 'arrow' | 'pen';
  pts: Pt[];
  color: string;
}
interface BoardData {
  tokens: Token[];
  shapes: Shape[];
  notes: string;
  homeF: string;
  awayF: string;
}
interface Saved {
  id: string;
  title: string;
  data: BoardData;
  updated_at: string;
}

const W = 105;
const H = 68;
const FORMATIONS = ['4-3-3', '4-4-2', '4-2-3-1', '3-5-2', '5-3-2', '3-4-3'];
const COLORS = ['#F5B300', '#FFFFFF', '#FF5A5F', '#2BD47D'];

/** Posições de uma formação no meio-campo esquerdo (a equipa de fora é espelhada). */
function place(formation: string, side: 'home' | 'away'): Token[] {
  const lines = formation.split('-').map(Number);
  const out: Token[] = [{ id: `${side}-1`, side, label: '1', x: 5, y: H / 2 }];
  let n = 2;
  lines.forEach((count, li) => {
    const x = 15 + (li * 32) / Math.max(1, lines.length - 1);
    for (let i = 0; i < count; i++) out.push({ id: `${side}-${n}`, side, label: String(n++), x, y: (H / (count + 1)) * (i + 1) });
  });
  return side === 'home' ? out : out.map((t) => ({ ...t, x: W - t.x, y: H - t.y }));
}

const fresh = (homeF = '4-3-3', awayF = '4-4-2'): BoardData => ({
  tokens: [...place(homeF, 'home'), ...place(awayF, 'away'), { id: 'ball', side: 'ball', label: '', x: W / 2, y: H / 2 }],
  shapes: [],
  notes: '',
  homeF,
  awayF,
});

export default function Board() {
  const [data, setData] = useState<BoardData>(fresh);
  const [title, setTitle] = useState('Sem título');
  const [boardId, setBoardId] = useState<string | null>(null);
  const [saved, setSaved] = useState<Saved[]>([]);
  const [tool, setTool] = useState<'move' | 'arrow' | 'pen'>('move');
  const [color, setColor] = useState(COLORS[0]);
  const [msg, setMsg] = useState<string | null>(null);
  const svg = useRef<SVGSVGElement>(null);
  const drag = useRef<{ id?: string; shape?: Shape } | null>(null);
  const [draft, setDraft] = useState<Shape | null>(null);

  async function loadList() {
    const { data } = await supabase.from('tactic_boards').select('id, title, data, updated_at').order('updated_at', { ascending: false });
    setSaved((data as Saved[]) ?? []);
  }
  useEffect(() => {
    loadList();
  }, []);

  function toSvg(e: RPointerEvent): Pt {
    const el = svg.current!;
    const p = el.createSVGPoint();
    p.x = e.clientX;
    p.y = e.clientY;
    const r = p.matrixTransform(el.getScreenCTM()!.inverse());
    return { x: Math.min(W, Math.max(0, r.x)), y: Math.min(H, Math.max(0, r.y)) };
  }

  function down(e: RPointerEvent, tokenId?: string) {
    (e.target as Element).setPointerCapture?.(e.pointerId);
    const p = toSvg(e);
    if (tool === 'move') {
      if (tokenId) drag.current = { id: tokenId };
      return;
    }
    const shape: Shape = { kind: tool, pts: [p, p], color };
    drag.current = { shape };
    setDraft(shape);
  }
  function move(e: RPointerEvent) {
    const d = drag.current;
    if (!d) return;
    const p = toSvg(e);
    if (d.id) setData((s) => ({ ...s, tokens: s.tokens.map((t) => (t.id === d.id ? { ...t, ...p } : t)) }));
    else if (d.shape) {
      d.shape = { ...d.shape, pts: d.shape.kind === 'arrow' ? [d.shape.pts[0], p] : [...d.shape.pts, p] };
      setDraft(d.shape);
    }
  }
  function up() {
    const s = drag.current?.shape;
    if (s) {
      const [a, b] = [s.pts[0], s.pts[s.pts.length - 1]];
      if (Math.hypot(a.x - b.x, a.y - b.y) > 1.5 || s.pts.length > 4) setData((d) => ({ ...d, shapes: [...d.shapes, s] }));
    }
    drag.current = null;
    setDraft(null);
  }

  async function save() {
    const row = { title: title.trim() || 'Sem título', data, updated_at: new Date().toISOString() };
    const res = boardId ? await supabase.from('tactic_boards').update(row).eq('id', boardId).select('id').single() : await supabase.from('tactic_boards').insert(row).select('id').single();
    if (res.error) return setMsg(res.error.message);
    setBoardId(res.data.id);
    setMsg('Guardado ✓');
    setTimeout(() => setMsg(null), 2000);
    loadList();
  }
  async function remove(id: string) {
    if (!confirm('Apagar este quadro?')) return;
    await supabase.from('tactic_boards').delete().eq('id', id);
    if (id === boardId) {
      setBoardId(null);
      setData(fresh());
      setTitle('Sem título');
    }
    loadList();
  }
  function setFormation(side: 'home' | 'away', f: string) {
    setData((d) => ({ ...d, [side === 'home' ? 'homeF' : 'awayF']: f, tokens: [...d.tokens.filter((t) => t.side !== side), ...place(f, side)] }));
  }

  const path = (pts: Pt[]) => pts.map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(2)} ${p.y.toFixed(2)}`).join(' ');
  const shapes = draft ? [...data.shapes, draft] : data.shapes;

  return (
    <div className="mx-auto max-w-[calc(21.6rem_+_70%)] space-y-4">
      <PageHeader
        icon="pitch"
        title="Quadro tático"
        subtitle="Arrasta os jogadores, desenha movimentos e guarda a tua leitura do jogo."
        actions={
          <>
          {msg && (
            <span role="status" className="flex items-center gap-1.5 text-sm text-sub">
              <Icon name="check" className="h-4 w-4 text-win" /> {msg}
            </span>
          )}
          <button
            className="btn-ghost"
            onClick={() => {
              setBoardId(null);
              setTitle('Sem título');
              setData(fresh());
            }}
          >
            <Icon name="plus" className="h-4 w-4" /> Novo
          </button>
          <button className="btn-primary" onClick={save}>
            <Icon name="save" className="h-4 w-4" /> Guardar
          </button>
          </>
        }
      />

      <div className="grid gap-4 lg:grid-cols-[1fr_280px]">
        <div className="space-y-3">
          <div className="card flex flex-wrap items-center gap-2 p-3">
            <input className="input w-full sm:w-56" value={title} onChange={(e) => setTitle(e.target.value)} aria-label="Título" />
            <Segmented
              label="Ferramenta"
              value={tool}
              onChange={setTool}
              options={[
                { value: 'move', label: 'Mover', icon: 'move' },
                { value: 'arrow', label: 'Seta', icon: 'arrowRight' },
                { value: 'pen', label: 'Desenho', icon: 'pen' },
              ]}
            />
            <div className="flex items-center gap-1.5 rounded-xl border border-line bg-white/[0.02] p-1.5" role="radiogroup" aria-label="Cor do traço">
              {COLORS.map((c) => (
                <button
                  key={c}
                  role="radio"
                  aria-checked={color === c}
                  onClick={() => setColor(c)}
                  aria-label={`Cor ${c}`}
                  className={`grid h-7 w-7 place-items-center rounded-full transition-transform hover:scale-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber ${color === c ? 'ring-2 ring-fg ring-offset-2 ring-offset-card' : ''}`}
                  style={{ background: c }}
                />
              ))}
            </div>
            <div className="ml-auto flex gap-1.5">
              <button className="btn-ghost btn-sm min-h-[36px]" onClick={() => setData((d) => ({ ...d, shapes: d.shapes.slice(0, -1) }))} disabled={!data.shapes.length}>
                <Icon name="undo" className="h-3.5 w-3.5" /> Desfazer
              </button>
              <button className="btn-ghost btn-sm min-h-[36px] hover:text-loss" onClick={() => setData((d) => ({ ...d, shapes: [] }))} disabled={!data.shapes.length}>
                <Icon name="trash" className="h-3.5 w-3.5" /> Limpar traços
              </button>
            </div>
          </div>

          <div className="overflow-hidden rounded-2xl border border-line shadow-[0_20px_50px_-25px_rgba(0,0,0,0.8)]">
            <svg
              ref={svg}
              viewBox={`-3 -3 ${W + 6} ${H + 6}`}
              className={`block w-full touch-none select-none bg-[#1d6b3a] ${tool === 'move' ? '' : 'cursor-crosshair'}`}
              onPointerDown={(e) => tool !== 'move' && down(e)}
              onPointerMove={move}
              onPointerUp={up}
              onPointerLeave={up}
            >
              <defs>
                {COLORS.map((c) => (
                  <marker key={c} id={`ah-${c.slice(1)}`} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="4" markerHeight="4" orient="auto-start-reverse">
                    <path d="M0 0L10 5L0 10z" fill={c} />
                  </marker>
                ))}
              </defs>
              {Array.from({ length: 10 }, (_, i) => (
                <rect key={i} x={(W / 10) * i} y={0} width={W / 10} height={H} fill={i % 2 ? '#1f7340' : '#1d6b3a'} />
              ))}
              <g fill="none" stroke="rgba(255,255,255,0.75)" strokeWidth={0.3}>
                <rect x={0} y={0} width={W} height={H} />
                <line x1={W / 2} y1={0} x2={W / 2} y2={H} />
                <circle cx={W / 2} cy={H / 2} r={9.15} />
                <rect x={0} y={H / 2 - 20.16} width={16.5} height={40.32} />
                <rect x={W - 16.5} y={H / 2 - 20.16} width={16.5} height={40.32} />
                <rect x={0} y={H / 2 - 9.16} width={5.5} height={18.32} />
                <rect x={W - 5.5} y={H / 2 - 9.16} width={5.5} height={18.32} />
                <path d={`M16.5 ${H / 2 - 7.3} A9.15 9.15 0 0 1 16.5 ${H / 2 + 7.3}`} />
                <path d={`M${W - 16.5} ${H / 2 - 7.3} A9.15 9.15 0 0 0 ${W - 16.5} ${H / 2 + 7.3}`} />
                <rect x={-2} y={H / 2 - 3.66} width={2} height={7.32} />
                <rect x={W} y={H / 2 - 3.66} width={2} height={7.32} />
              </g>
              <g fill="rgba(255,255,255,0.75)">
                <circle cx={W / 2} cy={H / 2} r={0.4} />
                <circle cx={11} cy={H / 2} r={0.4} />
                <circle cx={W - 11} cy={H / 2} r={0.4} />
              </g>

              {shapes.map((s, i) => (
                <path
                  key={i}
                  d={path(s.pts)}
                  fill="none"
                  stroke={s.color}
                  strokeWidth={0.6}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeDasharray={s.kind === 'arrow' ? '1.6 1' : undefined}
                  markerEnd={s.kind === 'arrow' ? `url(#ah-${s.color.slice(1)})` : undefined}
                  pointerEvents="none"
                />
              ))}

              {data.tokens.map((t) => (
                <g
                  key={t.id}
                  transform={`translate(${t.x} ${t.y})`}
                  className={tool === 'move' ? 'cursor-grab active:cursor-grabbing' : ''}
                  onPointerDown={(e) => {
                    if (tool !== 'move') return;
                    e.stopPropagation();
                    down(e, t.id);
                  }}
                >
                  {t.side === 'ball' ? (
                    <circle r={1.1} fill="#fff" stroke="#000" strokeWidth={0.25} />
                  ) : (
                    <>
                      <circle r={2.4} fill={t.side === 'home' ? '#F5B300' : '#7C8CFF'} stroke="#0B0F1A" strokeWidth={0.35} />
                      <text textAnchor="middle" dy="0.95" fontSize={2.6} fontWeight={700} fill="#0B0F1A">
                        {t.label}
                      </text>
                    </>
                  )}
                </g>
              ))}
            </svg>
          </div>
        </div>

        <aside className="space-y-4">
          <div className="card space-y-3 p-4">
            {(['home', 'away'] as const).map((side) => (
              <label key={side} className="block">
                <span className="label flex items-center gap-2">
                  <span className={`h-2.5 w-2.5 rounded-full ${side === 'home' ? 'bg-amber' : 'bg-wait'}`} />
                  {side === 'home' ? 'A tua equipa' : 'Adversário'}
                </span>
                <select className="input" value={side === 'home' ? data.homeF : data.awayF} onChange={(e) => setFormation(side, e.target.value)}>
                  {FORMATIONS.map((f) => (
                    <option key={f}>{f}</option>
                  ))}
                </select>
              </label>
            ))}
          </div>
          <label className="card block p-4">
            <span className="label">Notas</span>
            <textarea className="input min-h-[120px]" value={data.notes} onChange={(e) => setData({ ...data, notes: e.target.value })} placeholder="Pressão alta, saída pela esquerda…" />
          </label>
          <div className="card overflow-hidden">
            <CardHeader title="Os meus quadros" icon="list" right={<span className="nums text-xs text-dim">{saved.length}</span>} />
            {saved.length === 0 && <p className="px-4 py-6 text-center text-sm text-sub">Ainda nenhum quadro guardado.</p>}
            <ul className="divide-y divide-line text-sm">
              {saved.map((b) => (
                <li key={b.id} className={`flex items-center gap-2 px-4 py-1 ${b.id === boardId ? 'bg-amber-soft text-amber' : ''}`}>
                  <button
                    className="min-h-[40px] min-w-0 flex-1 truncate text-left hover:text-amber"
                    onClick={() => {
                      setBoardId(b.id);
                      setTitle(b.title);
                      setData({ ...fresh(), ...b.data });
                    }}
                  >
                    {b.title}
                  </button>
                  <button className="grid h-9 w-9 place-items-center rounded-lg text-dim hover:bg-loss-soft hover:text-loss" onClick={() => remove(b.id)} aria-label={`Apagar ${b.title}`}>
                    <Icon name="trash" className="h-4 w-4" />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </aside>
      </div>
    </div>
  );
}
