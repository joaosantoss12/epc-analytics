import { useMemo, useState } from 'react';
import { Icon } from '../components/Icon';
import { Modal } from '../components/Modal';
import { EmptyState, Meter } from '../components/ui';
import {
  BEATS,
  beatenBy,
  bestXI,
  CHEM_MAX,
  FORMATION_LIST,
  FORMATIONS,
  penalty,
  POS_NAME,
  rate,
  slotsOf,
  STYLE_LIST,
  STYLES,
  type Card,
  type Formation,
  type Pos,
  type Style,
} from './core';
import { MiniCard } from './Card';
import { useGame } from './store';
import { faceOf, fmt1 } from './util';

// Plantel: o onze, a tática e o estilo. A força (e o entrosamento) calcula-se aqui ao vivo com as mesmas regras do
// servidor; ao guardar, o servidor volta a verificar tudo. O onze guardado é o que defende o clube nos jogos online.

const ROW_Y: Record<Pos, number> = { GR: 89, DEF: 68, MED: 45, AV: 21 };
const PLURAL: Record<Pos, string> = { GR: 'guarda-redes', DEF: 'defesas', MED: 'médios', AV: 'avançados' };

interface Draft {
  formation: Formation;
  style: Style;
  slots: (number | null)[];
}

export function SquadScreen() {
  const { profile, collection, cardById } = useGame();
  if (!profile) return null;
  if (!collection.length) return <EmptyState icon="shirt" title="Ainda sem cartas">Abre packs para teres jogadores para o onze.</EmptyState>;
  // A chave reinicia o rascunho quando o onze guardado muda (por exemplo, depois de guardar).
  return <SquadEditor key={JSON.stringify(profile.squad)} saved={profile.squad} collection={collection} cardById={cardById} />;
}

function SquadEditor({ saved, collection, cardById }: { saved: { formation?: Formation; style?: Style; slots?: (number | null)[] }; collection: Card[]; cardById: Map<number, Card> }) {
  const { act, busy, toast } = useGame();
  const initial = useMemo<Draft>(() => {
    const formation = saved.formation && FORMATIONS[saved.formation] ? saved.formation : '4-4-2';
    const style = saved.style && STYLES[saved.style] ? saved.style : 'posse';
    const ids = (saved.slots ?? []).map((id) => (id != null && cardById.has(id) ? id : null));
    const slots = ids.some((x) => x != null) ? Array.from({ length: 11 }, (_, i) => ids[i] ?? null) : bestXI(collection, formation).map((c) => c?.id ?? null);
    return { formation, style, slots };
  }, [saved, cardById, collection]);
  const [draft, setDraft] = useState<Draft>(initial);
  const [pick, setPick] = useState<number | null>(null);

  const slots = slotsOf(draft.formation);
  const cards = draft.slots.map((id) => (id != null ? cardById.get(id) ?? null : null));
  const r = rate({ formation: draft.formation, style: draft.style, players: cards.map((c) => c?.p ?? null) });
  const savedR = rate({ formation: initial.formation, style: initial.style, players: initial.slots.map((id) => (id != null ? cardById.get(id)?.p ?? null : null)) });
  // Diferente do que está gravado no servidor (inclui cartas do onze que entretanto foram vendidas).
  const dirty = JSON.stringify([draft.formation, draft.style, draft.slots]) !== JSON.stringify([saved.formation, saved.style, saved.slots]);
  const empty = cards.filter((c) => !c).length;
  const offPos = r.pens.filter((p) => p > 0).length;

  const setFormation = (f: Formation) => {
    // Os mesmos jogadores, arrumados da melhor forma na nova tática.
    const current = cards.filter((c): c is Card => !!c);
    const xi = bestXI(current, f);
    setDraft((d) => ({ ...d, formation: f, slots: xi.map((c) => c?.id ?? null) }));
  };
  const best = () => setDraft((d) => ({ ...d, slots: bestXI(collection, d.formation).map((c) => c?.id ?? null) }));
  const place = (slot: number, id: number | null) =>
    setDraft((d) => {
      const next = [...d.slots];
      const from = id != null ? next.indexOf(id) : -1;
      if (from >= 0) next[from] = next[slot]; // troca de lugar com quem lá estava
      next[slot] = id;
      return { ...d, slots: next };
    });
  const save = async () => {
    const d = await act('squad', 'squad', { formation: draft.formation, style: draft.style, slots: draft.slots });
    if (d) toast(empty ? 'Onze guardado, mas com lugares vazios: completa-o para poderes jogar.' : 'Onze guardado. É este que defende o teu clube online.', empty ? 'info' : 'ok');
  };

  // Linhas do relvado: os lugares de cada posição, da esquerda para a direita.
  const rows = useMemo(() => {
    const by: Record<Pos, number[]> = { GR: [], DEF: [], MED: [], AV: [] };
    slots.forEach((p, i) => by[p].push(i));
    return by;
  }, [slots]);

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
      <section className="space-y-3">
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Tática">
          {FORMATION_LIST.map((f) => (
            <button key={f} onClick={() => setFormation(f)} aria-pressed={draft.formation === f} className={`chip nums min-h-[2.25rem] ${draft.formation === f ? 'chip-on' : ''}`}>
              {f}
            </button>
          ))}
        </div>
        <div className="gc-pitch relative mx-auto aspect-[4/5] w-full max-w-xl overflow-hidden rounded-3xl ring-1 ring-white/10 sm:aspect-[5/5.4]">
          <PitchLines />
          {(Object.keys(rows) as Pos[]).map((pos) =>
            rows[pos].map((slot, k) => {
              const n = rows[pos].length;
              const c = cards[slot];
              return (
                <button
                  key={slot}
                  onClick={() => setPick(slot)}
                  className="absolute w-[17%] max-w-[92px] -translate-x-1/2 -translate-y-1/2 rounded-lg transition-transform hover:scale-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber"
                  style={{ left: `${((k + 1) / (n + 1)) * 100}%`, top: `${ROW_Y[pos]}%` }}
                  title={c ? `${c.p.name} · ${c.p.club}` : undefined}
                  aria-label={c ? `${POS_NAME[pos]}: ${c.p.name} (${c.p.club}), ${c.p.ovr}${r.pens[slot] ? `, fora da posição (−${r.pens[slot]})` : ''}. Trocar` : `${POS_NAME[pos]}: lugar vazio. Escolher jogador`}
                >
                  {c ? (
                    <MiniCard face={faceOf(c.p)} slot={pos} pen={r.pens[slot]} />
                  ) : (
                    <span className="grid aspect-[4/5] place-items-center rounded-lg border-2 border-dashed border-white/35 bg-black/20 text-white/70">
                      <span className="flex flex-col items-center gap-0.5">
                        <Icon name="plus" className="h-5 w-5" />
                        <span className="text-[10px] font-bold">{pos}</span>
                      </span>
                    </span>
                  )}
                </button>
              );
            }),
          )}
        </div>
      </section>

      <aside className="space-y-4">
        <section className="card p-4">
          <div className="flex items-end justify-between gap-3">
            <div>
              <p className="eyebrow">Força do onze</p>
              <p className="nums text-4xl font-black">{r.ovr}</p>
            </div>
            {!dirty ? (
              <span className="chip !text-win">
                <Icon name="check" className="h-3.5 w-3.5" /> Guardado
              </span>
            ) : (
              r.ovr !== savedR.ovr && (
                <span className={`nums chip font-bold ${r.ovr > savedR.ovr ? '!text-win' : '!text-loss'}`}>
                  {r.ovr > savedR.ovr ? '+' : '−'}
                  {Math.abs(r.ovr - savedR.ovr)} vs guardado
                </span>
              )
            )}
          </div>
          <div className="mt-4 space-y-2.5">
            <Bar label="Ataque" v={r.att} />
            <Bar label="Meio-campo" v={r.mid} />
            <Bar label="Defesa" v={r.def} />
            <Bar label="Baliza" v={r.gk} />
          </div>
          <div className="mt-4 rounded-xl bg-white/[0.03] p-3 ring-1 ring-inset ring-line">
            <div className="mb-1.5 flex items-center justify-between text-sm">
              <span className="font-semibold">Entrosamento</span>
              <span className="nums font-bold text-amber">
                +{fmt1(r.bonus)} <span className="font-normal text-dim">/ {CHEM_MAX}</span>
              </span>
            </div>
            <Meter value={r.chem * 100} />
            <p className="mt-2 text-xs leading-relaxed text-sub">Jogadores do mesmo clube contam muito, da mesma nacionalidade algo e da mesma liga pouco. Só conta com o onze completo.</p>
          </div>
          {(empty > 0 || offPos > 0) && (
            <ul className="mt-3 space-y-1.5 text-xs">
              {empty > 0 && (
                <li className="flex items-start gap-1.5 text-loss">
                  <Icon name="alert" className="mt-px h-3.5 w-3.5 shrink-0" />
                  {empty === 1 ? 'Falta um jogador' : `Faltam ${empty} jogadores`}: com lugares vazios não dá para jogar.
                </li>
              )}
              {offPos > 0 && (
                <li className="flex items-start gap-1.5 text-sub">
                  <Icon name="info" className="mt-px h-3.5 w-3.5 shrink-0" />
                  {offPos === 1 ? 'Um jogador está' : `${offPos} jogadores estão`} fora da posição natural e rendem menos.
                </li>
              )}
            </ul>
          )}
        </section>

        <section className="card p-4">
          <p className="eyebrow mb-2">Estilo de jogo</p>
          <div className="grid gap-2">
            {STYLE_LIST.map((s) => (
              <button
                key={s}
                onClick={() => setDraft((d) => ({ ...d, style: s }))}
                aria-pressed={draft.style === s}
                className={`rounded-xl border p-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber ${
                  draft.style === s ? 'border-amber/50 bg-amber-soft' : 'border-line bg-white/[0.02] hover:bg-white/[0.05]'
                }`}
              >
                <p className={`text-sm font-bold ${draft.style === s ? 'text-amber' : ''}`}>{STYLES[s].name}</p>
                <p className="mt-0.5 text-xs leading-relaxed text-sub">{STYLES[s].desc}</p>
                <p className="mt-1.5 text-[11px] text-dim">
                  Bate <span className="font-semibold text-win">{STYLES[BEATS[s]].name}</span> · perde com <span className="font-semibold text-loss">{STYLES[beatenBy(s)].name}</span>
                </p>
              </button>
            ))}
          </div>
          <p className="mt-3 text-xs leading-relaxed text-sub">Antes de cada jogo podes mudar o estilo só para esse jogo. Este é o que o teu onze usa quando defende online.</p>
        </section>

        <div className="flex flex-wrap gap-2">
          <button className="btn-ghost flex-1" onClick={best}>
            <Icon name="sparkles" className="h-4 w-4" /> Melhor onze
          </button>
          {JSON.stringify(draft) !== JSON.stringify(initial) && (
            <button className="btn-ghost" onClick={() => setDraft(initial)}>
              <Icon name="undo" className="h-4 w-4" /> Descartar
            </button>
          )}
          <button className="btn-primary w-full" onClick={save} disabled={!dirty || busy === 'squad'}>
            <Icon name="save" className="h-4 w-4" /> {busy === 'squad' ? 'A guardar…' : 'Guardar onze'}
          </button>
        </div>
      </aside>

      {pick != null && (
        <SlotPicker
          slot={pick}
          pos={slots[pick]}
          draft={draft.slots}
          collection={collection}
          slotsPos={slots}
          onPick={(id) => {
            place(pick, id);
            setPick(null);
          }}
          onClose={() => setPick(null)}
        />
      )}
    </div>
  );
}

function Bar({ label, v }: { label: string; v: number }) {
  return (
    <div className="grid grid-cols-[6.5rem_1fr_2.5rem] items-center gap-2 text-sm">
      <span className="text-sub">{label}</span>
      <Meter value={((v - 40) / 55) * 100} tone={v >= 80 ? 'bg-win' : v >= 70 ? 'bg-amber' : 'bg-white/40'} />
      <span className="nums text-right font-bold">{Math.round(v)}</span>
    </div>
  );
}

function PitchLines() {
  return (
    <div className="pointer-events-none absolute inset-[3%] rounded-2xl border border-white/25" aria-hidden>
      <div className="absolute inset-x-0 top-1/2 h-px bg-white/25" />
      <div className="absolute left-1/2 top-1/2 h-[18%] w-[22%] -translate-x-1/2 -translate-y-1/2 rounded-full border border-white/25" />
      <div className="absolute bottom-0 left-1/2 h-[15%] w-[46%] -translate-x-1/2 border border-b-0 border-white/25" />
      <div className="absolute left-1/2 top-0 h-[15%] w-[46%] -translate-x-1/2 border border-t-0 border-white/25" />
    </div>
  );
}

function SlotPicker({
  slot,
  pos,
  draft,
  collection,
  slotsPos,
  onPick,
  onClose,
}: {
  slot: number;
  pos: Pos;
  draft: (number | null)[];
  collection: Card[];
  slotsPos: Pos[];
  onPick: (id: number | null) => void;
  onClose: () => void;
}) {
  const [q, setQ] = useState('');
  const [onlyPos, setOnlyPos] = useState(true);
  const current = draft[slot];
  const list = useMemo(() => {
    const inXI = new Map<number, number>(); // carta → lugar
    draft.forEach((id, i) => id != null && inXI.set(id, i));
    const pidInXI = new Map<number, number>(); // jogador → lugar
    for (const [id, i] of inXI) {
      const c = collection.find((x) => x.id === id);
      if (c) pidInXI.set(c.p.id, i);
    }
    const seen = new Set<number>();
    const out: { c: Card; at: number | undefined; v: number; pen: number }[] = [];
    // Primeiro as que já estão no onze (para a troca usar essa carta), depois uma por jogador.
    const ordered = [...collection].sort((a, b) => (inXI.has(b.id) ? 1 : 0) - (inXI.has(a.id) ? 1 : 0));
    const needle = q
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .trim();
    for (const c of ordered) {
      if (seen.has(c.p.id)) continue;
      seen.add(c.p.id);
      if (c.id === current) continue;
      const at = pidInXI.get(c.p.id);
      // Outra cópia de alguém que já está no onze não entra; a própria carta entra (troca de lugar).
      if (at != null && !inXI.has(c.id)) continue;
      if (onlyPos && !needle && c.p.pos !== pos) continue;
      if (needle && !`${c.p.name} ${c.p.club}`.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().includes(needle)) continue;
      const pen = penalty(c.p.pos, pos);
      out.push({ c, at, v: c.p.ovr - pen, pen });
    }
    return out.sort((a, b) => b.v - a.v).slice(0, 80);
  }, [collection, draft, current, pos, onlyPos, q]);

  return (
    <Modal title={`Escolher ${POS_NAME[pos].toLowerCase()}`} onClose={onClose}>
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <label className="min-w-0 flex-1">
            <span className="sr-only">Procurar jogador</span>
            <input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Procurar por nome ou clube" autoComplete="off" />
          </label>
          <button className={`chip min-h-[2.5rem] ${onlyPos ? 'chip-on' : ''}`} onClick={() => setOnlyPos((v) => !v)} aria-pressed={onlyPos}>
            Só {PLURAL[pos]}
          </button>
        </div>
        {current != null && (
          <button className="btn-ghost w-full" onClick={() => onPick(null)}>
            <Icon name="x" className="h-4 w-4" /> Tirar do onze
          </button>
        )}
        {list.length === 0 ? (
          <p className="py-8 text-center text-sm text-sub">Nenhum jogador {onlyPos && !q ? `para ${POS_NAME[pos].toLowerCase()}` : 'encontrado'}.</p>
        ) : (
          <ul className="-mx-1 max-h-[55vh] space-y-1 overflow-y-auto px-1">
            {list.map(({ c, at, v, pen }) => (
              <li key={c.id}>
                <button
                  onClick={() => onPick(c.id)}
                  className="flex w-full items-center gap-3 rounded-xl p-2 text-left transition-colors hover:bg-white/[0.05] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber"
                >
                  <MiniCard face={faceOf(c.p)} className="w-11 shrink-0" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold">{c.p.name}</span>
                    <span className="block truncate text-xs text-sub">
                      {c.p.club} · {POS_NAME[c.p.pos]}
                    </span>
                    {at != null && <span className="mt-0.5 block text-[11px] font-semibold text-wait">No onze ({slotsPos[at]}): trocam de lugar</span>}
                  </span>
                  <span className="shrink-0 text-right">
                    <span className="nums block text-lg font-black leading-none">{v}</span>
                    {pen > 0 && <span className="nums block text-[11px] font-bold text-loss">−{pen} fora</span>}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
        <p className="text-xs text-dim">Cada jogador só pode estar uma vez no onze. O número grande é o OVR que rende neste lugar.</p>
      </div>
    </Modal>
  );
}
