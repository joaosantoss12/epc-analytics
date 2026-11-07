import { useEffect } from 'react';

let locks = 0;
let saved = { overflow: '', paddingRight: '' };

/** Bloqueia o scroll da página por trás enquanto o componente está montado (conta modais abertos uns sobre os outros). */
export function useScrollLock() {
  useEffect(() => {
    const body = document.body;
    if (locks++ === 0) {
      saved = { overflow: body.style.overflow, paddingRight: body.style.paddingRight };
      // Compensa a barra de scroll que desaparece, para o conteúdo não saltar para o lado.
      const bar = window.innerWidth - document.documentElement.clientWidth;
      body.style.overflow = 'hidden';
      if (bar > 0) body.style.paddingRight = `${bar}px`;
    }
    return () => {
      if (--locks === 0) Object.assign(body.style, saved);
    };
  }, []);
}
