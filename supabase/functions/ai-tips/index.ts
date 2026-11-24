// Análise com IA, em dois modos:
// - `live`: lê o retrato do jogo que a ficha já carregou (estatísticas, pressão, momentum, eventos, o que o motor espera);
// - `pre`: lê a antevisão (o que o modelo espera, forma, casa/fora, classificação, confrontos, árbitro, teste às cegas).
// Em ambos diz o que acha do jogo e escolhe 0–4 apostas da lista de mercados do motor, com o porquê.
// Não faz pedidos à API-Football: tudo vem do cliente. A IA só escolhe chaves da lista; o preço (probabilidade,
// odd justa, valor, confiança) continua a ser o do motor, no cliente.
// Cache partilhada por conteúdo (o mesmo retrato = a mesma resposta, sem gastar) e teto diário por utilizador e total.
// Com `stream: true` no pedido responde aos bocados (SSE, um evento JSON de cada vez), para a ficha mostrar o resumo
// do pensamento da IA enquanto ela trabalha (só a Gemini o dá; com as outras chega só o fim).
// Fornecedor: o que `AI_PROVIDER` disser (groq | gemini | mistral | claude); sem ele, o primeiro com chave: Groq
// (`GROQ_API_KEY`, plano grátis, não treina com os pedidos; a lista de mercados é cortada para caber), Gemini
// (`GEMINI_API_KEY`, pago com faturação no AI Studio: o grátis não pode servir utilizadores no Espaço Económico
// Europeu, Portugal incluído), Mistral (`MISTRAL_API_KEY`, plano grátis) e, por fim, a Claude (`ANTHROPIC_API_KEY`).
// Claude (`AI_PROVIDER=claude`, paga por tokens): Sonnet 5.5 (ou `CLAUDE_MODEL`) com o Haiku 5.5 de reserva; sem
// saldo ou com a chave inválida, a análise vai ao Groq grátis em vez de falhar.
import Anthropic from 'npm:@anthropic-ai/sdk';
import { admin, cors, json } from '../_shared/apifootball.ts';

type Provider = 'groq' | 'gemini' | 'mistral' | 'claude';
const KEYS: Record<Provider, string> = { groq: 'GROQ_API_KEY', gemini: 'GEMINI_API_KEY', mistral: 'MISTRAL_API_KEY', claude: 'ANTHROPIC_API_KEY' };
const FORCED = Deno.env.get('AI_PROVIDER') ?? '';
const PROVIDER: Provider = Object.hasOwn(KEYS, FORCED) ? (FORCED as Provider) : (['groq', 'gemini', 'mistral'] as const).find((p) => Deno.env.get(KEYS[p])) ?? 'claude';
/** Principal e reserva (ocupado, recusa ou em baixo → o seguinte). `CLAUDE_MODEL` troca o principal sem novo deploy. */
const CLAUDE_MODELS = [Deno.env.get('CLAUDE_MODEL') || 'claude-sonnet-5-5', 'claude-haiku-5-5'];
/** Troca o modelo principal do fornecedor ativo sem novo deploy (um nome que não exista cai no de reserva). */
const MODEL = Deno.env.get('AI_MODEL');
const USER_DAILY = Number(Deno.env.get('AI_USER_DAILY') ?? 20);
/** Admins (profiles.is_admin) têm um teto próprio. */
const ADMIN_DAILY = Number(Deno.env.get('AI_ADMIN_DAILY') ?? 10);
/** Análises por dia de cada plano pago (PRO ativo sem plano = acesso dado à mão → ELITE). Nunca abaixo do gratuito. */
const PLAN_DAILY: Record<string, number> = { pro: 1, master: 3, elite: 5 };
const TOTAL_DAILY = Number(Deno.env.get('AI_DAILY_LIMIT') ?? 300);
/** O mesmo retrato pedido de novo dentro deste tempo vem da cache (o jogo muda a cada minuto, o retrato também). */
const CACHE_S = 6 * 3600;
const MAX_SNAPSHOT = 16_000;
const MAX_OPTIONS = 260;
const MAX_PICKS = 4;
const MAX_THOUGHT = 6000;

/** Criado só depois de confirmar que há chave (lê `ANTHROPIC_API_KEY`). Dentro dos 150 s de uma função do Supabase. */
let client: Anthropic | null = null;
const ai = () => (client ??= new Anthropic({ timeout: 60_000, maxRetries: 0 }));

interface Opt {
  k: string;
  l: string;
  g: string;
  q: number;
  o: number | null;
  c: number | null;
}
interface Pick {
  key: string;
  reason: string;
  signal: string;
  strength: string;
}
interface Answer {
  read: string;
  picks: Pick[];
}
/** Resposta de um fornecedor: a análise, ou o erro já em PT com o código HTTP a devolver ao cliente. */
type Gen = { answer: Answer; thought?: string } | { error: string; status: number };
/** O que a análise vai mostrando enquanto corre: bocados do resumo do pensamento e o início da escrita. */
type Step = { type: 'thought'; text: string } | { type: 'writing' };
/** O que fica na cache e vai para o cliente: a análise validada e o resumo do pensamento (só a Gemini o dá). */
type Saved = Answer & { thought?: string };

/** `force`: ao vivo, mas só com as linhas do mercado que o utilizador escolheu forçar. */
type Mode = 'live' | 'pre' | 'force';
const SIGNALS: Record<Mode, string[]> = {
  live: ['pressão', 'posse', 'remates', 'xG', 'cantos', 'faltas', 'marcador', 'momentum', 'ritmo', 'forma', 'classificação', 'minutos dos golos', 'outro'],
  pre: ['forma', 'casa/fora', 'classificação', 'confronto', 'árbitro', 'golos esperados', 'minutos dos golos', 'cantos', 'cartões', 'mercado', 'outro'],
  force: [],
};
SIGNALS.force = SIGNALS.live;
/** No mercado forçado: no máximo 2 linhas (normalmente 1). */
const FORCE_PICKS = 2;
const maxPicks = (mode: Mode) => (mode === 'force' ? FORCE_PICKS : MAX_PICKS);
const STRENGTHS = ['forte', 'média', 'especulativa'];

const RULES = `Regras:
- Escolhe de 0 a ${MAX_PICKS} apostas, só com chaves da lista. Nada de apostas contraditórias entre si nem duas linhas do mesmo mercado.
- Cada razão cita números concretos do retrato (ex.: "8 remates contra 1 nos últimos 15'", "4 vitórias nos últimos 5", "último com 2,1 golos sofridos por jogo") e diz porque é que o jogo aponta para ali; ao vivo, junta o pré-jogo e o que o jogo mostrou. Máximo 2 frases.
- Não inventes dados que não estejam no retrato (lesões, notícias, onzes): se não está lá, não existe para ti. Se faltar uma estatística, não a uses.
- Uma probabilidade muito alta (acima de 90%) quase não paga: evita-a. Uma odd longa não é razão para escolher.
- "forte" só quando vários sinais apontam no mesmo sentido; "especulativa" quando é uma leitura com pouco apoio mas com sentido.
- Se nada te convencer, devolve a lista vazia e explica porquê na leitura. É melhor nada do que uma aposta forçada.
- Português de Portugal: "equipa", "golo", "guarda-redes", "remate", "relvado" (nunca "time", "gol", "goleiro", "chute", "gramado").`;

const SYSTEM_PRE = `És um analista de futebol numa app de apostas, em Portugal. Escreves em português de Portugal (PT-PT), curto e direto.

Recebes:
1. A antevisão do jogo: o que o modelo estatístico espera (probabilidades 1X2, golos, cantos, cartões e remates esperados, resultados mais prováveis), o porquê dos cantos e cartões (árbitro, confronto, equilíbrio) e dos golos no tempo (que parte dos golos de cada lado o modelo põe na 1ª parte e depois do 75'), a forma recente das equipas, o registo da época (e em casa / fora), a classificação, os golos marcados e sofridos de cada equipa por blocos de 15 minutos, os confrontos diretos e quanto o modelo acertou nesta liga no teste às cegas.
2. A lista de mercados disponíveis, cada um com a chave, o nome, a probabilidade do modelo (q), a odd da casa (o, pode faltar) e a confiança do modelo (c, 0–100). Marcadores e amarelos de jogadores não têm confiança.

O modelo escolhe sobretudo pela probabilidade e pelo valor da odd. O teu papel é diferente: pensar no jogo como um analista que vê tudo ao mesmo tempo e encontrar as apostas que o retrato completo sustenta, mesmo que o modelo não as destaque.

Como pensas, por esta ordem, antes de escolher:
- Diferença de qualidade: classificação, pontos, diferença de golos, golos marcados e sofridos por jogo, 1X2 do modelo e do mercado. Quem é melhor e por quanto.
- Contexto: forma recente (e contra quem), registo em casa da equipa da casa e fora da equipa de fora, o que cada uma precisa (título, Europa, não descer).
- Como deve correr o jogo: ataque forte contra defesa fraca, duas equipas que marcam e sofrem muito, um favorito que costuma ganhar por pouco. Em que minutos cada equipa costuma marcar e sofrer (blocos de 15'): golos cedo, golos no fim de cada parte, 1ª parte parada. Com poucos jogos na amostra, os blocos são só um apoio.
- Mercado: onde o mercado e o modelo discordam, em quem confias e porquê.
Exemplos: uma equipa em grande forma em casa contra outra que não ganha fora → vitória ou golos dela; duas equipas que marcam e sofrem muito → ambas marcam ou mais golos; equipa que sofre muitos golos depois do 75' contra um ataque que marca tarde → golo no fim; árbitro de muitos cartões num jogo equilibrado → mais cartões.

${RULES}
- "read": o que achas do jogo em 2–3 frases (quem é favorito e porquê, como deve correr o jogo).`;

const SYSTEM = `És um analista de futebol ao vivo numa app de apostas, em Portugal. Escreves em português de Portugal (PT-PT), curto e direto.

Recebes:
1. O retrato do jogo agora: minuto, marcador, estatísticas (posse, remates, xG, toques na área, cantos, faltas, cartões), pressão e perigo nos últimos 15 minutos, momentum por blocos de 15 minutos, eventos e o que o motor estatístico espera para o tempo que falta.
2. "antes_do_jogo": o que se sabia das equipas antes do apito — probabilidades 1X2 do modelo e do mercado, golos esperados (jogo todo e 1ª parte), classificação, forma recente, registo da época em casa / fora, golos marcados e sofridos por blocos de 15 minutos e confrontos diretos.
3. A lista de mercados disponíveis, cada um com a chave, o nome, a probabilidade do motor (q), a odd ao vivo (o, pode faltar) e a confiança do motor (c, 0–100).

O motor escolhe sobretudo pela probabilidade e pelo valor da odd. O teu papel é diferente: pensar no jogo como um analista que vê tudo ao mesmo tempo (as equipas, a época, o que se passou até agora e o que falta) e encontrar as apostas que esse retrato completo sustenta, mesmo que o motor não as destaque. Nunca leias o jogo só pelos minutos jogados.

Como pensas, por esta ordem, antes de escolher:
- Ponto de partida: o que se esperava antes do apito. Quem é melhor e por quanto (classificação, golos marcados e sofridos por jogo, 1X2), quantos golos se esperavam e em que minutos estas equipas costumam marcar e sofrer. Isto é a base; o jogo ao vivo ajusta-a, não a apaga.
- Quanto vale o que o jogo já mostrou: depende de quanto tempo passou. 15–25 minutos sem ocasiões dizem pouco (um favorito claro pode estar a estudar o adversário, e o xG de meia hora é uma amostra pequena); 60 minutos de domínio com xG alto dizem muito. Um favorito claro contra uma defesa que sofre muitos golos continua com boas hipóteses de marcar depois de um início parado.
- O que falta: minutos até ao intervalo ou ao fim, e o que as equipas costumam fazer nesse bocado (ex.: equipa que sofre muito no fim das partes). O marcador e a classificação mudam o jogo: o favorito a empatar ou a perder carrega, quem está a ganhar fecha-se, quem precisa do resultado arrisca, expulsões e substituições ofensivas abrem o jogo.
- O preço: o motor já junta o pré-jogo com o ao vivo; a odd ao vivo já conta o minuto e o marcador. O valor está onde a tua leitura completa difere do mercado.
- Contra a lógica das equipas (ex.: menos golos num jogo de um favorito claro contra a pior defesa da liga) só com sinais ao vivo fortes e tempo de jogo suficiente, e dizes na razão porque é que o histórico não conta hoje. Na dúvida, não escolhas.
Exemplos: uma equipa a encostar a outra (posse, toques na área, remates nos últimos 15') → próximo golo dessa equipa ou golo até um minuto; favorito claro a 0-0 aos 25' contra a defesa mais fraca da liga, ainda sem perigo → o golo continua provável, não apostes em menos golos só por causa do início; pressão no último terço com remates bloqueados → mais cantos; faltas a subir num jogo tenso ou com marcador apertado → mais cartões; jogo partido com xG alto dos dois lados → mais golos; equipa a ganhar a fechar-se, sem perigo do adversário e sem histórico de golos tardios → menos golos.

${RULES}
- "read": a tua leitura do jogo em 1–2 frases (quem é melhor, quem manda agora, para onde vai o jogo).`;

/** Mercado forçado: o mesmo analista ao vivo, mas a lista só tem as linhas de um mercado (o que o utilizador escolheu). */
const SYSTEM_FORCE = `${SYSTEM}

Atenção, este pedido é diferente: o utilizador escolheu forçar UM mercado e a lista só tem as linhas desse mercado. Não lhe digas para apostar noutro mercado.
- Avalia esse mercado com o retrato completo: para que lado aponta o jogo e qual é a linha que a tua leitura sustenta melhor, tendo em conta o preço (probabilidade do motor e odd ao vivo).
- Escolhe 1 linha (no máximo ${FORCE_PICKS}, e só se não se contradisserem; esta regra substitui o máximo de ${MAX_PICKS} acima). Se nenhuma linha fizer sentido agora, devolve a lista vazia e diz na leitura porquê e o que teria de mudar no jogo.
- "read": a tua leitura deste mercado em concreto em 1–2 frases (para onde aponta e porquê), não do jogo em geral.`;
const systemFor = (mode: Mode) => (mode === 'pre' ? SYSTEM_PRE : mode === 'force' ? SYSTEM_FORCE : SYSTEM);

const isNum = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
const str = (x: unknown, max: number) => (typeof x === 'string' ? x.replace(/[\u0000-\u001f]/g, ' ').slice(0, max) : '');

/**
 * Esquema fixo da resposta (só muda com o modo): a lista de chaves NÃO vai no esquema. Com ~200 chaves num `enum`
 * o esquema mudava a cada minuto (sem a cache de 24 h da compilação) e arriscava passar o limite de tamanho; as
 * chaves válidas confirmam-se depois, no servidor.
 */
const schemaFor = (mode: Mode) => ({
  type: 'object',
  additionalProperties: false,
  required: ['read', 'picks'],
  properties: {
    read: { type: 'string', description: mode === 'pre' ? 'O que achas do jogo em 2–3 frases.' : mode === 'force' ? 'Leitura deste mercado em 1–2 frases.' : 'Leitura do jogo em 1–2 frases.' },
    picks: {
      type: 'array',
      description: `De 0 a ${maxPicks(mode)} apostas.`,
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['key', 'reason', 'signal', 'strength'],
        properties: {
          key: { type: 'string', description: 'Chave do mercado, exatamente como vem na lista.' },
          reason: { type: 'string', description: 'Porquê, com números do retrato. Máximo 2 frases.' },
          signal: { type: 'string', enum: SIGNALS[mode], description: 'O sinal principal.' },
          strength: { type: 'string', enum: STRENGTHS },
        },
      },
    },
  },
});

/** Texto do erro da API da Claude, sem o código à frente (o SDK junta-o à mensagem). Nunca traz a chave. */
function apiMessage(e: InstanceType<typeof Anthropic.APIError>) {
  const body = e.error as { error?: { message?: unknown } } | undefined;
  const m = typeof body?.error?.message === 'string' ? body.error.message : String(e.message ?? '').replace(/^\d{3}\s*/, '');
  return m.replace(/\s+/g, ' ').trim().slice(0, 220);
}

/** Erros 4xx da API da Claude em PT: os conhecidos com o que fazer; os outros com o texto da API, para se perceber. */
function apiError(status: number | undefined, msg: string) {
  if (status === 402 || /credit balance|billing/i.test(msg))
    return 'A conta da API da Claude está sem créditos. Carrega saldo em platform.claude.com → Billing e tenta outra vez.';
  if (status === 403) return 'A chave da IA não tem permissão para este pedido (vê o workspace da chave em platform.claude.com).';
  if (status === 404) return 'O modelo da IA não está disponível para esta conta.';
  if (status === 413) return 'O retrato do jogo é grande demais para a IA.';
  return `A IA recusou o pedido (${status ?? '?'}): ${msg || 'sem detalhe'}`;
}

/** Falha da Claude: `retry` passa ao modelo de reserva; `account` (sem saldo, chave) é igual em todos → vai ao grátis. */
type ClaudeFail = { error: string; status: number; retry?: boolean; account?: boolean };

/**
 * Claude (paga), em streaming: o resumo do pensamento vai aparecendo na ficha enquanto ela pensa e fica guardado em
 * "Como a IA pensou". Saída em JSON com o esquema.
 */
async function claudeOnce(model: string, mode: Mode, content: string, timeout: number, step?: (s: Step) => void): Promise<Gen | ClaudeFail> {
  let thought = '';
  try {
    // Sem betas: um cabeçalho beta que a conta não tenha ativo dá 400 a todos os pedidos.
    const stream = ai().messages.stream(
      {
        model,
        max_tokens: 16000,
        thinking: { type: 'adaptive', display: 'summarized' },
        output_config: { effort: 'medium', format: { type: 'json_schema', schema: schemaFor(mode) } },
        system: systemFor(mode),
        messages: [{ role: 'user', content }],
      },
      { timeout },
    );
    for await (const ev of stream) {
      if (ev.type === 'content_block_delta' && ev.delta.type === 'thinking_delta' && ev.delta.thinking) {
        thought += ev.delta.thinking;
        step?.({ type: 'thought', text: ev.delta.thinking });
      } else if (ev.type === 'content_block_start' && ev.content_block.type === 'text') step?.({ type: 'writing' });
    }
    const res = await stream.finalMessage();
    console.log('ai-tips usage', model, JSON.stringify(res.usage));
    if (res.stop_reason === 'refusal') return { error: 'A IA recusou analisar este jogo.', status: 502, retry: true };
    if (res.stop_reason === 'max_tokens') return { error: 'A análise ficou a meio. Tenta outra vez.', status: 502 };
    let text = '';
    for (const block of res.content) if (block.type === 'text') text += block.text;
    return { answer: JSON.parse(text) as Answer, ...(thought.trim() ? { thought } : {}) };
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) return { error: 'A chave da IA no servidor é inválida.', status: 503, account: true };
    if (e instanceof Anthropic.RateLimitError) return { error: 'A IA está ocupada. Tenta daqui a um minuto.', status: 503, retry: true };
    if (e instanceof Anthropic.APIConnectionError) return { error: 'A IA não respondeu. Tenta daqui a pouco.', status: 502, retry: true };
    if (e instanceof Anthropic.APIError) {
      const msg = apiMessage(e);
      console.error('ai-tips', model, mode, e.status, msg);
      if (e.status && e.status >= 500) return { error: 'A IA não respondeu. Tenta daqui a pouco.', status: 502, retry: true };
      const account = e.status === 402 || e.status === 403 || /credit balance|billing/i.test(msg);
      return { error: apiError(e.status, msg), status: 502, retry: e.status === 404, account };
    }
    if (e instanceof SyntaxError) return { error: 'A IA respondeu num formato inesperado. Tenta outra vez.', status: 502, retry: true };
    throw e;
  }
}

/**
 * Sonnet → Haiku (ocupado, recusa, em baixo) → Groq grátis (sem saldo, chave inválida, ou ainda há tempo depois de
 * os dois falharem). Tudo dentro dos 150 s de uma função do Supabase.
 */
async function claude(mode: Mode, content: string, snapshot: string, options: Opt[], step?: (s: Step) => void): Promise<Gen> {
  const t0 = Date.now();
  let last: ClaudeFail = { error: 'A IA não respondeu. Tenta daqui a pouco.', status: 502 };
  for (const [i, model] of CLAUDE_MODELS.entries()) {
    const r = await claudeOnce(model, mode, content, i ? 40_000 : 60_000, step);
    if ('answer' in r) return r;
    last = r;
    if (r.account) break;
    if (!r.retry) return { error: r.error, status: r.status };
    console.warn('ai-tips', model, 'falhou, a tentar o seguinte:', r.error);
  }
  if (Deno.env.get(KEYS.groq) && (last.account || Date.now() - t0 < 60_000)) {
    console.warn('ai-tips: Claude indisponível, a usar o Groq:', last.error);
    return groq(mode, snapshot, options);
  }
  return { error: last.error, status: last.status };
}

/**
 * Texto do erro: Gemini `{ error: { message } }` (às vezes dentro de uma lista), Mistral `{ message }` (às vezes um
 * objeto de validação) ou `{ detail }`. Nunca traz a chave.
 */
function errMessage(b: unknown) {
  const o = (Array.isArray(b) ? b[0] : b) as { error?: unknown; message?: unknown; detail?: unknown } | null;
  const e = o?.error as { message?: unknown } | string | undefined;
  const m = (e && typeof e === 'object' ? e.message : e) ?? o?.message ?? o?.detail ?? '';
  return (typeof m === 'string' ? m : JSON.stringify(m)).replace(/\s+/g, ' ').trim().slice(0, 220);
}

/** Conteúdo da resposta: texto, ou blocos (modelos com raciocínio), dos quais só contam os de texto. Sem ```json à volta. */
function chatText(c: unknown) {
  const t = typeof c === 'string' ? c : Array.isArray(c) ? c.map((x) => (x?.type === 'text' && typeof x.text === 'string' ? x.text : '')).join('') : '';
  return t.trim().replace(/^```(?:json)?\s*/, '').replace(/\s*```$/, '');
}

/** Erro já em PT; `retry` passa ao modelo de reserva (o principal pode estar cheio, sem quota, em baixo ou não existir). */
type Fail = { error: string; status: number; retry?: boolean };

const BAD_KEY: Fail = { error: 'A chave da IA no servidor é inválida.', status: 503 };
const DOWN: Fail = { error: 'A IA não respondeu. Tenta daqui a pouco.', status: 502, retry: true };
const SLOW: Fail = { error: 'A IA demorou demasiado a responder. Tenta outra vez.', status: 504, retry: true };
const busy = (free: boolean): Fail => ({ error: `A IA${free ? ' grátis' : ''} tem muitos pedidos agora. Tenta daqui a um minuto.`, status: 503, retry: true });

/** Erro HTTP do fornecedor: primeiro os que ele dá de forma própria (`own`), depois os comuns. */
function httpFail(status: number, msg: string, own: Fail | null): Fail {
  if (status >= 500) return DOWN;
  if (own) return own;
  if (status === 401) return BAD_KEY;
  if (status === 404) return { error: 'O modelo da IA não está disponível para esta conta.', status: 502, retry: true };
  return { error: `A IA recusou o pedido (${status}): ${msg || 'sem detalhe'}`, status: 502 };
}

/** A resposta da IA em JSON (com o resumo do pensamento, se houver). */
function parsed(content: unknown, thought?: string): Gen {
  try {
    return { answer: JSON.parse(chatText(content)) as Answer, ...(thought ? { thought } : {}) };
  } catch {
    return { error: 'A IA respondeu num formato inesperado. Tenta outra vez.', status: 502 };
  }
}

/**
 * Tenta o modelo principal e, se ele falhar de uma forma que o de reserva pode não ter, o de reserva, 1,5 s depois.
 * Dois pedidos de 60 s no máximo: cabe nos 150 s de uma função do Supabase.
 */
async function withReserve(models: string[], once: (model: string) => Promise<Gen | Fail>): Promise<Gen> {
  let last: Gen = { error: DOWN.error, status: DOWN.status };
  for (const [i, model] of models.entries()) {
    if (i) await new Promise((r) => setTimeout(r, 1500));
    const r = await once(model);
    if ('answer' in r) return r;
    last = { error: r.error, status: r.status };
    if (!('retry' in r && r.retry)) return last;
  }
  return last;
}

// --- Gemini (Interactions API, em streaming para se ver o pensamento) ---------------------------------------------

const GEMINI_URL = 'https://generativelanguage.googleapis.com/v1beta/interactions';
const GEMINI_MODELS = [MODEL || 'gemini-3.8-flash', 'gemini-3.5-flash-lite'];

function geminiFail(status: number, msg: string): Fail | null {
  // A chave errada vem como 400 (INVALID_ARGUMENT), não 401.
  if (/API.key not valid|API_KEY_INVALID/i.test(msg)) return BAD_KEY;
  if (status === 402) return { error: 'A conta da Gemini está sem saldo. Carrega saldo em aistudio.google.com → Billing e tenta outra vez.', status: 503 };
  if (/location is not supported/i.test(msg)) return { error: 'A Gemini não está disponível na região do servidor.', status: 503 };
  if (status === 403) return { error: 'A chave da IA não tem permissão para este pedido (vê o projeto da chave no AI Studio).', status: 503 };
  if (status === 429) return /per.?day|daily/i.test(msg) ? { error: 'A IA chegou ao limite de hoje. Tenta amanhã.', status: 503, retry: true } : busy(false);
  return null;
}

interface GeminiEvent {
  event_type?: string;
  index?: number;
  step?: { type?: string; summary?: unknown; content?: unknown };
  delta?: { type?: string };
  interaction?: { status?: string; usage?: unknown };
  error?: unknown;
}

/** Eventos de um corpo SSE: o `data:` de cada um, em JSON (o `[DONE]` do fim não conta). */
async function* sse(body: ReadableStream<Uint8Array>): AsyncGenerator<GeminiEvent> {
  const reader = body.pipeThrough(new TextDecoderStream()).getReader();
  const parse = (block: string) => {
    const data = block
      .split('\n')
      .filter((l) => l.startsWith('data:'))
      .map((l) => l.slice(5).trim())
      .join('\n');
    if (!data || data === '[DONE]') return null;
    try {
      return JSON.parse(data) as GeminiEvent;
    } catch {
      return null;
    }
  };
  let buf = '';
  for (;;) {
    const { value, done } = await reader.read();
    buf += (value ?? '').replace(/\r/g, '');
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

/** Texto de um bocado do Gemini: uma string, `{ text }`, `{ content }`, `{ summary }` ou listas destes. */
function textOf(x: unknown): string {
  if (typeof x === 'string') return x;
  if (Array.isArray(x)) return x.map(textOf).join('');
  if (!x || typeof x !== 'object') return '';
  const o = x as { text?: unknown; content?: unknown; summary?: unknown };
  return textOf(o.text ?? o.content ?? o.summary);
}

/**
 * Gemini pago (com faturação no AI Studio: o grátis não pode servir utilizadores no EEE). Pede sempre o resumo do
 * pensamento: vai para `step` à medida que chega e fica com a análise. No Gemini 3 a temperatura fica na de origem
 * (abaixo de 1 pode entrar em ciclo) e o raciocínio não se desliga: conta para `max_output_tokens` e paga-se como
 * saída. Médio nos dois modos: ao vivo também tem de pesar o pré-jogo contra o que o jogo mostrou. `store: false`:
 * a Google não guarda a conversa (não se volta a ela).
 */
async function gemini(mode: Mode, content: string, step?: (s: Step) => void): Promise<Gen> {
  return withReserve(GEMINI_MODELS, async (model) => {
    let res: Response;
    try {
      res = await fetch(GEMINI_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream', 'x-goog-api-key': Deno.env.get(KEYS.gemini) ?? '' },
        body: JSON.stringify({
          model,
          system_instruction: `${systemFor(mode)}\n- Pensa em português de Portugal: o resumo do teu raciocínio aparece a quem espera pela análise.`,
          input: content,
          generation_config: { max_output_tokens: 16000, thinking_level: 'medium', thinking_summaries: 'auto' },
          response_format: { type: 'text', mime_type: 'application/json', schema: schemaFor(mode) },
          stream: true,
          store: false,
        }),
        signal: AbortSignal.timeout(60_000),
      });
    } catch {
      return SLOW;
    }
    if (!res.ok || !res.body) {
      const msg = errMessage(await res.json().catch(() => null));
      console.error('ai-tips', mode, model, res.status, msg);
      return httpFail(res.status, msg, geminiFail(res.status, msg));
    }

    const kind: (string | undefined)[] = [];
    let text = '';
    let thought = '';
    let writing = false;
    let status = '';
    let usage: unknown = null;
    let err = '';
    // Cada passo de pensamento é um parágrafo novo: o primeiro bocado dele vem separado do anterior.
    let gap = false;
    const think = (t: string) => {
      if (!t) return;
      if (gap) t = `\n\n${t}`;
      gap = false;
      thought += t;
      step?.({ type: 'thought', text: t });
    };
    try {
      for await (const e of sse(res.body)) {
        const i = e.index ?? 0;
        if (e.event_type === 'step.start') {
          kind[i] = e.step?.type;
          if (e.step?.type === 'thought') {
            gap = thought.length > 0;
            think(textOf(e.step.summary));
          } else if (e.step?.type === 'model_output') {
            if (!writing) step?.({ type: 'writing' });
            writing = true;
            text += textOf(e.step.content);
          }
        } else if (e.event_type === 'step.delta') {
          if (e.delta?.type === 'thought_summary') think(textOf(e.delta));
          else if (e.delta?.type === 'text' && kind[i] !== 'thought') text += textOf(e.delta);
        } else if (e.event_type === 'error') err = errMessage(e) || 'sem detalhe';
        if (e.interaction?.status) status = e.interaction.status;
        if (e.interaction?.usage) usage = e.interaction.usage;
      }
    } catch {
      // Cortado a meio (tempo ou rede). Com parte do pensamento já à vista, não se recomeça noutro modelo.
      return { ...SLOW, retry: !thought };
    }
    console.log('ai-tips usage', model, JSON.stringify(usage));
    if (err) {
      console.error('ai-tips', mode, model, 'stream', err);
      return { error: 'A IA falhou a meio da análise. Tenta outra vez.', status: 502, retry: !thought && !text };
    }
    if (status === 'incomplete') return { error: 'A análise ficou a meio. Tenta outra vez.', status: 502 };
    return parsed(text, thought);
  });
}

// --- Mistral (plano grátis "Experiment", API de chat no formato da OpenAI; não mostra pensamento) -----------------

const MISTRAL_URL = 'https://api.mistral.ai/v1/chat/completions';
const MISTRAL_MODELS = [MODEL || 'mistral-medium-latest', 'mistral-small-latest'];

/** ~1 pedido/s: cheio dá 429. */
const mistralFail = (status: number, msg: string): Fail | null =>
  status === 429 ? (/month|monthly/i.test(msg) ? { error: 'A IA grátis chegou ao limite deste mês.', status: 503, retry: true } : busy(true)) : null;

async function mistral(mode: Mode, content: string): Promise<Gen> {
  return withReserve(MISTRAL_MODELS, async (model) => {
    let res: Response;
    try {
      res = await fetch(MISTRAL_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json', Authorization: `Bearer ${Deno.env.get(KEYS.mistral)}` },
        body: JSON.stringify({
          model,
          max_tokens: 8000,
          temperature: 0.3,
          messages: [
            { role: 'system', content: systemFor(mode) },
            { role: 'user', content },
          ],
          response_format: { type: 'json_schema', json_schema: { name: 'analise', schema: schemaFor(mode), strict: true } },
        }),
        signal: AbortSignal.timeout(60_000),
      });
    } catch {
      return SLOW;
    }
    const b = await res.json().catch(() => null);
    if (!res.ok) {
      const msg = errMessage(b);
      console.error('ai-tips', mode, model, res.status, msg);
      return httpFail(res.status, msg, mistralFail(res.status, msg));
    }
    const c = b?.choices?.[0];
    console.log('ai-tips usage', model, JSON.stringify(b?.usage));
    if (c?.finish_reason === 'length' || c?.finish_reason === 'model_length') return { error: 'A análise ficou a meio. Tenta outra vez.', status: 502 };
    if (c?.finish_reason === 'content_filter') return { error: 'A IA recusou analisar este jogo.', status: 502 };
    return parsed(c?.message?.content);
  });
}

// --- Groq (plano grátis, API de chat no formato da OpenAI; não treina com os pedidos; não mostra pensamento) --------
// Grátis: por modelo, 30 pedidos/min, 8 mil tokens/min e 200 mil tokens/dia. Cada modelo tem a sua quota, por isso o
// de reserva (20b) dobra o que há por dia. O pedido tem de caber nos tokens/min: a lista de mercados é cortada.

const GROQ_URL = 'https://api.groq.com/openai/v1/chat/completions';
const GROQ_MODELS = [MODEL || 'openai/gpt-oss-120b', 'openai/gpt-oss-20b'];
/** Tokens por minuto do plano (8 mil no grátis); `AI_TPM` sobe-o num plano pago, sem novo deploy. */
const GROQ_TPM = Number(Deno.env.get('AI_TPM') ?? 8000);
const GROQ_OUT = 3000;

/** 429 por minuto ou por dia (os dois passam ao modelo de reserva, que tem quota própria); 413 = pedido maior que o limite. */
const groqFail = (status: number, msg: string): Fail | null =>
  status === 429
    ? /per day|TPD|RPD/i.test(msg)
      ? { error: 'A IA grátis chegou ao limite de hoje. Tenta amanhã.', status: 503, retry: true }
      : busy(true)
    : status === 413
      ? { error: 'O retrato do jogo é grande demais para a IA grátis.', status: 502 }
      : null;

/** Tokens estimados (português e JSON dão ~3 caracteres por token; por excesso, para não passar o limite). */
const toks = (s: string) => Math.ceil(s.length / 3);

/**
 * Os mercados mais úteis primeiro, um de cada grupo à vez (para não ficar só com golos): dentro do grupo, os com odd,
 * probabilidade entre 15% e 90% e mais confiança. A IA só vê os primeiros que couberem no orçamento.
 */
function ranked(options: Opt[]): Opt[] {
  const score = (o: Opt) => (o.c ?? 40) + (o.o ? 20 : 0) - (o.q > 0.9 || o.q < 0.15 ? 60 : 0);
  const groups = new Map<string, Opt[]>();
  for (const o of options) groups.set(o.g, [...(groups.get(o.g) ?? []), o]);
  const lists = [...groups.values()].map((g) => g.sort((a, b) => score(b) - score(a)));
  const out: Opt[] = [];
  for (let i = 0; out.length < options.length; i++) for (const g of lists) if (g[i]) out.push(g[i]);
  return out;
}

async function groq(mode: Mode, snapshot: string, options: Opt[]): Promise<Gen> {
  const system = systemFor(mode);
  // O que sobra para a lista depois do sistema, do retrato, da resposta e de uma margem.
  let room = (GROQ_TPM - GROQ_OUT - 300 - toks(system) - toks(contentFor(mode, snapshot, ''))) * 3;
  const rows: string[] = [];
  for (const o of ranked(options)) {
    const r = row(o);
    if (r.length + 1 > room) break;
    rows.push(r);
    room -= r.length + 1;
  }
  // Um mercado forçado tem poucas linhas (1X2 tem 3, ambas marcam tem 2): aí basta caber uma. Nos outros modos
  // pedem-se pelo menos 5, ou todas se houver menos.
  if (rows.length < Math.min(mode === 'force' ? 1 : 5, options.length) || !rows.length)
    return { error: 'O retrato do jogo é grande demais para a IA grátis.', status: 502 };
  const content = contentFor(mode, snapshot, rows.join('\n'));
  return withReserve(GROQ_MODELS, async (model) => {
    let res: Response;
    try {
      res = await fetch(GROQ_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json', Authorization: `Bearer ${Deno.env.get(KEYS.groq)}` },
        body: JSON.stringify({
          model,
          max_completion_tokens: GROQ_OUT,
          reasoning_effort: mode === 'pre' ? 'medium' : 'low',
          include_reasoning: false,
          messages: [
            { role: 'system', content: system },
            { role: 'user', content },
          ],
          response_format: { type: 'json_schema', json_schema: { name: 'analise', schema: schemaFor(mode), strict: true } },
        }),
        signal: AbortSignal.timeout(60_000),
      });
    } catch {
      return SLOW;
    }
    const b = await res.json().catch(() => null);
    if (!res.ok) {
      const msg = errMessage(b);
      console.error('ai-tips', mode, model, res.status, msg);
      return httpFail(res.status, msg, groqFail(res.status, msg));
    }
    const c = b?.choices?.[0];
    console.log('ai-tips usage', model, rows.length, '/', options.length, JSON.stringify(b?.usage));
    if (c?.finish_reason === 'length') return { error: 'A análise ficou a meio. Tenta outra vez.', status: 502, retry: true };
    if (c?.finish_reason === 'content_filter') return { error: 'A IA recusou analisar este jogo.', status: 502 };
    return parsed(c?.message?.content);
  });
}

const row = (o: Opt) => `${o.k} | ${o.g} | ${o.l} | q ${(o.q * 100).toFixed(1)}% | odd ${o.o ?? '—'} | conf ${o.c ?? '—'}`;

function contentFor(mode: Mode, snapshot: string, table: string) {
  return mode === 'pre'
    ? `Antevisão do jogo (JSON):\n${snapshot}\n\nMercados (chave | mercado | aposta | probabilidade do modelo | odd da casa | confiança):\n${table}`
    : mode === 'force'
      ? `Retrato do jogo (JSON):\n${snapshot}\n\nLinhas do mercado que o utilizador quer forçar (chave | mercado | aposta | probabilidade do motor | odd ao vivo | confiança):\n${table}`
    : `Retrato do jogo (JSON):\n${snapshot}\n\nMercados (chave | mercado | aposta | probabilidade do motor | odd ao vivo | confiança):\n${table}`;
}

function parseOptions(raw: unknown): Opt[] | null {
  if (!Array.isArray(raw) || !raw.length || raw.length > MAX_OPTIONS) return null;
  const out: Opt[] = [];
  const seen = new Set<string>();
  for (const r of raw as Record<string, unknown>[]) {
    const k = typeof r?.k === 'string' ? r.k : '';
    if (!/^[\w\-.]{1,40}$/.test(k) || seen.has(k) || !isNum(r.q) || r.q < 0 || r.q > 1) return null;
    seen.add(k);
    out.push({ k, l: str(r.l, 90), g: str(r.g, 30), q: r.q, o: isNum(r.o) && r.o > 1 && r.o < 1000 ? r.o : null, c: isNum(r.c) ? Math.round(r.c) : null });
  }
  return out;
}

async function sha(s: string) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 32);
}

const day = () => new Date().toISOString().slice(0, 10);
/** Contadores do dia em `api_cache` (só a service role lá mexe): `{ n }`. */
async function count(key: string) {
  const { data } = await admin.from('api_cache').select('data').eq('key', key).maybeSingle();
  return Number((data?.data as { n?: number } | null)?.n) || 0;
}
const setCount = (key: string, n: number) => admin.from('api_cache').upsert({ key, data: { n }, fetched_at: new Date().toISOString() });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Método não suportado.' }, 405);

  const token = req.headers.get('Authorization')?.replace('Bearer ', '');
  const { data: user } = await admin.auth.getUser(token ?? '');
  if (!user?.user) return json({ error: 'Sessão inválida.' }, 401);
  if (!Deno.env.get(KEYS[PROVIDER])) return json({ error: 'A IA ainda não está configurada no servidor.' }, 503);

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return json({ error: 'Pedido inválido.' }, 400);
  }
  const fixture = body.fixture;
  const mode: Mode = body.mode === 'pre' ? 'pre' : body.mode === 'force' ? 'force' : 'live';
  /** Mercado forçado (só no modo `force`): a última análise fica por mercado. */
  const market = typeof body.market === 'string' && /^[\w-]{1,30}$/.test(body.market) ? body.market : '';
  if (mode === 'force' && !market) return json({ error: 'Pedido inválido.' }, 400);
  const minute = body.minute;
  const uid = user.user.id;
  const { data: prof } = await admin.from('profiles').select('is_admin, pro_until, pro_plan').eq('id', uid).maybeSingle();
  const paid = prof?.pro_until && Date.parse(prof.pro_until) > Date.now() ? PLAN_DAILY[prof.pro_plan ?? 'elite'] ?? 0 : 0;
  const dailyLimit = prof?.is_admin ? Math.max(ADMIN_DAILY, USER_DAILY, paid) : Math.max(USER_DAILY, paid);
  const usedKey = `ai-usage:${day()}:${uid}`;
  const totalKey = `ai-usage:${day()}`;
  /** A última análise feita a este jogo (por qualquer utilizador): é a que aparece a quem abre o jogo depois. */
  const lastKey = `ai:last:${mode}:${fixture}${mode === 'force' ? `:${market}` : ''}`;

  // `peek`: só mostra a última análise do jogo, se ainda for recente (pré-jogo 6 h, ao vivo 15 min). Não gasta nada.
  if (body.peek === true) {
    if (!Number.isInteger(fixture)) return json({ error: 'Pedido inválido.' }, 400);
    const [{ data: l }, used] = await Promise.all([admin.from('api_cache').select('data, fetched_at').eq('key', lastKey).maybeSingle(), count(usedKey)]);
    const left = Math.max(0, dailyLimit - used);
    const maxAge = mode === 'pre' ? CACHE_S : 15 * 60;
    if (!l || (Date.now() - new Date(l.fetched_at).getTime()) / 1000 >= maxAge) return json({ none: true, left });
    const { by, minute: m, ...saved } = l.data as Saved & { by?: string; minute?: number | null };
    return json({ ...saved, cached: true, shared: true, mine: by === uid, minute: m ?? null, at: l.fetched_at, left });
  }

  const options = parseOptions(body.options);
  const snapshot = body.snapshot && typeof body.snapshot === 'object' && !Array.isArray(body.snapshot) ? JSON.stringify(body.snapshot) : '';
  // Pré-jogo não tem minuto; ao vivo tem de ter.
  const okMinute = mode === 'pre' ? minute == null : isNum(minute) && minute >= 0 && minute <= 130;
  if (!Number.isInteger(fixture) || !okMinute || !options || !snapshot || snapshot.length > MAX_SNAPSHOT) return json({ error: 'Pedido inválido.' }, 400);
  /** `fresh`: reanalisar mesmo que já haja análise igual guardada (gasta a análise do dia). */
  const fresh = body.fresh === true;

  // Cache por conteúdo: só o mesmo retrato e a mesma lista dão a mesma resposta (ninguém mexe na de outro).
  // No pré-jogo isto faz com que quem abre o mesmo jogo com as mesmas odds receba a análise já feita, sem gastar.
  const cacheKey = `ai:${mode}:${fixture}:${await sha(`${snapshot}\n${JSON.stringify(options)}`)}`;
  const { data: hit } = fresh ? { data: null } : await admin.from('api_cache').select('data, fetched_at').eq('key', cacheKey).maybeSingle();
  if (hit && (Date.now() - new Date(hit.fetched_at).getTime()) / 1000 < CACHE_S) {
    return json({ ...(hit.data as Saved), cached: true, at: hit.fetched_at, left: Math.max(0, dailyLimit - (await count(usedKey))) });
  }

  const [used, total] = await Promise.all([count(usedKey), count(totalKey)]);
  if (used >= dailyLimit)
    return json({ error: dailyLimit === 1 ? 'Já usaste a análise com IA de hoje. Amanhã há mais.' : `Chegaste às ${dailyLimit} análises com IA de hoje. Amanhã há mais.`, left: 0 }, 429);
  if (total >= TOTAL_DAILY) return json({ error: 'A IA atingiu o limite de hoje. Tenta amanhã.', left: dailyLimit - used }, 429);

  const keys = options.map((o) => o.k);
  const content = contentFor(mode, snapshot, options.map(row).join('\n'));

  const generate = (step?: (s: Step) => void) =>
    PROVIDER === 'groq'
      ? groq(mode, snapshot, options)
      : PROVIDER === 'gemini'
        ? gemini(mode, content, step)
        : PROVIDER === 'mistral'
          ? mistral(mode, content)
          : claude(mode, content, snapshot, options, step);

  /** Valida a resposta, guarda-a na cache e conta a análise: o corpo para o cliente e o código HTTP. */
  const finish = async (gen: Gen): Promise<{ out: Record<string, unknown>; status: number }> => {
    if ('error' in gen) return { out: { error: gen.error }, status: gen.status };
    const answer = gen.answer;
    // Só chaves da lista, sem repetidas, no máximo 4 (o esquema não fecha as chaves: é aqui que se confirma).
    const allowed = new Set(keys);
    const seen = new Set<string>();
    const signals = SIGNALS[mode];
    const picks = (Array.isArray(answer.picks) ? answer.picks : [])
      .filter((p) => allowed.has(p?.key) && !seen.has(p.key) && seen.add(p.key))
      .slice(0, maxPicks(mode))
      .map((p) => ({ key: p.key, reason: str(p.reason, 400), signal: signals.includes(p.signal) ? p.signal : 'outro', strength: STRENGTHS.includes(p.strength) ? p.strength : 'média' }));
    // O pensamento guarda as mudanças de linha (vem em parágrafos com títulos a **negrito**).
    const thought = (gen.thought ?? '').replace(/[\u0000-\u0008\u000b-\u001f]/g, '').trim().slice(0, MAX_THOUGHT);
    const saved: Saved = { read: str(answer.read, 400), picks, ...(thought ? { thought } : {}) };
    const at = new Date().toISOString();
    await Promise.all([
      admin.from('api_cache').upsert({ key: cacheKey, data: saved, fetched_at: at }),
      admin.from('api_cache').upsert({ key: lastKey, data: { ...saved, by: uid, minute: mode === 'pre' ? null : minute }, fetched_at: at }),
      setCount(usedKey, used + 1),
      setCount(totalKey, total + 1),
    ]);
    return { out: { ...saved, cached: false, at, left: Math.max(0, dailyLimit - used - 1) }, status: 200 };
  };

  if (body.stream !== true) {
    const r = await finish(await generate());
    return json(r.out, r.status);
  }

  // Em streaming (SSE: os proxies não o retêm), um evento JSON de cada vez: `thought` (um bocado do pensamento),
  // `writing` (começou a escrever) e, no fim, `done` com a análise ou `error`. O que falha antes de começar (sessão,
  // pedido, limites) e a cache já saíram acima, em JSON normal. Se quem pediu fechar a página, deixa de se enviar
  // (a análise pode ainda acabar, ficar na cache e contar).
  const enc = new TextEncoder();
  let open = true;
  const stream = new ReadableStream<Uint8Array>({
    async start(ctl) {
      const send = (o: object) => {
        if (!open) return;
        try {
          ctl.enqueue(enc.encode(`data: ${JSON.stringify(o)}\n\n`));
        } catch {
          open = false;
        }
      };
      try {
        const r = await finish(await generate(send));
        send({ type: r.status === 200 ? 'done' : 'error', ...r.out });
      } catch (e) {
        console.error('ai-tips', mode, e);
        send({ type: 'error', error: 'A análise falhou. Tenta outra vez.' });
      }
      if (open) ctl.close();
    },
    cancel() {
      open = false;
    },
  });
  return new Response(stream, { headers: { ...cors, 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache', 'X-Accel-Buffering': 'no' } });
});
