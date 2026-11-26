import { useMemo, useState } from 'react';
import { chatUi, tipFromItems } from '../lib/chat';
import { Link } from 'react-router-dom';
import { BetForm } from '../components/BetForm';
import { Icon } from '../components/Icon';
import { CardHeader, EmptyState, Meter, PageHeader } from '../components/ui';
import { useData } from '../context/DataContext';
import { money, odd as fmtOdd, plainPct } from '../lib/format';
import { slip, useSlip } from '../lib/slip';

/** Todas as combinações de k elementos de `arr`. */
function combos<T>(arr: T[], k: number): T[][] {
  if (k === 0) return [[]];
  if (arr.length < k) return [];
  const [head, ...rest] = arr;
  return [...combos(rest, k - 1).map((c) => [head, ...c]), ...combos(rest, k)];
}

const QUICK_STAKES = [5, 10, 25, 50];

export default function Multiples() {
  const { profile } = useData();
  const items = useSlip();
  const [stake, setStake] = useState(10);
  const [system, setSystem] = useState(0); // 0 = múltipla simples (todas)
  const [draft, setDraft] = useState({ match: '', market: '', odd: '' });
  const [register, setRegister] = useState(false);

  const valid = items.filter((i) => i.odd > 1);
  const combined = valid.reduce((a, i) => a * i.odd, 1);
  // Pernas do mesmo jogo não são independentes: o produto das odds não é a probabilidade real.
  const sameGame = [...valid.reduce((m, i) => m.set(i.match.trim().toLowerCase(), [...(m.get(i.match.trim().toLowerCase()) ?? []), i]), new Map<string, typeof valid>()).values()].filter((g) => g.length >= 2);
  const implied = valid.reduce((a, i) => a * (1 / i.odd), 1);

  const sys = useMemo(() => {
    if (!system || system >= valid.length) return null;
    const lines = combos(valid, system);
    const perLine = stake / lines.length;
    const returns = lines.map((l) => l.reduce((a, i) => a * i.odd, 1) * perLine);
    return { lines: lines.length, perLine, max: returns.reduce((a, b) => a + b, 0), min: Math.min(...returns) };
  }, [system, valid, stake]);

  function addDraft() {
    const o = Number(draft.odd.replace(',', '.'));
    if (!draft.match.trim() || !(o > 1)) return;
    slip.add({ match: draft.match.trim(), market: draft.market.trim() || '—', odd: o });
    setDraft({ match: '', market: '', odd: '' });
  }

  const draftOk = draft.match.trim() && Number(draft.odd.replace(',', '.')) > 1;
  const payout = sys ? sys.max : stake * combined;

  return (
    <div className="mx-auto max-w-[calc(24rem_+_70%)] space-y-6">
      <PageHeader
        icon="layers"
        title="Múltiplas"
        subtitle={
          <>
            Junta seleções vindas dos{' '}
            <Link to="/jogos" className="font-medium text-amber hover:underline">
              Jogos
            </Link>{' '}
            e das{' '}
            <Link to="/previsoes" className="font-medium text-amber hover:underline">
              Previsões
            </Link>
            , ou escreve-as à mão. Calcula múltiplas e sistemas.
          </>
        }
      />

      <div className="grid items-start gap-5 lg:grid-cols-[1fr_360px]">
        <section className="card overflow-hidden">
          <CardHeader
            title={
              <span className="flex items-center gap-2">
                Boletim
                <span className="nums rounded-full bg-amber-soft px-2 py-0.5 text-[11px] font-bold text-amber">{items.length}</span>
              </span>
            }
            icon="ticket"
            right={
              items.length > 0 && (
                <button className="inline-flex min-h-[32px] items-center gap-1.5 rounded-lg px-2 text-xs font-medium text-sub transition-colors hover:bg-loss-soft hover:text-loss" onClick={slip.clear}>
                  <Icon name="trash" className="h-3.5 w-3.5" /> Limpar
                </button>
              )
            }
          />

          {items.length === 0 ? (
            <div className="p-4">
              <EmptyState
                icon="ticket"
                title="O boletim está vazio"
                action={
                  <Link to="/jogos" className="btn-ghost">
                    <Icon name="ball" className="h-4 w-4" /> Ir aos jogos
                  </Link>
                }
              >
                Abre um jogo e carrega em “Múltipla” numa previsão, ou adiciona uma seleção à mão abaixo.
              </EmptyState>
            </div>
          ) : (
            <ol className="divide-y divide-line">
              {items.map((i, n) => (
                <li key={i.id} className="rise grid grid-cols-[28px_1fr_92px_40px] items-center gap-3 px-4 py-3">
                  <span className="nums grid h-7 w-7 place-items-center rounded-lg bg-white/[0.04] text-xs font-bold text-sub">{n + 1}</span>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold">{i.match}</p>
                    <p className="flex min-w-0 items-center gap-1.5 text-xs text-sub">
                      <span className="truncate rounded bg-white/[0.04] px-1.5 py-px font-medium text-fg/80">{i.market}</span>
                      {i.competition && <span className="truncate text-dim">{i.competition}</span>}
                    </p>
                  </div>
                  <label className="relative">
                    <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-xs text-dim">@</span>
                    <input
                      className={`input nums min-h-[40px] pl-6 text-right font-semibold ${i.odd > 1 ? '' : 'ring-1 ring-loss'}`}
                      inputMode="decimal"
                      aria-label={`Odd de ${i.match}`}
                      defaultValue={i.odd.toFixed(2)}
                      onBlur={(e) => {
                        const o = Number(e.target.value.replace(',', '.'));
                        if (o > 1) slip.update(i.id, { odd: o });
                        else e.target.value = i.odd.toFixed(2);
                      }}
                    />
                  </label>
                  <button
                    onClick={() => slip.remove(i.id)}
                    className="grid h-10 w-10 place-items-center rounded-lg text-dim transition-colors hover:bg-loss-soft hover:text-loss focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber"
                    aria-label={`Remover ${i.match}`}
                  >
                    <Icon name="x" className="h-4 w-4" />
                  </button>
                </li>
              ))}
            </ol>
          )}

          <form
            className="border-t border-line bg-white/[0.015] p-4"
            onSubmit={(e) => {
              e.preventDefault();
              addDraft();
            }}
          >
            <p className="eyebrow mb-2.5 flex items-center gap-1.5">
              <Icon name="pen" className="h-3.5 w-3.5" /> Adicionar à mão
            </p>
            <div className="grid gap-2 sm:grid-cols-[1.4fr_1fr_96px_auto]">
              <input className="input min-h-[44px]" aria-label="Jogo" placeholder="Jogo (ex.: Benfica vs Porto)" value={draft.match} onChange={(e) => setDraft({ ...draft, match: e.target.value })} />
              <input className="input min-h-[44px]" aria-label="Mercado" placeholder="Mercado" value={draft.market} onChange={(e) => setDraft({ ...draft, market: e.target.value })} />
              <input className="input nums min-h-[44px]" aria-label="Odd" placeholder="Odd" inputMode="decimal" value={draft.odd} onChange={(e) => setDraft({ ...draft, odd: e.target.value })} />
              <button className="btn-ghost min-h-[44px]" disabled={!draftOk}>
                <Icon name="plus" className="h-4 w-4" /> Adicionar
              </button>
            </div>
          </form>
        </section>

        <aside className="space-y-4 lg:sticky lg:top-6">
          {/* Talão */}
          <div className="card overflow-hidden">
            <div className="relative bg-gradient-to-br from-amber/[0.14] via-amber/[0.04] to-transparent px-5 pb-5 pt-4">
              <p className="eyebrow">{sys ? `Sistema ${system}/${valid.length}` : valid.length ? `Múltipla de ${valid.length}` : 'Odd total'}</p>
              <p className="nums mt-1 text-4xl font-extrabold tracking-tight text-amber">{valid.length ? fmtOdd(combined) : '—'}</p>
              {sameGame.length > 0 && (
                <p role="note" className="mt-3 flex gap-2 rounded-lg border border-loss/30 bg-loss-soft p-2.5 text-xs leading-relaxed text-sub">
                  <Icon name="alert" className="mt-0.5 h-4 w-4 shrink-0 text-loss" />
                  <span>
                    <b className="text-loss">Pernas do mesmo jogo</b> ({sameGame.map((g) => `${g[0].match}: ${g.length}`).join(' · ')}). Não são independentes (ex.: Mais de 2.5 e Ambas marcam sobem juntas;
                    Menos de 2.5 e Ambas marcam chocam), por isso esta odd é só o produto e não a probabilidade real. A casa só as aceita juntas em "criar aposta", com odd própria, e
                    um só jogo decide {sameGame.reduce((a, g) => a + g.length, 0)} das {valid.length} pernas.
                  </span>
                </p>
              )}
              <div className="mt-3">
                <div className="mb-1.5 flex justify-between text-xs">
                  <span className="text-sub">Prob. implícita</span>
                  <span className="nums font-semibold">{valid.length ? plainPct(implied * 100) : '—'}</span>
                </div>
                <Meter value={valid.length ? implied * 100 : 0} />
                <p className="mt-1.5 text-[11px] text-dim">Sem margem da casa</p>
              </div>
            </div>

            <div className="space-y-4 border-t border-dashed border-line p-5">
              <div>
                <label className="label" htmlFor="ms-stake">
                  Stake
                </label>
                <div className="relative">
                  <input
                    id="ms-stake"
                    className="input nums min-h-[44px] pr-8 text-base font-semibold"
                    type="number"
                    min={0}
                    step="0.5"
                    value={stake}
                    onChange={(e) => setStake(Math.max(0, Number(e.target.value)))}
                  />
                  <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sub">€</span>
                </div>
                <div className="mt-2 grid grid-cols-4 gap-1.5">
                  {QUICK_STAKES.map((v) => (
                    <button key={v} type="button" onClick={() => setStake(v)} className={`chip nums justify-center ${stake === v ? 'chip-on' : ''}`}>
                      {v}€
                    </button>
                  ))}
                </div>
              </div>

              {valid.length >= 3 && (
                <div>
                  <span className="label">Tipo de aposta</span>
                  <div className="flex flex-wrap gap-1.5">
                    <button className={`chip ${system === 0 ? 'chip-on' : ''}`} onClick={() => setSystem(0)}>
                      Múltipla {valid.length}/{valid.length}
                    </button>
                    {Array.from({ length: valid.length - 2 }, (_, i) => i + 2).map((k) => (
                      <button key={k} className={`chip nums ${system === k ? 'chip-on' : ''}`} onClick={() => setSystem(k)}>
                        Sistema {k}/{valid.length}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <dl className="space-y-2 rounded-xl bg-white/[0.03] p-3 text-sm">
                {sys ? (
                  <>
                    <Row label="Linhas" value={`${sys.lines} × ${money(sys.perLine, profile)}`} />
                    <Row label={`Retorno mínimo (${system} certas)`} value={money(sys.min, profile)} />
                  </>
                ) : (
                  <Row label="Lucro potencial" value={valid.length ? money(stake * (combined - 1), profile) : '—'} />
                )}
                <div className="flex items-baseline justify-between gap-3 border-t border-line pt-2">
                  <dt className="text-sub">{sys ? 'Retorno máximo' : 'Retorno potencial'}</dt>
                  <dd className="nums text-xl font-extrabold text-win">{valid.length ? money(payout, profile) : '—'}</dd>
                </div>
              </dl>

              <button className="btn-primary min-h-[48px] w-full text-base" disabled={valid.length < 2 || !(stake > 0)} onClick={() => setRegister(true)}>
                <Icon name="check" className="h-5 w-5" strokeWidth={2.2} /> Registar na banca
              </button>
              <button className="btn-ghost min-h-[44px] w-full" disabled={!valid.length} onClick={() => chatUi.share(tipFromItems(valid))}>
                <Icon name="share" className="h-4 w-4" /> Partilhar no chat
              </button>
              {valid.length < 2 && (
                <p className="flex items-center justify-center gap-1.5 text-center text-xs text-dim">
                  <Icon name="info" className="h-3.5 w-3.5" /> Precisas de pelo menos 2 seleções.
                </p>
              )}
            </div>
          </div>
        </aside>
      </div>

      {register && (
        <BetForm
          onClose={() => setRegister(false)}
          initial={{
            bet_type: 'multiple',
            odd: +(sys ? sys.max / stake : combined).toFixed(2),
            stake,
            market: sys ? `Sistema ${system}/${valid.length}` : `Múltipla ${valid.length}`,
            selection: valid.map((i) => `${i.match} — ${i.market} @${i.odd.toFixed(2)}`).join(' | '),
            competition: [...new Set(valid.map((i) => i.competition).filter(Boolean))].join(', ') || '',
            legs: valid.map((i) => {
              const [home, away] = i.match.split(/\s+(?:vs\.?|-|–|x)\s+/i);
              return { competition: i.competition ?? null, home: away ? home.trim() : i.match, away: away ? away.trim() : '', market: i.market, odd: i.odd, moment: 'pre' as const, date: i.date ?? null };
            }),
          }}
        />
      )}
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="text-sub">{label}</dt>
      <dd className="nums font-semibold">{value}</dd>
    </div>
  );
}
