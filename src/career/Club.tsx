import { useState } from "react";
import { Icon } from "../components/Icon";
import { Crest } from "../components/LogoSelect";
import { Modal } from "../components/Modal";
import { EmptyState } from "../components/ui";
import { leagueName } from "../game/core";
import { when } from "../game/util";
import { useCareer, type PastCareer } from "./ctx";
import { money, squadValue, trustLabel, type SeasonSummary } from "./rules";

// Clube: o currículo do treinador neste clube (temporada a temporada), os troféus e a saída pelo próprio pé.

export function CareerClubTab() {
  const { c, busy, act, toast, reload } = useCareer();
  const [quitting, setQuitting] = useState(false);
  const trophies = c.hist.flatMap((h) => h.trophies);
  const titles = trophies.filter((t) => t === "Campeonato").length;
  const quit = async () => {
    setQuitting(false);
    const d = await act("quit", "careerQuit");
    if (!d) return;
    toast(`Deixaste o ${c.club.name}.`, "info");
    reload();
  };

  return (
    <div className="space-y-4">
      <section className="card flex flex-wrap items-center gap-4 p-4">
        <Crest src={c.club.logo} size="xl" />
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-xl font-black">{c.club.name}</h2>
          <p className="text-sm text-sub">
            {leagueName(c.club.league)} · Mister {c.coach} · {c.num}.ª temporada
          </p>
        </div>
        <dl className="nums grid grid-cols-3 gap-4 text-center">
          <div>
            <dt className="text-[11px] uppercase tracking-wider text-sub">
              Troféus
            </dt>
            <dd className="text-2xl font-black text-amber">
              {trophies.length}
            </dd>
          </div>
          <div>
            <dt className="text-[11px] uppercase tracking-wider text-sub">
              Títulos
            </dt>
            <dd className="text-2xl font-black">{titles}</dd>
          </div>
          <div>
            <dt className="text-[11px] uppercase tracking-wider text-sub">
              Plantel vale
            </dt>
            <dd className="text-lg font-black">{money(squadValue(c.squad))}</dd>
          </div>
        </dl>
      </section>

      <section className="card p-4" aria-labelledby="hist-h">
        <h3
          id="hist-h"
          className="mb-3 flex items-center gap-2 text-sm font-bold"
        >
          <Icon name="book" className="h-4 w-4 text-sub" />
          Temporadas
        </h3>
        {c.hist.length ? (
          <History hist={c.hist} />
        ) : (
          <p className="text-sm text-sub">
            A primeira temporada ainda está a decorrer.
          </p>
        )}
      </section>

      <div className="flex justify-end">
        <button
          className="btn-ghost text-loss"
          disabled={!!busy}
          onClick={() => setQuitting(true)}
        >
          <Icon name="logout" className="h-4 w-4" />
          Demitir-me
        </button>
      </div>
      {quitting && (
        <Modal
          title={`Sair do ${c.club.name}?`}
          onClose={() => setQuitting(false)}
        >
          <p className="text-sm leading-relaxed text-sub">
            A carreira acaba aqui e fica no teu histórico. Depois podes começar
            outra, noutro clube (ou no mesmo, do zero).
          </p>
          <div className="mt-4 flex justify-end gap-2">
            <button className="btn-ghost" onClick={() => setQuitting(false)}>
              Ficar
            </button>
            <button className="btn-danger" onClick={quit}>
              Demitir-me
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}

function History({ hist }: { hist: SeasonSummary[] }) {
  return (
    <div className="overflow-x-auto">
      <table className="nums w-full text-sm">
        <thead>
          <tr className="text-left text-[11px] uppercase tracking-wider text-sub">
            <th className="py-1.5 font-semibold">Época</th>
            <th className="py-1.5 font-semibold">Lugar</th>
            <th className="py-1.5 font-semibold">Objetivo</th>
            <th className="py-1.5 font-semibold">Troféus</th>
            <th className="py-1.5 font-semibold">Marcador</th>
            <th className="py-1.5 text-right font-semibold">Direção</th>
          </tr>
        </thead>
        <tbody>
          {hist.map((h) => (
            <tr key={h.num} className="border-t border-line">
              <td className="py-2 font-semibold">
                <span className="flex items-center gap-1.5">
                  T{h.num}
                  {h.club && (
                    <span
                      className="flex min-w-0 items-center gap-1 text-xs font-normal text-sub"
                      title={h.club}
                    >
                      <Crest src={h.logo ?? null} size="xs" />
                      <span className="hidden max-w-[8rem] truncate sm:inline">
                        {h.club}
                      </span>
                    </span>
                  )}
                </span>
              </td>
              <td className="py-2">
                {h.pos}.º <span className="text-xs text-dim">/ {h.teams}</span>
              </td>
              <td className={`py-2 ${h.met ? "text-win" : "text-loss"}`}>
                <span className="flex items-center gap-1">
                  <Icon name={h.met ? "check" : "x"} className="h-3.5 w-3.5" />
                  {h.obj}.º
                </span>
              </td>
              <td className="py-2">
                {h.trophies.length ? (
                  <span className="flex flex-wrap gap-1">
                    {h.trophies.map((t) => (
                      <span
                        key={t}
                        className="flex items-center gap-1 rounded-full bg-amber-soft px-2 py-0.5 text-[11px] font-semibold text-amber"
                      >
                        <Icon name="trophy" className="h-3 w-3" />
                        {t}
                      </span>
                    ))}
                  </span>
                ) : (
                  <span className="text-dim">—</span>
                )}
              </td>
              <td className="py-2 text-xs">
                {h.scorer ? `${h.scorer.n} (${h.scorer.g})` : "—"}
              </td>
              <td className="py-2 text-right text-xs">
                {trustLabel(Math.round(h.trust))} · {Math.round(h.trust)}%
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Carreiras anteriores, no ecrã de começar. */
export function PastList({ past }: { past: PastCareer[] }) {
  if (!past.length)
    return <EmptyState icon="book" title="Sem carreiras anteriores" />;
  return (
    <section>
      <h3 className="mb-2 text-sm font-bold text-sub">Carreiras anteriores</h3>
      <ul className="space-y-2">
        {past.map((p) => {
          const hist = p.hist ?? [];
          const trophies = hist.flatMap((h) => h.trophies);
          return (
            <li
              key={p.id}
              className="card flex flex-wrap items-center gap-3 p-3"
            >
              <Crest src={p.info?.logo ?? null} size="md" />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold">
                  {p.info?.name ?? "Clube"}
                </span>
                <span className="text-xs text-sub">
                  {p.num} {p.num === 1 ? "temporada" : "temporadas"} ·{" "}
                  {p.status === "fired" ? "Despedido" : "Saiu pelo próprio pé"}{" "}
                  · {when(p.finished_at ?? p.created_at)}
                </span>
              </span>
              {trophies.length > 0 && (
                <span className="flex items-center gap-1 rounded-full bg-amber-soft px-2.5 py-1 text-xs font-semibold text-amber">
                  <Icon name="trophy" className="h-3.5 w-3.5" />
                  {trophies.length}{" "}
                  {trophies.length === 1 ? "troféu" : "troféus"}
                </span>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
