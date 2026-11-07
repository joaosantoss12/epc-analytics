import { useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import { rate, type Formation, type Style, type TeamRating } from './core';
import type { Card } from './core';
import type { Squad } from './api';

// Separadores do Craques (ficam no endereço, em ?v=, para o botão de voltar e os links funcionarem) e o onze
// guardado tal como os ecrãs o veem.

export const TABS = ['inicio', 'loja', 'plantel', 'colecao', 'jogar', 'ranking'] as const;
export type Tab = (typeof TABS)[number];

export function useTab(): [Tab, (t: Tab) => void] {
  const [params, setParams] = useSearchParams();
  const v = params.get('v');
  const tab: Tab = (TABS as readonly string[]).includes(v ?? '') ? (v as Tab) : 'inicio';
  const go = useCallback(
    (t: Tab) => {
      setParams(
        (p) => {
          const n = new URLSearchParams(p);
          if (t === 'inicio') n.delete('v');
          else n.set('v', t);
          return n;
        },
        { replace: false },
      );
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    [setParams],
  );
  return [tab, go];
}

/** Força do onze guardado, com as cartas que ainda existem (as vendidas ficam como lugares vazios). */
export function savedRating(squad: Squad | undefined, cardById: Map<number, Card>, style?: Style): { formation: Formation; style: Style; rating: TeamRating } {
  const formation = squad?.formation ?? '4-4-2';
  const st = style ?? squad?.style ?? 'posse';
  const players = Array.from({ length: 11 }, (_, i) => {
    const id = squad?.slots?.[i];
    return (typeof id === 'number' && cardById.get(id)?.p) || null;
  });
  return { formation, style: st, rating: rate({ formation, style: st, players }) };
}
