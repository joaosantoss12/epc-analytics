// Definições da Previsão (neste dispositivo): que tips passam e como se escolhe a Previsão #1.
import { useSyncExternalStore } from 'react';

export interface TipPrefs {
  /** Odd mínima (a da casa ou, sem ela, a justa). */
  minOdd: number;
  /** Probabilidade mínima. */
  minProb: number;
  /** Confiança mínima do motor (0–100; 0 = qualquer). Jogadores não têm confiança e não contam. */
  minConf: number;
  /**
   * Conta o valor (odd da casa vs odd justa do modelo) ao escolher. Só pesa nos mercados que a casa cota:
   * sem odds para todos, a comparação fica desigual, e desligado escolhe só pela probabilidade comprovada.
   */
  value: boolean;
  /** Procura odds altas (marcadores, cartões, linhas altas) com alguma confiança. */
  hardcore: boolean;
}

export const DEFAULT_PREFS: TipPrefs = { minOdd: 1.2, minProb: 0.5, minConf: 0, value: true, hardcore: false };
export const MIN_ODDS = [1.2, 1.4, 1.6, 1.8, 2];
export const MIN_PROBS = [0.35, 0.5, 0.6, 0.7];
/** 58 e 72 são onde a confiança passa a média e a alta. */
export const MIN_CONFS = [0, 58, 65, 72];
/** Modo hardcore: odd mínima e probabilidade mínima próprias (odd alta, mas ainda com hipótese real). */
export const HARDCORE = { minOdd: 2.5, minProb: 0.25 };

const KEY = 'stakely_tipprefs';
let prefs: TipPrefs = load();
const subs = new Set<() => void>();

function load(): TipPrefs {
  try {
    return { ...DEFAULT_PREFS, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') };
  } catch {
    return DEFAULT_PREFS;
  }
}

export function setTipPrefs(patch: Partial<TipPrefs>) {
  prefs = { ...prefs, ...patch };
  try {
    localStorage.setItem(KEY, JSON.stringify(prefs));
  } catch {
    /* sem storage: fica só nesta sessão */
  }
  subs.forEach((f) => f());
}

export function useTipPrefs(): TipPrefs {
  return useSyncExternalStore(
    (f) => (subs.add(f), () => subs.delete(f)),
    () => prefs,
  );
}

/** Limites da aposta hardcore (a odd mínima escolhida conta se for maior). */
export const hardcoreLimits = (p: TipPrefs) => ({ minOdd: Math.max(p.minOdd, HARDCORE.minOdd), minProb: HARDCORE.minProb });

export const isDefault = (p: TipPrefs) => (Object.keys(DEFAULT_PREFS) as (keyof TipPrefs)[]).every((k) => p[k] === DEFAULT_PREFS[k]);
