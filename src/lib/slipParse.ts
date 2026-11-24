// Leitura de um boletim colado (texto copiado da casa de apostas), sem IA: procura as linhas com os jogos
// ("Casa - Fora", "Casa vs Fora", "Casa x Fora"), as odds e a stake. O que fica entre o jogo e a odd é o mercado.
// Cada casa formata o boletim à sua maneira: o resultado é um ponto de partida que o utilizador revê.
import { teamLogo } from './leagues';
import { knownLogo } from './teamLogos';
import type { BetLeg } from './types';

export interface ParsedSlip {
  legs: BetLeg[];
  stake?: number;
  bookmaker?: string;
}

const SEP = /\s+(?:-|–|—|vs\.?|v\.?|x)\s+/i;
// Lados de um "A - B" que são mercado e não equipas ("Over 2.5 - Total de golos").
const MARKET_WORD =
  /\b(over|under|mais|menos|golos?|gols?|total|totais|resultado|ambas|handicap|cantos?|cart[oõ]es|1x2|dupla|empate|marca|marcam|vencedor|intervalo|parte|odds?|sim|n[aã]o|ganhos?|retorno)\b/i;
const NOISE =
  /^(m[uú]ltipla|simples|combinada|sistema|boletim|aposta(s)?|remover|editar|partilhar|cash ?out|ver mais|detalhes|copiar|limpar|confirmar|aceitar|fechar|resolvida|pendente|ganha|perdida|em aberto|\d+\s*sele[cç][oõ]es)\b/i;
const DATE = /^(?:(hoje|amanh[aã]|ontem|seg|ter|qua|qui|sex|s[aá]b|dom)\w*\.?,?\s*)?(\d{1,2}[/.-]\d{1,2}(?:[/.-]\d{2,4})?)?\s*(\d{1,2}[:h]\d{2})?$/i;
const MONEY = /(\d+(?:[.,]\d{1,2})?)\s*€|€\s*(\d+(?:[.,]\d{1,2})?)/;
const BOOKS: [RegExp, string][] = [
  [/betano/i, 'Betano'],
  [/betclic/i, 'Betclic'],
  [/placard/i, 'Placard'],
  [/bwin/i, 'Bwin'],
  [/solverde/i, 'Solverde'],
  [/esc ?online/i, 'ESC Online'],
  [/lebull/i, 'Lebull'],
  [/betway/i, 'Betway'],
  [/bet365/i, 'bet365'],
  [/nossa ?aposta/i, 'Nossa Aposta'],
  [/casino portugal/i, 'Casino Portugal'],
  [/luckia/i, 'Luckia'],
  [/betseven/i, 'Betseven'],
  [/1xbet/i, '1xBet'],
  [/pokerstars/i, 'PokerStars'],
];

const num = (s: string) => Number(s.replace(',', '.'));
const isOdd = (n: number) => n >= 1.01 && n <= 1000;
const clean = (s: string) => s.replace(/\s+/g, ' ').replace(/[•·|]+$/g, '').trim();

/** "Benfica - Porto 20:00" → ['Benfica', 'Porto']; null se não parecer um jogo. */
function matchOf(line: string): [string, string] | null {
  const body = line.replace(/\s+\d{1,2}[:h]\d{2}$/, '').replace(/^\d{1,2}[:h]\d{2}\s+/, '');
  const parts = body.split(SEP);
  if (parts.length !== 2) return null;
  const [a, b] = parts.map(clean);
  const ok = (t: string) => t.length >= 2 && t.length <= 40 && /\p{L}{2}/u.test(t) && !MARKET_WORD.test(t);
  return ok(a) && ok(b) ? [a, b] : null;
}

/** Odd sozinha numa linha ("1.85", "@ 1,85") ou no fim depois de um @ ("Over 2.5 @1.85"). */
function oddOf(line: string): { odd: number; rest: string } | null {
  const alone = /^@?\s*(\d{1,3}[.,]\d{1,3})$/.exec(line);
  if (alone && isOdd(num(alone[1]))) return { odd: num(alone[1]), rest: '' };
  const tail = /\s*@\s*(\d{1,3}[.,]\d{1,3})\s*$/.exec(line) ?? /\t+(\d{1,3}[.,]\d{2,3})\s*$/.exec(line);
  if (tail && isOdd(num(tail[1]))) return { odd: num(tail[1]), rest: clean(line.slice(0, tail.index)) };
  return null;
}

const logo = (name: string) => teamLogo(name) ?? knownLogo(name) ?? null;

export function parseSlip(text: string): ParsedSlip {
  const lines = text
    .split(/\r?\n/)
    .map(clean)
    .filter(Boolean);
  const out: ParsedSlip = { legs: [] };
  type Cur = { pre: string[]; post: string[]; match?: [string, string]; odd?: number; live?: boolean };
  let cur: Cur = { pre: [], post: [] };
  let skipNumber = false;
  let stakeNext = false;

  const flush = () => {
    if (cur.match) {
      const market = [...cur.pre, ...cur.post].filter((t) => !NOISE.test(t)).slice(0, 2).join(' · ');
      const [home, away] = cur.match;
      out.legs.push({ home, away, home_logo: logo(home), away_logo: logo(away), market, odd: cur.odd ?? 0, moment: cur.live ? 'live' : 'pre' });
    }
    cur = { pre: [], post: [] };
  };

  for (const raw of lines) {
    const line = raw;
    const book = BOOKS.find(([re]) => re.test(line));
    if (book && !out.bookmaker) out.bookmaker = book[1];

    // Totais do boletim: odd total, stake, ganhos. A odd total da casa não conta (calcula-se pelas pernas).
    if (/odds?\s*(total|totais|combinada)/i.test(line)) {
      skipNumber = !/\d/.test(line);
      continue;
    }
    if (/(ganho|retorno|pr[eé]mio|lucro|poss[ií]ve|potencia|pagamento|b[oó]nus)/i.test(line)) {
      skipNumber = !/\d/.test(line);
      continue;
    }
    const money = MONEY.exec(line);
    const stakeWord = /^(montante|valor|stake|apostado|total apostado|aposta|quantia)\b/i.test(line);
    if (money || stakeWord || (stakeNext && /^\d+([.,]\d{1,2})?$/.test(line))) {
      const tail = /(\d+(?:[.,]\d{1,2})?)\s*$/.exec(line)?.[1];
      const n = money ? num(money[1] ?? money[2]) : tail ? num(tail) : 0;
      stakeNext = stakeWord && !n;
      if (n > 0 && out.stake == null) out.stake = n;
      continue;
    }
    stakeNext = false;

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
        if (m && !cur.match) cur.match = m;
        else (cur.match ? cur.post : cur.pre).push(o.rest);
      }
      cur.odd = o.odd;
      continue;
    }
    skipNumber = false;

    if (/^(ao vivo|live)\b/i.test(line)) {
      cur.live = true;
      continue;
    }
    if (DATE.test(line) || NOISE.test(line) || /^\d+([.,]\d+)?$/.test(line)) continue;

    // "Benfica - Porto: Over 2.5" na mesma linha.
    const colon = line.indexOf(':');
    const m = matchOf(colon > 0 ? line.slice(0, colon) : line);
    if (m) {
      if (cur.match) flush();
      cur.match = m;
      if (colon > 0 && line.slice(colon + 1).trim()) cur.post.push(clean(line.slice(colon + 1)));
      continue;
    }
    if (cur.match && cur.odd != null) flush();
    (cur.match ? cur.post : cur.pre).push(line);
  }
  flush();
  return out;
}
