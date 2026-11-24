import { useCallback, useEffect, useMemo, useState } from "react";
import { Icon, type IconName } from "../components/Icon";
import { Crest } from "../components/LogoSelect";
import { EmptyState, PageHeader, SkeletonList } from "../components/ui";
import "../game/game.css";
import { call, type MatchFull } from "../game/api";
import { LEAGUES, leagueName } from "../game/core";
import { Viewer } from "../game/Match";
import {
  CareerProvider,
  errMsg,
  Toasts,
  useCareer,
  useToasts,
  type CareerResp,
  type CareerRow,
  type PickClub,
} from "../career/ctx";
import { CareerHome } from "../career/Home";
import { CareerSquad } from "../career/Squad";
import { CareerMarket } from "../career/Market";
import { CareerSeason } from "../career/SeasonTab";
import { CareerClubTab, PastList } from "../career/Club";
import { money } from "../career/rules";

// Carreira de treinador: pegas num clube real (com os jogadores reais do pool do Craques), geres o plantel, o
// orçamento e os contratos, compras e vendes no mercado e respondes à direção temporada após temporada. É um jogo à
// parte do Craques: não gasta nem dá fichas e não mexe nas cartas.

type Tab = "inicio" | "plantel" | "mercado" | "temporada" | "clube";
const NAV: { id: Tab; label: string; icon: IconName }[] = [
  { id: "inicio", label: "Início", icon: "home" },
  { id: "plantel", label: "Plantel", icon: "users" },
  { id: "mercado", label: "Mercado", icon: "swap" },
  { id: "temporada", label: "Temporada", icon: "trophy" },
  { id: "clube", label: "Clube", icon: "shield" },
];

export default function Carreira() {
  const { toasts, toast } = useToasts();
  const [data, setData] = useState<CareerResp | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [n, setN] = useState(0);
  const [watching, setWatching] = useState<{
    m: MatchFull;
    replay: boolean;
  } | null>(null);
  const reload = useCallback(() => setN((x) => x + 1), []);
  const watch = useCallback(
    (m: MatchFull, replay = false) => setWatching({ m, replay }),
    [],
  );

  useEffect(() => {
    let alive = true;
    setError(null);
    call<CareerResp>("career")
      .then((d) => alive && setData(d))
      .catch((e) => alive && setError(errMsg(e)));
    return () => {
      alive = false;
    };
  }, [n]);

  const setRow = useCallback(
    (r: CareerRow) => {
      // Despedido (ou a carreira acabou): volta ao ecrã de começar, com esta nas anteriores.
      if (r.status !== "active") {
        toast(
          r.status === "fired"
            ? `Foste despedido do ${r.data.club.name}.`
            : "Carreira terminada.",
          r.status === "fired" ? "err" : "info",
        );
        reload();
        return;
      }
      setData((d) => (d ? { ...d, career: r } : d));
    },
    [toast, reload],
  );

  let body;
  if (error && !data)
    body = (
      <EmptyState
        icon="alert"
        title="Não deu para carregar"
        action={
          <button className="btn-ghost" onClick={reload}>
            <Icon name="refresh" className="h-4 w-4" />
            Tentar outra vez
          </button>
        }
      >
        {error}
      </EmptyState>
    );
  else if (!data) body = <SkeletonList rows={4} className="h-16" />;
  else if (!data.career)
    body = (
      <Start
        data={data}
        toast={toast}
        onStarted={(r) => setData({ ...data, career: r })}
      />
    );
  else
    body = (
      <CareerProvider
        row={data.career}
        setRow={setRow}
        toast={toast}
        watch={watch}
        reload={reload}
      >
        <Shell />
      </CareerProvider>
    );

  return (
    <div className="mx-auto max-w-[calc(24rem_+_70%)] space-y-6">
      <PageHeader
        icon="compass"
        title="Carreira de treinador"
        subtitle="Escolhe um clube real, gere o plantel e o orçamento, negoceia no mercado e cumpre os objetivos da direção, temporada após temporada."
        actions={
          data?.career && (
            <span
              className="nums flex items-center gap-1.5 rounded-full border border-amber/30 bg-amber-soft px-3 py-1.5 text-sm font-black text-amber"
              title="Orçamento para transferências"
            >
              <Icon name="wallet" className="h-4 w-4" />
              {money(data.career.data.budget)}
              <span className="sr-only">de orçamento</span>
            </span>
          )
        }
      />
      {body}
      {watching && (
        <Viewer
          key={watching.m.id}
          m={watching.m}
          replay={watching.replay}
          onClose={() => setWatching(null)}
        />
      )}
      <Toasts toasts={toasts} />
    </div>
  );
}

function Shell() {
  const [tab, setTab] = useState<Tab>("inicio");
  const { c } = useCareer();
  const go = (t: Tab) => {
    setTab(t);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };
  const badge: Partial<Record<Tab, number>> = { inicio: c.offers.length };
  return (
    <>
      <nav
        aria-label="Secções da carreira"
        className="sticky top-0 z-30 -mx-4 bg-ink/90 px-4 py-2 backdrop-blur sm:static sm:mx-0 sm:bg-transparent sm:p-0 sm:backdrop-blur-none"
      >
        <ul className="grid grid-cols-5 gap-1 rounded-2xl border border-line bg-white/[0.02] p-1">
          {NAV.map((x) => {
            const on = x.id === tab;
            const count = badge[x.id] ?? 0;
            return (
              <li key={x.id}>
                <button
                  onClick={() => go(x.id)}
                  aria-current={on ? "page" : undefined}
                  className={`relative flex min-h-[48px] w-full flex-col items-center justify-center gap-0.5 rounded-xl px-1 text-[11px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber sm:flex-row sm:gap-2 sm:text-sm ${
                    on
                      ? "bg-amber-soft text-amber shadow-[inset_0_0_0_1px_rgba(245,179,0,0.3)]"
                      : "text-sub hover:bg-white/[0.04] hover:text-fg"
                  }`}
                >
                  <Icon name={x.icon} className="h-[18px] w-[18px]" />
                  <span className="truncate">{x.label}</span>
                  {count > 0 && (
                    <span className="nums absolute right-1 top-1 grid h-4 min-w-[16px] place-items-center rounded-full bg-loss px-1 text-[10px] font-black text-white sm:static sm:h-5 sm:min-w-[20px]">
                      {count}
                      <span className="sr-only"> propostas</span>
                    </span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      </nav>
      <div className="mt-5">
        {tab === "inicio" && <CareerHome go={go} />}
        {tab === "plantel" && <CareerSquad />}
        {tab === "mercado" && <CareerMarket />}
        {tab === "temporada" && <CareerSeason />}
        {tab === "clube" && <CareerClubTab />}
      </div>
    </>
  );
}

// ───────────── Começar ─────────────

/** O que se espera de um clube pelo lugar dele na força da liga. */
function tierOf(rank: number, teams: number) {
  if (rank <= 2) return { t: "Candidato ao título", c: "text-win" };
  if (rank <= 6) return { t: "Lugares europeus", c: "text-amber" };
  if (rank <= teams - 5) return { t: "Meio da tabela", c: "text-sub" };
  return { t: "Luta pela permanência", c: "text-loss" };
}

function Start({
  data,
  toast,
  onStarted,
}: {
  data: CareerResp;
  toast: (m: string, t?: "ok" | "err" | "info") => void;
  onStarted: (r: CareerRow) => void;
}) {
  const leagues = useMemo(
    () =>
      LEAGUES.filter(
        (l) => data.clubs.filter((k) => k.league === l.id).length >= 6,
      ),
    [data.clubs],
  );
  const [league, setLeague] = useState<number | null>(leagues[0]?.id ?? null);
  const [pick, setPick] = useState<PickClub | null>(null);
  const [coach, setCoach] = useState("");
  const [busy, setBusy] = useState(false);
  const list = useMemo(
    () =>
      data.clubs
        .filter((k) => k.league === league)
        .sort((a, b) => b.ovr - a.ovr),
    [data.clubs, league],
  );
  const valid = coach.trim().length >= 2 && coach.trim().length <= 24;

  const start = async () => {
    if (!pick || !valid) return;
    setBusy(true);
    try {
      const d = await call<{ career: CareerRow }>("careerStart", {
        club: pick.id,
        coach: coach.trim(),
      });
      toast(`Bem-vindo ao ${pick.name}, mister!`, "ok");
      onStarted(d.career);
    } catch (e) {
      toast(errMsg(e), "err");
    } finally {
      setBusy(false);
    }
  };

  if (!leagues.length)
    return (
      <EmptyState icon="compass" title="Ainda não há clubes">
        Os clubes aparecem quando o mercado do Craques tiver jogadores que
        cheguem. Volta daqui a pouco.
      </EmptyState>
    );

  return (
    <div className="space-y-5">
      <section className="card space-y-4 p-4">
        <div>
          <h3 className="text-base font-bold">Uma carreira nova</h3>
          <p className="mt-1 text-sm leading-relaxed text-sub">
            Ficas com o plantel real do clube, com contratos, salários e um
            orçamento da direção. Há mercado no verão e no inverno, propostas
            dos outros clubes pelos teus jogadores, lesões, cansaço e miúdos da
            formação. Cumpre o objetivo para ganhar confiança; se ela acabar, és
            despedido.
          </p>
        </div>
        <fieldset>
          <legend className="label">Liga</legend>
          <div className="flex flex-wrap gap-1.5">
            {leagues.map((l) => (
              <button
                key={l.id}
                className={`chip ${league === l.id ? "chip-on" : ""}`}
                aria-pressed={league === l.id}
                onClick={() => {
                  setLeague(l.id);
                  setPick(null);
                }}
              >
                {l.name}
              </button>
            ))}
          </div>
        </fieldset>
        <fieldset>
          <legend className="label">Clube</legend>
          <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {list.map((k, i) => {
              const tier = tierOf(i + 1, list.length);
              const on = pick?.id === k.id;
              return (
                <li key={k.id}>
                  <button
                    aria-pressed={on}
                    onClick={() => setPick(k)}
                    className={`flex w-full items-center gap-3 rounded-xl border p-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber ${
                      on
                        ? "border-amber/60 bg-amber-soft"
                        : "border-line bg-white/[0.02] hover:bg-white/[0.05]"
                    }`}
                  >
                    <Crest src={k.logo} size="md" />
                    <span className="min-w-0 flex-1">
                      <span
                        className={`block truncate font-semibold ${on ? "text-amber" : ""}`}
                      >
                        {k.name}
                      </span>
                      <span className={`block text-xs ${tier.c}`}>
                        {tier.t}
                      </span>
                    </span>
                    <span className="nums text-lg font-black">
                      {Math.round(k.ovr)}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </fieldset>
        <div>
          <label htmlFor="coach" className="label">
            Nome do treinador
          </label>
          <input
            id="coach"
            className="input max-w-xs"
            maxLength={24}
            autoComplete="nickname"
            placeholder="Ex.: Mister Silva"
            value={coach}
            onChange={(e) => setCoach(e.target.value)}
          />
        </div>
        <button
          className="btn-primary w-full sm:w-auto"
          disabled={!pick || !valid || busy}
          onClick={start}
        >
          <Icon name="play" className="h-4 w-4" />
          {busy
            ? "A assinar contrato…"
            : pick
              ? `Treinar o ${pick.name}`
              : "Escolhe um clube"}
        </button>
        {pick && (
          <p className="text-xs text-sub">
            {leagueName(pick.league)} · plantel com os jogadores reais do clube.
          </p>
        )}
      </section>
      {data.past.length > 0 && <PastList past={data.past} />}
    </div>
  );
}
