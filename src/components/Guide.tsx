// Peças do guia com capturas (Início e página PRO). As capturas usam dados fictícios e vivem em public/guide.

export type Shot = { src: string; alt: string; h?: number };
export const shot = (name: string, alt: string, h = 800): Shot => ({ src: `/guide/${name}.webp`, alt, h });

export function Figure({ s }: { s: Shot }) {
  return (
    <figure className="overflow-hidden rounded-xl border border-line bg-ink">
      <a href={s.src} target="_blank" rel="noreferrer" title="Abrir imagem em tamanho real">
        <img src={s.src} alt={s.alt} width={1040} height={s.h} loading="lazy" decoding="async" className="block h-auto w-full" />
      </a>
      <figcaption className="border-t border-line px-3 py-2 text-xs text-dim">{s.alt}</figcaption>
    </figure>
  );
}

export function Steps({ steps }: { steps: string[] }) {
  return (
    <ol className="space-y-2">
      {steps.map((t, i) => (
        <li key={i} className="flex gap-3 text-sm leading-relaxed text-sub">
          <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-amber-soft text-xs font-bold text-amber">{i + 1}</span>
          <span>{t}</span>
        </li>
      ))}
    </ol>
  );
}
