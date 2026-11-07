import { useEffect, useMemo, useState } from 'react';
import { Icon } from '../components/Icon';
import { Modal } from '../components/Modal';
import { EmptyState, Meter, Segmented } from '../components/ui';
import { attrLabels, leagueName, LEAGUES, POS_NAME, RARITIES, sellValue, type Card, type Player, type Pos } from './core';
import { PlayerCard } from './Card';
import { useGame } from './store';
import { faceOf, flagOf, fmt, fmt1, RARITY_TONE } from './util';

// Coleção: uma entrada por jogador (as repetidas contam-se, não se repetem), com filtros e um modo de vender.
// As cartas do onze guardado nunca se vendem; no modo de vender, "Selecionar repetidas" deixa sempre uma de cada.

const MAX_CARDS = 1200;
const CHUNK = 60;

interface Group {
  p: Player;
  cards: Card[];
  /** Cópias que se podem vender (as que não estão no onze). */
  free: number[];
  inXI: boolean;
  last: string;
}

type PosFilter = 'all' | Pos;
type Sort = 'ovr' | 'new' | 'name';

export function CollectionScreen() {
  const { collection, inXI, pool, act, busy } = useGame();
  const [pos, setPos] = useState<PosFilter>('all');
  const [rarity, setRarity] = useState<number | null>(null);
  const [league, setLeague] = useState<number | null>(null);
  const [q, setQ] = useState('');
  const [sort, setSort] = useState<Sort>('ovr');
  const [dupes, setDupes] = useState(false);
  const [limit, setLimit] = useState(CHUNK);
  const [selling, setSelling] = useState(false);
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [confirm, setConfirm] = useState(false);
  const [open, setOpen] = useState<number | null>(null);

  const groups = useMemo(() => {
    const m = new Map<number, Group>();
    for (const c of collection) {
      const g = m.get(c.p.id) ?? { p: c.p, cards: [], free: [], inXI: false, last: c.at };
      g.cards.push(c);
      if (inXI.has(c.id)) g.inXI = true;
      else g.free.push(c.id);
      if (c.at > g.last) g.last = c.at;
      m.set(c.p.id, g);
    }
    return [...m.values()];
  }, [collection, inXI]);

  // As cartas mudaram (venda, pack novo): o que estava escolhido e já não existe sai da seleção.
  useEffect(() => {
    setPicked((s) => {
      const have = new Set(collection.map((c) => c.id));
      const n = new Set([...s].filter((id) => have.has(id) && !inXI.has(id)));
      return n.size === s.size ? s : n;
    });
  }, [collection, inXI]);

  useEffect(() => setLimit(CHUNK), [pos, rarity, league, q, sort, dupes]);
  useEffect(() => {
    if (!confirm) return;
    const t = window.setTimeout(() => setConfirm(false), 5000);
    return () => clearTimeout(t);
  }, [confirm]);

  const leagues = useMemo(() => LEAGUES.filter((l) => groups.some((g) => g.p.league === l.id)), [groups]);
  const shown = useMemo(() => {
    const needle = q
      .trim()
      .toLowerCase()
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '');
    const plain = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
    const list = groups.filter(
      (g) =>
        (pos === 'all' || g.p.pos === pos) &&
        (rarity === null || g.p.rarity === rarity) &&
        (league === null || g.p.league === league) &&
        (!dupes || g.cards.length > 1) &&
        (!needle || plain(g.p.name).includes(needle) || plain(g.p.club).includes(needle)),
    );
    const by: Record<Sort, (a: Group, b: Group) => number> = {
      ovr: (a, b) => b.p.ovr - a.p.ovr || a.p.name.localeCompare(b.p.name, 'pt'),
      new: (a, b) => b.last.localeCompare(a.last) || b.p.ovr - a.p.ovr,
      name: (a, b) => a.p.name.localeCompare(b.p.name, 'pt'),
    };
    return list.sort(by[sort]);
  }, [groups, pos, rarity, league, q, sort, dupes]);

  if (!collection.length) {
    return (
      <EmptyState icon="cards" title="Ainda não tens cartas">
        Abre o pack de boas-vindas ou compra um na Loja.
      </EmptyState>
    );
  }

  const value = [...picked].reduce((s, id) => {
    const c = collection.find((x) => x.id === id);
    return s + (c ? sellValue(c.p.ovr) : 0);
  }, 0);
  const total = pool?.players ?? 0;

  const toggle = (g: Group) => {
    if (!g.free.length) return;
    setConfirm(false);
    setPicked((s) => {
      const n = new Set(s);
      const all = g.free.every((id) => n.has(id));
      for (const id of g.free) {
        if (all) n.delete(id);
        else n.add(id);
      }
      return n;
    });
  };
  // Fica uma de cada jogador: a do onze, se houver, senão a mais antiga.
  const pickDupes = () => {
    setConfirm(false);
    const n = new Set<number>();
    for (const g of groups) {
      const spare = g.inXI ? g.free : g.free.slice(1);
      for (const id of spare) n.add(id);
    }
    setPicked(n);
  };
  const sell = async () => {
    if (!confirm) return setConfirm(true);
    setConfirm(false);
    const d = await act('sell', 'sell', { ids: [...picked] });
    if (d) {
      setPicked(new Set());
      setSelling(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="card grid gap-3 p-4 sm:grid-cols-2">
        <div>
          <p className="flex items-baseline justify-between text-sm">
            <span className="font-semibold">Jogadores diferentes</span>
            <span className="nums text-sub">
              {fmt(groups.length)}
              {total > 0 && ` de ${fmt(total)}`}
            </span>
          </p>
          <div className="mt-2">
            <Meter value={total ? (groups.length / total) * 100 : 0} />
          </div>
        </div>
        <div>
          <p className="flex items-baseline justify-between text-sm">
            <span className="font-semibold">Cartas</span>
            <span className={`nums ${collection.length > MAX_CARDS - 30 ? 'text-loss' : 'text-sub'}`}>
              {fmt(collection.length)} de {fmt(MAX_CARDS)}
            </span>
          </p>
          <div className="mt-2">
            <Meter value={(collection.length / MAX_CARDS) * 100} tone={collection.length > MAX_CARDS - 30 ? 'bg-loss' : 'bg-wait'} />
          </div>
        </div>
      </div>

      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <Segmented<PosFilter>
            label="Posição"
            value={pos}
            onChange={setPos}
            options={[{ value: 'all', label: 'Todos' }, ...(['GR', 'DEF', 'MED', 'AV'] as Pos[]).map((p) => ({ value: p, label: p }))]}
          />
          <label className="relative min-w-[12rem] flex-1">
            <span className="sr-only">Procurar jogador ou clube</span>
            <Icon name="search" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-dim" />
            <input className="input pl-9" placeholder="Procurar jogador ou clube" value={q} onChange={(e) => setQ(e.target.value)} />
          </label>
          <label className="w-auto">
            <span className="sr-only">Ordenar</span>
            <select className="input w-auto" value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
              <option value="ovr">Melhor OVR</option>
              <option value="new">Mais recentes</option>
              <option value="name">Nome</option>
            </select>
          </label>
        </div>
        <div className="flex flex-wrap gap-1.5" aria-label="Filtros">
          {RARITIES.map((r, i) => (
            <button key={r.name} className={`chip ${rarity === i ? 'chip-on' : ''}`} aria-pressed={rarity === i} onClick={() => setRarity(rarity === i ? null : i)}>
              <span className={`h-2 w-2 rounded-full`} style={{ background: RARITY_TONE[i as 0 | 1 | 2 | 3].glow }} />
              {r.name}
            </button>
          ))}
          {leagues.length > 1 &&
            leagues.map((l) => (
              <button key={l.id} className={`chip ${league === l.id ? 'chip-on' : ''}`} aria-pressed={league === l.id} onClick={() => setLeague(league === l.id ? null : l.id)}>
                {l.name}
              </button>
            ))}
          <button className={`chip ${dupes ? 'chip-on' : ''}`} aria-pressed={dupes} onClick={() => setDupes(!dupes)}>
            <Icon name="layers" className="h-3.5 w-3.5" />
            Só repetidas
          </button>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="nums text-sm text-sub">
            {fmt(shown.length)} {shown.length === 1 ? 'jogador' : 'jogadores'}
          </p>
          {selling ? (
            <span className="flex gap-2">
              <button className="btn-ghost btn-sm" onClick={pickDupes}>
                <Icon name="layers" className="h-3.5 w-3.5" />
                Selecionar repetidas
              </button>
              <button
                className="btn-ghost btn-sm"
                onClick={() => {
                  setSelling(false);
                  setPicked(new Set());
                  setConfirm(false);
                }}
              >
                Cancelar
              </button>
            </span>
          ) : (
            <button className="btn-ghost btn-sm" onClick={() => setSelling(true)}>
              <Icon name="coins" className="h-3.5 w-3.5" />
              Vender cartas
            </button>
          )}
        </div>
      </div>

      {shown.length === 0 ? (
        <EmptyState icon="search" title="Nenhum jogador com estes filtros" />
      ) : (
        <ul className="grid grid-cols-3 gap-2.5 sm:grid-cols-4 sm:gap-3 lg:grid-cols-6">
          {shown.slice(0, limit).map((g) => {
            const sel = g.free.filter((id) => picked.has(id)).length;
            return (
              <li key={g.p.id}>
                <button
                  className={`group relative block w-full rounded-xl text-left transition-transform focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber ${
                    selling && !g.free.length ? 'cursor-not-allowed opacity-45' : 'hover:-translate-y-0.5'
                  } ${sel ? 'ring-2 ring-amber ring-offset-2 ring-offset-ink' : ''}`}
                  onClick={() => (selling ? toggle(g) : setOpen(g.p.id))}
                  aria-pressed={selling ? sel > 0 : undefined}
                  aria-label={`${g.p.name}${g.cards.length > 1 ? `, ${g.cards.length} cópias` : ''}${g.inXI ? ', no onze' : ''}`}
                >
                  <PlayerCard face={faceOf(g.p)} />
                  <span className="pointer-events-none absolute inset-x-1 top-1 flex justify-between">
                    {g.inXI ? (
                      <span className="rounded bg-win px-1 text-[10px] font-black leading-4 text-ink" title="No onze">
                        XI
                      </span>
                    ) : (
                      <span />
                    )}
                    {g.cards.length > 1 && <span className="nums rounded bg-ink/85 px-1 text-[10px] font-black leading-4 text-amber ring-1 ring-amber/40">×{g.cards.length}</span>}
                  </span>
                  {selling && sel > 0 && (
                    <span className="nums absolute inset-x-0 bottom-1 mx-auto w-fit rounded-full bg-amber px-2 text-[11px] font-black leading-5 text-ink shadow">
                      {sel}/{g.free.length}
                    </span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {shown.length > limit && (
        <div className="flex justify-center">
          <button className="btn-ghost" onClick={() => setLimit((l) => l + CHUNK)}>
            Mostrar mais ({fmt(shown.length - limit)})
          </button>
        </div>
      )}

      {selling && (
        <div className="sticky bottom-4 z-20 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber/30 bg-panel/95 p-3 shadow-2xl backdrop-blur">
          <p className="nums text-sm">
            <b>{picked.size}</b> {picked.size === 1 ? 'carta' : 'cartas'} · <span className="text-amber">+{fmt(value)} fichas</span>
          </p>
          <span className="flex gap-2">
            {confirm && (
              <button className="btn-ghost btn-sm" onClick={() => setConfirm(false)}>
                Não
              </button>
            )}
            <button className={confirm ? 'btn-danger btn-sm' : 'btn-primary btn-sm'} disabled={!picked.size || !!busy} onClick={sell}>
              {busy === 'sell' ? 'A vender…' : confirm ? `Sim, vender ${picked.size}` : 'Vender'}
            </button>
          </span>
        </div>
      )}

      {open !== null && <Detail pid={open} groups={groups} onClose={() => setOpen(null)} />}
    </div>
  );
}

function Detail({ pid, groups, onClose }: { pid: number; groups: Group[]; onClose: () => void }) {
  const { act, busy } = useGame();
  const g = groups.find((x) => x.p.id === pid);
  // Vendeu-se a última cópia: não há nada para mostrar.
  useEffect(() => {
    if (!g) onClose();
  }, [g, onClose]);
  if (!g) return null;
  const p = g.p;
  const flag = flagOf(p.natCode);
  const st = p.stats;
  const spare = g.free.length;

  return (
    <Modal title={p.name} onClose={onClose} wide>
      <div className="grid gap-5 sm:grid-cols-[minmax(0,13rem)_1fr]">
        <PlayerCard face={faceOf(p)} attrs={p.attrs} className="mx-auto w-full max-w-[13rem]" />
        <div className="min-w-0 space-y-4">
          <div>
            <p className={`text-xs font-bold uppercase tracking-wider ${RARITY_TONE[p.rarity].text}`}>{RARITIES[p.rarity].name}</p>
            <h3 className="text-xl font-extrabold">{p.name}</h3>
            <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-sub">
              <span>{POS_NAME[p.pos]}</span>
              <span className="flex items-center gap-1.5">
                {p.clubLogo && <img src={p.clubLogo} alt="" className="h-4 w-4 object-contain" />}
                {p.club}
              </span>
              <span>{leagueName(p.league)}</span>
              <span className="flex items-center gap-1.5">
                {flag && <img src={flag} alt="" className="h-3 w-[18px] rounded-sm object-cover" />}
                {p.nat}
              </span>
              {p.age && <span>{p.age} anos</span>}
            </p>
          </div>
          <dl className="grid grid-cols-5 gap-1.5 text-center">
            {attrLabels(p.pos).map(([code, label], i) => (
              <div key={code} className="rounded-lg bg-white/[0.03] px-1 py-2 ring-1 ring-inset ring-line" title={label}>
                <dt className="text-[10px] font-semibold text-sub">{code}</dt>
                <dd className="nums text-lg font-black">{p.attrs[i]}</dd>
              </div>
            ))}
          </dl>
          {st && st.apps > 0 && (
            <div>
              <p className="label">
                Época {st.season}/{String((st.season + 1) % 100).padStart(2, '0')}
              </p>
              <dl className="grid grid-cols-5 gap-1.5 text-center text-sm">
                {(
                  [
                    ['Jogos', fmt(st.apps)],
                    ['Minutos', fmt(st.min)],
                    ['Golos', fmt(st.goals)],
                    ['Assist.', fmt(st.assists)],
                    ['Nota', st.rating ? fmt1(st.rating) : '—'],
                  ] as const
                ).map(([k, v]) => (
                  <div key={k} className="rounded-lg bg-white/[0.03] px-1 py-2 ring-1 ring-inset ring-line">
                    <dt className="text-[10px] font-semibold text-sub">{k}</dt>
                    <dd className="nums font-bold">{v}</dd>
                  </div>
                ))}
              </dl>
              <p className="mt-1.5 text-xs text-dim">A carta é refeita todas as semanas com estes números.</p>
            </div>
          )}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-white/[0.02] p-3">
            <p className="text-sm">
              <span className="nums font-bold">{g.cards.length}</span> {g.cards.length === 1 ? 'cópia' : 'cópias'}
              {g.inXI && <span className="ml-2 rounded bg-win-soft px-1.5 py-0.5 text-xs font-semibold text-win">Uma está no onze</span>}
              <span className="nums ml-2 text-sub">· vale {fmt(sellValue(p.ovr))} fichas</span>
            </p>
            {spare > 0 ? (
              <button className="btn-ghost btn-sm" disabled={!!busy} onClick={() => act('sell-one', 'sell', { ids: [g.free[g.free.length - 1]] })}>
                <Icon name="coins" className="h-3.5 w-3.5" />
                {busy === 'sell-one' ? 'A vender…' : 'Vender uma cópia'}
              </button>
            ) : (
              <span className="text-xs text-dim">Tira-o do onze para o poderes vender.</span>
            )}
          </div>
        </div>
      </div>
    </Modal>
  );
}
