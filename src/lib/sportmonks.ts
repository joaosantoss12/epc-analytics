// Sportmonks (pelo nosso servidor, sem gastar a quota da API-Football): posição da bola a cada ~5 s, tendências
// minuto a minuto, relato, cantos com minuto e onzes prováveis. Só cobre as 30 ligas do plano.
import { football, kickoffAt, type Fixture, type Lineup } from './football';

type Side = 'h' | 'a';
export interface SmTeam {
  name: string;
  color?: string;
  formation?: string;
  logo?: string;
}
export interface SmMatch {
  id: number;
  state: string;
  phase: 'pre' | 'live' | 'post';
  home: SmTeam;
  away: SmTeam;
  periods: { n: number; started: number | null; ended: number | null; added: number | null; ticking: boolean; min: number | null; sec: number | null }[];
  /** [parte, segundos no relógio, x, y]; x e y de 0 a 1, a casa ataca sempre para x = 1. */
  ball: [number, number, number, number][];
  /** chave (da, att, sh, on, off, cor, pos, bc, fouls) → lado → [parte, minuto, valor acumulado]. */
  trends: Record<string, Record<Side, [number, number, number][]>>;
  timeline: { m: number; x: number; s: Side; t: 'corner' | 'on' | 'off' | 'offside'; who?: string }[];
  events: { m: number; x: number; s: Side; t: number; who?: string; who2?: string; info?: string; res?: string }[];
  comments: { m: number | null; x: number | null; text: string; goal: boolean; imp: boolean }[];
  stats: Record<number, { h?: number; a?: number }>;
  predicted: { s: Side; name: string; num: number | null; grid: string | null }[];
  attendance?: number;
}

/** Pedido do jogo na Sportmonks (mesmos parâmetros em todo o lado, para partilhar a cache). */
export const smMatch = (f: Fixture, fresh = false) =>
  football<SmMatch>('sm/match', { fixture: f.fixture.id, ts: kickoffAt(f), home: f.teams.home.name, away: f.teams.away.name, league: f.league.id }, { fresh });

// --- Relógio --------------------------------------------------------------------------------------

/** Minuto como se mostra ("45'+3", "67'") a partir da parte e dos segundos do relógio da Sportmonks. */
export function clockLabel(part: number, sec: number) {
  const m = Math.floor(sec / 60) + 1;
  const end = part === 1 ? 45 : part === 2 ? 90 : part === 3 ? 105 : 120;
  return m > end ? `${end}'+${m - end}` : `${m}'`;
}

// --- Tendências → valores por minuto --------------------------------------------------------------

/** Último valor acumulado de uma tendência (ex.: total de ataques perigosos). */
export function trendTotal(d: SmMatch, key: string, s: Side) {
  const list = d.trends[key]?.[s];
  return list?.length ? list[list.length - 1][2] : null;
}

/** Valor acumulado de uma tendência até à parte `p`, minuto `m` (para o replay). */
export function trendAt(d: SmMatch, key: string, s: Side, p: number, m: number) {
  let v: number | null = null;
  for (const [tp, tm, tv] of d.trends[key]?.[s] ?? []) {
    if (tp > p || (tp === p && tm > m)) break;
    v = tv;
  }
  return v;
}

export interface MinuteBar {
  /** Índice no eixo (minutos jogados, descontos incluídos) e etiqueta. */
  label: string;
  part: number;
  /** Minuto no relógio da parte (46, 47… nos descontos da 1ª parte). */
  m: number;
  h: number;
  a: number;
}

/**
 * Quantos de `key` (ex.: ataques perigosos) cada equipa fez em cada minuto, por ordem de jogo. Os descontos da 1ª
 * parte (46', 47'… na parte 1) ficam antes do início da 2ª.
 */
export function perMinute(d: SmMatch, key: string): MinuteBar[] {
  const t = d.trends[key];
  if (!t) return [];
  const slots = new Map<string, MinuteBar>();
  const keyOf = (p: number, m: number) => `${p}:${m}`;
  const all = [...t.h.map((r) => [...r, 0] as const), ...t.a.map((r) => [...r, 1] as const)].sort((x, y) => x[0] - y[0] || x[1] - y[1]);
  // Garante todos os minutos de cada parte (mesmo sem nada), do primeiro ao último com dados.
  const parts = new Map<number, [number, number]>();
  // A bola diz até onde a parte foi (as tendências param no último minuto com algo a registar).
  const ballEnd = new Map<number, number>();
  for (const [p, sec] of d.ball) ballEnd.set(p, Math.max(ballEnd.get(p) ?? 0, Math.floor(sec / 60) + 1));
  for (const [p, m] of [...all.map((r) => [r[0], r[1]] as const), ...ballEnd]) {
    const r = parts.get(p);
    parts.set(p, r ? [Math.min(r[0], m), Math.max(r[1], m)] : [m, m]);
  }
  const start = (p: number) => (p === 1 ? 1 : p === 2 ? 46 : p === 3 ? 91 : 106);
  const end = (p: number) => (p === 1 ? 45 : p === 2 ? 90 : p === 3 ? 105 : 120);
  for (const [p, [, hi]] of [...parts].sort((x, y) => x[0] - y[0]))
    for (let m = start(p); m <= Math.max(hi, start(p)); m++)
      slots.set(keyOf(p, m), { label: m > end(p) ? `${end(p)}'+${m - end(p)}` : `${m}'`, part: p, m, h: 0, a: 0 });
  for (const s of ['h', 'a'] as Side[]) {
    let prev = 0;
    for (const [p, m, v] of [...t[s]].sort((x, y) => x[0] - y[0] || x[1] - y[1])) {
      const slot = slots.get(keyOf(p, m));
      if (slot) slot[s] += Math.max(0, v - prev);
      prev = Math.max(prev, v);
    }
  }
  return [...slots.values()];
}

// --- Onze provável no formato da API-Football (para reutilizar o campo) ---------------------------

const hex = (c?: string) => (c && /^#[0-9a-f]{6}$/i.test(c) ? c.slice(1) : null);
/** Número legível por cima da cor da camisola. */
function ink(c: string) {
  const n = parseInt(c, 16);
  const l = (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
  return l > 0.6 ? '0B0F1A' : 'FFFFFF';
}

export function predictedLineups(d: SmMatch, f: Fixture): [Lineup, Lineup] | null {
  const build = (s: Side): Lineup | null => {
    const xi = d.predicted.filter((p) => p.s === s);
    if (xi.length < 11) return null;
    const team = s === 'h' ? d.home : d.away;
    const rows = new Map<number, number>();
    for (const p of xi) {
      const r = Number(p.grid?.split(':')[0]);
      if (r) rows.set(r, (rows.get(r) ?? 0) + 1);
    }
    const formation =
      team.formation ??
      [...rows]
        .sort((a, b) => a[0] - b[0])
        .slice(1)
        .map(([, n]) => n)
        .join('-');
    const c = hex(team.color);
    const kit = c ? { primary: c, number: ink(c), border: c } : null;
    return {
      team: { ...(s === 'h' ? f.teams.home : f.teams.away), colors: kit ? { player: kit, goalkeeper: { primary: '1F2937', number: 'FFFFFF', border: '1F2937' } } : null },
      formation,
      startXI: xi.map((p) => ({ player: { name: p.name, number: p.num ?? 0, pos: p.grid?.startsWith('1:') ? 'G' : '', grid: p.grid } })),
    };
  };
  const h = build('h');
  const a = build('a');
  return h && a ? [h, a] : null;
}

// --- Relato em português --------------------------------------------------------------------------

export type CommentKind = 'goal' | 'yellow' | 'red' | 'corner' | 'sub' | 'shot' | 'foul' | 'offside' | 'var' | 'info';

const WHERE: Record<string, string> = {
  'defensive half': 'no meio-campo defensivo',
  'attacking half': 'no meio-campo ofensivo',
  'right wing': 'na ala direita',
  'left wing': 'na ala esquerda',
};

/** Jogador e equipa no início de uma frase: "X from Y", "X of Y", "X (Y)", "X's … for Y". */
function who(t: string): { p?: string; team?: string } {
  // "X's left-footed shot … for Y is blocked": o possessivo vem antes de qualquer "from"/"of".
  const own = /^(.+?)'s /.exec(t);
  const by = /^(.+?)(?: from | of | \()(.+?)(?:\)|'s| has| had| takes| took| misses| attempts| is| with|,|\.)/.exec(t);
  if (own && (!by || own[1].length < by[1].length)) return { p: own[1], team: / for (.+?) (?:is|was|goes|went|hits)/.exec(t)?.[1] };
  if (by) return { p: by[1], team: by[2] };
  const m = /^(.+?)(?: attempts| misses| has| takes)/.exec(t);
  return m ? { p: m[1] } : {};
}
const named = (x: { p?: string; team?: string }) => (x.p ? `${x.p}${x.team ? ` (${x.team})` : ''}` : x.team ? `o ${x.team}` : '');

function shot(text: string) {
  const t = text.replace(/^Attempt (?:blocked|saved|missed)(?: by)?\.?\s*/i, '');
  const kind = /\b(post|crossbar|bar|woodwork)\b/i.test(text)
    ? 'ao ferro'
    : /blocked/i.test(text)
      ? 'bloqueado'
      : /sav(e|ed|es)\b/i.test(text)
        ? 'defendido'
        : 'para fora';
  const body = /header|headed/i.test(text) ? 'de cabeça' : /right-foot/i.test(text) ? 'com o pé direito' : /left-foot/i.test(text) ? 'com o pé esquerdo' : '';
  const place = /outside the box/i.test(text)
    ? 'de fora da área'
    : /six-yard box/i.test(text)
      ? 'na pequena área'
      : /very close range/i.test(text)
        ? 'muito perto da baliza'
        : /box/i.test(text)
          ? 'dentro da área'
          : '';
  const w = who(t);
  const assist = /(?:assisted by|assist(?:ance)? from) ([^.,']+?)(?:'s|\.|,| with| after)/i.exec(text)?.[1] ?? /([^.]+?) provided the assist/i.exec(text)?.[1]?.split('. ').pop();
  const how = [body, place].filter(Boolean).join(' ');
  return `Remate ${kind}${w.p ? ` de ${named(w)}` : ''}${how ? `, ${how}` : ''}.${assist ? ` Assistência de ${assist.trim()}.` : ''}`;
}

/** Frase em português e o tipo de lance. Sem padrão conhecido, fica o texto original (inglês). */
export function ptComment(text: string): { text: string; kind: CommentKind; pt: boolean } {
  const t = text.trim();
  const ok = (s: string, kind: CommentKind) => ({ text: s, kind, pt: true });
  let m: RegExpExecArray | null;

  if (/^Goal!/i.test(t)) {
    const score = /(\d+-\d+)/.exec(t)?.[1];
    const scorer = /([A-ZÀ-Ý][^.!]*?) scores/.exec(t)?.[1]?.split(/ as | after | and /).pop();
    const assist = /assisted by ([^,.]+?)(?: with|,|\.|$)/.exec(t)?.[1];
    const var_ = /VAR/.test(t) ? ' Confirmado pelo VAR.' : '';
    return ok(`Golo!${scorer ? ` ${scorer} marca` : ''}${score ? ` (${score})` : ''}.${assist ? ` Assistência de ${assist}.` : ''}${var_}`, 'goal');
  }
  if (/own goal/i.test(t)) return ok(`Autogolo${(m = /by ([^,.]+)/i.exec(t)) ? ` de ${m[1]}` : ''}.`, 'goal');
  if (/^First half begins/i.test(t)) return ok('Começa a primeira parte.', 'info');
  if ((m = /^The (first|second) half (begins|ends)(?: with (.+?) leading (.+?) (\d+-\d+))?/i.exec(t)))
    return ok(
      `${m[2].toLowerCase() === 'begins' ? 'Começa' : 'Termina'} a ${m[1].toLowerCase() === 'first' ? 'primeira' : 'segunda'} parte${m[3] ? `, com o ${m[3]} a vencer o ${m[4]} por ${m[5]}` : /level|draw|tied/i.test(t) ? ', empatado' : ''}.`,
      'info',
    );
  if ((m = /^The match ends with (.+?) winning (\d+-\d+) against (.+?)\.?$/i.exec(t))) return ok(`Fim do jogo: o ${m[1]} vence o ${m[3]} por ${m[2]}.`, 'info');
  if (/^The match ends/i.test(t)) return ok(`Fim do jogo${(m = /(\d+-\d+)/.exec(t)) ? ` (${m[1]})` : ''}.`, 'info');
  if ((m = /(\d+) minutes? of added time/i.exec(t))) return ok(`O quarto árbitro indica ${m[1]} minuto${m[1] === '1' ? '' : 's'} de descontos.`, 'info');
  if (/^VAR/i.test(t)) return ok(`VAR: ${/upgraded card/i.test(t) ? 'o cartão passa a vermelho' : /cancel|overturn|disallow/i.test(t) ? 'decisão revertida' : 'lance em revisão'}${(m = /for (.+?)(?: of| from|\.)/i.exec(t)) ? ` (${m[1]})` : ''}.`, 'var');
  if (/yellow card/i.test(t)) {
    m = /^(?:Yellow card shown to )?(.+?)(?: (?:of|from) (.+?))? (?:receives|is shown|gets)/i.exec(t) ?? /^Yellow card shown to (.+?)(?: (?:of|from) (.+?))?\.$/i.exec(t);
    return ok(`Cartão amarelo${m ? ` para ${named({ p: m[1], team: m[2] })}` : ''}.`, 'yellow');
  }
  if (/red card/i.test(t)) {
    m = /^(?:Red card shown to )?(.+?)(?: (?:of|from) (.+?))? (?:receives|is shown|gets)/i.exec(t) ?? /^Red card shown to (.+?)(?: (?:of|from) (.+?))?\.$/i.exec(t);
    return ok(`Cartão vermelho${m ? ` para ${named({ p: m[1], team: m[2] })}` : ''}.`, 'red');
  }
  if ((m = /^Substitution(?: for (.+?))?: (.+?) (?:comes on|replaces|on) for (.+?)\.?$/i.exec(t)))
    return ok(`Substituição${m[1] ? ` no ${m[1]}` : ''}: entra ${m[2]}, sai ${m[3]}.`, 'sub');
  if (/(?:wins?|awarded|earns?) a corner|^Corner awarded/i.test(t)) {
    m = /^(.+?) (?:wins?|is awarded|are awarded|earns?) a corner/i.exec(t) ?? /^Corner awarded to (.+?)(?: after|\.)/i.exec(t);
    return ok(`Canto${m ? ` para o ${m[1]}` : ''}.`, 'corner');
  }
  if (/offside/i.test(t)) {
    m = /^(.+?) (?:of|from) (.+?) (?:is|was) (?:caught )?offside/i.exec(t);
    return ok(`Fora de jogo${m ? ` de ${named({ p: m[1], team: m[2] })}` : ''}.`, 'offside');
  }
  if ((m = /^(.+?) (?:from|of) (.+?) wins a free kick (?:in the |on the )?(defensive half|attacking half|right wing|left wing)/i.exec(t)))
    return ok(`${m[1]} (${m[2]}) sofre falta ${WHERE[m[3].toLowerCase()]}.`, 'foul');
  if ((m = /^Foul committed by (.+?) (?:of|from) (.+?)\.?$/i.exec(t)) || (m = /^(.+?) (?:of|from) (.+?) commits a foul/i.exec(t)) || (m = /^(.+?) commits a foul for (.+?)\.?$/i.exec(t)))
    return ok(`Falta de ${named({ p: m[1], team: m[2] })}.`, 'foul');
  if (/hand ?ball/i.test(t)) return ok(`Mão na bola${(m = /^(.+?) (?:of|from) (.+?) /i.exec(t)) ? ` de ${named({ p: m[1], team: m[2] })}` : ''}.`, 'foul');
  if ((m = /delayed due to an injury to (.+?)(?: (?:from|of) (.+?))?\.?$/i.exec(t))) return ok(`Jogo parado: ${named({ p: m[1], team: m[2] })} está lesionado.`, 'info');
  if (/^Delay is over|^The match resumes|ready to continue/i.test(t)) return ok('O jogo recomeça.', 'info');
  if (/penalty/i.test(t) && /(saved|miss)/i.test(t)) return ok(`Penálti falhado${(m = /^(.+?) (?:of|from) /i.exec(t)) ? ` por ${m[1]}` : ''}.`, 'shot');
  if (/penalty/i.test(t)) return ok(`Penálti${(m = /for (.+?)[.,]/i.exec(t)) ? ` a favor do ${m[1]}` : ''}.`, 'info');
  if (/shot|header|attempt/i.test(t)) return ok(shot(t), 'shot');
  return { text: t, kind: 'info', pt: false };
}
