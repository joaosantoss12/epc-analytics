// Caixas de aposta da Previsão (Top 5, Previsão #1 e hardcore) e a escolha entre candidatos, partilhadas pelo Resumo, Ao vivo e Jogadores.
import { useState, type ReactNode } from 'react';
import { odd as fmtOdd, plainPct } from '../lib/format';
import { betScore, fairOdd, FAMILY_LABEL, provenQ, type Backtest, type Proof } from '../lib/poisson';
import type { Tier } from '../lib/engine';
import type { Settle } from '../lib/tipLog';
import { SingleBtn } from './SingleBet';
import { Icon, type IconName } from './Icon';
import { MarketIcon } from './MarketIcon';

/** Candidato a aposta: mercado do jogo, mercado ao vivo, golo até ao minuto ou jogador. */
export interface PickCand {
  key: string;
  label: string;
  /** Nome completo para a múltipla e para o histórico. */
  full: string;
  q: number;
  odd?: number;
  model?: number;
  market?: number | null;
  conf?: number;
  tier?: Tier;
  kelly?: number;
  /** Retorno esperado por euro: q × odd − 1. */
  ev?: number;
  logo?: string;
  settle?: Settle;
  /** Mercado sem a linha (título do grupo na tabela): no Top 5 entra só uma linha de cada. */
  group?: string;
}

/** Acima disto a odd já não paga numa aposta simples. */
export const MAX_Q = 0.85;
/** Margem mínima acima da odd justa para contar como valor (cobre o erro do próprio modelo). */
export const MIN_EDGE = 0.03;
/** Odd da casa abaixo da justa por mais disto: tira o mercado da corrida (paga claramente mal). */
export const MAX_UNDER = 0.05;

export const withEv = (x: PickCand): PickCand => ({ ...x, ev: x.odd ? x.q * x.odd - 1 : undefined });

/**
 * As `n` melhores apostas entre os candidatos que passam a odd, a probabilidade e a confiança mínimas. Ordena pela
 * probabilidade corrigida pela taxa de acerto comprovada na liga (provenQ). Com o valor ligado (value bets): primeiro os
 * mercados com odd da casa pelo menos MIN_EDGE acima da justa, depois os outros que a casa cota e por fim os sem odd,
 * cada grupo por probabilidade × valor (betScore). Uma por mercado: duas linhas do mesmo (mais de 1.5 e mais de 2.5)
 * dizem quase o mesmo. Sem confiança (jogadores), não filtra.
 */
export function picksFrom(cands: PickCand[], lim: { minOdd: number; minProb: number; minConf?: number }, maxQ: number, value: boolean, bt: Backtest | null | undefined, n: number) {
  const pool = cands.filter(
    (x) =>
      x.q >= lim.minProb &&
      x.q <= maxQ &&
      (x.odd ?? fairOdd(x.q)) >= lim.minOdd &&
      (x.conf == null || x.conf >= (lim.minConf ?? 0)) &&
      (!value || x.ev == null || x.ev >= -MAX_UNDER),
  );
  const pq = (x: PickCand) => provenQ(bt, x.key, x.q);
  const score = (x: PickCand) => (value ? betScore(pq(x), x.odd) : pq(x));
  const tier = (x: PickCand) => (!value ? 0 : x.ev == null ? 2 : x.ev >= MIN_EDGE ? 0 : 1);
  const ranked = pool.sort((a, b) => tier(a) - tier(b) || score(b) - score(a));
  const seen = new Set<string>();
  return ranked.filter((x) => !seen.has(x.group ?? x.key) && !!seen.add(x.group ?? x.key)).slice(0, n);
}

/** Só a melhor (Previsão #1, hardcore). */
/** Com o valor ligado: a odd da casa paga pelo menos MIN_EDGE acima da justa. */
export const isValue = (x: PickCand) => x.ev != null && x.ev >= MIN_EDGE;

export const pickFrom = (cands: PickCand[], lim: { minOdd: number; minProb: number; minConf?: number }, maxQ: number, value: boolean, bt?: Backtest | null) =>
  picksFrom(cands, lim, maxQ, value, bt, 1)[0] as PickCand | undefined;

export function Filtered({ children }: { children: ReactNode }) {
  return (
    <p className="flex items-start gap-2 rounded-xl border border-dashed border-line px-3 py-2.5 text-[11px] leading-snug text-dim">
      <Icon name="filter" className="mt-px h-3.5 w-3.5 shrink-0" />
      <span>{children}</span>
    </p>
  );
}

const confTone = (t?: Tier) => (t === 'alta' ? 'text-win' : t === 'média' ? 'text-amber' : 'text-sub');

const PICK_STYLE = {
  likely: { box: 'border-amber/30 bg-amber-soft', text: 'text-amber', icon: 'target', title: 'Melhor aposta', btn: 'bg-amber text-ink hover:bg-amber-deep' },
  value: { box: 'border-win/30 bg-win-soft', text: 'text-win', icon: 'gem', title: 'Melhor aposta · com valor', btn: 'bg-win text-ink hover:opacity-90' },
  hardcore: { box: 'border-loss/30 bg-loss-soft', text: 'text-loss', icon: 'flame', title: 'Hardcore · odd alta', btn: 'bg-loss text-white hover:opacity-90' },
} as const satisfies Record<string, { box: string; text: string; icon: IconName; title: string; btn: string }>;

export function PickBox({
  kind,
  pick,
  book,
  note,
  proof,
  onAdd,
}: {
  kind: keyof typeof PICK_STYLE;
  pick: PickCand;
  book: string;
  note?: string;
  /** Taxa de acerto comprovada no teste às cegas desta liga, para este tipo de mercado e faixa. */
  proof?: Proof | null;
  onAdd: (p: PickCand, odd: number, single?: boolean) => void;
}) {
  const [added, setAdded] = useState(false);
  const st = PICK_STYLE[kind];
  const odd = pick.odd ?? +fairOdd(pick.q).toFixed(2);
  return (
    <div className={`flex flex-col gap-2 rounded-xl border px-3 py-3 ${st.box}`}>
      <div className="flex flex-wrap items-start gap-2.5">
        <span className="mt-1">
          <MarketIcon k={pick.key} logo={pick.logo} />
        </span>
        <div className="min-w-0 flex-1">
          <p className={`flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider ${st.text}`}>
            <Icon name={st.icon} className="h-3 w-3 shrink-0" />
            {st.title}
          </p>
          <p className="break-words text-sm font-bold leading-snug text-fg">{pick.full}</p>
        </div>
        {/* No telemóvel os botões passam para baixo (o nome fica inteiro); a partir de sm ficam à direita. */}
        <div className="flex w-full gap-2 sm:w-auto">
          <button
          onClick={() => {
            onAdd(pick, odd);
            setAdded(true);
          }}
          className={`inline-flex min-h-[36px] flex-1 items-center justify-center gap-1 rounded-lg px-3 text-xs sm:flex-none font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber ${
            added ? 'bg-win-soft text-win' : st.btn
          }`}
          aria-label={`Adicionar ${pick.full} à múltipla`}
        >
          <Icon name={added ? 'check' : 'plus'} className="h-3.5 w-3.5" strokeWidth={2.2} />
          {added ? 'Adicionado' : 'Múltipla'}
        </button>
          <SingleBtn icon label={pick.full} onClick={() => onAdd(pick, odd, true)} />
        </div>
      </div>
      <p className="nums flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-sub">
        <span>
          Prob. <b className="text-fg">{plainPct(pick.q * 100)}</b>
        </span>
        <span>
          Justa <b className="text-fg">{fmtOdd(fairOdd(pick.q))}</b>
        </span>
        {pick.odd && (
          <span>
            {book} <b className="text-fg">{fmtOdd(pick.odd)}</b>
          </span>
        )}
        {pick.ev != null && (
          <span>
            Valor <b className={pick.ev > 0 ? 'text-win' : 'text-loss'}>{pick.ev > 0 ? '+' : ''}{plainPct(pick.ev * 100)}</b>
          </span>
        )}
        {pick.market != null && pick.model != null && (
          <span title="Modelo Dixon-Coles · mercado sem margem">
            Modelo {plainPct(pick.model * 100)} · Mercado {plainPct(pick.market * 100)}
          </span>
        )}
        {pick.conf != null && (
          <span>
            Confiança <b className={confTone(pick.tier)}>{pick.conf}</b>
          </span>
        )}
        {!!pick.kelly && (
          <span title="¼ de Kelly, em % da banca (máx. 5% por aposta e 8% por jogo)">
            Stake <b className="text-fg">{(pick.kelly * 100).toFixed(1)}%</b>
          </span>
        )}
      </p>
      {proof && (
        <p className="nums flex items-start gap-1.5 text-[11px] leading-snug text-sub">
          <Icon name="shield" className="mt-px h-3.5 w-3.5 shrink-0 text-win" />
          <span>
            Comprovado nesta liga: das <b className="text-fg">{proof.n}</b> previsões de {FAMILY_LABEL[proof.family]} entre {plainPct(proof.min * 100)} e{' '}
            {plainPct(proof.max * 100)}, acertaram <b className={proof.rate >= proof.mean - 0.03 ? 'text-win' : 'text-amber'}>{plainPct(proof.rate * 100)}</b> ({proof.hits}/
            {proof.n}).
          </span>
        </p>
      )}
      {note && <p className="text-[11px] leading-snug text-dim">{note}</p>}
    </div>
  );
}

/** Alternativa do Top 5 (#2 a #5): o essencial da caixa principal numa linha, com o botão da múltipla. */
export function PickRow({ rank, pick, book, value, onAdd }: { rank: number; pick: PickCand; book: string; value?: boolean; onAdd: (p: PickCand, odd: number, single?: boolean) => void }) {
  const [added, setAdded] = useState(false);
  const odd = pick.odd ?? +fairOdd(pick.q).toFixed(2);
  return (
    <li className="flex items-center gap-2 px-3 py-2.5 sm:gap-2.5">
      <span className="nums w-6 shrink-0 text-center text-[11px] font-bold text-dim">#{rank}</span>
      <MarketIcon k={pick.key} logo={pick.logo} />
      <div className="min-w-0 flex-1">
        <p className="text-[13px] font-semibold leading-snug text-fg">
          <span className="break-words">{pick.full}</span>
          {value && isValue(pick) && (
            <span className="ml-1.5 inline-flex -translate-y-px items-center gap-0.5 rounded bg-win-soft px-1.5 py-px text-[10px] font-bold uppercase tracking-wide text-win">
              <Icon name="gem" className="h-3 w-3" />
              Valor
            </span>
          )}
        </p>
        <p className="nums flex flex-wrap gap-x-2.5 gap-y-0.5 text-[11px] text-sub">
          <span>
            Prob. <b className="text-fg">{plainPct(pick.q * 100)}</b>
          </span>
          <span>
            Justa <b className="text-fg">{fmtOdd(fairOdd(pick.q))}</b>
          </span>
          {pick.odd && (
            <span>
              {book} <b className="text-fg">{fmtOdd(pick.odd)}</b>
            </span>
          )}
          {pick.ev != null && (
            <span>
              Valor <b className={pick.ev > 0 ? 'text-win' : 'text-loss'}>{pick.ev > 0 ? '+' : ''}{plainPct(pick.ev * 100)}</b>
            </span>
          )}
          {pick.conf != null && (
            <span>
              Conf. <b className={confTone(pick.tier)}>{pick.conf}</b>
            </span>
          )}
        </p>
      </div>
      {/* No telemóvel os dois botões empilham-se à direita: sobra largura para o nome. */}
      <div className="flex shrink-0 flex-col gap-1.5 sm:flex-row sm:gap-2.5">
      <button
        onClick={() => {
          onAdd(pick, odd);
          setAdded(true);
        }}
        className={`grid h-9 w-9 shrink-0 place-items-center rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber ${
          added ? 'bg-win-soft text-win' : 'bg-white/[0.05] text-amber hover:bg-amber-soft'
        }`}
        aria-label={added ? `${pick.full} adicionado à múltipla` : `Adicionar ${pick.full} à múltipla`}
      >
        <Icon name={added ? 'check' : 'plus'} className="h-4 w-4" strokeWidth={2.2} />
      </button>
      <SingleBtn icon label={pick.full} onClick={() => onAdd(pick, odd, true)} />
      </div>
    </li>
  );
}
