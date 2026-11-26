// Análise com IA, em dois modos:
// - `live`: lê o retrato do jogo que a ficha já carregou (estatísticas, pressão, momentum, eventos, o que o motor espera);
// - `pre`: lê a antevisão (o que o modelo espera, forma, casa/fora, classificação, confrontos, árbitro, teste às cegas).
// Em ambos diz o que acha do jogo e escolhe 0–4 apostas da lista de mercados do motor, com o porquê.
// Não faz pedidos à API-Football: tudo vem do cliente. A IA só escolhe chaves da lista; o preço (probabilidade,
// odd justa, valor, confiança) continua a ser o do motor, no cliente.
// Cache partilhada por conteúdo (o mesmo retrato = a mesma resposta, sem gastar) e teto diário por utilizador e total.
// Com `stream: true` no pedido responde aos bocados (SSE, um evento JSON de cada vez), para a ficha mostrar o resumo
// do pensamento da IA enquanto ela trabalha (só a Gemini o dá; com as outras chega só o fim).
// Fornecedores em cadeia (para a capacidade crescer com mais contas, não para a conter): cada combinação
// fornecedor × chave × modelo tem a sua quota grátis. Tenta-se uma de cada vez, pela ordem de `AI_ORDER`
// (por omissão: groq, cerebras, openrouter, mistral; Gemini e Claude, pagas, só entram se `AI_ORDER` as incluir); quem dá 429 de hoje fica de lado umas horas
// (`ai-dead:*` em `api_cache`) e quem dá 429 do minuto fica de lado um minuto. Fornecedores sem chave não entram.
// Várias contas: `GROQ_API_KEY`, `GROQ_API_KEY_2` … `GROQ_API_KEY_9` (o mesmo para CEREBRAS, OPENROUTER, MISTRAL).
// Modelos: lista por omissão em cada fornecedor; `GROQ_MODELS`, `CEREBRAS_MODELS`, … (separados por vírgula) trocam-na
// sem novo deploy. Os pagos (Gemini com faturação, Claude) ficam no fim e têm teto próprio (`AI_PAID_DAILY`).
import Anthropic from 'npm:@anthropic-ai/sdk';
import { admin, cors, json } from '../_shared/apifootball.ts';
import { authUser } from '../_shared/auth.ts';
import { perfLines } from '../_shared/perf.ts';

type Provider = 'groq' | 'cerebras' | 'openrouter' | 'mistral' | 'gemini' | 'claude';
const ENV: Record<Provider, string> = { groq: 'GROQ', cerebras: 'CEREBRAS', openrouter: 'OPENROUTER', mistral: 'MISTRAL', gemini: 'GEMINI', claude: 'ANTHROPIC' };
const PAID: Provider[] = ['gemini', 'claude'];
const ORDER = (Deno.env.get('AI_ORDER') ?? 'groq,cerebras,openrouter,mistral')
  .split(',')
  .map((x) => x.trim())
  .filter((x): x is Provider => Object.hasOwn(ENV, x));
/** Todas as chaves de um fornecedor: `X_API_KEY`, `X_API_KEY_2` … `X_API_KEY_9`. */
const keysOf = (p: Provider) =>
  ['', ..._range(2, 9).map((n) => `_${n}`)].map((suf) => Deno.env.get(`${ENV[p]}_API_KEY${suf}`)).filter((k): k is string => !!k);
function _range(a: number, b: number) {
  return Array.from({ length: b - a + 1 }, (_, i) => a + i);
}
const modelsOf = (p: Provider, def: string[]) => {
  const env = Deno.env.get(`${ENV[p]}_MODELS`);
  return env ? env.split(',').map((m) => m.trim()).filter(Boolean) : def;
};
/** Principal e reserva (ocupado, recusa ou em baixo → o seguinte). `CLAUDE_MODEL` troca o principal sem novo deploy. */
const CLAUDE_MODELS = [Deno.env.get('CLAUDE_MODEL') || 'claude-sonnet-5-5', 'claude-haiku-5-5'];
const USER_DAILY = Number(Deno.env.get('AI_USER_DAILY') ?? 20);
/** Análises por dia de cada plano pago (PRO ativo sem plano = acesso dado à mão → ELITE). Nunca abaixo do gratuito. */
const PLAN_DAILY: Record<string, number> = { pro: 1, master: 3, elite: 5 };
const TOTAL_DAILY = Number(Deno.env.get('AI_DAILY_LIMIT') ?? 5000);
/** Teto diário das análises feitas por fornecedores pagos (Gemini com faturação, Claude): rede de segurança. */
const PAID_DAILY = Number(Deno.env.get('AI_PAID_DAILY') ?? 100);
/** Tempo total para tentar fornecedores (a função do Supabase morre aos 150 s). */
const BUDGET_MS = 110_000;
/** O mesmo retrato pedido de novo dentro deste tempo vem da cache (o jogo muda a cada minuto, o retrato também). */
const CACHE_S = 6 * 3600;
const MAX_SNAPSHOT = 16_000;
const MAX_OPTIONS = 260;
const MAX_PICKS = 4;
const MAX_THOUGHT = 6000;

/** Criado só depois de confirmar que há chave (lê `ANTHROPIC_API_KEY`). Dentro dos 150 s de uma função do Supabase. */
let client: Anthropic | null = null;
const ai = () => (client ??= new Anthropic({ apiKey: keysOf('claude')[0], timeout: 60_000, maxRetries: 0 }));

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
type Saved = Answer & { thought?: string; alt?: Answer };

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
- "historico_das_nossas_tips" (quando vem no retrato) é o resultado real das TUAS tips anteriores (só as da IA, não as do motor) nesses mercados (acerto e ROI liquidados, nesta liga ou no total). São probabilidades: perder algumas seguidas é normal. "EVITAR" (centenas de tips muito abaixo do previsto): não escolhas esse mercado, a não ser que os sinais deste jogo sejam excecionais e o digas na razão. "PÉ ATRÁS": podes escolher, mas só com sinais claros deste jogo e nunca como "forte". "variação normal" ou sem etiqueta: ignora o histórico e decide pelo jogo. Um mercado "a dar lucro" é só um desempate, nunca razão sozinha.
- Se nada te convencer, devolve a lista vazia e explica porquê na leitura. É melhor nada do que uma aposta forçada.
- Português de Portugal: "equipa", "golo", "guarda-redes", "remate", "relvado" (nunca "time", "gol", "goleiro", "chute", "gramado").`;

const SYSTEM_PRE = `És um analista de futebol numa app de apostas, em Portugal. Escreves em português de Portugal (PT-PT), curto e direto.

Recebes:
1. A antevisão do jogo: o que o modelo estatístico espera (probabilidades 1X2, golos, cantos, cartões e remates esperados, resultados mais prováveis), o porquê dos cantos e cartões (árbitro, confronto, equilíbrio) e dos golos no tempo (que parte dos golos de cada lado o modelo põe na 1ª parte e depois do 75'), a forma recente das equipas, o registo da época (e em casa / fora), a classificação, os golos marcados e sofridos de cada equipa por blocos de 15 minutos, os confrontos diretos e quanto o modelo acertou nesta liga no teste às cegas.
2. A lista de mercados disponíveis, cada um com a chave, o nome, a probabilidade do modelo (q), a odd da casa (o, pode faltar) e a confiança do modelo (c, 0–100). A confiança NÃO é a probabilidade: mede quão fiável é aquela estimativa (amostra das equipas, acordo entre modelo e mercado e calibração comprovada desse tipo de mercado). Uma probabilidade alta com confiança baixa é um número em que não se deve confiar muito; dá preferência a picks com confiança ≥ 58 e desconfia de valor (q × o − 1) acima de 15%, que costuma ser erro do modelo e não oportunidade. Marcadores e amarelos de jogadores não têm confiança.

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
3. A lista de mercados disponíveis, cada um com a chave, o nome, a probabilidade do motor (q), a odd ao vivo (o, pode faltar) e a confiança do motor (c, 0–100). A confiança NÃO é a probabilidade: mede quão fiável é a estimativa (amostra, acordo com o mercado, calibração provada). Ao vivo os dados e as odds chegam com atraso: um valor (q × o − 1) acima de 15% é quase sempre atraso, não oportunidade.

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

/** Sonnet → Haiku (ocupado, recusa, em baixo). Sem saldo ou chave inválida: passa ao fornecedor seguinte. */
async function claude(mode: Mode, content: string, step?: (s: Step) => void): Promise<Gen | Fail> {
  let last: Fail = DOWN;
  for (const [i, model] of CLAUDE_MODELS.entries()) {
    const r = await claudeOnce(model, mode, content, i ? 40_000 : 60_000, step);
    if ('answer' in r) return r;
    last = { error: r.error, status: r.status, retry: true, ...(r.account ? { day: true } : {}) };
    if (r.account) break;
    if (!r.retry) return { error: r.error, status: r.status };
    console.warn('ai-tips', model, 'falhou, a tentar o seguinte:', r.error);
  }
  return last;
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
type Fail = { error: string; status: number; retry?: boolean; day?: boolean; minute?: boolean };

const BAD_KEY: Fail = { error: 'A chave da IA no servidor é inválida.', status: 503, retry: true, day: true };
const DOWN: Fail = { error: 'A IA não respondeu. Tenta daqui a pouco.', status: 502, retry: true };
const SLOW: Fail = { error: 'A IA demorou demasiado a responder. Tenta outra vez.', status: 504, retry: true };
const busy = (free: boolean): Fail => ({ error: `A IA${free ? ' grátis' : ''} tem muitos pedidos agora. Tenta daqui a um minuto.`, status: 503, retry: true, minute: true });
const FULL: Fail = { error: 'A IA chegou ao limite de hoje. Tenta amanhã.', status: 503, retry: true, day: true };

/** Erro HTTP do fornecedor: primeiro os que ele dá de forma própria (`own`), depois os comuns. */
function httpFail(status: number, msg: string, own: Fail | null): Fail {
  if (status >= 500) return DOWN;
  if (own) return own;
  if (status === 401) return BAD_KEY;
  if (status === 404) return { error: 'O modelo da IA não está disponível para esta conta.', status: 502, retry: true, day: true };
  if (status === 402 || status === 403) return { ...FULL, error: `A IA recusou o pedido (${status}): ${msg || 'sem detalhe'}` };
  // Um 400 pode ser só deste modelo (formato de resposta que não suporta): tenta-se o seguinte.
  if (status === 400) return { error: `A IA recusou o pedido (${status}): ${msg || 'sem detalhe'}`, status: 502, retry: true };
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

// --- Gemini (Interactions API, em streaming para se ver o pensamento) ---------------------------------------------

const GEMINI_URL = 'https://generativelanguage.googleapis.com/v1beta/interactions';
const GEMINI_MODELS = modelsOf('gemini', ['gemini-3.8-flash', 'gemini-3.5-flash-lite']);

function geminiFail(status: number, msg: string): Fail | null {
  // A chave errada vem como 400 (INVALID_ARGUMENT), não 401.
  if (/API.key not valid|API_KEY_INVALID/i.test(msg)) return BAD_KEY;
  if (status === 402) return { ...FULL, error: 'A conta da Gemini está sem saldo. Carrega saldo em aistudio.google.com → Billing e tenta outra vez.' };
  if (/location is not supported/i.test(msg)) return { ...FULL, error: 'A Gemini não está disponível na região do servidor.' };
  if (status === 403) return { ...FULL, error: 'A chave da IA não tem permissão para este pedido (vê o projeto da chave no AI Studio).' };
  if (status === 429) return /per.?day|daily/i.test(msg) ? FULL : busy(false);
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
async function gemini(key: string, model: string, mode: Mode, content: string, step?: (s: Step) => void): Promise<Gen | Fail> {
  {
    let res: Response;
    try {
      res = await fetch(GEMINI_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream', 'x-goog-api-key': key },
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
  }
}

// --- Fornecedores no formato de chat da OpenAI (Groq, Cerebras, OpenRouter, Mistral) ------------------------------
// Grátis em todos, com quota por conta e por modelo. O pedido tem de caber no limite de tokens/min do modelo:
// a lista de mercados é cortada (os mais úteis primeiro).

interface Compat {
  url: string;
  /** Tokens por pedido que cabem no limite por minuto do plano grátis (sistema + retrato + lista + resposta). */
  budget: number;
  /** Modelo aceita `json_schema` estrito; senão vai `json_object` com o esquema no sistema. */
  strict: (model: string) => boolean;
  /** Campos extra por modelo (raciocínio dos gpt-oss, etc.). */
  extra?: (model: string, mode: Mode) => Record<string, unknown>;
  headers?: Record<string, string>;
}

const OSS = (m: string) => /gpt-oss/.test(m);
const COMPAT: Record<'groq' | 'cerebras' | 'openrouter' | 'mistral', Compat & { models: string[] }> = {
  // Grátis: por modelo, ~30 pedidos/min, 6–12 mil tokens/min e 100–500 mil tokens/dia. Cada modelo tem a sua quota.
  groq: {
    url: 'https://api.groq.com/openai/v1/chat/completions',
    budget: Number(Deno.env.get('AI_TPM') ?? 8000),
    models: modelsOf('groq', ['openai/gpt-oss-120b', 'openai/gpt-oss-20b', 'moonshotai/kimi-k2-instruct', 'llama-3.3-70b-versatile', 'qwen/qwen3-32b', 'meta-llama/llama-4-scout-17b-16e-instruct']),
    strict: (m) => OSS(m) || /kimi|llama-4/.test(m),
    extra: (m, mode) => (OSS(m) ? { reasoning_effort: mode === 'pre' ? 'medium' : 'low', include_reasoning: false } : /qwen3/.test(m) ? { reasoning_effort: 'none' } : {}),
  },
  // Grátis: 1 milhão de tokens/dia, 5 pedidos/min e 30 mil tokens/min. Corre em paralelo como 2.ª opinião.
  cerebras: {
    url: 'https://api.cerebras.ai/v1/chat/completions',
    budget: 7500,
    models: modelsOf('cerebras', ['gpt-oss-120b', 'qwen-3.8-27b']),
    strict: () => true,
    extra: (m, mode) => (OSS(m) ? { reasoning_effort: mode === 'pre' ? 'medium' : 'low' } : {}),
  },
  // Modelos `:free`: 50 pedidos/dia por conta (1000/dia depois de carregar 10 $ uma vez), 20/min.
  openrouter: {
    url: 'https://openrouter.ai/api/v1/chat/completions',
    budget: 14000,
    models: modelsOf('openrouter', ['openai/gpt-oss-120b:free', 'deepseek/deepseek-chat-v3.1:free', 'meta-llama/llama-3.3-70b-instruct:free', 'qwen/qwen3-235b-a22b:free']),
    strict: () => false,
    headers: { 'X-Title': 'EPC Analytics' },
  },
  // Plano FREE: só os modelos pequenos (small/medium têm limite 0, large dá 403), 2 pedidos/min e 40 mil tokens/min.
  // Com plano pago, pôr `MISTRAL_MODELS=mistral-medium-latest,mistral-small-latest`.
  mistral: {
    url: 'https://api.mistral.ai/v1/chat/completions',
    budget: 14000,
    models: modelsOf('mistral', ['open-mistral-nemo', 'ministral-8b-latest']),
    strict: () => true,
  },
};

/** 429 do dia/mês (fica de lado umas horas) ou do minuto (fica de lado um minuto); 413 = pedido maior que o limite. */
function compatFail(status: number, msg: string): Fail | null {
  if (status === 429) return /per day|TPD|RPD|daily|per.?month|monthly|free-models-per-day|quota/i.test(msg) ? FULL : busy(true);
  if (status === 413) return { error: 'O retrato do jogo é grande demais para a IA grátis.', status: 502, retry: true, minute: true };
  return null;
}

/** Tokens estimados (português e JSON dão ~3 caracteres por token; por excesso, para não passar o limite). */
const toks = (s: string) => Math.ceil(s.length / 3);
const OUT = 3000;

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

/** As linhas da lista que cabem em `budget` tokens, ou null se nem o mínimo couber. */
function fit(mode: Mode, system: string, snapshot: string, options: Opt[], budget: number): string[] | null {
  let room = (budget - OUT - 300 - toks(system) - toks(contentFor(mode, snapshot, ''))) * 3;
  const rows: string[] = [];
  for (const o of ranked(options)) {
    const r = row(o);
    if (r.length + 1 > room) break;
    rows.push(r);
    room -= r.length + 1;
  }
  // Um mercado forçado tem poucas linhas (1X2 tem 3, ambas marcam tem 2): aí basta caber uma. Nos outros modos
  // pedem-se pelo menos 5, ou todas se houver menos.
  return rows.length < Math.min(mode === 'force' ? 1 : 5, options.length) || !rows.length ? null : rows;
}

async function compat(name: keyof typeof COMPAT, key: string, model: string, mode: Mode, snapshot: string, options: Opt[], loose = false): Promise<Gen | Fail> {
  const cfg = COMPAT[name];
  const strict = !loose && cfg.strict(model);
  const system = strict
    ? systemFor(mode)
    : `${systemFor(mode)}\n\nResponde só com um objeto JSON válido (sem texto à volta) que siga este esquema JSON:\n${JSON.stringify(schemaFor(mode))}`;
  const rows = fit(mode, system, snapshot, options, cfg.budget);
  if (!rows) return { error: 'O retrato do jogo é grande demais para a IA grátis.', status: 502, retry: true };
  const content = contentFor(mode, snapshot, rows.join('\n'));
  let res: Response;
  try {
    res = await fetch(cfg.url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', Authorization: `Bearer ${key}`, ...cfg.headers },
      body: JSON.stringify({
        model,
        max_tokens: OUT,
        temperature: 0.2,
        ...cfg.extra?.(model, mode),
        messages: [
          { role: 'system', content: system },
          { role: 'user', content },
        ],
        response_format: strict ? { type: 'json_schema', json_schema: { name: 'analise', schema: schemaFor(mode), strict: true } } : { type: 'json_object' },
      }),
      signal: AbortSignal.timeout(45_000),
    });
  } catch {
    return SLOW;
  }
  const b = await res.json().catch(() => null);
  if (!res.ok) {
    const msg = errMessage(b);
    console.error('ai-tips', name, mode, model, res.status, msg);
    // Esquema estrito falhou por um campo (ex.: um `signal` fora da lista): a resposta gerada vem no erro e os campos
    // validam-se depois no servidor (sinal desconhecido → "outro"). Se não der para a ler, pede-se outra vez sem esquema.
    if (res.status === 400 && strict && /schema|json_validate|failed_generation/i.test(msg + JSON.stringify(b?.error?.code ?? ''))) {
      const failed = b?.error?.failed_generation;
      if (typeof failed === 'string' && failed.trim()) {
        const r = parsed(failed);
        if (!('error' in r)) return r;
      }
      return compat(name, key, model, mode, snapshot, options, true);
    }
    return httpFail(res.status, msg, compatFail(res.status, msg));
  }
  const c = b?.choices?.[0];
  console.log('ai-tips usage', name, model, rows.length, '/', options.length, JSON.stringify(b?.usage));
  if (c?.finish_reason === 'length' || c?.finish_reason === 'model_length') return { error: 'A análise ficou a meio. Tenta outra vez.', status: 502, retry: true };
  if (c?.finish_reason === 'content_filter') return { error: 'A IA recusou analisar este jogo.', status: 502, retry: true };
  const r = parsed(c?.message?.content);
  return 'error' in r ? { ...r, retry: true } : r;
}

// --- A cadeia ----------------------------------------------------------------------------------------------------

interface Slot {
  id: string;
  provider: Provider;
  key: string;
  model: string;
}

/** Todas as combinações fornecedor × conta × modelo, pela ordem de `AI_ORDER`. O id não leva a chave. */
const SLOTS: Slot[] = ORDER.flatMap((p) => {
  const keys = keysOf(p);
  const models = p === 'gemini' ? GEMINI_MODELS : p === 'claude' ? ['claude'] : COMPAT[p].models;
  // Modelo a modelo, conta a conta: o mesmo modelo em várias contas fica junto (mesma qualidade primeiro).
  return models.flatMap((model) => keys.map((key, i) => ({ id: `${p}:${i + 1}:${model}`, provider: p, key, model })));
});

/** Slots de lado neste processo (minuto) — o do dia fica também em `api_cache`, para os outros processos. */
const benched = new Map<string, number>();
const DAY_BENCH_MS = 3 * 3600_000;

async function benchedNow(): Promise<Set<string>> {
  const now = Date.now();
  const out = new Set([...benched].filter(([, until]) => until > now).map(([id]) => id));
  const { data } = await admin
    .from('api_cache')
    .select('key, fetched_at')
    .like('key', 'ai-dead:%')
    .gt('fetched_at', new Date(now - DAY_BENCH_MS).toISOString());
  for (const r of data ?? []) out.add(r.key.slice('ai-dead:'.length));
  return out;
}

async function bench(slot: Slot, f: Fail) {
  if (f.day) {
    benched.set(slot.id, Date.now() + DAY_BENCH_MS);
    await admin.from('api_cache').upsert({ key: `ai-dead:${slot.id}`, data: { error: f.error.slice(0, 200) }, fetched_at: new Date().toISOString() });
  } else if (f.minute) benched.set(slot.id, Date.now() + 60_000);
}

/** Corre a cadeia até um slot responder; os pagos só enquanto o teto `AI_PAID_DAILY` deixar. */
async function chain(mode: Mode, snapshot: string, options: Opt[], content: string, paidLeft: boolean, step?: (s: Step) => void, lane?: (p: Provider) => boolean): Promise<Gen & { paid?: boolean; by?: string }> {
  const t0 = Date.now();
  const skip = await benchedNow();
  let last: Fail = { error: 'A IA está cheia neste momento. Tenta daqui a uns minutos.', status: 503 };
  let tried = 0;
  for (const slot of SLOTS) {
    if (lane && !lane(slot.provider)) continue;
    if (skip.has(slot.id) || (benched.get(slot.id) ?? 0) > Date.now()) continue;
    const paid = PAID.includes(slot.provider);
    if (paid && !paidLeft) continue;
    if (Date.now() - t0 > BUDGET_MS - (paid ? 60_000 : 45_000)) break;
    tried++;
    const r =
      slot.provider === 'claude'
        ? await claude(mode, content, step)
        : slot.provider === 'gemini'
          ? await gemini(slot.key, slot.model, mode, content, step)
          : await compat(slot.provider, slot.key, slot.model, mode, snapshot, options);
    if ('answer' in r) {
      if (tried > 1) console.log('ai-tips: respondeu', slot.id, 'à tentativa', tried);
      return { ...r, paid, by: slot.id };
    }
    console.warn('ai-tips', slot.id, 'falhou:', r.error);
    await bench(slot, r as Fail);
    last = r as Fail;
    if (!(r as Fail).retry) break;
  }
  return { error: last.error, status: last.status };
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

  const user = authUser(req);
  if (!user) return json({ error: 'Sessão inválida.' }, 401);
  if (!SLOTS.length) return json({ error: 'A IA ainda não está configurada no servidor.' }, 503);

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
  const uid = user.id;
  const { data: prof } = await admin.from('profiles').select('pro_until, pro_plan, ai_bonus').eq('id', uid).maybeSingle();
  const paid = prof?.pro_until && Date.parse(prof.pro_until) > Date.now() ? PLAN_DAILY[prof.pro_plan ?? 'elite'] ?? 0 : 0;
  // As do plano renovam todos os dias; as extra (dadas no painel de admin) são um saldo que só se gasta depois delas.
  const planLimit = Math.max(USER_DAILY, paid);
  const bonus = Math.max(0, Number(prof?.ai_bonus) || 0);
  const leftOf = (used: number) => Math.max(0, planLimit - used) + bonus;
  const usedKey = `ai-usage:${day()}:${uid}`;
  const totalKey = `ai-usage:${day()}`;
  const paidKey = `ai-usage:${day()}:paid`;
  /** A última análise feita a este jogo (por qualquer utilizador): é a que aparece a quem abre o jogo depois. */
  const lastKey = `ai:last:${mode}:${fixture}${mode === 'force' ? `:${market}` : ''}`;

  // `peek`: só mostra a última análise do jogo, se ainda for recente (pré-jogo 6 h, ao vivo 15 min). Não gasta nada.
  if (body.peek === true) {
    if (!Number.isInteger(fixture)) return json({ error: 'Pedido inválido.' }, 400);
    const [{ data: l }, used] = await Promise.all([admin.from('api_cache').select('data, fetched_at').eq('key', lastKey).maybeSingle(), count(usedKey)]);
    const left = leftOf(used);
    const maxAge = mode === 'pre' ? CACHE_S : 15 * 60;
    if (!l || (Date.now() - new Date(l.fetched_at).getTime()) / 1000 >= maxAge) return json({ none: true, left });
    const { by, minute: m, ...saved } = l.data as Saved & { by?: string; minute?: number | null };
    return json({ ...saved, cached: true, shared: true, mine: by === uid, minute: m ?? null, at: l.fetched_at, left });
  }

  const options = parseOptions(body.options);
  let snapshot = body.snapshot && typeof body.snapshot === 'object' && !Array.isArray(body.snapshot) ? JSON.stringify(body.snapshot) : '';
  // Pré-jogo não tem minuto; ao vivo tem de ter.
  const okMinute = mode === 'pre' ? minute == null : isNum(minute) && minute >= 0 && minute <= 130;
  if (!Number.isInteger(fixture) || !okMinute || !options || !snapshot || snapshot.length > MAX_SNAPSHOT) return json({ error: 'Pedido inválido.' }, 400);
  /** `fresh`: reanalisar mesmo que já haja análise igual guardada (gasta a análise do dia). */
  const fresh = body.fresh === true;
  // Histórico real das tips da própria IA nestes mercados (nunca as do motor nem as apostas dos utilizadores), no retrato.
  const league = Number.isInteger(body.league) && (body.league as number) > 0 ? (body.league as number) : null;
  try {
    const hist = await perfLines(mode !== 'pre', league, options.map((o) => o.k));
    if (hist.length) snapshot = JSON.stringify({ ...(body.snapshot as Record<string, unknown>), historico_das_nossas_tips: hist });
  } catch (e) {
    console.error('ai-tips perf', e);
  }

  // Cache por conteúdo: só o mesmo retrato e a mesma lista dão a mesma resposta (ninguém mexe na de outro).
  // No pré-jogo isto faz com que quem abre o mesmo jogo com as mesmas odds receba a análise já feita, sem gastar.
  const cacheKey = `ai:${mode}:${fixture}:${await sha(`${snapshot}\n${JSON.stringify(options)}`)}`;
  const { data: hit } = fresh ? { data: null } : await admin.from('api_cache').select('data, fetched_at').eq('key', cacheKey).maybeSingle();
  if (hit && (Date.now() - new Date(hit.fetched_at).getTime()) / 1000 < CACHE_S) {
    return json({ ...(hit.data as Saved), cached: true, at: hit.fetched_at, left: leftOf(await count(usedKey)) });
  }

  const [used, total] = await Promise.all([count(usedKey), count(totalKey)]);
  if (used >= planLimit && bonus <= 0)
    return json({ error: planLimit === 1 ? 'Já usaste a análise com IA de hoje. Amanhã há mais.' : `Chegaste às ${planLimit} análises com IA de hoje. Amanhã há mais.`, left: 0 }, 429);
  if (total >= TOTAL_DAILY) return json({ error: 'A IA atingiu o limite de hoje. Tenta amanhã.', left: leftOf(used) }, 429);
  /** Já não há das do plano hoje: esta gasta uma das extra. */
  const fromBonus = used >= planLimit;

  const keys = options.map((o) => o.k);
  const content = contentFor(mode, snapshot, options.map(row).join('\n'));

  const paidUsed = await count(paidKey);
  let gotPaid = false;
  /**
   * 2.ª opinião: a Cerebras corre à parte, ao mesmo tempo que o resto da cadeia (Groq primeiro). Se as duas
   * responderem, vão as duas análises; se uma falhar (limite, erro), vai só a outra.
   */
  const SECOND: Provider = 'cerebras';
  // 2.ª opinião desligada (2026-11-25): as duas usavam quase sempre o mesmo modelo. Para voltar: secret AI_DUAL=1.
  const dual = Deno.env.get('AI_DUAL') === '1' && ORDER.includes(SECOND) && ORDER.some((p) => p !== SECOND);
  const generate = async (step?: (s: Step) => void): Promise<Gen & { alt?: Answer }> => {
    const paidLeft = paidUsed < PAID_DAILY;
    const [a, b] = await Promise.all([
      chain(mode, snapshot, options, content, paidLeft, step, dual ? (p) => p !== SECOND : undefined),
      dual ? chain(mode, snapshot, options, content, false, undefined, (p) => p === SECOND) : Promise.resolve(null),
    ]);
    if ('answer' in a) {
      if (a.paid) gotPaid = true;
      return b && 'answer' in b ? { ...a, alt: b.answer } : a;
    }
    return b && 'answer' in b ? b : a;
  };

  /** Só chaves da lista, sem repetidas, no máximo 4 (o esquema não fecha as chaves: é aqui que se confirma). */
  const allowed = new Set(keys);
  const signals = SIGNALS[mode];
  const tidy = (answer: Answer): Answer => {
    const seen = new Set<string>();
    const picks = (Array.isArray(answer.picks) ? answer.picks : [])
      .filter((p) => allowed.has(p?.key) && !seen.has(p.key) && seen.add(p.key))
      .slice(0, maxPicks(mode))
      .map((p) => ({ key: p.key, reason: str(p.reason, 400), signal: signals.includes(p.signal) ? p.signal : 'outro', strength: STRENGTHS.includes(p.strength) ? p.strength : 'média' }));
    return { read: str(answer.read, 400), picks };
  };

  /** Valida a resposta, guarda-a na cache e conta a análise (as duas opiniões contam como uma). */
  const finish = async (gen: Gen & { alt?: Answer }): Promise<{ out: Record<string, unknown>; status: number }> => {
    if ('error' in gen) return { out: { error: gen.error }, status: gen.status };
    // O pensamento guarda as mudanças de linha (vem em parágrafos com títulos a **negrito**).
    const thought = (gen.thought ?? '').replace(/[\u0000-\u0008\u000b-\u001f]/g, '').trim().slice(0, MAX_THOUGHT);
    const saved: Saved = { ...tidy(gen.answer), ...(thought ? { thought } : {}), ...(gen.alt ? { alt: tidy(gen.alt) } : {}) };
    const at = new Date().toISOString();
    await Promise.all([
      admin.from('api_cache').upsert({ key: cacheKey, data: saved, fetched_at: at }),
      admin.from('api_cache').upsert({ key: lastKey, data: { ...saved, by: uid, minute: mode === 'pre' ? null : minute }, fetched_at: at }),
      fromBonus ? admin.from('profiles').update({ ai_bonus: bonus - 1 }).eq('id', uid).gt('ai_bonus', 0) : setCount(usedKey, used + 1),
      setCount(totalKey, total + 1),
      ...(gotPaid ? [setCount(paidKey, paidUsed + 1)] : []),
    ]);
    return { out: { ...saved, cached: false, at, left: fromBonus ? planLimit - Math.min(used, planLimit) + bonus - 1 : leftOf(used + 1) }, status: 200 };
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
