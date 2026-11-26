import { useEffect, useState } from 'react';

/** Temas sazonais: só decoração (partículas, cenário de fundo, neve nos cartões). Guardado por dispositivo. */
export type ThemeChoice = 'none' | 'auto' | 'snow' | 'christmas' | 'halloween';
export type Theme = Exclude<ThemeChoice, 'auto'>;

export const THEMES: { value: ThemeChoice; label: string; hint: string }[] = [
  { value: 'none', label: 'Nenhum', hint: 'Sem decoração' },
  { value: 'auto', label: 'Automático', hint: 'Halloween no fim de outubro, Natal em dezembro, neve em janeiro e fevereiro' },
  { value: 'snow', label: 'Neve', hint: 'Flocos a cair, bonecos de neve e neve acumulada nos cartões' },
  { value: 'christmas', label: 'Natal', hint: 'Pai Natal, renas, árvore, presentes e doces' },
  { value: 'halloween', label: 'Halloween', hint: 'Abóboras, morcegos, fantasma e lua cheia' },
];

const KEY = 'stakely:theme';
const EVT = 'stakely:theme';

export function loadTheme(): ThemeChoice {
  try {
    const v = localStorage.getItem(KEY) as ThemeChoice | null;
    if (v && THEMES.some((t) => t.value === v)) return v;
  } catch {
    /* sem armazenamento */
  }
  return 'none';
}

/** O tema que se vê: "auto" escolhe pela data. */
export function resolveTheme(choice: ThemeChoice, d = new Date()): Theme {
  if (choice !== 'auto') return choice;
  const m = d.getMonth() + 1;
  const day = d.getDate();
  if ((m === 10 && day >= 20) || (m === 11 && day <= 1)) return 'halloween';
  if (m === 12 || (m === 1 && day <= 6)) return 'christmas';
  if (m === 1 || m === 2) return 'snow';
  return 'none';
}

/** Põe data-theme no <html> para o CSS (neve nos cartões, etc.). */
export function applyTheme(choice = loadTheme()) {
  const t = resolveTheme(choice);
  if (t === 'none') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = t;
}

export function saveTheme(choice: ThemeChoice) {
  try {
    localStorage.setItem(KEY, choice);
  } catch {
    /* sem armazenamento: fica só nesta sessão */
  }
  applyTheme(choice);
  window.dispatchEvent(new CustomEvent(EVT, { detail: choice }));
}

export function useTheme(): [ThemeChoice, Theme, (c: ThemeChoice) => void] {
  const [choice, setChoice] = useState<ThemeChoice>(loadTheme);
  useEffect(() => {
    const on = (e: Event) => setChoice((e as CustomEvent<ThemeChoice>).detail);
    const onStorage = (e: StorageEvent) => {
      if (e.key === KEY) {
        const c = loadTheme();
        applyTheme(c);
        setChoice(c);
      }
    };
    window.addEventListener(EVT, on);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(EVT, on);
      window.removeEventListener('storage', onStorage);
    };
  }, []);
  return [choice, resolveTheme(choice), saveTheme];
}
