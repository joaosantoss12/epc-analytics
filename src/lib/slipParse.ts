// Leitura de um boletim colado (texto copiado da casa de apostas), sem IA: procura as linhas com os jogos
// ("Casa - Fora", "Casa vs Fora", "Casa x Fora", "Casa v Fora"), as odds e a stake. O que fica à volta do jogo é o mercado.
// Cada casa escreve à sua maneira ("Mais de 2,5", "Over 2.5", "Total de golos +2.5"; "1", "Casa", "Benfica"; "Cota", "Odd", "@"),
// por isso os nomes dos mercados são traduzidos para os da app. O resultado é um ponto de partida que o utilizador revê.
import { teamLogo } from './leagues';
import { knownLogo } from './teamLogos';
import type { BetLeg } from './types';

export interface ParsedSlip {
  legs: BetLeg[];
  stake?: number;
  bookmaker?: string;
}

const SEP = /\s+(?:-|–|—|vs\.?|v\.?|x|×|@)\s+/i;
// Lados de um "A - B" que são mercado e não equipas ("Over 2.5 - Total de golos").
const MARKET_WORD =
  /\b(over|under|mais|menos|acima|abaixo|golos?|gols?|goals?|total|totais|resultado|ambas|handicap|cantos?|cart[oõ]es|1x2|dupla|empate|marca|marcam|vencedor|intervalo|parte|odds?|cota|sim|n[aã]o|ganhos?|retorno|hip[oó]tese|aposta|btts|yes|both|draw|corners?|cards?|gg|ng|winner|result)\b/i;
// Linha "País - Competição" (Betclic, Placard, bwin): fica como competição do jogo seguinte.
const COMP_WORD =
  /\b(liga|league|ligue|cup|ta[cç]a|copa|coppa|serie|premier|bundesliga|primeira|segunda|championship|eredivisie|division|divis[aã]o|superliga|s[uü]per lig|conference|europa|champions|libertadores|sudamericana|mls|pro league|allsvenskan|eliteserien|qualif|amig[aá]v|friendl|ronda|jornada|grupo|group|round|matchday)\b/i;
const NOISE =
  /^(m[uú]ltipla|simples|combinada|acumulada|sistema|boletim|aposta(s)?( [\wç]+)?$|remover|editar|partilhar|reutilizar|cash ?out|ver mais|detalhes|copiar|limpar|confirmar|aceitar|fechar|resolvida|pendente|ganha|perdida|em aberto|aberta|estado|id\b|ref|c[oó]digo|n\.?º|data|futebol|football|soccer|t[eé]nis|basquetebol|basketball|desporto|sports?|pr[eé]-?jogo|\d+\s*(sele[cç][oõ]es|jogos|eventos|apostas))\b/i;
const MONTH = '(?:jan|fev|feb|mar|abr|apr|mai|may|jun|jul|ago|aug|set|sep|out|oct|nov|dez|dec)[a-zç]*\\.?';
const WEEKDAY =
  '(?:hoje|amanh[aã]|ontem|today|tomorrow|segunda|ter[cç]a|quarta|quinta|sexta|s[aá]bado|domingo|seg|ter|qua|qui|sex|s[aá]b|dom|mon|tue|wed|thu|fri|sat|sun)(?:-feira)?\\.?,?(?=\\s|$)';
const DATE = new RegExp(
  `^(?:${WEEKDAY}\\s*)?(?:\\d{1,2}[/.-]\\d{1,2}(?:[/.-]\\d{2,4})?|\\d{1,2}\\s+(?:de\\s+)?${MONTH}(?:\\s+(?:de\\s+)?\\d{4})?)?,?\\s*(?:[àa]s\\s+)?(?:\\d{1,2}[:h]\\d{2})?$`,
  'i',
);
const MONEY = /(\d+(?:[.,]\d{1,2})?)\s*(?:€|eur\b)|€\s*(\d+(?:[.,]\d{1,2})?)/i;
// Seleção do 1X2 / dupla hipótese numa linha só ("1", "X", "2", "1X", "X2", "12").
const PICK = /^(1|x|2|1x|x2|12)$/i;
const LIVE = /^(ao vivo|em direto|direto|live|in-?play)\b/i;
const BOOKS: [RegExp, string][] = [
  [/betano/i, 'Betano'],
  [/betclic/i, 'Betclic'],
  [/placard/i, 'Placard'],
  [/bwin/i, 'Bwin'],
  [/solverde/i, 'Solverde'],
  [/esc ?online|estoril sol/i, 'ESC Online'],
  [/lebull/i, 'Lebull'],
  [/betway/i, 'Betway'],
  [/bet365/i, 'bet365'],
  [/nossa ?aposta/i, 'Nossa Aposta'],
  [/casino portugal/i, 'Casino Portugal'],
  [/luckia/i, 'Luckia'],
  [/betseven/i, 'Betseven'],
  [/1xbet/i, '1xBet'],
  [/pokerstars/i, 'PokerStars'],
  [/goldenpark/i, 'GoldenPark'],
  [/moosh/i, 'Moosh'],
];

const num = (s: string) => Number(s.replace(',', '.'));
const isOdd = (n: number) => n >= 1.01 && n <= 1000;
const clean = (s: string) => s.replace(/\s+/g, ' ').replace(/^[•·|*\-–]\s+/, '').replace(/[•·|]+$/g, '').trim();
const logo = (name: string) => teamLogo(name) ?? knownLogo(name) ?? null;
const fold = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();

/** "Benfica - Porto 20:00" → ['Benfica', 'Porto']; null se não parecer um jogo. */
function matchOf(line: string): [string, string, string?] | null {
  const body = line
    .replace(/\s+\d{1,2}[:h]\d{2}$/, '')
    .replace(/^\d{1,2}[:h]\d{2}\s+/, '')
    .replace(/\s*\(\s*\d+\s*[-:]\s*\d+\s*\)\s*$/, ''); // resultado ao vivo "(1-0)"
  let parts = body.split(SEP);
  // "Benfica-Porto" sem espaços: só se os dois lados forem equipas conhecidas (não parte "Saint-Etienne").
  if (parts.length === 1 && /^[^-]+-[^-]+$/.test(body)) {
    const [a, b] = body.split('-').map(clean);
    if (logo(a) && logo(b)) parts = [a, b];
  }
  const ok = (t: string) => t.length >= 2 && t.length <= 40 && /\p{L}{2}/u.test(t) && !MARKET_WORD.test(t);
  // "Benfica vs Porto - Over 2.5": o que vem depois do segundo separador é o mercado.
  if (parts.length > 2) {
    const [a, b, ...rest] = parts.map(clean);
    return ok(a) && ok(b) && MARKET_WORD.test(rest.join(' ')) ? [a, b, rest.join(' - ')] : null;
  }
  if (parts.length !== 2) return null;
  const [a, b] = parts.map(clean);
  return ok(a) && ok(b) ? [a, b] : null;
}

/** Odd sozinha numa linha ("1.85", "@ 1,85"), no fim depois de @/Odd/Cota ("Over 2.5 @1.85", "Cota: 1,85") ou depois de um tab. */
function oddOf(line: string): { odd: number; rest: string } | null {
  const alone = /^(?:@|odds?|cota[cç]?[aã]?o?)?\s*:?\s*(\d{1,3}[.,]\d{1,3})$/i.exec(line);
  if (alone && isOdd(num(alone[1]))) return { odd: num(alone[1]), rest: '' };
  const tail =
    /\s*(?:@|\bodds?\b:?|\bcota[cç]?[aã]?o?\b:?)\s*(\d{1,3}[.,]\d{1,3})\s*$/i.exec(line) ??
    /(?:\t+|\s{2,})(\d{1,3}[.,]\d{2,3})\s*$/.exec(line);
  if (tail && isOdd(num(tail[1]))) return { odd: num(tail[1]), rest: clean(line.slice(0, tail.index)) };
  return null;
}

/** Traduz o mercado da casa para o nome usado na app ("Mais de 2,5 golos" → "Over 2.5"). Se não reconhecer, fica como veio. */
export function normMarket(parts: string[], home: string, away: string): string {
  const raw = parts.join(' · ');
  const t = fold(parts.join(' '));
  // "FC Porto" no jogo e "Porto" na seleção são a mesma equipa.
  const core = (s: string) => fold(s).replace(/\b(fc|sl|sc|cf|cd|ac|afc|sad|club|clube|futebol)\b/g, '').replace(/\s+/g, ' ').trim();
  const h = core(home), a = core(away);
  const teamIn = (s: string) => (h && s.includes(h) ? home : a && s.includes(a) ? away : null);
  // A seleção pode vir antes ou depois do mercado (bet365 põe "Benfica" e depois "Resultado Final").
  const isSel = (p: string) => PICK.test(p) || ['empate', 'draw', 'casa', 'fora', h, a].includes(core(p));
  const sel = core(parts.find(isSel) ?? parts[parts.length - 1] ?? '');
  const nums = t.replace(/\b(1x2|1x|x2|12)\b/g, '');
  const line = (/(\d+[.,]\d+)/.exec(nums) ?? /\b(\d+)\b/.exec(nums))?.[1]?.replace(',', '.');
  const ht = /(1\.?ª? ?parte|primeira parte|intervalo|1st half|\bht\b|1º tempo)/.test(t) ? ' HT' : '';

  // Over/Under (golos, cantos, cartões), de uma equipa ou do jogo.
  if (/handicap/.test(t)) return raw; // cada casa usa a sua notação
  const oi = t.search(/(mais de|acima de|\bover\b|\+\s?\d)/), ui = t.search(/(menos de|abaixo de|\bunder\b|-\s?\d+[.,]5)/);
  if ((oi >= 0 || ui >= 0) && line) {
    const kind = /canto|corner/.test(t) ? ' cantos' : /cart[oa]|card/.test(t) ? ' cartões' : '';
    const team = teamIn(t);
    const side = ui >= 0 && (oi < 0 || ui < oi) ? 'Under' : 'Over';
    if (team) return `${side} ${line} ${kind ? kind.trim() : 'golos'} ${team}`;
    return `${side} ${line}${kind}${ht}`;
  }
  // Ambas marcam.
  if (/ambas|both teams|btts|golo\/golo|gg\b/.test(t)) return /\b(nao|no)\b/.test(t) ? 'Ambas não marcam' : 'Ambas marcam';
  // Dupla hipótese.
  if (/dupla|duplo|hipotese|double chance|possibilidade/.test(t)) {
    const d = /\b(1x|x2|12)\b/.exec(t)?.[1]?.toUpperCase();
    if (d) return `Dupla hipótese ${d}`;
    const both = [teamIn(t), /empate|draw/.test(t) ? 'Empate' : null].filter(Boolean).join(' ou ');
    return both ? `Dupla hipótese ${both}` : raw;
  }
  // Empate anula aposta.
  if (/empate anula|draw no bet|\bdnb\b/.test(t)) {
    const team = sel === '1' ? home : sel === '2' ? away : teamIn(sel) ?? teamIn(t);
    return team ? `Empate anula ${team}` : 'Empate anula';
  }
  // Resultado final / 1X2 / vencedor.
  if (/resultado|1x2|vencedor|winner|match result|tempo regulamentar|final/.test(t) || PICK.test(sel) || sel === 'empate' || sel === 'casa' || sel === 'fora') {
    if (sel === '1' || sel === 'casa' || (h && sel.includes(h))) return `Vitória ${home}${ht}`;
    if (sel === '2' || sel === 'fora' || (a && sel.includes(a))) return `Vitória ${away}${ht}`;
    if (sel === 'x' || /^empate|^draw/.test(sel)) return `Empate${ht}`;
  }
  // Só o nome de uma equipa ("Benfica" debaixo do jogo): vitória dessa equipa.
  if (parts.length === 1 && (sel === h || sel === a)) return `Vitória ${sel === h ? home : away}`;
  if (/\bmarca\b|to score/.test(t) && teamIn(t) && !/jogador|player/.test(t)) return `${teamIn(t)} marca`;
  return raw;
}

export function parseSlip(text: string): ParsedSlip {
  const raw = text.split(/\r?\n/).map(clean).filter(Boolean);
  // Equipas em linhas separadas por uma linha só com "-", "vs" ou "x" (algumas casas copiam assim).
  const lines: string[] = [];
  for (let i = 0; i < raw.length; i++) {
    const side = (t?: string) => !!t && /\p{L}{2}/u.test(t) && !MARKET_WORD.test(t) && !/\d[.,]\d/.test(t);
    if (/^(-|–|—|vs\.?|v|x)$/i.test(raw[i]) && side(lines[lines.length - 1]) && side(raw[i + 1])) lines.push(`${lines.pop()} - ${raw[++i]}`);
    else lines.push(raw[i]);
  }

  const out: ParsedSlip = { legs: [] };
  type Cur = { pre: string[]; post: string[]; match?: [string, string]; odd?: number; live?: boolean; comp?: string };
  let cur: Cur = { pre: [], post: [] };
  let comp: string | undefined;
  let skipNumber = false;
  let stakeNext = false;

  const flush = () => {
    if (cur.match) {
      const parts = [...cur.pre, ...cur.post].filter((t) => !NOISE.test(t) && !DATE.test(t)).slice(0, 3);
      const [home, away] = cur.match;
      out.legs.push({
        competition: cur.comp,
        home,
        away,
        home_logo: logo(home),
        away_logo: logo(away),
        market: normMarket(parts, home, away),
        odd: cur.odd ?? 0,
        moment: cur.live ? 'live' : 'pre',
      });
    }
    cur = { pre: [], post: [] };
  };

  for (const line of lines) {
    const book = BOOKS.find(([re]) => re.test(line));
    if (book) {
      out.bookmaker ??= book[1];
      if (line.length < 30) continue;
    }

    // Totais do boletim: odd total, stake, ganhos. A odd total da casa não conta (calcula-se pelos jogos).
    if (/(odds?|cota[cç][aã]o|cotas)\s*(total|totais|combinada|final|acumulada)|total\s*(odds?|cota)/i.test(line)) {
      skipNumber = !/\d[.,]\d/.test(line);
      continue;
    }
    if (/(ganho|retorno|pr[eé]mio|lucro|poss[ií]ve|potencia|pagamento|b[oó]nus|freebet|aposta gr[aá]tis|imposto|payout|return)/i.test(line)) {
      skipNumber = !/\d/.test(line);
      continue;
    }
    const money = MONEY.exec(line);
    const stakeWord = /^(montante|valor|stake|apostado|total apostado|aposta total|aposta|quantia|investimento|importe|unidades)\b/i.test(line);
    if (money || stakeWord || (stakeNext && /^\d+([.,]\d{1,2})?$/.test(line))) {
      const tail = /(\d+(?:[.,]\d{1,2})?)\s*(?:€|eur)?\s*$/i.exec(line)?.[1];
      const n = money ? num(money[1] ?? money[2]) : tail ? num(tail) : 0;
      stakeNext = stakeWord && !n;
      if (n > 0 && out.stake == null) out.stake = n;
      continue;
    }
    stakeNext = false;

    if (PICK.test(line)) {
      skipNumber = false;
      if (cur.match && cur.odd != null) flush();
      (cur.match ? cur.post : cur.pre).push(line);
      continue;
    }

    const o = oddOf(line);
    if (o) {
      if (skipNumber && !o.rest) {
        skipNumber = false;
        continue;
      }
      skipNumber = false;
      if (cur.match && cur.odd != null) flush();
      if (o.rest) {
        const m = matchOf(o.rest);
        if (m && !cur.match) {
          cur.match = [m[0], m[1]];
          cur.comp = comp;
          if (m[2]) cur.post.push(m[2]);
        } else (cur.match ? cur.post : cur.pre).push(o.rest);
      }
      cur.odd = o.odd;
      continue;
    }
    skipNumber = false;

    if (LIVE.test(line)) {
      cur.live = true;
      continue;
    }
    if (DATE.test(line) || NOISE.test(line) || /^\d+([.,]\d+)?$/.test(line)) continue;

    // "Benfica - Porto: Over 2.5" na mesma linha.
    const colon = line.indexOf(':');
    const head = colon > 0 ? line.slice(0, colon) : line;
    const m = matchOf(head);
    if (m && (COMP_WORD.test(m[0]) || COMP_WORD.test(m[1]))) {
      // "Portugal - Liga Portugal": competição, não jogo.
      if (cur.match && cur.odd != null) flush();
      comp = m[1];
      if (!cur.match) cur.pre = [];
      continue;
    }
    if (m) {
      if (cur.match) flush();
      cur.match = [m[0], m[1]];
      cur.comp = comp;
      if (m[2]) cur.post.push(m[2]);
      if (colon > 0 && line.slice(colon + 1).trim()) cur.post.push(clean(line.slice(colon + 1)));
      continue;
    }
    if (COMP_WORD.test(line) && !MARKET_WORD.test(line) && line.length <= 50) {
      if (cur.match && cur.odd != null) flush();
      comp = line;
      continue;
    }
    if (cur.match && cur.odd != null) flush();
    // "Resultado Final: Benfica" → duas partes (mercado e seleção).
    const bits = colon > 0 ? [line.slice(0, colon), line.slice(colon + 1)].map(clean).filter(Boolean) : [line];
    (cur.match ? cur.post : cur.pre).push(...bits);
  }
  flush();
  return out;
}
