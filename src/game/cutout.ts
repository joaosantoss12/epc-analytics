import { useEffect, useState } from 'react';

// Recorte do fundo branco das fotos dos jogadores (vêm da API em 150×150, sempre sobre branco). Um enchimento a
// partir das bordas que só avança por pixels claros e quase sem cor, e cada vez mais devagar perto da camisola, para
// não comer camisolas brancas. Corre uma vez por foto e fica em memória durante a sessão; se a foto não deixar ler
// os pixels (CORS) ou algo falhar, fica a original.

const cache = new Map<string, Promise<string>>();
let running = 0;
const queue: (() => void)[] = [];
/** No máximo 4 de cada vez, para uma coleção cheia não engasgar a página. */
const MAX = 4;

function slot(): Promise<void> {
  if (running < MAX) {
    running++;
    return Promise.resolve();
  }
  return new Promise((ok) => queue.push(ok));
}
function release() {
  const next = queue.shift();
  if (next) next();
  else running--;
}

function load(src: string): Promise<HTMLImageElement> {
  return new Promise((ok, fail) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.decoding = 'async';
    img.onload = () => ok(img);
    img.onerror = fail;
    img.src = src;
  });
}

/** Tira o fundo a uma imagem já carregada; devolve null se não houver fundo branco para tirar. */
function cut(img: HTMLImageElement): HTMLCanvasElement | null {
  const w = img.naturalWidth;
  const h = img.naturalHeight;
  if (!w || !h || w > 600 || h > 600) return null;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(img, 0, 0);
  const data = ctx.getImageData(0, 0, w, h);
  const px = data.data;
  const n = w * h;
  const mn = new Uint8Array(n);
  const light = new Uint8Array(n);
  // A parte de baixo (ombros e camisola) só aceita branco quase puro.
  const lowFrom = Math.floor(h * 0.6);
  for (let i = 0; i < n; i++) {
    const r = px[i * 4];
    const g = px[i * 4 + 1];
    const b = px[i * 4 + 2];
    const lo = Math.min(r, g, b);
    const hi = Math.max(r, g, b);
    mn[i] = lo;
    light[i] = lo >= 200 && hi - lo <= 18 && (i / w < lowFrom || lo >= 225) ? 1 : 0;
  }
  const done = new Uint8Array(n);
  const stack: number[] = [];
  const seed = (i: number) => {
    if (!done[i] && light[i] && mn[i] >= 236) {
      done[i] = 1;
      stack.push(i);
    }
  };
  for (let x = 0; x < w; x++) seed(x);
  for (let y = 0; y < h; y++) {
    seed(y * w);
    seed(y * w + w - 1);
  }
  if (!stack.length) return null;
  const diff = (a: number, b: number) =>
    Math.max(Math.abs(px[a * 4] - px[b * 4]), Math.abs(px[a * 4 + 1] - px[b * 4 + 1]), Math.abs(px[a * 4 + 2] - px[b * 4 + 2]));
  while (stack.length) {
    const i = stack.pop()!;
    const x = i % w;
    const step = i / w >= lowFrom ? 2 : 7;
    const visit = (j: number) => {
      if (!done[j] && light[j] && diff(i, j) <= step) {
        done[j] = 1;
        stack.push(j);
      }
    };
    if (x > 0) visit(i - 1);
    if (x < w - 1) visit(i + 1);
    if (i >= w) visit(i - w);
    if (i < n - w) visit(i + w);
  }
  for (let i = 0; i < n; i++) {
    if (done[i]) {
      px[i * 4 + 3] = 0;
      continue;
    }
    // Contorno: os pixels claros encostados ao fundo ficam meio transparentes, sem auréola branca.
    const x = i % w;
    const edge = (x > 0 && done[i - 1]) || (x < w - 1 && done[i + 1]) || (i >= w && done[i - w]) || (i < n - w && done[i + w]);
    if (edge) px[i * 4 + 3] = Math.round(Math.max(Math.min(Math.max((250 - mn[i]) / 70, 0), 1) * 255, 40));
  }
  ctx.putImageData(data, 0, 0);
  return canvas;
}

function cutout(src: string): Promise<string> {
  let p = cache.get(src);
  if (!p) {
    p = (async () => {
      await slot();
      try {
        const canvas = cut(await load(src));
        if (!canvas) return src;
        const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, 'image/png'));
        return blob ? URL.createObjectURL(blob) : src;
      } catch {
        return src;
      } finally {
        release();
      }
    })();
    cache.set(src, p);
  }
  return p;
}

/** A foto sem fundo (ou a original, se não der). `null` enquanto ainda está a ser preparada. */
export function useCutout(src: string | null): string | null {
  const [out, setOut] = useState<{ src: string; url: string } | null>(null);
  useEffect(() => {
    if (!src) return;
    let alive = true;
    void cutout(src).then((url) => alive && setOut({ src, url }));
    return () => {
      alive = false;
    };
  }, [src]);
  return src && out?.src === src ? out.url : null;
}
