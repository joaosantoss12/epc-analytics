// Análise com IA (função `ai-tips`), ao vivo ou antes do jogo: manda o retrato do jogo e a lista de mercados do motor;
// a IA diz o que acha do jogo e devolve as apostas que a história do jogo sustenta, com o porquê. O preço de cada
// uma continua a ser o do motor (ou do modelo, no pré-jogo). A resposta vem aos bocados (SSE), para se ver o
// resumo do pensamento da IA enquanto ela trabalha.
import { anonKey, functionsUrl, supabase } from './supabase';

/** Uma opção que a IA pode escolher: chave do motor, mercado, nome, probabilidade, odd e confiança. */
export interface AiOption {
  k: string;
  g: string;
  l: string;
  q: number;
  o: number | null;
  c: number | null;
}

/** `force`: ao vivo, só com as linhas do mercado escolhido em "Forçar mercado" (a análise fica por mercado). */
export type AiMode = 'live' | 'pre' | 'force';
export type AiSignal =
  // ao vivo
  | 'pressão'
  | 'posse'
  | 'remates'
  | 'xG'
  | 'faltas'
  | 'marcador'
  | 'momentum'
  | 'ritmo'
  // pré-jogo
  | 'casa/fora'
  | 'confronto'
  | 'árbitro'
  | 'golos esperados'
  | 'cartões'
  | 'mercado'
  // ambos (ao vivo, o que se sabia das equipas antes do apito)
  | 'forma'
  | 'classificação'
  | 'minutos dos golos'
  | 'cantos'
  | 'outro';
export type AiStrength = 'forte' | 'média' | 'especulativa';

export interface AiPick {
  key: string;
  reason: string;
  signal: AiSignal;
  strength: AiStrength;
}

export interface AiAnswer {
  read: string;
  picks: AiPick[];
  cached: boolean;
  at: string;
  /** Análises que ainda restam hoje a este utilizador. */
  left: number;
  /** Minuto da análise ao vivo; `null` no pré-jogo. */
  minute: number | null;
  /** Marca do que foi analisado (ao vivo o minuto, no pré-jogo as odds): igual → não há nada de novo para pedir. */
  stamp: string;
  /** Resumo do que a IA pensou (a Claude e a Gemini dão-no), em parágrafos com títulos a `**negrito**`. */
  thought?: string;
  /** Veio já feita, ao abrir o jogo (a última análise deste jogo); `mine` se foi este utilizador que a pediu. */
  shared?: boolean;
  mine?: boolean;
  /** 2.ª opinião (outra IA, ao mesmo tempo): só vem quando as duas responderam. */
  alt?: { read: string; picks: AiPick[] };
}

export type AiResult = AiAnswer | { error: string; left?: number };

/** O que a IA vai fazendo enquanto analisa: um bocado do resumo do pensamento, ou "começou a escrever". */
export type AiStep = { type: 'thought'; text: string } | { type: 'writing' };

/** Ao trocar de separador ou de jogo a última análise fica (nesta sessão), por modo e jogo. */
const last = new Map<string, AiAnswer>();
const lastKey = (mode: AiMode, fixture: number, market?: string) => `${mode}:${fixture}${market ? `:${market}` : ''}`;
export const lastAiAnswer = (mode: AiMode, fixture: number, market?: string) => last.get(lastKey(mode, fixture, market)) ?? null;

/** Eventos de um corpo SSE: o `data:` de cada um, em JSON. */
async function* events(body: ReadableStream<Uint8Array>): AsyncGenerator<Record<string, unknown>> {
  const reader = body.getReader();
  const dec = new TextDecoder();
  const parse = (block: string) => {
    const data = block
      .split('\n')
      .filter((l) => l.startsWith('data:'))
      .map((l) => l.slice(5).trim())
      .join('\n');
    try {
      return data ? (JSON.parse(data) as Record<string, unknown>) : null;
    } catch {
      return null;
    }
  };
  let buf = '';
  for (;;) {
    const { value, done } = await reader.read();
    buf += dec.decode(value, { stream: !done }).replace(/\r/g, '');
    for (let i = buf.indexOf('\n\n'); i >= 0; i = buf.indexOf('\n\n')) {
      const ev = parse(buf.slice(0, i));
      buf = buf.slice(i + 2);
      if (ev) yield ev;
    }
    if (done) break;
  }
  const ev = parse(buf);
  if (ev) yield ev;
}

/**
 * Pede a análise com `fetch` (o `functions.invoke` lê a resposta só no fim). Com o pensamento à vista, `onStep`
 * recebe os bocados à medida que chegam. A cache e os erros de antes de começar vêm em JSON normal.
 */
export async function aiTips(
  mode: AiMode,
  fixture: number,
  minute: number | null,
  stamp: string,
  snapshot: object,
  options: AiOption[],
  onStep?: (s: AiStep) => void,
  /** Reanalisar: ignora a análise guardada e gasta a do dia. */
  fresh = false,
  /** Modo `force`: o mercado escolhido. */
  market?: string,
  /** Liga do jogo: o servidor junta o histórico real das nossas tips nesses mercados nesta liga. */
  league?: number,
): Promise<AiResult> {
  const { data: auth } = await supabase.auth.getSession();
  let res: Response;
  try {
    res = await fetch(`${functionsUrl}/ai-tips`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: anonKey, Authorization: `Bearer ${auth.session?.access_token ?? anonKey}` },
      body: JSON.stringify({ mode, fixture, minute, snapshot, options, stream: true, ...(fresh ? { fresh: true } : {}), ...(market ? { market } : {}), ...(league ? { league } : {}) }),
    });
  } catch {
    return { error: 'Não foi possível contactar a IA. Vê a ligação à internet.' };
  }

  let data: Record<string, unknown> | null = null;
  if (res.body && res.headers.get('Content-Type')?.includes('text/event-stream')) {
    try {
      for await (const e of events(res.body)) {
        if (e.type === 'thought' && typeof e.text === 'string') onStep?.({ type: 'thought', text: e.text });
        else if (e.type === 'writing') onStep?.({ type: 'writing' });
        else if (e.type === 'done' || e.type === 'error') data = e;
      }
    } catch {
      // Ligação cortada a meio: fica o que chegou.
    }
    if (!data) return { error: 'A ligação à IA caiu a meio. Tenta outra vez.' };
  } else data = await res.json().catch(() => null);

  if (data && !data.error && Array.isArray(data.picks)) {
    const { type: _, ...rest } = data;
    const out = { ...rest, minute, stamp } as AiAnswer;
    last.set(lastKey(mode, fixture, market), out);
    return out;
  }
  return { error: typeof data?.error === 'string' ? data.error : 'Não foi possível contactar a IA.', left: typeof data?.left === 'number' ? data.left : undefined };
}

/**
 * A última análise deste jogo (de qualquer utilizador), se ainda for recente, sem gastar nada. `answer: null` se não
 * houver; `left` são as análises que restam hoje a este utilizador. Falhar aqui não é erro: fica só o botão.
 */
export async function aiPeek(mode: AiMode, fixture: number, market?: string): Promise<{ answer: AiAnswer | null; left: number | null }> {
  try {
    const { data: auth } = await supabase.auth.getSession();
    const res = await fetch(`${functionsUrl}/ai-tips`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: anonKey, Authorization: `Bearer ${auth.session?.access_token ?? anonKey}` },
      body: JSON.stringify({ mode, fixture, peek: true, ...(market ? { market } : {}) }),
    });
    const d = (await res.json()) as Record<string, unknown>;
    const left = typeof d.left === 'number' ? d.left : null;
    if (!res.ok || d.none || !Array.isArray(d.picks)) return { answer: null, left };
    return { answer: { ...(d as unknown as AiAnswer), stamp: '' }, left };
  } catch {
    return { answer: null, left: null };
  }
}

/** Marca curta (hash FNV-1a) de um texto: serve para saber se as odds/linhas mudaram desde a última análise. */
export function shortHash(s: string) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}
