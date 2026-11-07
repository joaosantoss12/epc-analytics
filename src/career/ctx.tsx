import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Icon } from "../components/Icon";
import { Crest } from "../components/LogoSelect";
import { call, GameError, type MatchFull } from "../game/api";
import { bestLineup } from "../game/core";
import { clubOf, type ClubOf } from "../game/Season";
import {
  asPlayer,
  type CareerClub,
  type CareerData,
  type SeasonSummary,
} from "./rules";

// Estado da carreira de treinador partilhado pelos separadores. Cada ação vai à função `game`, que devolve a carreira
// toda já gravada: a app só substitui o que tem (não há contas feitas aqui que o servidor não volte a fazer).

export interface CareerRow {
  id: number;
  club: number;
  num: number;
  status: "active" | "fired" | "quit";
  v: number;
  data: CareerData;
  created_at: string;
  finished_at: string | null;
}
export interface PastCareer {
  id: number;
  club: number;
  num: number;
  status: "fired" | "quit";
  created_at: string;
  finished_at: string | null;
  hist: SeasonSummary[] | null;
  info: CareerClub | null;
}
export interface PickClub {
  id: number;
  name: string;
  logo: string | null;
  league: number;
  ovr: number;
}
export interface CareerResp {
  career: CareerRow | null;
  past: PastCareer[];
  clubs: PickClub[];
}

type Tone = "ok" | "err" | "info";
interface Toast {
  id: number;
  msg: string;
  tone: Tone;
}

interface Ctx {
  row: CareerRow;
  c: CareerData;
  /** Força do plantel no melhor onze possível (a que a direção e o mercado usam). */
  ovr: number;
  club: ClubOf;
  busy: string | null;
  /** Chama uma ação; em erro mostra o aviso e devolve null. Se a resposta trouxer a carreira, substitui-a. */
  act: <T extends { career?: CareerRow | null }>(
    key: string,
    action: string,
    body?: Record<string, unknown>,
  ) => Promise<T | null>;
  toast: (msg: string, tone?: Tone) => void;
  watch: (m: MatchFull, replay?: boolean) => void;
  /** Recarrega tudo (depois de acabar a carreira, por exemplo). */
  reload: () => void;
}
const C = createContext<Ctx | null>(null);
export function useCareer() {
  const c = useContext(C);
  if (!c) throw new Error("useCareer fora da carreira");
  return c;
}

/** As notificações da página (a carreira não usa o GameProvider do Craques). */
export function useToasts() {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const seq = useRef(0);
  const toast = useCallback((msg: string, tone: Tone = "info") => {
    const id = ++seq.current;
    setToasts((t) => [...t.slice(-2), { id, msg, tone }]);
    window.setTimeout(
      () => setToasts((t) => t.filter((x) => x.id !== id)),
      tone === "err" ? 6000 : 4500,
    );
  }, []);
  return { toasts, toast };
}

export function Toasts({ toasts }: { toasts: Toast[] }) {
  const tone = {
    ok: ["check", "border-win/40 text-win"],
    err: ["alert", "border-loss/40 text-loss"],
    info: ["info", "border-wait/40 text-wait"],
  } as const;
  return (
    <div
      className="pointer-events-none fixed inset-x-4 top-[calc(5rem+env(safe-area-inset-top))] z-[80] flex flex-col items-end gap-2 sm:left-auto sm:right-6 sm:top-6 sm:w-96"
      aria-live="polite"
      role="status"
    >
      {toasts.map((t) => {
        const [icon, cls] = tone[t.tone];
        return (
          <div
            key={t.id}
            className={`gc-toast pointer-events-auto flex w-full items-start gap-2.5 rounded-xl border bg-panel/95 px-4 py-3 text-sm text-fg shadow-2xl backdrop-blur ${cls}`}
          >
            <Icon name={icon} className="mt-0.5 h-4 w-4 shrink-0" />
            <span className="text-fg">{t.msg}</span>
          </div>
        );
      })}
    </div>
  );
}

export const errMsg = (e: unknown) =>
  e instanceof GameError ? e.message : "Algo correu mal. Tenta outra vez.";

export function CareerProvider({
  row,
  setRow,
  toast,
  watch,
  reload,
  children,
}: {
  row: CareerRow;
  setRow: (r: CareerRow) => void;
  toast: Ctx["toast"];
  watch: Ctx["watch"];
  reload: () => void;
  children: ReactNode;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const c = row.data;
  const ovr = useMemo(
    () =>
      bestLineup(c.squad.map((p) => ({ p: asPlayer(p, c.club) }))).rating.ovr,
    [c],
  );
  const club = useMemo(
    () =>
      clubOf(c.s, {
        name: c.club.name,
        ovr,
        badge: (size) => (
          <Crest src={c.club.logo} size={size === "sm" ? "sm" : size} />
        ),
      }),
    [c, ovr],
  );
  const act = useCallback<Ctx["act"]>(
    async (key, action, body = {}) => {
      setBusy(key);
      try {
        const d = await call<{ career?: CareerRow | null }>(action, body);
        if (d.career) setRow(d.career);
        return d as never;
      } catch (e) {
        toast(errMsg(e), "err");
        // Outra janela mexeu na carreira: vai buscar a versão nova.
        if (
          e instanceof GameError &&
          e.status === 409 &&
          /mudou entretanto/.test(e.message)
        )
          reload();
        return null;
      } finally {
        setBusy(null);
      }
    },
    [setRow, toast, reload],
  );
  const v = useMemo(
    () => ({ row, c, ovr, club, busy, act, toast, watch, reload }),
    [row, c, ovr, club, busy, act, toast, watch, reload],
  );
  return <C.Provider value={v}>{children}</C.Provider>;
}

/** Foto pequena de um jogador (ou a silhueta, para os da formação). */
export function Face({
  src,
  size = "h-9 w-9",
}: {
  src: string | null;
  size?: string;
}) {
  return src ? (
    <img
      src={src}
      alt=""
      loading="lazy"
      className={`${size} shrink-0 rounded-full bg-white/[0.06] object-cover`}
    />
  ) : (
    <span
      className={`${size} grid shrink-0 place-items-center rounded-full bg-white/[0.06] text-dim`}
      aria-hidden
    >
      <Icon name="user" className="h-1/2 w-1/2" />
    </span>
  );
}

export const POS_TONE: Record<string, string> = {
  GR: "bg-amber/15 text-amber",
  DEF: "bg-wait/15 text-wait",
  MED: "bg-win/15 text-win",
  AV: "bg-loss/15 text-loss",
};
export function PosTag({ pos }: { pos: string }) {
  return (
    <span
      className={`nums inline-block w-9 shrink-0 rounded text-center text-[10px] font-black ${POS_TONE[pos] ?? "bg-white/10 text-sub"}`}
    >
      {pos}
    </span>
  );
}
