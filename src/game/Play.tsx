import { useEffect, useMemo, useState } from "react";
import { Icon } from "../components/Icon";
import { Crest } from "../components/LogoSelect";
import { Modal } from "../components/Modal";
import { EmptyState, Meter, Segmented, SkeletonList } from "../components/ui";
import {
  aiReward,
  BEAT_REASON,
  beatenBy,
  DAY_CAP,
  DAY_CAP_PRO,
  DIVISIONS,
  divisionOf,
  eloDelta,
  firstWinBonus,
  FULL_REWARD_MATCHES,
  FULL_REWARD_MATCHES_PRO,
  SOME_REWARD_MATCHES,
  SOME_REWARD_MATCHES_PRO,
  LEAGUES,
  leagueName,
  outcomeOf,
  pvpReward,
  starsOf,
  STYLE_LIST,
  STYLES,
  type Player,
  type Style,
} from "./core";
import {
  call,
  GameError,
  type AiClubRow,
  type BotOpponent,
  type MatchFull,
  type MatchLite,
  type Opponent,
} from "./api";
import { ClubBadge } from "./Badge";
import { MiniCard } from "./Card";
import { SeasonTab } from "./Season";
import { SideBadge } from "./Match";
import { useData } from "../context/DataContext";
import { isPro } from "../lib/types";
import { savedRating, useTab } from "./nav";
import { useGame } from "./store";
import { faceOf, fmt, when } from "./util";

// Jogar: contra os clubes reais (a IA joga com o onze verdadeiro de cada um, em cartas), contra os clubes de
// outros jogadores (o onze guardado deles defende sozinho) e o histórico. O resultado sai sempre do servidor.

type View = "ai" | "season" | "online" | "history";

/** Pedido só de leitura com estado de carregamento e erro; volta a pedir quando `dep` muda. */
function useRead<T>(
  action: string,
  body: Record<string, unknown> | null,
  dep: unknown,
) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [n, setN] = useState(0);
  const key = JSON.stringify(body);
  useEffect(() => {
    if (body === null) return;
    let alive = true;
    setError(null);
    call<T>(action, body)
      .then((d) => alive && setData(d))
      .catch(
        (e) =>
          alive &&
          setError(
            e instanceof GameError
              ? e.message
              : "Algo correu mal. Tenta outra vez.",
          ),
      );
    return () => {
      alive = false;
    };
  }, [action, key, dep, n]);
  return { data, error, retry: () => setN((x) => x + 1) };
}

function Stars({ n }: { n: number }) {
  return (
    <span
      className="flex gap-0.5 text-amber"
      role="img"
      aria-label={`Dificuldade ${n} de 5`}
    >
      {Array.from({ length: 5 }, (_, i) => (
        <Icon
          key={i}
          name="star"
          filled={i < n}
          className={`h-3 w-3 ${i < n ? "" : "text-white/15"}`}
        />
      ))}
    </span>
  );
}

function Failed({ msg, retry }: { msg: string; retry: () => void }) {
  return (
    <EmptyState
      icon="alert"
      title="Não deu para carregar"
      action={
        <button className="btn-ghost" onClick={retry}>
          <Icon name="refresh" className="h-4 w-4" />
          Tentar outra vez
        </button>
      }
    >
      {msg}
    </EmptyState>
  );
}

export function PlayScreen() {
  const { profile, today } = useGame();
  const { profile: app } = useData();
  const pro = isPro(app);
  const cap = pro ? DAY_CAP_PRO : DAY_CAP;
  const full = pro ? FULL_REWARD_MATCHES_PRO : FULL_REWARD_MATCHES;
  const some = pro ? SOME_REWARD_MATCHES_PRO : SOME_REWARD_MATCHES;
  const [, go] = useTab();
  const [view, setView] = useState<View>("ai");
  if (!profile) return null;
  const played = profile.day === today ? profile.day_matches : 0;
  const ready = profile.squad_ovr > 0;

  return (
    <div className="space-y-4">
      <div className="card flex flex-wrap items-center gap-4 p-4">
        <div className="min-w-[12rem] flex-1">
          <p className="flex items-baseline justify-between text-sm">
            <span className="font-semibold">Jogos hoje</span>
            <span className="nums text-sub">
              {played} de {cap}
            </span>
          </p>
          <div className="mt-2">
            <Meter
              value={(played / cap) * 100}
              tone={played >= full ? "bg-wait" : "bg-amber"}
            />
          </div>
          <p className="mt-1.5 text-xs text-dim">
            {played < full
              ? `Prémio inteiro nos primeiros ${full} (faltam ${full - played}), 30% até ao ${some}.º e depois já não há fichas. Repetir o mesmo clube rende metade a partir do 3.º jogo.`
              : played < some
                ? `Já passaste os jogos de prémio inteiro: até ao ${some}.º, cada jogo dá 30% das fichas.`
                : "Já não ganhas fichas hoje: os jogos contam para as estatísticas e para a Elo. Volta amanhã!"}
          </p>
        </div>
        <Segmented<View>
          label="Tipo de jogo"
          value={view}
          onChange={setView}
          options={[
            { value: "ai", label: "Clubes reais", icon: "globe" },
            { value: "season", label: "Temporada", icon: "trophy" },
            { value: "online", label: "Online", icon: "swords" },
            { value: "history", label: "Histórico", icon: "clock" },
          ]}
        />
      </div>

      {!ready && view !== "history" && (
        <div className="card flex flex-wrap items-center justify-between gap-3 border-loss/30 p-4">
          <p className="flex items-start gap-2 text-sm text-sub">
            <Icon name="alert" className="mt-0.5 h-4 w-4 shrink-0 text-loss" />O
            teu onze tem lugares vazios. Completa-o e guarda-o para poderes
            jogar.
          </p>
          <button className="btn-primary btn-sm" onClick={() => go("plantel")}>
            <Icon name="shirt" className="h-3.5 w-3.5" />
            Ir ao plantel
          </button>
        </div>
      )}

      {view === "ai" && <AiTab ready={ready} />}
      {view === "season" && <SeasonTab ready={ready} />}
      {view === "online" && <OnlineTab ready={ready} />}
      {view === "history" && <HistoryTab />}
    </div>
  );
}

// ───────────── Clubes reais ─────────────

function AiTab({ ready }: { ready: boolean }) {
  const { version, profile } = useGame();
  const { data, error, retry } = useRead<{ clubs: AiClubRow[] }>(
    "clubs",
    {},
    version,
  );
  const [league, setLeague] = useState<number | null>(null);
  const [pick, setPick] = useState<AiClubRow | null>(null);
  const clubs = data?.clubs;
  const leagues = useMemo(
    () => LEAGUES.filter((l) => clubs?.some((c) => c.league === l.id)),
    [clubs],
  );

  if (error && !clubs) return <Failed msg={error} retry={retry} />;
  if (!clubs) return <SkeletonList rows={5} className="h-16" />;
  if (!clubs.length)
    return (
      <EmptyState icon="globe" title="Ainda não há clubes para defrontar">
        Os clubes aparecem à medida que o mercado abre.
      </EmptyState>
    );

  const mine = profile?.squad_ovr ?? 0;
  const groups = leagues
    .filter((l) => league === null || l.id === league)
    .map((l) => ({
      l,
      list: clubs
        .filter((c) => c.league === l.id)
        .sort((a, b) => b.ovr - a.ovr),
    }));
  const beaten = clubs.filter((c) => c.beaten).length;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1.5">
          <button
            className={`chip ${league === null ? "chip-on" : ""}`}
            aria-pressed={league === null}
            onClick={() => setLeague(null)}
          >
            Todas
          </button>
          {leagues.map((l) => (
            <button
              key={l.id}
              className={`chip ${league === l.id ? "chip-on" : ""}`}
              aria-pressed={league === l.id}
              onClick={() => setLeague(l.id)}
            >
              {l.name}
            </button>
          ))}
        </div>
        <p className="nums text-xs text-sub">
          Vencidos: {beaten} de {clubs.length}
        </p>
      </div>
      {groups.map(({ l, list }) => (
        <section key={l.id}>
          <h3 className="mb-2 text-sm font-bold text-sub">{l.name}</h3>
          <ul className="grid gap-2 md:grid-cols-2">
            {list.map((c) => (
              <li key={c.id}>
                <button
                  className="card card-hover flex w-full items-center gap-3 p-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber"
                  onClick={() => setPick(c)}
                >
                  <Crest src={c.logo} size="md" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold">
                      {c.name}
                    </span>
                    <span className="mt-0.5 flex items-center gap-2 text-xs text-sub">
                      <Stars n={starsOf(c.ovr)} />
                      <span>
                        {c.f} · {STYLES[c.s].name}
                      </span>
                    </span>
                  </span>
                  <span className="flex flex-col items-end gap-1">
                    <span
                      className={`nums text-lg font-black ${mine && c.ovr > mine + 2 ? "text-loss" : mine && c.ovr < mine - 2 ? "text-win" : ""}`}
                    >
                      {c.ovr}
                    </span>
                    {c.beaten ? (
                      <span className="flex items-center gap-1 text-[11px] font-semibold text-win">
                        <Icon name="check" className="h-3 w-3" />
                        Vencido
                      </span>
                    ) : (
                      <span
                        className="nums flex items-center gap-1 text-[11px] font-semibold text-amber"
                        title="Bónus da primeira vitória"
                      >
                        <Icon name="gift" className="h-3 w-3" />+
                        {fmt(firstWinBonus(c.ovr))}
                      </span>
                    )}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
      {pick && (
        <PreMatchAI c={pick} ready={ready} onClose={() => setPick(null)} />
      )}
    </div>
  );
}

function RatingCompare({
  mine,
  theirs,
}: {
  mine: { att: number; mid: number; def: number; gk: number };
  theirs: { att: number; mid: number; def: number; gk: number };
}) {
  const rows = [
    ["Ataque", "att"],
    ["Meio-campo", "mid"],
    ["Defesa", "def"],
    ["Baliza", "gk"],
  ] as const;
  return (
    <dl className="space-y-2">
      {rows.map(([label, k]) => {
        const a = Math.round(mine[k]);
        const b = Math.round(theirs[k]);
        return (
          <div
            key={k}
            className="grid grid-cols-[2.5rem_1fr_2.5rem] items-center gap-2 text-sm"
          >
            <dd
              className={`nums text-right font-bold ${a > b ? "text-win" : ""}`}
            >
              {a}
            </dd>
            <dt className="text-center text-xs text-sub">
              {label}
              <span
                className="mt-1 flex h-1.5 overflow-hidden rounded-full bg-white/[0.06]"
                aria-hidden
              >
                <span
                  className="bg-amber"
                  style={{ width: `${(a / (a + b || 1)) * 100}%` }}
                />
                <span
                  className="bg-white/25"
                  style={{ width: `${(b / (a + b || 1)) * 100}%` }}
                />
              </span>
            </dt>
            <dd className={`nums font-bold ${b > a ? "text-loss" : ""}`}>
              {b}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}

export function StylePicker({
  value,
  onChange,
  hint,
  hidden,
}: {
  value: Style;
  onChange: (s: Style) => void;
  hint?: Style;
  hidden?: boolean;
}) {
  return (
    <fieldset>
      <legend className="label">O teu estilo neste jogo</legend>
      <div className="grid grid-cols-2 gap-2">
        {STYLE_LIST.map((s) => (
          <button
            key={s}
            type="button"
            aria-pressed={value === s}
            onClick={() => onChange(s)}
            className={`relative rounded-xl border p-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber ${
              value === s
                ? "border-amber/60 bg-amber-soft"
                : "border-line bg-white/[0.02] hover:bg-white/[0.05]"
            }`}
          >
            <span
              className={`block text-sm font-bold ${value === s ? "text-amber" : ""}`}
            >
              {STYLES[s].name}
            </span>
            {hint === s && (
              <span className="mt-0.5 flex items-center gap-1 text-[11px] font-semibold text-win">
                <Icon name="target" className="h-3 w-3" />
                Recomendado
              </span>
            )}
          </button>
        ))}
      </div>
      <p className="mt-2 text-xs leading-relaxed text-sub">
        {STYLES[value].desc}
      </p>
      {hidden && (
        <p className="mt-1 text-xs text-dim">
          O estilo do adversário só se descobre a jogar. Vale só para este jogo:
          o onze guardado continua a defender com o dele.
        </p>
      )}
    </fieldset>
  );
}

function PreMatchAI({
  c,
  ready,
  onClose,
}: {
  c: AiClubRow;
  ready: boolean;
  onClose: () => void;
}) {
  const { profile, cardById, act, busy } = useGame();
  const { data, error, retry } = useRead<{
    players: (Player | null)[];
    rating: {
      att: number;
      mid: number;
      def: number;
      gk: number;
      ovr: number;
      chem: number;
    };
  }>("club", { id: c.id }, 0);
  const hint = beatenBy(c.s);
  const [style, setStyle] = useState<Style>(profile?.squad?.style ?? hint);
  const mine = savedRating(profile?.squad, cardById, style).rating;
  const win = aiReward(c.ovr, "W", 2);
  const draw = aiReward(c.ovr, "D", 1);
  const bonus = c.beaten ? 0 : firstWinBonus(c.ovr);

  const play = () => {
    onClose();
    void act("play", "playAI", { club: c.id, style });
  };

  return (
    <Modal
      title={c.name}
      onClose={onClose}
      wide
      heading={
        <span className="flex items-center gap-3">
          <Crest src={c.logo} size="md" />
          <span>
            <span className="block text-base font-bold">{c.name}</span>
            <span className="flex items-center gap-2 text-xs font-normal text-sub">
              <Stars n={starsOf(c.ovr)} />
              {leagueName(c.league)} · {c.f} · {STYLES[c.s].name}
            </span>
          </span>
        </span>
      }
    >
      <div className="grid gap-5 md:grid-cols-2">
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-3 rounded-xl border border-line bg-white/[0.02] p-3">
            <span className="text-center">
              <span className="block text-[11px] font-semibold uppercase tracking-wider text-sub">
                Tu
              </span>
              <span className="nums text-2xl font-black">
                {Math.round(mine.ovr)}
              </span>
            </span>
            <span className="text-xs font-bold text-dim">VS</span>
            <span className="text-center">
              <span className="block text-[11px] font-semibold uppercase tracking-wider text-sub">
                {c.name}
              </span>
              <span className="nums text-2xl font-black">
                {data ? Math.round(data.rating.ovr) : c.ovr}
              </span>
            </span>
          </div>
          {data && <RatingCompare mine={mine} theirs={data.rating} />}
          {error && !data && (
            <p className="text-sm text-sub">
              {error}{" "}
              <button
                className="font-semibold text-amber underline"
                onClick={retry}
              >
                Tentar outra vez
              </button>
            </p>
          )}
          <div>
            <p className="label">Onze deles</p>
            {data ? (
              <ul className="grid grid-cols-6 gap-1.5">
                {data.players.map((p, i) => (
                  <li key={i}>
                    {p ? (
                      <MiniCard face={faceOf(p)} className="w-full" />
                    ) : (
                      <span className="block aspect-[3/4] rounded-md border border-dashed border-line" />
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              !error && <p className="text-sm text-dim">A carregar…</p>
            )}
          </div>
        </div>
        <div className="space-y-4">
          <StylePicker value={style} onChange={setStyle} hint={hint} />
          <p className="rounded-lg bg-win-soft px-3 py-2 text-xs text-win">
            Eles jogam em {STYLES[c.s].name.toLowerCase()}:{" "}
            {STYLES[hint].name.toLowerCase()} costuma ganhar-lhes, porque{" "}
            {BEAT_REASON[hint]}.
          </p>
          <dl className="grid grid-cols-3 gap-2 text-center text-sm">
            {(
              [
                ["Vitória", `~${fmt(win)}`],
                ["Empate", `~${fmt(draw)}`],
                ["1.ª vitória", bonus ? `+${fmt(bonus)}` : "Já ganha"],
              ] as const
            ).map(([k, v]) => (
              <div
                key={k}
                className="rounded-lg bg-white/[0.03] px-1 py-2 ring-1 ring-inset ring-line"
              >
                <dt className="text-[10px] font-semibold text-sub">{k}</dt>
                <dd className="nums font-bold text-amber">{v}</dd>
              </div>
            ))}
          </dl>
          <button
            className="btn-primary w-full"
            disabled={!ready || !!busy}
            onClick={play}
          >
            <Icon name="play" className="h-4 w-4" />
            {ready ? "Jogar" : "Completa o onze primeiro"}
          </button>
        </div>
      </div>
    </Modal>
  );
}

// ───────────── Online ─────────────

function OnlineTab({ ready }: { ready: boolean }) {
  const { version, profile } = useGame();
  const { data, error, retry } = useRead<{
    opponents: Opponent[];
    bots?: BotOpponent[];
    perRival?: number;
  }>("opponents", {}, version);
  const [pick, setPick] = useState<Opponent | BotOpponent | null>(null);
  const list = data?.opponents;
  const bots = data?.bots ?? [];
  const cap = data?.perRival ?? 3;

  if (error && !list) return <Failed msg={error} retry={retry} />;
  if (!list) return <SkeletonList rows={5} className="h-16" />;

  const left = (n: number) => (
    <span
      className={`nums text-[11px] font-semibold ${n ? "text-sub" : "text-loss"}`}
    >
      {n ? `${n} ${n === 1 ? "jogo" : "jogos"} hoje` : "Volta amanhã"}
    </span>
  );

  return (
    <div className="space-y-5">
      <section className="space-y-3">
        <h3 className="text-sm font-bold">Jogadores</h3>
        <p className="text-sm text-sub">
          Adversários perto do teu Elo ({fmt(profile?.elo ?? 0)}). Quem desafia
          arrisca mais: ganhar a alguém mais forte dá mais pontos. Até {cap}{" "}
          jogos por dia contra o mesmo clube{cap > 3 ? " (PRO)" : ""}.
        </p>
        {!list.length && (
          <EmptyState icon="users" title="Ainda não há adversários online">
            Quando outros jogadores guardarem um onze completo, aparecem aqui. O
            teu também já defende sozinho. Entretanto, treina contra os bots.
          </EmptyState>
        )}
        <ul className="grid gap-2 md:grid-cols-2">
          {list.map((o) => {
            const div = DIVISIONS[divisionOf(o.elo)].name;
            const [w, d, l] = o.def;
            return (
              <li key={o.id}>
                <button
                  className="card card-hover flex w-full items-center gap-3 p-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber disabled:cursor-not-allowed disabled:opacity-50"
                  disabled={o.left === 0}
                  onClick={() => setPick(o)}
                >
                  <ClubBadge crest={o.crest} club={o.club} size="md" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold">
                      {o.club}
                    </span>
                    <span className="nums mt-0.5 block text-xs text-sub">
                      {div} · {fmt(o.elo)} Elo{o.f ? ` · ${o.f}` : ""}
                    </span>
                    <span
                      className="nums block text-[11px] text-dim"
                      title="Como o onze dele se tem saído a defender"
                    >
                      A defender: {w}V {d}E {l}D
                    </span>
                  </span>
                  <span className="flex flex-col items-end gap-1">
                    <span className="nums text-lg font-black">{o.ovr}</span>
                    {left(o.left)}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </section>
      {bots.length > 0 && (
        <section className="space-y-3">
          <h3 className="flex items-center gap-2 text-sm font-bold">
            Bots
            <span className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-sub">
              Treino
            </span>
          </h3>
          <p className="text-sm text-sub">
            Seis níveis de força, com onze novo todos os dias. O Elo deles não
            mexe e o teu mexe metade; o prémio depende da força do bot.
          </p>
          <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {bots.map((o) => (
              <li key={o.id}>
                <button
                  className="card card-hover flex w-full items-center gap-3 p-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber disabled:cursor-not-allowed disabled:opacity-50"
                  disabled={o.left === 0}
                  onClick={() => setPick(o)}
                >
                  <ClubBadge crest={o.crest} club={o.club} size="md" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold">
                      {o.club}
                    </span>
                    <span
                      className="mt-1 flex gap-0.5"
                      aria-label={`Nível ${o.level} de ${bots.length}`}
                    >
                      {bots.map((_, i) => (
                        <span
                          key={i}
                          className={`h-1.5 w-3 rounded-full ${i < o.level ? "bg-amber" : "bg-white/10"}`}
                          aria-hidden
                        />
                      ))}
                    </span>
                    <span className="nums mt-1 block text-xs text-sub">
                      {fmt(o.elo)} Elo{o.f ? ` · ${o.f}` : ""}
                    </span>
                  </span>
                  <span className="flex flex-col items-end gap-1">
                    <span className="nums text-lg font-black">{o.ovr}</span>
                    {left(o.left)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {pick && (
        <PreMatchPvP o={pick} ready={ready} onClose={() => setPick(null)} />
      )}
    </div>
  );
}

function PreMatchPvP({
  o,
  ready,
  onClose,
}: {
  o: Opponent | BotOpponent;
  ready: boolean;
  onClose: () => void;
}) {
  const { profile, cardById, act, busy } = useGame();
  const [style, setStyle] = useState<Style>(profile?.squad?.style ?? "posse");
  const me = profile?.elo ?? 1000;
  const mine = savedRating(profile?.squad, cardById, style).rating;
  // Contra bots: metade do Elo e o prémio pela força deles (como os clubes reais).
  const bot = "level" in o;
  const k = bot ? 16 : 32;
  const prize = (r: "W" | "D" | "L", g: number) =>
    bot ? aiReward(o.ovr, r, g) : pvpReward(r, g);
  const stakes = [
    ["Vitória", eloDelta(me, o.elo, 1, k), prize("W", 2)],
    ["Empate", eloDelta(me, o.elo, 0.5, k), prize("D", 1)],
    ["Derrota", eloDelta(me, o.elo, 0, k), prize("L", 0)],
  ] as const;

  const play = () => {
    onClose();
    void act("play", "playPvP", { user: o.id, style });
  };

  return (
    <Modal
      title={o.club}
      onClose={onClose}
      heading={
        <span className="flex items-center gap-3">
          <ClubBadge crest={o.crest} club={o.club} size="md" />
          <span>
            <span className="block text-base font-bold">{o.club}</span>
            <span className="nums text-xs font-normal text-sub">
              {bot
                ? `Bot · nível ${o.level}`
                : DIVISIONS[divisionOf(o.elo)].name}{" "}
              · {fmt(o.elo)} Elo · OVR {o.ovr}
            </span>
          </span>
        </span>
      }
    >
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-3 rounded-xl border border-line bg-white/[0.02] p-3">
          <span className="text-center">
            <span className="block text-[11px] font-semibold uppercase tracking-wider text-sub">
              Tu
            </span>
            <span className="nums text-2xl font-black">
              {Math.round(mine.ovr)}
            </span>
          </span>
          <span className="text-xs font-bold text-dim">VS</span>
          <span className="text-center">
            <span className="block text-[11px] font-semibold uppercase tracking-wider text-sub">
              Eles
            </span>
            <span className="nums text-2xl font-black">{o.ovr}</span>
          </span>
        </div>
        <dl className="grid grid-cols-3 gap-2 text-center text-sm">
          {stakes.map(([k, elo, coins]) => (
            <div
              key={k}
              className="rounded-lg bg-white/[0.03] px-1 py-2 ring-1 ring-inset ring-line"
            >
              <dt className="text-[10px] font-semibold text-sub">{k}</dt>
              <dd
                className={`nums font-bold ${elo > 0 ? "text-win" : elo < 0 ? "text-loss" : ""}`}
              >
                {elo > 0 ? "+" : ""}
                {elo} Elo
              </dd>
              <dd className="nums text-xs text-amber">~{fmt(coins)}</dd>
            </div>
          ))}
        </dl>
        <StylePicker value={style} onChange={setStyle} hidden />
        <button
          className="btn-primary w-full"
          disabled={!ready || !!busy}
          onClick={play}
        >
          <Icon name="swords" className="h-4 w-4" />
          {ready ? "Desafiar" : "Completa o onze primeiro"}
        </button>
      </div>
    </Modal>
  );
}

// ───────────── Histórico ─────────────

const RESULT = {
  W: ["V", "bg-win text-ink"],
  D: ["E", "bg-white/20 text-fg"],
  L: ["D", "bg-loss text-white"],
} as const;

function HistoryTab() {
  const { version, watch, toast } = useGame();
  const { data, error, retry } = useRead<{ matches: MatchLite[] }>(
    "history",
    {},
    version,
  );
  const [loading, setLoading] = useState<number | null>(null);
  const list = data?.matches;

  const open = async (id: number) => {
    if (loading) return;
    setLoading(id);
    try {
      const d = await call<{ match: MatchFull }>("match", { id });
      watch(d.match, true);
    } catch (e) {
      toast(
        e instanceof GameError
          ? e.message
          : "Algo correu mal. Tenta outra vez.",
        "err",
      );
    } finally {
      setLoading(null);
    }
  };

  if (error && !list) return <Failed msg={error} retry={retry} />;
  if (!list) return <SkeletonList rows={5} className="h-16" />;
  if (!list.length)
    return (
      <EmptyState icon="clock" title="Ainda não jogaste">
        Os teus últimos 25 jogos (e os de quem te desafiou) aparecem aqui para
        os reveres.
      </EmptyState>
    );

  return <MatchList list={list} loading={loading} onOpen={open} />;
}

export function MatchList({
  list,
  loading,
  onOpen,
}: {
  list: MatchLite[];
  loading: number | null;
  onOpen: (id: number) => void;
}) {
  return (
    <ul className="space-y-2">
      {list.map((m) => {
        const mine = m.side === 0;
        const [gf, ga] = mine ? [m.hg, m.ag] : [m.ag, m.hg];
        const o = outcomeOf(gf, ga);
        const opp = mine ? m.a : m.h;
        const coins = mine ? m.reward : m.away_reward;
        const elo = m.kind === "pvp" ? (mine ? m.home_elo : m.away_elo) : 0;
        const [letter, tone] = RESULT[o];
        return (
          <li key={m.id}>
            <button
              className="card card-hover flex w-full items-center gap-3 p-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber"
              onClick={() => onOpen(m.id)}
              aria-label={`Rever jogo contra ${opp.name}`}
            >
              <span
                className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg text-sm font-black ${tone}`}
              >
                {letter}
              </span>
              <SideBadge side={opp} size="sm" />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold">
                  {mine || m.kind === "season" ? "" : "Defendeste contra "}
                  {opp.name}
                </span>
                <span className="block text-xs text-sub">
                  {m.kind === "pvp"
                    ? m.a?.bot
                      ? "Online · bot"
                      : mine
                        ? "Online"
                        : "Online · a defender"
                    : m.kind === "season"
                      ? (m.comp ?? "Temporada")
                      : "Clube real"}{" "}
                  · {when(m.created_at)}
                </span>
              </span>
              <span className="nums text-lg font-black">
                {gf}–{ga}
              </span>
              <span className="hidden min-w-[4.5rem] flex-col items-end sm:flex">
                {coins > 0 && (
                  <span className="nums text-xs font-semibold text-amber">
                    +{fmt(coins)}
                  </span>
                )}
                {elo !== 0 && (
                  <span
                    className={`nums text-xs font-semibold ${elo > 0 ? "text-win" : "text-loss"}`}
                  >
                    {elo > 0 ? "+" : ""}
                    {elo} Elo
                  </span>
                )}
              </span>
              <Icon
                name={loading === m.id ? "refresh" : "play"}
                className={`h-4 w-4 text-sub ${loading === m.id ? "animate-spin" : ""}`}
              />
            </button>
          </li>
        );
      })}
    </ul>
  );
}
