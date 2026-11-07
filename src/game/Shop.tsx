import { useEffect, useState } from 'react';
import { Icon } from '../components/Icon';
import { packById, PACKS, RARITIES, type PackDef } from './core';
import { PackArt } from './Pack';
import { useGame } from './store';
import { fmt, fmt1, RARITY_TONE } from './util';

// Loja: packs à venda (os de liga só aparecem para as ligas que já têm cartas) e os packs que o clube já tem por
// abrir. Os packs caros pedem um segundo toque para confirmar; não há janela por cima, porque a abertura vem a seguir.

const MAX_CARDS = 1200;

export function ShopScreen() {
  const { profile, pool, packs, cards } = useGame();
  if (!profile) return null;
  const built = new Set(pool?.built ?? []);
  const main = PACKS.filter((p) => p.shop && !p.league);
  const leagues = PACKS.filter((p) => p.shop && p.league && built.has(p.league));
  const room = MAX_CARDS - cards.length;

  return (
    <div className="space-y-6">
      {packs.length > 0 && <Unopened />}
      {room < 15 && (
        <p className="card flex items-start gap-2 border-loss/30 p-4 text-sm text-sub">
          <Icon name="alert" className="mt-0.5 h-4 w-4 shrink-0 text-loss" />A coleção está quase cheia ({fmt(cards.length)} de {fmt(MAX_CARDS)} cartas). Vende repetidas na Coleção para teres espaço.
        </p>
      )}
      <section>
        <h2 className="mb-3 text-lg font-bold">Packs</h2>
        <div className="grid gap-3 md:grid-cols-2">
          {main.map((p) => (
            <Offer key={p.id} def={p} />
          ))}
        </div>
      </section>
      {leagues.length > 0 && (
        <section>
          <h2 className="mb-1 text-lg font-bold">Packs de liga</h2>
          <p className="mb-3 text-sm text-sub">Cinco cartas só de uma liga: bom para juntar jogadores do mesmo campeonato e ganhar entrosamento.</p>
          <div className="grid gap-3 md:grid-cols-2">
            {leagues.map((p) => (
              <Offer key={p.id} def={p} />
            ))}
          </div>
        </section>
      )}
      <p className="text-xs leading-relaxed text-dim">
        As probabilidades são por carta. As cartas mudam todas as semanas com a forma real dos jogadores; as que já tens ficam com os valores novos. Fichas ganham-se a jogar e no prémio diário: não se compram.
      </p>
    </div>
  );
}

function Unopened() {
  const { packs, act, busy } = useGame();
  // Os do mesmo tipo juntos: abre-se um de cada vez, o mais antigo primeiro.
  const groups = new Map<string, number[]>();
  for (const p of packs) groups.set(p.kind, [...(groups.get(p.kind) ?? []), p.id]);
  return (
    <section className="card p-4">
      <h2 className="mb-3 flex items-center gap-2 text-base font-bold">
        <Icon name="gift" className="h-4 w-4 text-amber" /> Por abrir <span className="nums text-sub">({packs.length})</span>
      </h2>
      <div className="flex flex-wrap gap-4">
        {[...groups].map(([kind, ids]) => (
          <div key={kind} className="flex w-28 flex-col items-center gap-2">
            <div className="relative w-full">
              <PackArt kind={kind} />
              {ids.length > 1 && <span className="nums absolute -right-2 -top-2 rounded-full bg-amber px-2 py-0.5 text-xs font-black text-ink shadow">×{ids.length}</span>}
            </div>
            <button className="btn-primary btn-sm w-full" disabled={!!busy} onClick={() => act(`open-${ids[0]}`, 'open', { id: ids[0] })}>
              {busy === `open-${ids[0]}` ? 'A abrir…' : 'Abrir'}
            </button>
            <span className="sr-only">{packById(kind)?.name}</span>
          </div>
        ))}
      </div>
    </section>
  );
}

function Offer({ def }: { def: PackDef }) {
  const { profile, act, busy } = useGame();
  const [confirm, setConfirm] = useState(false);
  useEffect(() => {
    if (!confirm) return;
    const t = window.setTimeout(() => setConfirm(false), 5000);
    return () => clearTimeout(t);
  }, [confirm]);
  const coins = profile?.coins ?? 0;
  const short = def.price - coins;
  const total = def.weights.reduce((s, w) => s + w, 0);
  const key = `buy-${def.id}`;

  const buy = () => {
    if (def.price >= 10000 && !confirm) return setConfirm(true);
    setConfirm(false);
    act(key, 'buy', { pack: def.id });
  };

  return (
    <article className="card flex gap-4 p-4">
      <PackArt kind={def.id} className="w-24 shrink-0 self-start sm:w-28" />
      <div className="flex min-w-0 flex-1 flex-col">
        <h3 className="text-base font-bold">{def.name}</h3>
        <p className="text-sm text-sub">{def.blurb}</p>
        <ul className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs" aria-label="Probabilidades por carta">
          {def.weights.map((w, r) =>
            w > 0 ? (
              <li key={r} className="nums">
                <span className={`font-semibold ${RARITY_TONE[r as 0 | 1 | 2 | 3].text}`}>{RARITIES[r].name}</span> <span className="text-sub">{fmt1((w / total) * 100)}%</span>
              </li>
            ) : null,
          )}
        </ul>
        <div className="mt-auto flex flex-wrap items-center justify-between gap-2 pt-3">
          <span className="nums flex items-center gap-1.5 text-lg font-black">
            <Icon name="coins" className="h-4 w-4 text-amber" />
            {fmt(def.price)}
          </span>
          {short > 0 ? (
            <span className="nums text-xs font-semibold text-dim">Faltam {fmt(short)} fichas</span>
          ) : confirm ? (
            <span className="flex gap-1.5">
              <button className="btn-ghost btn-sm" onClick={() => setConfirm(false)}>
                Cancelar
              </button>
              <button className="btn-primary btn-sm" onClick={buy} disabled={!!busy}>
                Confirmar
              </button>
            </span>
          ) : (
            <button className="btn-primary btn-sm" onClick={buy} disabled={!!busy}>
              {busy === key ? 'A comprar…' : 'Comprar'}
            </button>
          )}
        </div>
      </div>
    </article>
  );
}
