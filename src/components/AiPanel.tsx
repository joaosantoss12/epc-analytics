// Painel da análise com IA, ao vivo (Ao vivo, na ficha do jogo) e antes do jogo (Resumo). A IA diz o que acha do
// jogo e escolhe 0–4 apostas da lista do motor; o preço mostrado é sempre o do motor/modelo, agora. Enquanto ela
// trabalha vê-se o resumo do que está a pensar (Claude e Gemini); depois fica em "Como a IA pensou".
import { useEffect, useRef, useState } from 'react';
import { odd as fmtOdd, plainPct } from '../lib/format';
import { fairOdd } from '../lib/poisson';
import { aiPeek, lastAiAnswer, type AiAnswer, type AiMode, type AiResult, type AiStep, type AiStrength } from '../lib/ai';
import type { Tier } from '../lib/engine';
import type { Settle } from '../lib/tipLog';
import { SingleBtn } from './SingleBet';
import { Icon } from './Icon';
import { MarketIcon } from './MarketIcon';
import { SourceTag } from './Picks';
import { Skeleton } from './ui';

/** Uma opção que a IA pode escolher, com o preço do motor/modelo. */
export interface AiPoolItem {
  key: string;
  label: string;
  /** Nome do mercado na múltipla e no histórico. */
  full: string;
  /** Mercado (título do grupo) na lista que vai para a IA. */
  group: string;
  q: number;
  odd?: number | null;
  /** Valor face à odd (q × odd − 1). */
  edge?: number | null;
  conf?: number | null;
  tier?: Tier;
  logo?: string;
  settle?: Settle | null;
}

const STRENGTH: Record<AiStrength, { label: string; cls: string; title: string }> = {
  forte: { label: 'Forte', cls: 'bg-win-soft text-win', title: 'Vários sinais apontam no mesmo sentido' },
  média: { label: 'Média', cls: 'bg-amber/15 text-amber', title: 'Há sinais a favor, mas não todos' },
  especulativa: { label: 'Especulativa', cls: 'bg-loss/15 text-loss', title: 'Leitura com pouco apoio nos números: stake pequena' },
};

const tierColor = (b: { tier?: Tier }) => (b.tier === 'alta' ? 'text-win' : b.tier === 'média' ? 'text-amber' : 'text-sub');
const clean = (s: string) => s.replace(/ · ao vivo$/, '');
const hhmm = (iso: string) => new Date(iso).toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit' });

/** O resumo do pensamento: títulos (`**Título**` sozinho numa linha) e parágrafos; os outros `**` saem. */
function Thought({ text }: { text: string }) {
  return text.split('\n').map((l, i) => {
    const s = l.trim();
    if (!s) return null;
    const title = /^\*\*(.+)\*\*$/.exec(s)?.[1];
    return title ? (
      <p key={i} className="pt-1 text-[11px] font-bold text-fg first:pt-0">
        {title}
      </p>
    ) : (
      <p key={i}>{s.replace(/\*\*/g, '')}</p>
    );
  });
}

type Ask = (onStep: (s: AiStep) => void, fresh: boolean) => Promise<AiResult>;

/** Mercado escolhido em "Forçar mercado" (ao vivo): a IA avalia só as linhas dele. */
export interface AiFocus {
  market: string;
  label: string;
  pool: Map<string, AiPoolItem>;
  ask: Ask;
  onAnswer: (a: AiAnswer) => void;
}

/** Estado de um tipo de análise (o jogo, ou um mercado): última resposta, pedido em curso e o pensamento. */
function useAi(mode: AiMode, fixture: number, market: string | undefined, stamp: string, ask: Ask | undefined, onAnswer: ((a: AiAnswer) => void) | undefined) {
  const off = mode === 'force' && !market;
  const [answer, setAnswer] = useState<AiAnswer | null>(() => (off ? null : lastAiAnswer(mode, fixture, market)));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [left, setLeft] = useState<number | null>(answer?.left ?? null);
  /** Com 2.ª opinião: 0 = Análise 1, 1 = Análise 2. */
  const [tab, setTab] = useState(0);
  const [thought, setThought] = useState('');
  const [writing, setWriting] = useState(false);
  /** Já se pediu uma análise: a que vier do `peek` chega tarde e não a substitui. */
  const asked = useRef(false);
  // Mudou o mercado escolhido: começa de novo com a última análise desse mercado.
  const [seen, setSeen] = useState(market);
  if (seen !== market) {
    setSeen(market);
    setAnswer(market ? lastAiAnswer(mode, fixture, market) : null);
    setError(null);
    setTab(0);
    setThought('');
    asked.current = false;
  }

  // Mostra a última análise feita (por qualquer utilizador), sem gastar.
  useEffect(() => {
    if (answer || off) return;
    let on = true;
    aiPeek(mode, fixture, market).then((p) => {
      if (!on || asked.current) return;
      if (p.answer) {
        setAnswer(p.answer);
        setTab(0);
      }
      if (p.left != null) setLeft(p.left);
    });
    return () => {
      on = false;
    };
    // Só ao abrir o jogo / mudar de mercado.
  }, [mode, fixture, market]);

  /** Análise que já estava feita (por outro utilizador, ou guardada): pode reanalisar-se, gastando uma do dia. */
  const reuse = !!answer && (!!answer.shared || answer.cached);
  const done = !reuse && answer?.stamp === stamp;

  const run = async () => {
    if (!ask) return;
    asked.current = true;
    setLoading(true);
    setError(null);
    setThought('');
    setWriting(false);
    const r = await ask((st) => (st.type === 'thought' ? setThought((x) => x + st.text) : setWriting(true)), reuse);
    setLoading(false);
    if ('error' in r) {
      setError(r.error);
      if (r.left != null) setLeft(r.left);
      return;
    }
    setAnswer(r);
    setTab(0);
    setLeft(r.left);
    onAnswer?.(r);
  };

  /** Quem fez a análise mostrada, quando já vinha feita. */
  const by = !answer ? '' : answer.shared ? (answer.mine ? 'A tua análise' : 'Feita por outro utilizador') : answer.cached ? 'Já analisado' : '';
  return { answer, loading, error, left, tab, setTab, thought, writing, run, reuse, done, by };
}

type AiState = ReturnType<typeof useAi>;
interface Texts {
  eyebrow: string;
  empty: string;
  price: string;
  noOdd: string;
  footer: string;
}

/**
 * Análise com IA, a pedido. Um só painel:
 * - Ao vivo: lê o retrato do jogo (pressão, posse, remates, momentum, eventos); uma análise por minuto de jogo. Com um
 *   mercado escolhido em "Forçar mercado" (`focus`) aparece um 2.º botão para a IA avaliar só esse mercado.
 * - Pré-jogo: lê a antevisão (forma, casa/fora, classificação, confrontos, árbitro, o que o modelo espera) e diz o
 *   que acha do jogo; uma análise por jogo, nova só se as odds/linhas mudarem.
 * `stamp` marca o que se analisou (o minuto, ou um hash das odds): igual ao da última resposta → nada de novo a pedir.
 * O mesmo pedido vem da cache do servidor, sem gastar. Se a linha escolhida já não existe, diz-se.
 */
export function AiPanel({
  mode,
  fixture,
  stamp,
  minute,
  ready = true,
  pool,
  ask,
  onAnswer,
  onAdd,
  focus,
  className = '',
}: {
  mode: Exclude<AiMode, 'force'>;
  fixture: number;
  stamp: string;
  /** Minuto de jogo (ao vivo), para os textos. */
  minute?: number;
  /** Pré-jogo: falso enquanto as odds/jogadores ainda carregam (a lista ficaria incompleta). */
  ready?: boolean;
  pool: Map<string, AiPoolItem>;
  /** Pede a análise; `onStep` recebe o pensamento da IA à medida que chega; `fresh` reanalisa (gasta uma do dia). */
  ask: Ask;
  onAnswer: (a: AiAnswer) => void;
  onAdd: (o: AiPoolItem, single?: boolean) => void;
  /** Ao vivo: mercado escolhido em "Forçar mercado" (aparece o botão para o avaliar). */
  focus?: AiFocus | null;
  className?: string;
}) {
  const live = mode === 'live';
  const g = useAi(mode, fixture, undefined, stamp, ask, onAnswer);
  const fz = useAi('force', fixture, focus?.market, stamp, focus?.ask, focus?.onAnswer);
  /** A análise à vista: a do jogo ou a do mercado escolhido. */
  const [shown, setShown] = useState<'game' | 'market'>('game');
  const box = useRef<HTMLDivElement>(null);
  /** Segue o fim do pensamento, a menos que quem lê tenha subido para trás. */
  const follow = useRef(true);
  const onMarket = shown === 'market' && !!focus;
  const s = onMarket ? fz : g;
  const busy = g.loading || fz.loading;
  // As duas contam para o mesmo limite diário: vale o número da última que se pediu.
  const [lastBy, setLastBy] = useState<'game' | 'market'>('game');
  const left = lastBy === 'market' && fz.left != null ? fz.left : g.left ?? fz.left;
  const label = focus?.label ?? '';

  useEffect(() => {
    const el = box.current;
    if (el && follow.current) el.scrollTop = el.scrollHeight;
  }, [s.thought]);

  const start = (which: 'game' | 'market') => {
    setShown(which);
    setLastBy(which);
    follow.current = true;
    void (which === 'market' ? fz : g).run();
  };

  const gameBtn = live
    ? g.reuse
      ? `Reanalisar o jogo aos ${minute}'`
      : g.done
        ? `Jogo analisado aos ${minute}'`
        : g.answer
          ? `Nova análise aos ${minute}'`
          : focus
            ? `Analisar o jogo aos ${minute}'`
            : `Analisar aos ${minute}'`
    : !ready
      ? 'A carregar as odds…'
      : g.reuse
        ? 'Reanalisar o jogo'
        : g.done
          ? 'Jogo analisado'
          : g.answer
            ? 'Nova análise'
            : 'Analisar o jogo';
  const marketBtn = fz.reuse ? `Reavaliar ${label} aos ${minute}'` : fz.done ? `${label} avaliado aos ${minute}'` : `Avaliar ${label} aos ${minute}'`;

  const spend =
    left === 0 ? 'Já usaste as análises de hoje: amanhã podes reanalisar.' : left != null && left > 1 ? 'Reanalisar gasta 1 das análises de hoje.' : 'Reanalisar gasta a tua análise de hoje.';
  const hint = busy
    ? 'Pode demorar até um minuto.'
    : !ready
      ? 'A IA espera pelas odds e pelos jogadores.'
      : g.reuse || (focus && fz.reuse) || left === 0
        ? spend
        : live
          ? g.done && (!focus || fz.done)
            ? 'Nova análise quando o minuto mudar.'
            : 'Uma análise por minuto de jogo.'
          : g.done
            ? 'Nova análise só se as odds mudarem.'
            : 'Uma análise por jogo; nova se as odds mudarem.';

  const t: Texts = onMarket
    ? {
        eyebrow: `${fz.by ? `${fz.by} · ` : ''}${label} aos ${fz.answer?.minute}'`,
        empty: `Nenhuma linha de ${label} convence agora: melhor não forçar.`,
        price: 'Motor',
        noOdd: 'Sem odd ao vivo: só tem valor a partir desta odd',
        footer: `Leitura de IA aos ${fz.answer?.minute}': pode errar e não é garantia de nada. O preço mostrado é o do motor agora. Fica no Histórico como "IA mercado forçado".`,
      }
    : live
      ? {
          eyebrow: `${g.by ? `${g.by} · ` : ''}Leitura aos ${g.answer?.minute}'`,
          empty: 'Nada convincente neste momento: melhor não forçar.',
          price: 'Motor',
          noOdd: 'Sem odd ao vivo: só tem valor a partir desta odd',
          footer: `Leitura de IA aos ${g.answer?.minute}': pode errar e não é garantia de nada. O preço mostrado é o do motor agora. Fica no Histórico como "IA ao vivo".`,
        }
      : {
          eyebrow: `${g.by || 'O que a IA acha'}${g.answer ? ` · ${hhmm(g.answer.at)}` : ''}`,
          empty: 'Nada que valha a pena antes do jogo: melhor esperar pelo ao vivo.',
          price: 'Modelo',
          noOdd: 'Sem odd da casa: só tem valor a partir desta odd',
          footer: 'Opinião de IA antes do jogo: pode errar e não é garantia de nada. O preço mostrado é o do modelo. Fica no Histórico como "IA pré-jogo".',
        };

  const btn =
    'inline-flex min-h-[44px] items-center gap-2 rounded-lg px-4 text-sm font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber focus-visible:ring-offset-2 focus-visible:ring-offset-panel disabled:cursor-default disabled:opacity-50';
  const spin = (on: boolean) => `h-4 w-4 ${on ? 'animate-spin motion-reduce:animate-none' : ''}`;
  const both = !!focus && !!g.answer && !!fz.answer && !busy;

  return (
    <section className={`rounded-xl border border-line bg-white/[0.02] ${className}`} aria-busy={busy}>
      <header className="flex flex-wrap items-center gap-x-2 gap-y-0.5 border-b border-line px-3 py-2.5">
        <Icon name="sparkles" className="h-4 w-4 text-amber" />
        <h3 className="text-sm font-bold">{live ? 'Análise com IA' : 'Antevisão com IA'}</h3>
        <SourceTag src="ia" />
        {left != null && (
          <span className="nums ml-auto text-[11px] text-dim">
            {left} {left === 1 ? 'análise resta' : 'análises restam'} hoje
          </span>
        )}
        <span className="w-full text-[11px] text-dim">
          {live
            ? 'A IA lê o jogo (pressão, posse, remates, momentum, eventos) e escolhe as apostas que a história do jogo sustenta. O preço é sempre o do motor.'
            : 'A IA lê a antevisão (forma, casa e fora, classificação, confrontos, árbitro, o que o modelo espera) e diz o que acha do jogo e onde apostaria. O preço é sempre o do modelo.'}
        </span>
      </header>

      {live && (
        <p className="flex items-start gap-2 border-b border-line bg-amber-soft px-3 py-2 text-[11px] leading-snug text-sub">
          <Icon name="info" className="mt-px h-3.5 w-3.5 shrink-0 text-amber" />
          {focus ? (
            <span>
              Escolhe: a IA analisa o <b className="text-fg">jogo no geral</b>, ou avalia só <b className="text-fg">{label}</b> (o mercado escolhido em «Forçar mercado», acima).
            </span>
          ) : (
            <span>
              A IA analisa o <b className="text-fg">jogo no geral</b>. Para avaliar só um mercado, escolhe-o em «Forçar mercado», acima: aparece aqui um 2.º botão.
            </span>
          )}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-2 px-3 py-3">
        <button onClick={() => start('game')} disabled={busy || g.done || !ready || left === 0} className={`${btn} bg-amber text-ink hover:bg-amber/90`}>
          <Icon name={g.loading || !ready ? 'refresh' : 'sparkles'} className={spin(g.loading || !ready)} />
          {g.loading ? 'A ler o jogo…' : gameBtn}
        </button>
        {focus && (
          <button
            onClick={() => start('market')}
            disabled={busy || fz.done || left === 0 || focus.pool.size === 0}
            className={`${btn} border border-amber/50 bg-amber-soft text-amber hover:bg-amber/20`}
          >
            <Icon name={fz.loading ? 'refresh' : 'target'} className={spin(fz.loading)} />
            {fz.loading ? `A avaliar ${label}…` : marketBtn}
          </button>
        )}
        <span className="w-full text-[11px] text-dim sm:w-auto">{hint}</span>
      </div>

      {s.error && (
        <p role="alert" className="mx-3 mb-3 flex items-start gap-2 rounded-lg border border-loss/40 bg-loss/10 px-3 py-2.5 text-xs text-fg">
          <Icon name="alert" className="mt-px h-4 w-4 shrink-0 text-loss" />
          {s.error}
        </p>
      )}

      {both && (
        <div className="flex items-center gap-1 border-t border-line px-3 pt-2" role="tablist" aria-label="Análise à vista">
          {(
            [
              ['game', 'O jogo'],
              ['market', label],
            ] as const
          ).map(([k, l]) => (
            <button
              key={k}
              role="tab"
              aria-selected={shown === k}
              onClick={() => setShown(k)}
              className={`min-h-[40px] rounded-lg px-3 text-xs font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-amber ${
                shown === k ? 'bg-white/[0.08] text-fg' : 'text-dim hover:text-sub'
              }`}
            >
              {l}
            </button>
          ))}
        </div>
      )}

      {s.loading ? (
        <div className="border-t border-line px-3 py-3">
          <p role="status" className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-wider text-amber">
            <span aria-hidden className="h-1.5 w-1.5 animate-pulse rounded-full bg-amber motion-reduce:animate-none" />
            {s.writing ? 'A escrever a análise…' : s.thought ? 'A IA está a pensar…' : 'A IA está a analisar o jogo…'}
          </p>
          {s.thought ? (
            <div
              ref={box}
              onScroll={(e) => {
                const el = e.currentTarget;
                follow.current = el.scrollTop + el.clientHeight >= el.scrollHeight - 24;
              }}
              className="mt-2 max-h-48 space-y-1.5 overflow-y-auto overscroll-contain pr-1 text-xs leading-relaxed text-sub"
            >
              <Thought text={s.thought} />
            </div>
          ) : (
            <div className="mt-2 space-y-2">
              <Skeleton className="h-10 rounded-lg" />
              <Skeleton className="h-24 rounded-xl" />
            </div>
          )}
        </div>
      ) : (
        s.answer && <AiAnswerView s={s} t={t} pool={onMarket ? focus!.pool : pool} onAdd={onAdd} />
      )}
    </section>
  );
}

/** A resposta da IA: a leitura, as apostas escolhidas (com o preço do motor) e como pensou. */
function AiAnswerView({ s, t, pool, onAdd }: { s: AiState; t: Texts; pool: Map<string, AiPoolItem>; onAdd: (o: AiPoolItem, single?: boolean) => void }) {
  const answer = s.answer!;
  const { tab, setTab } = s;
  /** A análise à vista (a 1.ª ou a 2.ª opinião) e as apostas em que as duas IAs concordam. */
  const alt = answer.alt ?? null;
  const view = tab === 1 && alt ? alt : answer;
  const agree = new Set(alt ? alt.picks.map((p) => p.key).filter((k) => answer.picks.some((q) => q.key === k)) : []);
  return (
    <div className="border-t border-line" aria-live="polite">
      {alt && (
        <div className="flex items-center gap-1 border-b border-line px-3 pt-2" role="tablist" aria-label="Duas análises de IAs diferentes">
          {['Análise 1', 'Análise 2'].map((label, i) => (
            <button
              key={label}
              role="tab"
              aria-selected={tab === i}
              onClick={() => setTab(i)}
              className={`-mb-px min-h-[40px] border-b-2 px-3 text-xs font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-amber ${
                tab === i ? 'border-amber text-fg' : 'border-transparent text-dim hover:text-sub'
              }`}
            >
              {label}
            </button>
          ))}
          <span className="ml-auto pb-1 text-[11px] text-dim">
            {agree.size ? `Concordam em ${agree.size} ${agree.size === 1 ? 'aposta' : 'apostas'}` : 'Duas IAs, duas leituras'}
          </span>
        </div>
      )}
      <div className="px-3 py-3">
        <p className="mb-1 text-[10px] font-bold uppercase tracking-wider text-amber">{t.eyebrow}</p>
        <p className="text-sm leading-snug">{view!.read}</p>
      </div>
      {!view!.picks.length ? (
        <p className="flex items-center gap-2 border-t border-line px-3 py-4 text-xs text-sub">
          <Icon name="shield" className="h-4 w-4 shrink-0 text-dim" />
          {t.empty}
        </p>
      ) : (
        <ul className="border-t border-line [&>li+li]:border-t [&>li]:border-line">
          {view!.picks.map((p) => {
            const o = pool.get(p.key);
            const st = STRENGTH[p.strength] ?? STRENGTH.média;
            return (
              <li key={p.key} className="flex gap-3 px-3 py-3">
                <MarketIcon k={p.key} logo={o?.logo} />
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-1.5">
                    <span className="text-sm font-bold leading-snug">{o ? clean(o.full) : p.key}</span>
                    <SourceTag src="ia" />
                    <span title={st.title} className={`rounded px-1.5 py-px text-[10px] font-bold uppercase tracking-wider ${st.cls}`}>
                      {st.label}
                    </span>
                    <span className="rounded bg-white/[0.06] px-1.5 py-px text-[10px] font-semibold text-sub">{p.signal}</span>
                    {agree.has(p.key) && (
                      <span title="As duas IAs escolheram esta aposta" className="inline-flex items-center gap-1 rounded bg-win-soft px-1.5 py-px text-[10px] font-bold text-win">
                        <Icon name="check" className="h-3 w-3" /> As 2 IAs
                      </span>
                    )}
                  </p>
                  <p className="mt-1 text-xs leading-snug text-sub">{p.reason}</p>
                  {o ? (
                    <p className="nums mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-dim">
                      <span>
                        {t.price} <b className="text-fg">{plainPct(o.q * 100)}</b> · justa @{fmtOdd(fairOdd(o.q))}
                      </span>
                      {o.odd ? (
                        <span className={(o.edge ?? 0) >= 0 ? 'text-win' : 'text-loss'}>
                          @{fmtOdd(o.odd)} · valor {(o.edge ?? 0) >= 0 ? '+' : '−'}
                          {plainPct(Math.abs(Math.round((o.edge ?? 0) * 100)))}
                        </span>
                      ) : (
                        <span title={t.noOdd}>odd mín. @{fmtOdd(1.03 / o.q)}</span>
                      )}
                      {o.conf != null && (
                        <span>
                          Conf. <b className={tierColor(o)}>{o.conf}</b>
                        </span>
                      )}
                    </p>
                  ) : (
                    <p className="mt-1.5 flex items-center gap-1.5 text-[11px] text-dim">
                      <Icon name="clock" className="h-3.5 w-3.5" />
                      Já não está disponível: a linha mudou ou o mercado fechou.
                    </p>
                  )}
                </div>
                {o && (
                  <span className="self-center">
                    <SingleBtn icon label={clean(o.full)} onClick={() => onAdd(o, true)} />
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {answer.thought && tab === 0 && (
        <details className="group border-t border-line">
          <summary className="flex min-h-[44px] cursor-pointer list-none items-center gap-2 px-3 text-xs font-semibold text-sub hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-amber [&::-webkit-details-marker]:hidden">
            <Icon name="chevronRight" className="h-4 w-4 transition-transform group-open:rotate-90 motion-reduce:transition-none" />
            Como a IA pensou
          </summary>
          <div className="space-y-1.5 px-3 pb-3 text-xs leading-relaxed text-sub">
            <Thought text={answer.thought} />
          </div>
        </details>
      )}
      <p className="flex items-start gap-1.5 border-t border-line px-3 py-2.5 text-[11px] leading-snug text-dim">
        <Icon name="info" className="mt-px h-3.5 w-3.5 shrink-0" />
        {t.footer}
      </p>
    </div>
  );
}
