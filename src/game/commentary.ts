import type { MatchEvent } from './core';
import type { Snap } from './api';
import { shortName } from './util';

// Relato do jogo a partir dos eventos da simulação. As frases variam de evento para evento, mas de forma
// determinística (o mesmo jogo, revisto, conta-se sempre igual). Os nomes das equipas vão sem artigo: "o Benfica"
// funciona, "o Os Canecos FC" não.

export interface Line {
  /** Índice do evento em `res.events`. */
  i: number;
  ev: MatchEvent;
  text: string;
  /** Para o ícone e a cor da linha. */
  kind: 'goal' | 'chance' | 'save' | 'yellow' | 'red' | 'whistle';
}

/** "45+2'" ou "67'". */
export const minute = (e: Pick<MatchEvent, 'm' | 'x'>) => (e.x ? `${e.m}+${e.x}'` : `${e.m}'`);

function pick(list: string[], seed: number) {
  return list[Math.abs(seed) % list.length];
}
function hash(e: MatchEvent, i: number) {
  let h = 2166136261 ^ i;
  for (const v of [e.m, e.x ?? 0, e.t.length, e.p ?? 7, e.s ?? 3, Math.round((e.xg ?? 0) * 100)]) h = Math.imul(h ^ v, 16777619);
  return h >>> 0;
}

const GOAL = [
  'GOLO {t}! {p} não perdoa e faz {sc}.',
  'GOLO {t}! Remate de {p}, a bola só para nas redes. {sc}.',
  'GOLO {t}! {p} aparece no sítio certo e marca. {sc}.',
  'GOLO {t}! Que finalização de {p}! {sc}.',
  'GOLO {t}! {p} engana o guarda-redes com calma. {sc}.',
];
const GOAL_BIG = ['GOLAÇO {t}! {p} tira um coelho da cartola: de onde ninguém esperava. {sc}.', 'GOLAÇO {t}! {p} inventa um golo do nada. {sc}.'];
const ASSIST = [' Passe de {a}.', ' Assistência de {a}.', ' {a} serviu na perfeição.', ' Jogada de {a}.'];
const CHANCE = [
  'Que ocasião para {t}! {p} atira ao lado com a baliza à mercê.',
  '{p} ({t}) isolado… e a bola passa a rasar o poste!',
  'Grande perigo de {t}: {p} remata por cima, por pouco.',
  'Ui! {p} acerta na barra! {t} esteve tão perto.',
  '{t} carrega: {p} cabeceia, a bola sai a centímetros.',
];
const SAVE = [
  'Defesa de {g}! Tirou o golo a {p} ({t}).',
  '{p} remata forte, {g} voa e põe a bola a canto.',
  '{t} perto do golo: {p} obriga {g} a uma grande defesa.',
  'Remate de {p} à figura de {g}, que segura sem problemas.',
  'Mancha de {g}! {p} ficou com as mãos na cabeça.',
];
const YELLOW = ['Amarelo para {p} ({t}), por uma entrada fora de tempo.', '{p} ({t}) vê o amarelo: falta tática.', 'Cartão amarelo a {p} ({t}) por protestos.', 'Amarelo a {p} ({t}), que travou o contra-ataque em falta.'];
const SECOND = ['Segundo amarelo para {p}! {t} fica reduzido a dez.', '{p} volta a fazer falta e vê o vermelho: {t} com menos um.'];
const RED = ['VERMELHO direto para {p}! {t} fica com dez.', 'Entrada duríssima de {p}: expulso! {t} joga reduzido.'];
const KICK = ['Apita o árbitro: começa o jogo entre {h} e {a}!', 'Está a rolar a bola! {h} contra {a}.'];

function fill(tpl: string, v: Record<string, string>) {
  return tpl.replace(/\{(\w+)\}/g, (_, k: string) => v[k] ?? '');
}

/** Todas as linhas do relato, por ordem. O nome de cada jogador sai do onze gravado no próprio jogo. */
export function commentary(events: MatchEvent[], names: [string, string], sides: [Snap, Snap]): Line[] {
  const who = (s: 0 | 1 | undefined, slot: number | undefined) => {
    if (s == null || slot == null) return null;
    const p = sides[s].ps[slot];
    return p ? shortName(p.n) : null;
  };
  const yellows = new Set<string>();
  const out: Line[] = [];
  events.forEach((e, i) => {
    const h = hash(e, i);
    const t = e.s != null ? names[e.s] : '';
    const p = who(e.s, e.p) ?? `um jogador ${t ? `de ${t}` : ''}`.trim();
    const sc = e.sc ? `${e.sc[0]}–${e.sc[1]}` : '';
    switch (e.t) {
      case 'kick':
        out.push({ i, ev: e, kind: 'whistle', text: fill(pick(KICK, h), { h: names[0], a: names[1] }) });
        break;
      case 'goal': {
        const base = fill(pick((e.xg ?? 1) < 0.06 ? GOAL_BIG : GOAL, h), { t: `(${t})`, p, sc });
        const a = who(e.s, e.a);
        out.push({ i, ev: e, kind: 'goal', text: base + (a ? fill(pick(ASSIST, h >>> 3), { a }) : '') });
        break;
      }
      case 'chance':
        out.push({ i, ev: e, kind: 'chance', text: fill(pick(CHANCE, h), { t, p }) });
        break;
      case 'save': {
        const g = e.s != null ? who((1 - e.s) as 0 | 1, 0) ?? 'o guarda-redes' : 'o guarda-redes';
        out.push({ i, ev: e, kind: 'save', text: fill(pick(SAVE, h), { t, p, g }) });
        break;
      }
      case 'yellow':
        yellows.add(`${e.s}:${e.p}`);
        out.push({ i, ev: e, kind: 'yellow', text: fill(pick(YELLOW, h), { t, p }) });
        break;
      case 'red': {
        const second = yellows.has(`${e.s}:${e.p}`);
        out.push({ i, ev: e, kind: 'red', text: fill(pick(second ? SECOND : RED, h), { t, p }) });
        break;
      }
      case 'ht':
        out.push({ i, ev: e, kind: 'whistle', text: `Intervalo: ${names[0]} ${sc} ${names[1]}.` });
        break;
      case 'ft': {
        const [a, b] = e.sc ?? [0, 0];
        const end = a === b ? (a === 0 ? 'Nulo, sem golos.' : 'Tudo empatado.') : `Vitória de ${names[a > b ? 0 : 1]}.`;
        out.push({ i, ev: e, kind: 'whistle', text: `Fim do jogo: ${names[0]} ${sc} ${names[1]}. ${end}` });
        break;
      }
    }
  });
  return out;
}
