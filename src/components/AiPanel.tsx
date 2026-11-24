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

/**
 * Análise com IA, a pedido.
 * - Ao vivo: lê o retrato do jogo (pressão, posse, remates, momentum, eventos); uma análise por minuto de jogo.
 * - Pré-jogo: lê a antevisão (forma, casa/fora, classificação, confrontos, árbitro, o que o modelo espera) e diz o
 *   que acha do jogo; uma análise por jogo, nova só se as odds/linhas mudarem.
 * `stamp` marca o que se analisou (o minuto, ou um hash das odds): igual ao da última resposta → nada de novo a pedir.
 * O mesmo pedido vem da cache do servidor, sem gastar. Se a linha escolhida já não existe, diz-se.
 */
export function AiPanel({
  mode,
  fixture,
  market,
  marketLabel = '',
  stamp,
  minute,
  ready = true,
  pool,
  ask,
  onAnswer,
  onAdd,
  className = '',
}: {
  mode: AiMode;
  fixture: number;
  /** Modo `force`: a chave e o nome do mercado escolhido. */
  market?: string;
  marketLabel?: string;
  stamp: string;
  /** Minuto de jogo (ao vivo), para os textos. */
  minute?: number;
  /** Pré-jogo: falso enquanto as odds/jogadores ainda carregam (a lista ficaria incompleta). */
  ready?: boolean;
  pool: Map<string, AiPoolItem>;
  /** Pede a análise; `onStep` recebe o pensamento da IA à medida que chega; `fresh` reanalisa (gasta a do dia). */
  ask: (onStep: (s: AiStep) => void, fresh: boolean) => Promise<AiResult>;
  onAnswer: (a: AiAnswer) => void;
  onAdd: (o: AiPoolItem, single?: boolean) => void;
  className?: string;
}) {
  const [answer, setAnswer] = useState<AiAnswer | null>(() => lastAiAnswer(mode, fixture, market));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [left, setLeft] = useState<number | null>(answer?.left ?? null);
  const [added, setAdded] = useState<Set<string>>(new Set());
  /** Com 2.ª opinião: 0 = Análise 1, 1 = Análise 2. */
  const [tab, setTab] = useState(0);
  /** O pensamento da análise em curso e se a IA já passou a escrever a resposta. */
  const [thought, setThought] = useState('');
  const [writing, setWriting] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  /** Segue o fim do pensamento, a menos que quem lê tenha subido para trás. */
  const follow = useRef(true);
  /** Já se pediu uma análise nesta abertura: a que vier do `peek` chega tarde e não a substitui. */
  const asked = useRef(false);
  /** Análise que já estava feita (por outro utilizador, ou guardada): pode reanalisar-se, gastando a do dia. */
  const reuse = !!answer && (!!answer.shared || answer.cached);
  const done = !reuse && answer?.stamp === stamp;
  const live = mode !== 'pre';
  const force = mode === 'force';
  /** A análise à vista (a 1.ª ou a 2.ª opinião) e as apostas em que as duas IAs concordam. */
  const alt = answer?.alt ?? null;
  const view = answer ? (tab === 1 && alt ? alt : answer) : null;
  const agree = new Set(alt && answer ? alt.picks.map((p) => p.key).filter((k) => answer.picks.some((q) => q.key === k)) : []);

  // Ao abrir o jogo, mostra a última análise feita (por qualquer utilizador), sem gastar.
  useEffect(() => {
    if (answer) return;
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
    // Só ao abrir este jogo.
  }, [mode, fixture, market]);

  useEffect(() => {
    const el = box.current;
    if (el && follow.current) el.scrollTop = el.scrollHeight;
  }, [thought]);

  const run = async () => {
    asked.current = true;
    setLoading(true);
    setError(null);
    setThought('');
    setWriting(false);
    follow.current = true;
    const r = await ask((s) => (s.type === 'thought' ? setThought((t) => t + s.text) : setWriting(true)), reuse);
    setLoading(false);
    if ('error' in r) {
      setError(r.error);
      if (r.left != null) setLeft(r.left);
      return;
    }
    setAnswer(r);
    setTab(0);
    setLeft(r.left);
    setAdded(new Set());
    onAnswer(r);
  };

  /** Quem fez a análise mostrada, quando já vinha feita. */
  const by = !answer ? '' : answer.shared ? (answer.mine ? 'A tua análise' : 'Feita por outro utilizador') : answer.cached ? 'Já analisado' : '';
  /** Reanalisar gasta a análise do dia: diz-se sempre, e porque está bloqueado quando já não há. */
  const reHint =
    left === 0 ? 'Já usaste as análises de hoje: amanhã podes reanalisar.' : left != null && left > 1 ? 'Reanalisar gasta 1 das análises de hoje.' : 'Reanalisar gasta a tua análise de hoje.';

  const t = force
    ? {
        about: `A IA avalia só as linhas de ${marketLabel}: com o retrato do jogo, diz para onde aponta e qual linha faz sentido agora (ou nenhuma). O preço é sempre o do motor.`,
        button: reuse ? `Reavaliar aos ${minute}'` : done ? `Avaliado aos ${minute}'` : answer ? `Nova avaliação aos ${minute}'` : `Avaliar ${marketLabel} aos ${minute}'`,
        hint: reuse ? reHint : done ? 'Nova avaliação quando o minuto mudar.' : 'Gasta 1 das análises de hoje.',
        eyebrow: `${by ? `${by} · ` : ''}${marketLabel} aos ${answer?.minute}'`,
        empty: `Nenhuma linha de ${marketLabel} convence agora: melhor não forçar.`,
        price: 'Motor',
        noOdd: 'Sem odd ao vivo: só tem valor a partir desta odd',
        footer: `Leitura de IA aos ${answer?.minute}': pode errar e não é garantia de nada. O preço mostrado é o do motor agora. Fica no Histórico como "IA mercado forçado".`,
      }
    : live
    ? {
        about: 'A IA lê o jogo (pressão, posse, remates, momentum, eventos) e escolhe as apostas que a história do jogo sustenta, além do valor da odd. O preço é sempre o do motor.',
        button: reuse ? `Reanalisar aos ${minute}'` : done ? `Analisado aos ${minute}'` : answer ? `Nova análise aos ${minute}'` : `Analisar aos ${minute}'`,
        hint: reuse ? reHint : done ? 'Nova análise quando o minuto mudar.' : 'Uma análise por minuto de jogo.',
        eyebrow: `${by ? `${by} · ` : ''}Leitura aos ${answer?.minute}'`,
        empty: 'Nada convincente neste momento: melhor não forçar.',
        price: 'Motor',
        noOdd: 'Sem odd ao vivo: só tem valor a partir desta odd',
        footer: `Leitura de IA aos ${answer?.minute}': pode errar e não é garantia de nada. O preço mostrado é o do motor agora. Fica no Histórico como "IA ao vivo".`,
      }
    : {
        about: 'A IA lê a antevisão (forma, casa e fora, classificação, confrontos, árbitro, o que o modelo espera) e diz o que acha do jogo e onde apostaria. O preço é sempre o do modelo.',
        button: !ready ? 'A carregar as odds…' : reuse ? 'Reanalisar o jogo' : done ? 'Jogo analisado' : answer ? 'Nova análise' : 'Analisar o jogo',
        hint: !ready ? 'A IA espera pelas odds e pelos jogadores.' : reuse ? reHint : done ? 'Nova análise só se as odds mudarem.' : 'Uma análise por jogo; nova se as odds mudarem.',
        eyebrow: `${by || 'O que a IA acha'}${answer ? ` · ${hhmm(answer.at)}` : ''}`,
        empty: 'Nada que valha a pena antes do jogo: melhor esperar pelo ao vivo.',
        price: 'Modelo',
        noOdd: 'Sem odd da casa: só tem valor a partir desta odd',
        footer: 'Opinião de IA antes do jogo: pode errar e não é garantia de nada. O preço mostrado é o do modelo. Fica no Histórico como "IA pré-jogo".',
      };

  return (
    <section className={`rounded-xl border border-line bg-white/[0.02] ${className}`} aria-busy={loading}>
      <header className="flex flex-wrap items-center gap-x-2 gap-y-0.5 border-b border-line px-3 py-2.5">
        <Icon name="sparkles" className="h-4 w-4 text-amber" />
        <h3 className="text-sm font-bold">{force ? `IA · ${marketLabel}` : live ? 'Análise com IA' : 'Antevisão com IA'}</h3>
        {left != null && (
          <span className="nums ml-auto text-[11px] text-dim">
            {left} {left === 1 ? 'análise resta' : 'análises restam'} hoje
          </span>
        )}
        <span className="w-full text-[11px] text-dim">{t.about}</span>
      </header>

      <div className="flex flex-wrap items-center gap-2 px-3 py-3">
        <button
          onClick={run}
          disabled={loading || done || !ready || left === 0}
          className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-amber px-4 text-sm font-bold text-ink transition-colors hover:bg-amber/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber focus-visible:ring-offset-2 focus-visible:ring-offset-panel disabled:cursor-default disabled:opacity-50"
        >
          <Icon name={loading || !ready ? 'refresh' : 'sparkles'} className={`h-4 w-4 ${loading || !ready ? 'animate-spin motion-reduce:animate-none' : ''}`} />
          {loading ? 'A ler o jogo…' : t.button}
        </button>
        <span className="text-[11px] text-dim">{loading ? 'Pode demorar até um minuto.' : t.hint}</span>
      </div>

      {error && (
        <p role="alert" className="mx-3 mb-3 flex items-start gap-2 rounded-lg border border-loss/40 bg-loss/10 px-3 py-2.5 text-xs text-fg">
          <Icon name="alert" className="mt-px h-4 w-4 shrink-0 text-loss" />
          {error}
        </p>
      )}

      {loading ? (
        <div className="border-t border-line px-3 py-3">
          <p role="status" className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-wider text-amber">
            <span aria-hidden className="h-1.5 w-1.5 animate-pulse rounded-full bg-amber motion-reduce:animate-none" />
            {writing ? 'A escrever a análise…' : thought ? 'A IA está a pensar…' : 'A IA está a analisar o jogo…'}
          </p>
          {thought ? (
            <div
              ref={box}
              onScroll={(e) => {
                const el = e.currentTarget;
                follow.current = el.scrollTop + el.clientHeight >= el.scrollHeight - 24;
              }}
              className="mt-2 max-h-48 space-y-1.5 overflow-y-auto overscroll-contain pr-1 text-xs leading-relaxed text-sub"
            >
              <Thought text={thought} />
            </div>
          ) : (
            <div className="mt-2 space-y-2">
              <Skeleton className="h-10 rounded-lg" />
              <Skeleton className="h-24 rounded-xl" />
            </div>
          )}
        </div>
      ) : (
        answer && (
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
                        <button
                          onClick={() => {
                            onAdd(o);
                            setAdded((s) => new Set(s).add(o.key));
                          }}
                          aria-label={`Adicionar ${clean(o.full)} à múltipla`}
                          className={`grid h-10 w-10 shrink-0 place-items-center self-center rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber ${
                            added.has(o.key) ? 'bg-win-soft text-win' : 'bg-white/[0.05] text-sub hover:bg-amber hover:text-ink'
                          }`}
                        >
                          <Icon name={added.has(o.key) ? 'check' : 'plus'} className="h-4 w-4" />
                        </button>
                      )}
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
        )
      )}
    </section>
  );
}
