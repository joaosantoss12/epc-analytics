import { useEffect, useMemo, useState } from "react";
import { Icon } from "../components/Icon";
import { Modal } from "../components/Modal";
import { Meter, Segmented } from "../components/ui";
import {
  bestLineup,
  bestXI,
  FORMATION_LIST,
  penalty,
  POS_NAME,
  rarityOf,
  POS_ORDER,
  rate,
  slotsOf,
  STYLE_LIST,
  STYLES,
  type Formation,
  type Pos,
  type Style,
} from "../game/core";
import { MiniCard } from "../game/Card";
import type { Face as CardFace } from "../game/util";
import { Face, PosTag, useCareer } from "./ctx";
import {
  asPlayer,
  canRenew,
  fatigue,
  pickXI,
  QUICK_SALE,
  releaseCost,
  renewWage,
  renewYears,
  SQUAD_MIN,
  valueOf,
  wagesOf,
  windowOpen,
  type CPlayer,
} from "./rules";
import { canLoanOut, loansOf, MAX_LOANS, money } from "./rules";
import { Crest } from "../components/LogoSelect";

// Plantel: o onze e a tática que a carreira usa em todos os jogos, e a gestão dos contratos (renovar, vender já,
// rescindir). Os lugares em "automático" são preenchidos jogo a jogo pelo melhor disponível, contando o cansaço.

type Sort = "pos" | "ovr" | "age" | "until";
type Action = { kind: "renew" | "sell" | "release" | "loan"; p: CPlayer };

const fitTone = (f: number) =>
  f >= 75 ? "bg-win" : f >= 55 ? "bg-amber" : "bg-loss";

export function CareerSquad() {
  const { c, act, busy, toast } = useCareer();
  const [f, setF] = useState<Formation>(c.f);
  const [st, setSt] = useState<Style>(c.st);
  const [xi, setXi] = useState<(number | null)[]>(
    c.xi.length === 11 ? c.xi : Array(11).fill(null),
  );
  const [sort, setSort] = useState<Sort>("pos");
  const [doing, setDoing] = useState<Action | null>(null);
  const [pick, setPick] = useState<number | null>(null);

  // Se a carreira mudar por fora (venda, rescisão), o onze guardado é a referência outra vez.
  useEffect(() => {
    setF(c.f);
    setSt(c.st);
    setXi(c.xi.length === 11 ? c.xi : Array(11).fill(null));
  }, [c.f, c.st, c.xi]);

  const slots = useMemo(() => slotsOf(f), [f]);
  const byId = useMemo(() => new Map(c.squad.map((p) => [p.id, p])), [c.squad]);
  const picked = useMemo(
    () => pickXI({ ...c, xi }, slots, penalty),
    [c, xi, slots],
  );
  const rating = useMemo(
    () =>
      rate({
        formation: f,
        style: st,
        players: picked.map((p) => (p ? asPlayer(p, c.club) : null)),
      }),
    [f, st, picked, c.club],
  );
  const dirty =
    f !== c.f || st !== c.st || xi.some((id, i) => id !== (c.xi[i] ?? null));
  const onField = new Set(picked.filter(Boolean).map((p) => p!.id));

  const pool = () =>
    c.squad.filter((p) => p.inj === 0).map((p) => ({ p: asPlayer(p, c.club) }));
  const changeFormation = (nf: Formation) => {
    setF(nf);
    setXi(bestXI(pool(), nf).map((x) => x?.p.id ?? null));
  };
  const auto = () => {
    const b = bestLineup(pool());
    setF(b.formation);
    setXi(b.xi.map((x) => x?.p.id ?? null));
  };
  // Quem já estava noutro lugar troca com quem lá estava (como no relvado a sério).
  const setSlot = (i: number, id: number | null) =>
    setXi((cur) => {
      const n = [...cur];
      const from = id != null ? n.indexOf(id) : -1;
      if (from >= 0 && from !== i) n[from] = n[i];
      n[i] = id;
      return n;
    });
  const saveLineup = async () => {
    const d = await act("lineup", "careerLineup", { f, st, xi });
    if (d) toast("Onze guardado.", "ok");
  };

  const list = useMemo(() => {
    const l = [...c.squad];
    const pi = (p: CPlayer) => POS_ORDER.indexOf(p.pos);
    if (sort === "pos") l.sort((a, b) => pi(a) - pi(b) || b.o - a.o);
    if (sort === "ovr") l.sort((a, b) => b.o - a.o);
    if (sort === "age") l.sort((a, b) => a.age - b.age);
    if (sort === "until") l.sort((a, b) => a.until - b.until || b.o - a.o);
    return l;
  }, [c.squad, sort]);

  return (
    <div className="space-y-4">
      <section className="card space-y-4 p-4" aria-labelledby="xi-h">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 id="xi-h" className="flex items-center gap-2 text-sm font-bold">
            <Icon name="pitch" className="h-4 w-4 text-sub" />
            Onze e tática
          </h3>
          <span
            className="nums rounded-full bg-amber-soft px-3 py-1 text-sm font-black text-amber"
            title="Força do onze que vai a jogo"
          >
            OVR {Math.round(rating.ovr)}
            {rating.chem > 0 && (
              <span className="ml-1 text-xs font-semibold text-sub">
                · entrosamento +{rating.bonus.toFixed(1)}
              </span>
            )}
          </span>
        </div>
        <fieldset>
          <legend className="label">Tática</legend>
          <div className="flex flex-wrap gap-1.5">
            {FORMATION_LIST.map((x) => (
              <button
                key={x}
                className={`chip nums ${f === x ? "chip-on" : ""}`}
                aria-pressed={f === x}
                onClick={() => changeFormation(x)}
              >
                {x}
              </button>
            ))}
          </div>
        </fieldset>
        <fieldset>
          <legend className="label">Estilo habitual</legend>
          <div className="flex flex-wrap gap-1.5">
            {STYLE_LIST.map((x) => (
              <button
                key={x}
                className={`chip ${st === x ? "chip-on" : ""}`}
                aria-pressed={st === x}
                onClick={() => setSt(x)}
              >
                {STYLES[x].name}
              </button>
            ))}
          </div>
          <p className="mt-1.5 text-xs text-sub">
            {STYLES[st].desc} Antes de cada jogo dá para escolher outro.
          </p>
        </fieldset>
        <CareerPitch
          slots={slots}
          xi={xi}
          picked={picked}
          byId={byId}
          onPick={setPick}
        />
        <Bench onField={onField} />
        <div className="flex flex-col gap-2 sm:flex-row">
          <button
            className="btn-primary flex-1"
            disabled={!dirty || !!busy}
            onClick={saveLineup}
          >
            <Icon name="save" className="h-4 w-4" />
            {busy === "lineup"
              ? "A guardar…"
              : dirty
                ? "Guardar onze"
                : "Onze guardado"}
          </button>
          <button className="btn-ghost" onClick={auto}>
            <Icon name="zap" className="h-4 w-4" />
            Onze automático
          </button>
          {dirty && (
            <button
              className="btn-ghost"
              onClick={() => {
                setF(c.f);
                setSt(c.st);
                setXi(c.xi.length === 11 ? c.xi : Array(11).fill(null));
              }}
            >
              <Icon name="undo" className="h-4 w-4" />
              Desfazer
            </button>
          )}
        </div>
      </section>

      <section className="card p-4" aria-labelledby="squad-h">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h3
            id="squad-h"
            className="flex items-center gap-2 text-sm font-bold"
          >
            <Icon name="users" className="h-4 w-4 text-sub" />
            Plantel{" "}
            <span className="nums font-semibold text-sub">
              ({c.squad.length})
            </span>
          </h3>
          <span className="nums text-xs text-sub">
            Salários: {money(wagesOf(c.squad))} / semana
          </span>
        </div>
        <Segmented
          label="Ordenar o plantel"
          value={sort}
          onChange={setSort}
          options={[
            { value: "pos", label: "Posição", icon: "layers" },
            { value: "ovr", label: "OVR", icon: "star" },
            { value: "age", label: "Idade", icon: "user" },
            { value: "until", label: "Contrato", icon: "pen" },
          ]}
        />
        <ul className="mt-3 divide-y divide-line">
          {list.map((p) => (
            <SquadRow
              key={p.id}
              p={p}
              playing={onField.has(p.id)}
              onAction={(kind) => setDoing({ kind, p })}
            />
          ))}
        </ul>
      </section>
      {!!c.away?.length && (
        <section className="card p-4" aria-labelledby="away-h">
          <h3
            id="away-h"
            className="mb-2 flex items-center gap-2 text-sm font-bold"
          >
            <Icon name="refresh" className="h-4 w-4 text-sub" />
            Emprestados a outros clubes
          </h3>
          <ul className="divide-y divide-line">
            {c.away.map((p) => (
              <li key={p.id} className="flex items-center gap-3 py-2 text-sm">
                <Face src={p.ph} />
                <PosTag pos={p.pos} />
                <span className="min-w-0 flex-1 truncate font-semibold">
                  {p.n}
                </span>
                <span className="truncate text-xs text-sub">
                  no {p.to} · volta no fim da temporada
                </span>
                <span className="nums font-black">{p.o}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {doing && <Confirm a={doing} onClose={() => setDoing(null)} />}
      {pick != null && (
        <SlotPicker
          slot={pick}
          slots={slots}
          xi={xi}
          picked={picked}
          onPick={(id) => {
            setSlot(pick, id);
            setPick(null);
          }}
          onClose={() => setPick(null)}
        />
      )}
    </div>
  );
}

function SquadRow({
  p,
  playing,
  onAction,
}: {
  p: CPlayer;
  playing: boolean;
  onAction: (k: Action["kind"]) => void;
}) {
  const { c, busy } = useCareer();
  const last = p.until <= c.num;
  return (
    <li className="flex flex-wrap items-center gap-3 py-2.5">
      <Face src={p.ph} />
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2">
          <PosTag pos={p.pos} />
          <span className="truncate font-semibold">{p.n}</span>
          {playing && (
            <Icon
              name="pitch"
              className="h-3.5 w-3.5 shrink-0 text-win"
              aria-label="No onze"
            />
          )}
          {p.yth && (
            <Icon
              name="sparkles"
              className="h-3.5 w-3.5 shrink-0 text-amber"
              aria-label="Da formação"
            />
          )}
          {p.loan && (
            <span
              className="flex shrink-0 items-center gap-1 rounded-full border border-line px-1.5 py-0.5 text-[10px] font-semibold text-sub"
              title={`Emprestado pelo ${p.loan.club} até ao fim da temporada`}
            >
              <Crest src={p.loan.logo} size="xs" />
              Emprestado
            </span>
          )}
        </span>
        <span className="nums mt-0.5 flex flex-wrap gap-x-3 text-xs text-sub">
          <span>{p.age} anos</span>
          <span>
            {p.apps} J · {p.g} G
          </span>
          {p.loan ? (
            <span>Até ao fim da temporada</span>
          ) : (
            <span className={last ? "font-semibold text-amber" : ""}>
              {last ? "Último ano" : `Até T${p.until}`}
            </span>
          )}
          <span>{money(p.wage)}/sem</span>
          <span>Vale {money(valueOf(p.o, p.age, p.pot))}</span>
        </span>
      </span>
      <span className="w-20 shrink-0">
        {p.inj > 0 ? (
          <span className="flex items-center gap-1 text-xs font-semibold text-loss">
            <Icon name="stethoscope" className="h-3.5 w-3.5" />
            {p.inj} {p.inj === 1 ? "jogo" : "jogos"}
          </span>
        ) : (
          <span
            className="block"
            title={`Forma física ${p.fit}%${fatigue(p.fit) ? ` (−${fatigue(p.fit)} no jogo)` : ""}`}
          >
            <span className="nums mb-0.5 block text-[11px] text-sub">
              Físico {p.fit}%
            </span>
            <Meter value={p.fit} tone={fitTone(p.fit)} />
          </span>
        )}
      </span>
      <span className="nums w-14 shrink-0 text-right">
        <span className="block text-lg font-black leading-none">{p.o}</span>
        <span className="text-[11px] text-sub" title="Potencial">
          POT {p.pot}
        </span>
      </span>
      {!p.loan && (
        <span className="flex w-full justify-end gap-1 sm:w-auto">
          {canRenew(p, c.num) && (
            <button
              className="btn-ghost px-2.5 py-1.5 text-xs"
              disabled={!!busy}
              onClick={() => onAction("renew")}
            >
              <Icon name="pen" className="h-3.5 w-3.5" />
              Renovar
            </button>
          )}
          <button
            className="btn-ghost px-2.5 py-1.5 text-xs"
            disabled={!!busy}
            onClick={() => onAction("sell")}
            aria-label={`Vender ${p.n}`}
          >
            <Icon name="coins" className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Vender</span>
          </button>
          {!canLoanOut(p, c.num) && (
            <button
              className="btn-ghost px-2.5 py-1.5 text-xs"
              disabled={!!busy}
              onClick={() => onAction("loan")}
              aria-label={`Emprestar ${p.n}`}
            >
              <Icon name="refresh" className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Emprestar</span>
            </button>
          )}
          <button
            className="btn-ghost px-2.5 py-1.5 text-xs text-loss"
            disabled={!!busy}
            onClick={() => onAction("release")}
            aria-label={`Rescindir com ${p.n}`}
          >
            <Icon name="x" className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Rescindir</span>
          </button>
        </span>
      )}
    </li>
  );
}

function Confirm({ a, onClose }: { a: Action; onClose: () => void }) {
  const { c, act, busy, toast } = useCareer();
  const p = a.p;
  const fee = Math.round((valueOf(p.o, p.age, p.pot) * QUICK_SALE) / 1e4) * 1e4;
  const cost = releaseCost(p);
  const wage = renewWage(p);
  const small = c.squad.length <= SQUAD_MIN && a.kind !== "renew";
  const closed = (a.kind === "sell" || a.kind === "loan") && !windowOpen(c);
  const manyLoans = a.kind === "loan" && loansOf(c) >= MAX_LOANS;
  const tooPoor = a.kind === "release" && cost > c.budget;
  const overCap =
    a.kind === "renew" && wagesOf(c.squad) - p.wage + wage > c.wageCap;
  const blocked = small
    ? `O plantel não pode ficar com menos de ${SQUAD_MIN} jogadores.`
    : closed
      ? "O mercado está fechado: volta quando abrir."
      : manyLoans
        ? `Já tens ${MAX_LOANS} empréstimos nesta temporada.`
        : tooPoor
          ? `Não tens orçamento para a indemnização.`
          : overCap
            ? "A folha salarial não chega para este salário."
            : null;

  const text = {
    renew: {
      title: `Renovar com ${p.n}?`,
      body: `Fica até ao fim da temporada ${c.num + renewYears(p)} a ganhar ${money(wage)} por semana (agora ganha ${money(p.wage)}).`,
      btn: "Renovar",
      action: "careerRenew",
      ok: `${p.n} renovou.`,
    },
    sell: {
      title: `Vender ${p.n} já?`,
      body: `Uma venda rápida rende ${money(fee)}, ${Math.round(QUICK_SALE * 100)}% do valor de mercado. Para mais, espera por uma proposta de outro clube.`,
      btn: `Vender por ${money(fee)}`,
      action: "careerSell",
      ok: `${p.n} vendido: +${money(fee)}.`,
    },
    release: {
      title: `Rescindir com ${p.n}?`,
      body: `Sai já, sem mercado aberto, mas o clube paga ${money(cost)} de indemnização (meio ano de salário) do orçamento de transferências.`,
      btn: `Rescindir (${money(cost)})`,
      action: "careerRelease",
      ok: `Contrato de ${p.n} rescindido.`,
    },
    loan: {
      title: `Emprestar ${p.n}?`,
      body: `Vai jogar para outro clube até ao fim da temporada: sai da folha salarial (menos ${money(p.wage)} por semana) e, a jogar sempre, evolui como um titular. Volta ao plantel na próxima temporada.`,
      btn: "Emprestar",
      action: "careerLoanOut",
      ok: `${p.n} vai emprestado.`,
    },
  }[a.kind];

  const go = async () => {
    const d = await act(a.kind, text.action, { pid: p.id });
    if (d) {
      toast(text.ok, "ok");
      onClose();
    }
  };
  return (
    <Modal title={text.title} onClose={onClose}>
      <p className="text-sm leading-relaxed text-sub">{text.body}</p>
      {blocked && (
        <p
          className="mt-3 flex items-start gap-2 text-sm text-loss"
          role="alert"
        >
          <Icon name="alert" className="mt-0.5 h-4 w-4 shrink-0" />
          {blocked}
        </p>
      )}
      <div className="mt-4 flex justify-end gap-2">
        <button className="btn-ghost" onClick={onClose}>
          Cancelar
        </button>
        <button
          className={
            a.kind === "renew" || a.kind === "loan"
              ? "btn-primary"
              : "btn-danger"
          }
          disabled={!!blocked || !!busy}
          onClick={go}
        >
          {busy === a.kind ? "Um momento…" : text.btn}
        </button>
      </div>
    </Modal>
  );
}

// ───────────── Relvado ─────────────

/** Altura de cada linha no relvado (em % de cima): os avançados lá em cima, o guarda-redes cá em baixo. */
const ROW_Y: Record<Pos, number> = { GR: 88, DEF: 67, MED: 44, AV: 20 };
const PLURAL: Record<Pos, string> = {
  GR: "guarda-redes",
  DEF: "defesas",
  MED: "médios",
  AV: "avançados",
};

const faceOf = (p: CPlayer, logo: string | null): CardFace => ({
  name: p.n,
  photo: p.ph,
  pos: p.pos,
  ovr: p.o,
  natCode: p.nc,
  clubLogo: p.loan?.logo ?? logo,
  rarity: rarityOf(p.o),
});

/**
 * O onze no relvado, cada um no seu lugar da tática. Mostra quem vai mesmo a jogo: num lugar "automático" (ou com o
 * escolhido lesionado) aparece o melhor disponível, com a marca respetiva. Tocar num lugar abre a escolha.
 */
function CareerPitch({
  slots,
  xi,
  picked,
  byId,
  onPick,
}: {
  slots: Pos[];
  xi: (number | null)[];
  picked: (CPlayer | null)[];
  byId: Map<number, CPlayer>;
  onPick: (slot: number) => void;
}) {
  const { c } = useCareer();
  const rows = useMemo(() => {
    const by: Record<Pos, number[]> = { GR: [], DEF: [], MED: [], AV: [] };
    slots.forEach((p, i) => by[p].push(i));
    return by;
  }, [slots]);
  return (
    <div className="gc-pitch relative mx-auto aspect-[4/5] w-full max-w-xl overflow-hidden rounded-3xl ring-1 ring-white/10 sm:aspect-[5/5.4]">
      <PitchLines />
      {(Object.keys(rows) as Pos[]).map((pos) =>
        rows[pos].map((slot, k) => {
          const n = rows[pos].length;
          const p = picked[slot];
          const chosen = xi[slot] != null ? byId.get(xi[slot]!) : undefined;
          const hurt = !!chosen && p?.id !== chosen.id;
          const auto = xi[slot] == null;
          const pen = p ? penalty(p.pos, pos) : 0;
          const tired = p ? fatigue(p.fit) : 0;
          const label = p
            ? `${POS_NAME[pos]}: ${p.n}, ${p.o}${pen ? `, fora da posição (−${pen})` : ""}${tired ? `, cansado (−${tired})` : ""}${auto ? ", escolhido automaticamente" : ""}${hurt ? `, no lugar de ${chosen!.n} (lesionado)` : ""}. Trocar`
            : `${POS_NAME[pos]}: lugar vazio. Escolher jogador`;
          return (
            <button
              key={slot}
              onClick={() => onPick(slot)}
              className="absolute w-[17%] max-w-[92px] -translate-x-1/2 -translate-y-1/2 rounded-lg transition-transform hover:scale-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber"
              style={{
                left: `${((k + 1) / (n + 1)) * 100}%`,
                top: `${ROW_Y[pos]}%`,
              }}
              title={label}
              aria-label={label}
            >
              {p ? (
                <>
                  <MiniCard
                    face={faceOf(p, c.club.logo)}
                    slot={pos}
                    pen={pen}
                  />
                  {/* Forma física por baixo da carta. */}
                  <span className="mx-auto mt-1 block h-1 w-[70%] overflow-hidden rounded-full bg-black/40">
                    <span
                      className={`block h-full ${fitTone(p.fit)}`}
                      style={{ width: `${p.fit}%` }}
                    />
                  </span>
                  {(auto || hurt) && (
                    <span
                      className={`absolute -left-1 -top-1 grid h-5 w-5 place-items-center rounded-full ring-2 ring-black/40 ${hurt ? "bg-loss text-white" : "bg-white/90 text-black"}`}
                      aria-hidden
                    >
                      <Icon
                        name={hurt ? "stethoscope" : "zap"}
                        className="h-3 w-3"
                      />
                    </span>
                  )}
                </>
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
      <p className="pointer-events-none absolute inset-x-0 bottom-[1.5%] flex items-center justify-center gap-3 text-[10px] font-semibold text-white/70">
        <span className="flex items-center gap-1">
          <Icon name="zap" className="h-3 w-3" /> automático
        </span>
        <span className="flex items-center gap-1">
          <Icon name="stethoscope" className="h-3 w-3" /> substitui um lesionado
        </span>
      </p>
    </div>
  );
}

function PitchLines() {
  return (
    <div
      className="pointer-events-none absolute inset-[3%] rounded-2xl border border-white/25"
      aria-hidden
    >
      <div className="absolute inset-x-0 top-1/2 h-px bg-white/25" />
      <div className="absolute left-1/2 top-1/2 h-[18%] w-[22%] -translate-x-1/2 -translate-y-1/2 rounded-full border border-white/25" />
      <div className="absolute bottom-0 left-1/2 h-[15%] w-[46%] -translate-x-1/2 border border-b-0 border-white/25" />
      <div className="absolute left-1/2 top-0 h-[15%] w-[46%] -translate-x-1/2 border border-t-0 border-white/25" />
    </div>
  );
}

/** Banco: quem não vai a jogo, por posição (os lesionados ao fim). */
function Bench({ onField }: { onField: Set<number> }) {
  const { c } = useCareer();
  const bench = c.squad
    .filter((p) => !onField.has(p.id))
    .sort(
      (a, b) =>
        (a.inj > 0 ? 1 : 0) - (b.inj > 0 ? 1 : 0) ||
        POS_ORDER.indexOf(a.pos) - POS_ORDER.indexOf(b.pos) ||
        b.o - a.o,
    );
  if (!bench.length) return null;
  return (
    <div>
      <p className="label">Suplentes ({bench.length})</p>
      <ul className="flex flex-wrap gap-1.5">
        {bench.map((p) => (
          <li
            key={p.id}
            className={`flex items-center gap-1.5 rounded-full border border-line bg-white/[0.02] py-1 pl-1 pr-2.5 text-xs ${p.inj > 0 ? "opacity-60" : ""}`}
          >
            <PosTag pos={p.pos} />
            <span className="max-w-[9rem] truncate font-semibold">{p.n}</span>
            <span className="nums font-black">{p.o}</span>
            {p.inj > 0 && (
              <Icon
                name="stethoscope"
                className="h-3.5 w-3.5 text-loss"
                aria-label={`Lesionado (${p.inj} jogos)`}
              />
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Escolher quem joga num lugar: os da posição primeiro, pelo que rendem lá (OVR menos penalização e cansaço). */
function SlotPicker({
  slot,
  slots,
  xi,
  picked,
  onPick,
  onClose,
}: {
  slot: number;
  slots: Pos[];
  xi: (number | null)[];
  picked: (CPlayer | null)[];
  onPick: (id: number | null) => void;
  onClose: () => void;
}) {
  const { c } = useCareer();
  const pos = slots[slot];
  const [onlyPos, setOnlyPos] = useState(true);
  const list = useMemo(() => {
    const at = new Map<number, number>();
    picked.forEach((p, i) => p && at.set(p.id, i));
    return c.squad
      .filter((p) => p.id !== xi[slot] && (!onlyPos || p.pos === pos))
      .map((p) => {
        const pen = penalty(p.pos, pos);
        return { p, pen, v: p.o - pen - fatigue(p.fit), at: at.get(p.id) };
      })
      .sort(
        (a, b) => (a.p.inj > 0 ? 1 : 0) - (b.p.inj > 0 ? 1 : 0) || b.v - a.v,
      );
  }, [c.squad, xi, slot, pos, onlyPos, picked]);

  return (
    <Modal title={`Escolher ${POS_NAME[pos].toLowerCase()}`} onClose={onClose}>
      <div className="space-y-3">
        <div className="flex flex-wrap gap-2">
          <button
            className={`chip min-h-[2.5rem] ${onlyPos ? "chip-on" : ""}`}
            onClick={() => setOnlyPos((v) => !v)}
            aria-pressed={onlyPos}
          >
            Só {PLURAL[pos]}
          </button>
          {xi[slot] != null && (
            <button className="btn-ghost flex-1" onClick={() => onPick(null)}>
              <Icon name="zap" className="h-4 w-4" /> Automático
            </button>
          )}
        </div>
        {list.length === 0 ? (
          <p className="py-8 text-center text-sm text-sub">
            Ninguém do plantel joga a {POS_NAME[pos].toLowerCase()}: tira o
            filtro para pôr outro fora da posição.
          </p>
        ) : (
          <ul className="-mx-1 max-h-[55vh] space-y-1 overflow-y-auto px-1">
            {list.map(({ p, pen, v, at }) => (
              <li key={p.id}>
                <button
                  onClick={() => onPick(p.id)}
                  className="flex w-full items-center gap-3 rounded-xl p-2 text-left transition-colors hover:bg-white/[0.05] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber"
                >
                  <MiniCard
                    face={faceOf(p, c.club.logo)}
                    className="w-11 shrink-0"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold">
                      {p.n}
                    </span>
                    <span className="block truncate text-xs text-sub">
                      {POS_NAME[p.pos]} · {p.age} anos · forma {p.fit}%
                    </span>
                    {p.inj > 0 ? (
                      <span className="mt-0.5 block text-[11px] font-semibold text-loss">
                        Lesionado ({p.inj === 1 ? "1 jogo" : `${p.inj} jogos`}):
                        joga quando recuperar
                      </span>
                    ) : (
                      at != null && (
                        <span className="mt-0.5 block text-[11px] font-semibold text-wait">
                          No onze ({slots[at]}): trocam de lugar
                        </span>
                      )
                    )}
                  </span>
                  <span className="shrink-0 text-right">
                    <span className="nums block text-lg font-black leading-none">
                      {v}
                    </span>
                    {pen > 0 && (
                      <span className="nums block text-[11px] font-bold text-loss">
                        −{pen} fora
                      </span>
                    )}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
        <p className="text-xs text-dim">
          O número grande é o que rende neste lugar, já com o cansaço. Em
          automático, o lugar fica com o melhor disponível em cada jogo.
        </p>
      </div>
    </Modal>
  );
}
