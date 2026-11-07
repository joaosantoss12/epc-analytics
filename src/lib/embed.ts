/** Prefixo do nome dos iframes do ecrã dividido. */
export const PANE_NAME = 'stakely-pane';

/** Esta janela é uma das páginas do ecrã dividido (layout sem barra lateral nem navegação). */
export const EMBED = typeof window !== 'undefined' && window.self !== window.top && window.name.startsWith(PANE_NAME);
