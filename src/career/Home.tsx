import { useState } from "react";
import { Icon, type IconName } from "../components/Icon";
import { Crest } from "../components/LogoSelect";
import { Modal } from "../components/Modal";
import { Meter } from "../components/ui";
import { beatenBy, leagueName, STYLES, type Style } from "../game/core";
import type { MatchFull } from "../game/api";
import { LastRound, TeamBlock } from "../game/Season";
import { StylePicker } from "../game/Play";
import { COMP_NAME, eventName, ME, myTie, peek } from "../game/seasonRules";
import { useCareer, type CareerRow } from "./ctx";
import {
  expiring,
  leaguePos,
  money,
  objectiveText,
  START_TRUST,
  trustLabel,
  wagesOf,
  windowOpen,
  windowText,
  type Job,
  type News,
} from "./rules";

// Início da carreira: a direção (confiança e objetivo), as contas, o próximo jogo, as propostas que chegaram e as
// notícias do clube. É aqui que se joga.

const NEWS_ICON: Record<News["t"], IconName> = {
  buy: "trendUp",
  sell: "trendDown",
  offer: "coins",
  inj: "stethoscope",
  board: "shield",
  youth: "sparkles",
  contract: "pen",
  info: "info",
  loan: "refresh",
  scout: "eye",
  job: "compass",
};

/** Cor da confiança da direção. */
const trustTone = (t: number) =>
  t >= 60 ? "bg-win" : t >= 35 ? "bg-amber" : "bg-loss";

export function CareerHome({
  go,
}: {
  go: (t: "plantel" | "mercado" | "temporada" | "clube") => void;
}) {
  const { c, row, ovr, club } = useCareer();
  const s = c.s;
  const teams = s.lg.teams.length;
  const pos = leaguePos(s);
  const wages = wagesOf(c.squad);
  const trust = Math.round(c.trust);
  const ending = expiring(c).length;
  const injured = c.squad.filter((p) => p.inj > 0).length;

  return (
    <div className="space-y-4">
      <section className="card flex flex-wrap items-center gap-4 p-4">
        <Crest src={c.club.logo} size="lg" />
        <div className="min-w-0 flex-1">
          <p className="eyebrow">
            Temporada {row.num} · {leagueName(c.club.league)}
            {s.myEuro && (
              <span className="text-amber"> · {COMP_NAME[s.myEuro]}</span>
            )}
          </p>
          <h2 className="truncate text-xl font-black">{c.club.name}</h2>
          <p className="text-sm text-sub">Mister {c.coach}</p>
        </div>
        <dl className="nums grid grid-cols-3 gap-4 text-center">
          <div>
            <dt className="text-[11px] uppercase tracking-wider text-sub">
              OVR
            </dt>
            <dd className="text-2xl font-black">{Math.round(ovr)}</dd>
          </div>
          <div>
            <dt className="text-[11px] uppercase tracking-wider text-sub">
              Lugar
            </dt>
            <dd
              className={`text-2xl font-black ${pos <= c.obj ? "text-win" : "text-loss"}`}
            >
              {pos}.º
            </dd>
          </div>
          <div>
            <dt className="text-[11px] uppercase tracking-wider text-sub">
              Plantel
            </dt>
            <dd className="text-2xl font-black">{c.squad.length}</dd>
          </div>
        </dl>
      </section>

      <div className="grid gap-4 md:grid-cols-2">
        <section className="card space-y-3 p-4" aria-labelledby="board-h">
          <h3
            id="board-h"
            className="flex items-center gap-2 text-sm font-bold"
          >
            <Icon name="shield" className="h-4 w-4 text-sub" />
            Direção
          </h3>
          <div>
            <div className="mb-1 flex items-baseline justify-between text-sm">
              <span className="text-sub">Confiança</span>
              <span className="nums font-bold">
                {trustLabel(trust)} · {trust}%
              </span>
            </div>
            <Meter value={trust} tone={trustTone(trust)} />
          </div>
          <p className="flex items-start gap-2 text-sm">
            <Icon
              name="target"
              className="mt-0.5 h-4 w-4 shrink-0 text-amber"
            />
            <span>
              <span className="font-semibold">
                {objectiveText(c.obj, teams)}
              </span>
              <span className="block text-xs text-sub">
                {pos <= c.obj
                  ? "Neste momento estás a cumprir."
                  : `Estás ${pos - c.obj} ${pos - c.obj === 1 ? "lugar" : "lugares"} abaixo do pedido.`}{" "}
                Os jogos do campeonato mexem na confiança conforme o que se
                esperava contra cada adversário.
              </span>
            </span>
          </p>
        </section>

        <section className="card space-y-3 p-4" aria-labelledby="money-h">
          <h3
            id="money-h"
            className="flex items-center gap-2 text-sm font-bold"
          >
            <Icon name="wallet" className="h-4 w-4 text-sub" />
            Finanças
          </h3>
          <dl className="nums grid grid-cols-2 gap-3 text-sm">
            <div>
              <dt className="text-xs text-sub">Transferências</dt>
              <dd className="text-lg font-black text-amber">
                {money(c.budget)}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-sub">Folha salarial / semana</dt>
              <dd className="text-lg font-black">
                {money(wages)}{" "}
                <span className="text-xs font-semibold text-sub">
                  de {money(c.wageCap)}
                </span>
              </dd>
            </div>
          </dl>
          <Meter
            value={(wages / Math.max(1, c.wageCap)) * 100}
            tone={wages > c.wageCap * 0.95 ? "bg-loss" : "bg-wait"}
          />
          <p className="flex items-center gap-2 text-xs text-sub">
            <Icon
              name={windowOpen(c) ? "swap" : "lock"}
              className={`h-3.5 w-3.5 ${windowOpen(c) ? "text-win" : ""}`}
            />
            {windowText(c)}
          </p>
        </section>
      </div>

      {(ending > 0 || injured > 0) && (
        <ul className="flex flex-wrap gap-2 text-xs">
          {ending > 0 && (
            <li>
              <button className="chip" onClick={() => go("plantel")}>
                <Icon name="pen" className="h-3.5 w-3.5 text-amber" />
                {ending} {ending === 1 ? "contrato acaba" : "contratos acabam"}{" "}
                esta temporada
              </button>
            </li>
          )}
          {injured > 0 && (
            <li>
              <button className="chip" onClick={() => go("plantel")}>
                <Icon name="stethoscope" className="h-3.5 w-3.5 text-loss" />
                {injured} {injured === 1 ? "lesionado" : "lesionados"}
              </button>
            </li>
          )}
        </ul>
      )}

      {c.end ? <SeasonOver /> : <NextMatch go={go} />}
      <Offers />
      {/* Em ecrãs largos, lado a lado; se só houver um dos dois, ocupa a largura toda. */}
      <div className="grid items-start gap-4 lg:grid-cols-2 lg:[&>*:only-child]:col-span-2">
        <LastRound s={s} club={club} />
        <NewsFeed />
      </div>
    </div>
  );
}

function NextMatch({ go }: { go: (t: "plantel") => void }) {
  const { c, club, busy, act, watch, toast } = useCareer();
  const s = c.s;
  const next = s.day < s.cal.length ? s.cal[s.day] : null;
  const t = next ? myTie(peek(s, next)) : null;
  const oppId = t ? (t.tie.h === ME ? t.tie.a : t.tie.h) : null;
  const opp = oppId != null ? s.clubs[oppId] : null;
  const hint = opp ? beatenBy(opp.s) : c.st;
  const [style, setStyle] = useState<Style>(c.st);

  const play = async () => {
    const d = await act<{ career?: CareerRow; match?: MatchFull | null }>(
      "play",
      "careerPlay",
      { style },
    );
    if (!d) return;
    if (d.match) watch(d.match);
    else if (d.career?.data.end) toast("A temporada acabou.", "info");
  };

  if (!next || !t || !opp)
    return (
      <section className="card flex flex-col items-center gap-3 p-6 text-center">
        <p className="text-sm text-sub">
          Já não há jogos teus nesta temporada. Joga para fechar as contas da
          época.
        </p>
        <button className="btn-primary" disabled={!!busy} onClick={play}>
          <Icon name="skip" className="h-4 w-4" />
          {busy === "play" ? "A fechar…" : "Acabar a temporada"}
        </button>
      </section>
    );

  return (
    <section className="card space-y-4 p-4" aria-labelledby="next-h">
      <p id="next-h" className="eyebrow">
        Próximo jogo · {eventName(s, next, t.comp)}
      </p>
      <div className="flex items-center justify-between gap-3">
        <TeamBlock id={t.tie.h} club={club} />
        <span className="text-xs font-bold text-dim">VS</span>
        <TeamBlock id={t.tie.a} club={club} />
      </div>
      <p className="text-center text-xs text-sub">
        {t.tie.h === ME ? "Jogas em casa" : "Jogas fora"} · eles jogam em{" "}
        {opp.f}, {STYLES[opp.s].name.toLowerCase()}
      </p>
      <StylePicker value={style} onChange={setStyle} hint={hint} />
      <div className="flex flex-col gap-2 sm:flex-row">
        <button className="btn-primary flex-1" disabled={!!busy} onClick={play}>
          <Icon name="play" className="h-4 w-4" />
          {busy === "play" ? "A jogar…" : "Jogar"}
        </button>
        <button className="btn-ghost" onClick={() => go("plantel")}>
          <Icon name="users" className="h-4 w-4" />
          Mexer no onze
        </button>
      </div>
      <p className="text-xs text-dim">
        Quem está lesionado ou muito cansado sai do onze sozinho; o banco entra
        pelo melhor disponível.
      </p>
    </section>
  );
}

function SeasonOver() {
  const { c, busy, act, toast } = useCareer();
  const e = c.end!;
  const next = async () => {
    const d = await act<{ career?: CareerRow }>("next", "careerNext");
    if (d?.career)
      toast(`Começou a temporada ${d.career.num}. Bom trabalho, mister!`, "ok");
  };
  return (
    <section
      className="card space-y-4 border-amber/40 p-4"
      aria-labelledby="end-h"
    >
      <div className="flex items-start gap-3">
        <span
          className={`grid h-11 w-11 shrink-0 place-items-center rounded-xl ${e.met ? "bg-win/15 text-win" : "bg-loss/15 text-loss"}`}
        >
          <Icon name={e.met ? "trophy" : "alert"} className="h-5 w-5" />
        </span>
        <div>
          <h3 id="end-h" className="text-base font-bold">
            Fim da temporada {e.num}: {e.pos}.º lugar em {e.teams}
          </h3>
          <p className="text-sm text-sub">
            {e.met
              ? "Objetivo cumprido."
              : `O objetivo era acabar nos ${e.obj} primeiros.`}{" "}
            A direção deu {money(e.prize)} para o mercado.
          </p>
        </div>
      </div>
      {e.trophies.length > 0 && (
        <ul className="flex flex-wrap gap-1.5">
          {e.trophies.map((t) => (
            <li
              key={t}
              className="flex items-center gap-1 rounded-full bg-amber-soft px-2.5 py-1 text-xs font-semibold text-amber"
            >
              <Icon name="trophy" className="h-3.5 w-3.5" />
              {t}
            </li>
          ))}
        </ul>
      )}
      {e.scorer && (
        <p className="text-sm text-sub">
          Melhor marcador:{" "}
          <span className="font-semibold text-fg">{e.scorer.n}</span> (
          {e.scorer.g} golos)
        </p>
      )}
      {c.sacked ? (
        <p
          className="flex items-start gap-2 rounded-xl border border-loss/40 bg-loss/10 p-3 text-sm text-loss"
          role="alert"
        >
          <Icon name="alert" className="mt-0.5 h-4 w-4 shrink-0" />A direção
          dispensou-te. Aceita um dos convites abaixo para continuares noutro
          clube; se os recusares todos, a carreira acaba.
        </p>
      ) : (
        <>
          <p className="text-xs text-dim">
            O mercado está aberto. Na passagem de época os jogadores evoluem e
            fazem anos, alguns retiram-se, os contratos acabados saem, os
            emprestados voltam e sobem miúdos da formação.
          </p>
          <button
            className="btn-primary w-full sm:w-auto"
            disabled={!!busy}
            onClick={next}
          >
            <Icon name="skip" className="h-4 w-4" />
            {busy === "next"
              ? "A preparar…"
              : `Começar a temporada ${e.num + 1} no ${c.club.name}`}
          </button>
        </>
      )}
      <Jobs />
    </section>
  );
}

/** Convites de outros clubes no fim da temporada. */
function Jobs() {
  const { c, busy, act, toast } = useCareer();
  const [pick, setPick] = useState<Job | null>(null);
  const jobs = c.jobs ?? [];
  if (!jobs.length) return null;
  const answer = async (j: Job, accept: boolean) => {
    setPick(null);
    const d = await act<{ career?: CareerRow }>("job", "careerJob", {
      id: j.id,
      accept,
    });
    if (d?.career && accept) toast(`Bem-vindo ao ${j.name}, mister!`, "ok");
  };
  return (
    <div className="border-t border-line pt-4">
      <h4 className="mb-2 flex items-center gap-2 text-sm font-bold">
        <Icon name="compass" className="h-4 w-4 text-amber" />
        {jobs.length === 1
          ? "Um clube quer-te"
          : `${jobs.length} clubes querem-te`}
      </h4>
      <ul className="space-y-2">
        {jobs.map((j) => (
          <li
            key={j.id}
            className="flex flex-wrap items-center gap-3 rounded-xl border border-line bg-white/[0.02] p-3"
          >
            <Crest src={j.logo} size="md" />
            <span className="min-w-0 flex-1">
              <span className="block truncate font-semibold">{j.name}</span>
              <span className="text-xs text-sub">
                {leagueName(j.league)} · OVR {j.ovr}
              </span>
            </span>
            <span className="flex gap-1.5">
              <button
                className="btn-ghost px-3 py-1.5 text-sm"
                disabled={!!busy}
                onClick={() => answer(j, false)}
              >
                Recusar
              </button>
              <button
                className="btn-primary px-3 py-1.5 text-sm"
                disabled={!!busy}
                onClick={() => setPick(j)}
              >
                Aceitar
              </button>
            </span>
          </li>
        ))}
      </ul>
      {pick && (
        <Modal title={`Treinar o ${pick.name}?`} onClose={() => setPick(null)}>
          <p className="text-sm leading-relaxed text-sub">
            Deixas o {c.club.name} e começas a temporada {c.num + 1} no{" "}
            {pick.name} ({leagueName(pick.league)}), com o plantel real do
            clube, um orçamento novo e a confiança da direção a {START_TRUST}%.
            O teu currículo e os troféus vêm contigo; o orçamento que sobra e os
            jogadores do {c.club.name} ficam lá.
          </p>
          <div className="mt-4 flex justify-end gap-2">
            <button className="btn-ghost" onClick={() => setPick(null)}>
              Ficar a pensar
            </button>
            <button
              className="btn-primary"
              disabled={!!busy}
              onClick={() => answer(pick, true)}
            >
              {busy === "job" ? "A assinar…" : `Assinar pelo ${pick.name}`}
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}

function Offers() {
  const { c, busy, act, toast } = useCareer();
  if (!c.offers.length) return null;
  const open = windowOpen(c);
  const answer = async (id: number, accept: boolean) => {
    const o = c.offers.find((x) => x.id === id);
    const d = await act("offer" + id, "careerOffer", { id, accept });
    if (d && accept && o) toast(`Negócio fechado: +${money(o.fee)}.`, "ok");
  };
  return (
    <section className="card p-4" aria-labelledby="offers-h">
      <h3
        id="offers-h"
        className="mb-3 flex items-center gap-2 text-sm font-bold"
      >
        <Icon name="coins" className="h-4 w-4 text-amber" />
        Propostas pelos teus jogadores
      </h3>
      <ul className="space-y-2">
        {c.offers.map((o) => {
          const p = c.squad.find((x) => x.id === o.pid);
          return (
            <li
              key={o.id}
              className="flex flex-wrap items-center gap-3 rounded-xl border border-line bg-white/[0.02] p-3"
            >
              <Crest src={o.logo} size="sm" />
              <span className="min-w-0 flex-1 text-sm">
                <span className="block">
                  <span className="font-semibold">{o.name}</span> quer{" "}
                  <span className="font-semibold">{p?.n ?? "?"}</span>
                  {p && <span className="text-sub"> ({p.o})</span>}
                </span>
                <span className="nums text-lg font-black text-amber">
                  {money(o.fee)}
                </span>
              </span>
              <span className="flex gap-2">
                <button
                  className="btn-ghost"
                  disabled={!!busy}
                  onClick={() => answer(o.id, false)}
                >
                  Recusar
                </button>
                <button
                  className="btn-primary"
                  disabled={!!busy || !open}
                  title={open ? undefined : "Só com o mercado aberto"}
                  onClick={() => answer(o.id, true)}
                >
                  <Icon name="check" className="h-4 w-4" />
                  Aceitar
                </button>
              </span>
            </li>
          );
        })}
      </ul>
      {!open && (
        <p className="mt-2 text-xs text-dim">
          Com o mercado fechado só dá para recusar. As propostas caem ao fim de
          alguns jogos.
        </p>
      )}
    </section>
  );
}

function NewsFeed() {
  const { c } = useCareer();
  if (!c.news.length) return null;
  return (
    <section className="card p-4" aria-labelledby="news-h">
      <h3
        id="news-h"
        className="mb-2 flex items-center gap-2 text-sm font-bold"
      >
        <Icon name="bell" className="h-4 w-4 text-sub" />
        Notícias do clube
      </h3>
      <ul className="divide-y divide-line">
        {c.news.map((n, i) => (
          <li key={i} className="flex items-start gap-3 py-2 text-sm">
            <Icon
              name={NEWS_ICON[n.t] ?? "info"}
              className="mt-0.5 h-4 w-4 shrink-0 text-sub"
            />
            <span className="min-w-0 flex-1 leading-relaxed">{n.m}</span>
            <span className="nums shrink-0 text-[11px] text-dim">T{n.s}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
