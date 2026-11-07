import { useCallback, useEffect, useState } from "react";
import { Icon } from "../components/Icon";
import { Crest } from "../components/LogoSelect";
import { Modal } from "../components/Modal";
import { EmptyState, Segmented, SkeletonList } from "../components/ui";
import { attrLabels, LEAGUES, leagueName, type Pos } from "../game/core";
import { flagOf } from "../game/util";
import { Face, PosTag, useCareer, type CareerRow } from "./ctx";
import {
  loansOf,
  MAX_LOANS,
  money,
  SCOUTS,
  scoutsLeft,
  SQUAD_MAX,
  wagesOf,
  windowOpen,
  windowText,
} from "./rules";

// Mercado: os jogadores reais dos outros clubes, com o preço que o clube pede (titulares saem mais caros) e o
// salário que o jogador quer. A proposta vai ao servidor, que responde como o clube responderia. O potencial só
// se sabe ao certo com um relatório dos observadores (poucos por temporada); sem ele vê-se um intervalo. Os suplentes
// dos outros clubes também se podem pedir emprestados até ao fim da temporada.

interface MarketPlayer {
  id: number;
  name: string;
  photo: string | null;
  pos: Pos;
  nat: string;
  natCode: string | null;
  age: number;
  club: string;
  clubLogo: string | null;
  league: number;
  ovr: number;
  attrs: number[];
  /** Potencial verdadeiro, só depois do relatório dos observadores. */
  pot: number | null;
  potRange: [number, number];
  value: number;
  asking: number;
  /** Preço do empréstimo (null: é titular lá e o clube não empresta). */
  loanFee: number | null;
  wage: number;
  starter: boolean;
  refuses: boolean;
}
interface MarketResp {
  players: MarketPlayer[];
  myOvr: number;
  scouts: number;
}
interface BidResp {
  answer: "refuses" | "no" | "counter" | "wage" | "yes";
  msg: string;
  asking?: number;
  career?: CareerRow;
}

type PosF = "all" | Pos;
interface Filters {
  pos: PosF;
  minOvr: string;
  maxOvr: string;
  maxAge: string;
  league: string;
  q: string;
}

export function CareerMarket() {
  const { c, act, ovr } = useCareer();
  const [f, setF] = useState<Filters>({
    pos: "all",
    minOvr: String(Math.max(40, Math.round(ovr) - 4)),
    maxOvr: "",
    maxAge: "",
    league: "",
    q: "",
  });
  const [res, setRes] = useState<MarketResp | null>(null);
  const [loading, setLoading] = useState(false);
  const [bid, setBid] = useState<MarketPlayer | null>(null);
  const open = windowOpen(c);

  const search = useCallback(
    async (x: Filters) => {
      setLoading(true);
      const d = await act<MarketResp & { career?: null }>(
        "market",
        "careerMarket",
        {
          pos: x.pos === "all" ? null : x.pos,
          minOvr: x.minOvr || null,
          maxOvr: x.maxOvr || null,
          maxAge: x.maxAge || null,
          league: x.league || null,
          q: x.q.trim(),
        },
      );
      setLoading(false);
      if (d) setRes(d);
    },
    [act],
  );
  // Primeira pesquisa ao abrir; as outras só quando se carrega em Procurar (ou na posição).
  useEffect(() => {
    search(f);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const set = (k: keyof Filters) => (e: { target: { value: string } }) =>
    setF({ ...f, [k]: e.target.value });

  return (
    <div className="space-y-4">
      <section
        className={`card flex flex-wrap items-center gap-3 p-4 ${open ? "border-win/30" : ""}`}
      >
        <Icon
          name={open ? "swap" : "lock"}
          className={`h-5 w-5 ${open ? "text-win" : "text-sub"}`}
        />
        <span className="min-w-0 flex-1">
          <span className="block font-semibold">{windowText(c)}</span>
          <span className="nums text-xs text-sub">
            Orçamento {money(c.budget)} · folha {money(wagesOf(c.squad))} de{" "}
            {money(c.wageCap)} por semana · plantel {c.squad.length}/{SQUAD_MAX}
          </span>
        </span>
        <span className="flex flex-wrap gap-1.5">
          <span
            className="nums flex items-center gap-1.5 rounded-full border border-line px-2.5 py-1 text-xs font-semibold"
            title="Relatórios dos observadores nesta temporada: mostram o potencial verdadeiro"
          >
            <Icon name="eye" className="h-3.5 w-3.5 text-amber" />
            {scoutsLeft(c)}/{SCOUTS} relatórios
          </span>
          <span
            className="nums flex items-center gap-1.5 rounded-full border border-line px-2.5 py-1 text-xs font-semibold"
            title="Empréstimos desta temporada, para fora e para dentro"
          >
            <Icon name="refresh" className="h-3.5 w-3.5 text-sub" />
            {loansOf(c)}/{MAX_LOANS} empréstimos
          </span>
        </span>
      </section>

      <form
        className="card space-y-3 p-4"
        onSubmit={(e) => {
          e.preventDefault();
          search(f);
        }}
        aria-label="Procurar jogadores"
      >
        <Segmented
          label="Posição"
          value={f.pos}
          onChange={(pos) => {
            const n = { ...f, pos };
            setF(n);
            search(n);
          }}
          options={[
            { value: "all", label: "Todos", icon: "users" },
            { value: "GR", label: "GR", icon: "shield" },
            { value: "DEF", label: "DEF", icon: "lock" },
            { value: "MED", label: "MED", icon: "compass" },
            { value: "AV", label: "AV", icon: "target" },
          ]}
        />
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
          <div className="col-span-2">
            <label htmlFor="m-q" className="label">
              Nome
            </label>
            <input
              id="m-q"
              className="input"
              placeholder="Pelo menos 2 letras"
              value={f.q}
              onChange={set("q")}
            />
          </div>
          <div>
            <label htmlFor="m-min" className="label">
              OVR mín.
            </label>
            <input
              id="m-min"
              className="input nums"
              inputMode="numeric"
              type="number"
              min={40}
              max={99}
              value={f.minOvr}
              onChange={set("minOvr")}
            />
          </div>
          <div>
            <label htmlFor="m-max" className="label">
              OVR máx.
            </label>
            <input
              id="m-max"
              className="input nums"
              inputMode="numeric"
              type="number"
              min={40}
              max={99}
              value={f.maxOvr}
              onChange={set("maxOvr")}
            />
          </div>
          <div>
            <label htmlFor="m-age" className="label">
              Idade máx.
            </label>
            <input
              id="m-age"
              className="input nums"
              inputMode="numeric"
              type="number"
              min={15}
              max={45}
              value={f.maxAge}
              onChange={set("maxAge")}
            />
          </div>
          <div className="col-span-2 sm:col-span-3">
            <label htmlFor="m-lg" className="label">
              Liga
            </label>
            <select
              id="m-lg"
              className="input"
              value={f.league}
              onChange={set("league")}
            >
              <option value="">Todas</option>
              {LEAGUES.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </select>
          </div>
          <div className="col-span-2 flex items-end">
            <button
              type="submit"
              className="btn-primary w-full"
              disabled={loading}
            >
              <Icon name="search" className="h-4 w-4" />
              {loading ? "A procurar…" : "Procurar"}
            </button>
          </div>
        </div>
      </form>

      {!res ? (
        <SkeletonList rows={5} className="h-16" />
      ) : !res.players.length ? (
        <EmptyState icon="search" title="Ninguém com esses filtros">
          Alarga o OVR ou a idade, ou tira a liga.
        </EmptyState>
      ) : (
        <section
          className={`card p-2 sm:p-4 ${loading ? "opacity-60" : ""}`}
          aria-busy={loading}
        >
          <ul className="divide-y divide-line">
            {res.players.map((p) => (
              <MarketRow key={p.id} p={p} onBid={() => setBid(p)} />
            ))}
          </ul>
          <p className="px-2 pt-3 text-xs text-dim">
            Mostra os 40 melhores pelo OVR. Os titulares do clube custam mais
            35% do que valem; os suplentes, mais 10% (e podem vir emprestados).
            O potencial sem relatório é uma estimativa.
          </p>
        </section>
      )}
      {bid && (
        <BidModal
          p={bid}
          onScouted={(pot) => {
            const n = { ...bid, pot, potRange: [pot, pot] as [number, number] };
            setBid(n);
            setRes((r) =>
              r
                ? {
                    ...r,
                    players: r.players.map((x) => (x.id === n.id ? n : x)),
                  }
                : r,
            );
          }}
          onClose={() => setBid(null)}
          onSigned={() => {
            setBid(null);
            setRes((r) =>
              r
                ? { ...r, players: r.players.filter((x) => x.id !== bid.id) }
                : r,
            );
          }}
        />
      )}
    </div>
  );
}

function MarketRow({ p, onBid }: { p: MarketPlayer; onBid: () => void }) {
  const { c } = useCareer();
  const flag = flagOf(p.natCode);
  const cheap = p.asking <= c.budget;
  return (
    <li className="flex flex-wrap items-center gap-3 px-2 py-2.5">
      <Face src={p.photo} />
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2">
          <PosTag pos={p.pos} />
          <span className="truncate font-semibold">{p.name}</span>
          {flag && (
            <img
              src={flag}
              alt={p.nat}
              title={p.nat}
              loading="lazy"
              className="h-3 w-[18px] shrink-0 rounded-[2px] object-cover"
            />
          )}
        </span>
        <span className="mt-0.5 flex min-w-0 items-center gap-1.5 text-xs text-sub">
          <Crest src={p.clubLogo} size="xs" />
          <span className="truncate">
            {p.club} · {leagueName(p.league)} · {p.age} anos
            {p.starter ? " · titular" : ""}
          </span>
        </span>
      </span>
      <span className="nums w-14 shrink-0 text-right">
        <span className="block text-lg font-black leading-none">{p.ovr}</span>
        <Pot p={p} />
      </span>
      <span className="nums w-24 shrink-0 text-right text-sm">
        <span
          className={`block font-bold ${cheap ? "text-amber" : "text-loss"}`}
        >
          {money(p.asking)}
        </span>
        <span className="text-[11px] text-sub">{money(p.wage)}/sem</span>
      </span>
      <button
        className="btn-ghost w-full px-3 py-1.5 text-sm sm:w-auto"
        onClick={onBid}
        disabled={p.refuses}
        title={p.refuses ? "Não quer vir para um clube mais fraco" : undefined}
      >
        <Icon name={p.refuses ? "lock" : "send"} className="h-4 w-4" />
        {p.refuses ? "Não vem" : "Proposta"}
      </button>
    </li>
  );
}

/** POT: o verdadeiro (com relatório) ou o intervalo estimado. */
function Pot({ p }: { p: MarketPlayer }) {
  if (p.pot != null)
    return (
      <span className="flex items-center justify-end gap-0.5 text-[11px] font-semibold text-amber">
        <Icon name="eye" className="h-3 w-3" />
        POT {p.pot}
      </span>
    );
  const [lo, hi] = p.potRange;
  return (
    <span
      className="text-[11px] text-sub"
      title="Estimativa: pede um relatório para saber ao certo"
    >
      POT {lo === hi ? lo : `${lo}–${hi}`}
    </span>
  );
}

const TONE: Record<BidResp["answer"], string> = {
  yes: "text-win",
  counter: "text-amber",
  wage: "text-amber",
  no: "text-loss",
  refuses: "text-loss",
};

function BidModal({
  p,
  onClose,
  onSigned,
  onScouted,
}: {
  p: MarketPlayer;
  onClose: () => void;
  onSigned: () => void;
  onScouted: (pot: number) => void;
}) {
  const { c, act, busy, toast } = useCareer();
  // Em milhões, que é como se fala de transferências.
  const [m, setM] = useState(() => String(Math.min(p.asking, c.budget) / 1e6));
  const [answer, setAnswer] = useState<BidResp | null>(null);
  const fee = Math.round(Number(m.replace(",", ".")) * 1e6);
  const valid = Number.isFinite(fee) && fee > 0;
  const open = windowOpen(c);
  const full = c.squad.length >= SQUAD_MAX;
  const labels = attrLabels(p.pos);

  const scouts = scoutsLeft(c);
  const loans = loansOf(c);
  const scout = async () => {
    const d = await act<{ pot: number; career?: CareerRow }>(
      "scout",
      "careerScout",
      { pid: p.id },
    );
    if (d) onScouted(d.pot);
  };
  const loan = async () => {
    const d = await act<{ msg: string; career?: CareerRow }>(
      "loan",
      "careerLoanIn",
      { pid: p.id },
    );
    if (!d) return;
    toast(d.msg, "ok");
    onSigned();
  };

  const send = async () => {
    const d = await act<BidResp>("bid", "careerBid", { pid: p.id, fee });
    if (!d) return;
    setAnswer(d);
    if (d.answer === "counter" && d.asking) setM(String(d.asking / 1e6));
    if (d.answer === "yes") {
      toast(d.msg, "ok");
      onSigned();
    }
  };

  return (
    <Modal title={`Proposta por ${p.name}`} onClose={onClose}>
      <div className="flex items-center gap-3">
        <Face src={p.photo} size="h-14 w-14" />
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-2 font-bold">
            <PosTag pos={p.pos} />
            <span className="truncate">{p.name}</span>
          </p>
          <p className="text-xs text-sub">
            {p.club} · {p.age} anos · vale {money(p.value)}
          </p>
        </div>
        <span className="nums text-right">
          <span className="block text-2xl font-black leading-none">
            {p.ovr}
          </span>
          <Pot p={p} />
        </span>
      </div>
      {p.pot == null && (
        <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl border border-line bg-white/[0.02] p-3 text-sm">
          <Icon name="eye" className="h-4 w-4 shrink-0 text-amber" />
          <span className="min-w-0 flex-1 text-sub">
            Os observadores dizem-te o potencial verdadeiro. Restam{" "}
            <b className="nums text-fg">{scouts}</b> relatórios nesta temporada.
          </span>
          <button
            className="btn-ghost px-3 py-1.5 text-sm"
            disabled={scouts <= 0 || !!busy}
            onClick={scout}
          >
            {busy === "scout" ? "A observar…" : "Observar"}
          </button>
        </div>
      )}
      <dl className="nums mt-3 grid grid-cols-5 gap-1 text-center">
        {labels.map(([short, full], i) => (
          <div key={short} className="rounded-lg bg-white/[0.03] py-1.5">
            <dt className="text-[10px] uppercase text-sub" title={full}>
              {short}
            </dt>
            <dd className="font-bold">{p.attrs[i]}</dd>
          </div>
        ))}
      </dl>
      <div className="mt-4 grid grid-cols-2 gap-3 text-sm">
        <p>
          <span className="block text-xs text-sub">O clube pede</span>
          <span className="nums font-bold text-amber">{money(p.asking)}</span>
        </p>
        <p>
          <span className="block text-xs text-sub">Salário pedido</span>
          <span className="nums font-bold">{money(p.wage)} / semana</span>
        </p>
      </div>
      <div className="mt-4">
        <label htmlFor="bid-fee" className="label">
          A tua proposta (milhões de €)
        </label>
        <input
          id="bid-fee"
          className="input nums"
          type="number"
          inputMode="decimal"
          min={0.05}
          step={0.05}
          value={m}
          onChange={(e) => {
            setM(e.target.value);
            setAnswer(null);
          }}
        />
        <p className="nums mt-1 text-xs text-sub">
          {valid ? money(fee) : "—"} · tens {money(c.budget)}
        </p>
      </div>
      {answer && (
        <p
          className={`mt-3 flex items-start gap-2 text-sm ${TONE[answer.answer]}`}
          role="status"
        >
          <Icon
            name={
              answer.answer === "yes"
                ? "check"
                : answer.answer === "counter"
                  ? "swap"
                  : "alert"
            }
            className="mt-0.5 h-4 w-4 shrink-0"
          />
          {answer.msg}
        </p>
      )}
      {(!open || full) && (
        <p
          className="mt-3 flex items-start gap-2 text-sm text-loss"
          role="alert"
        >
          <Icon name="lock" className="mt-0.5 h-4 w-4 shrink-0" />
          {!open
            ? "O mercado está fechado. Volta quando abrir."
            : `O plantel está cheio (${SQUAD_MAX}).`}
        </p>
      )}
      <div className="mt-4 flex flex-wrap justify-end gap-2">
        <button className="btn-ghost" onClick={onClose}>
          Fechar
        </button>
        {p.loanFee != null && (
          <button
            className="btn-ghost"
            disabled={
              p.refuses ||
              p.loanFee > c.budget ||
              !open ||
              full ||
              loans >= MAX_LOANS ||
              !!busy
            }
            title={
              loans >= MAX_LOANS
                ? `Já tens ${MAX_LOANS} empréstimos`
                : "Fica até ao fim da temporada; pagas o salário todo"
            }
            onClick={loan}
          >
            <Icon name="refresh" className="h-4 w-4" />
            {busy === "loan" ? "A pedir…" : `Empréstimo · ${money(p.loanFee)}`}
          </button>
        )}
        <button
          className="btn-primary"
          disabled={!valid || fee > c.budget || !open || full || !!busy}
          onClick={send}
        >
          <Icon name="send" className="h-4 w-4" />
          {busy === "bid" ? "A negociar…" : "Enviar proposta"}
        </button>
      </div>
    </Modal>
  );
}
