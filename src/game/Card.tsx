import { useState } from 'react';
import { attrLabels, POS_NAME, RARITIES, type Pos } from './core';
import { flagOf, shortName, type Face } from './util';
import { useCutout } from './cutout';

// Cartas dos jogadores. O desenho (moldura por raridade, cantos chanfrados, brilhos) está no game.css; aqui só
// se monta a cara. As medidas são relativas à largura, por isso quem usa a carta só lhe dá a largura.

/** Silhueta para quando a API não tem foto (ou a foto não carrega). */
function Silhouette({ className }: { className: string }) {
  return (
    <svg viewBox="0 0 100 100" className={className} aria-hidden fill="currentColor">
      <circle cx="50" cy="34" r="19" />
      <path d="M12 100c2-24 18-38 38-38s36 14 38 38z" />
    </svg>
  );
}

function Photo({ src, className }: { src: string | null; className: string }) {
  const [failed, setFailed] = useState<string | null>(null);
  // Sem o fundo branco da API: enquanto o recorte não está pronto, fica o lugar vazio (nada de flash branco).
  const url = useCutout(failed === src ? null : src);
  if (!src || failed === src) return <Silhouette className={`${className} is-empty`} />;
  if (!url) return <span aria-hidden="true" className={className} />;
  return <img src={url} alt="" decoding="async" draggable={false} onError={() => setFailed(src)} className={className} />;
}

const tone = (r: number) => `gc-r${r}${r >= 2 ? ' gc-sheen' : ''}${r === 3 ? ' gc-holo' : ''}`;
export const cardLabel = (f: Face) => `${f.name}, ${f.ovr}, ${POS_NAME[f.pos]}, ${RARITIES[f.rarity].name}`;

/**
 * Carta inteira. Com `attrs`, e a partir de ~170px de largura, mostra os cinco atributos (os onzes gravados nos
 * jogos não os têm, e nas grelhas não cabem).
 */
export function PlayerCard({ face, attrs, className = '' }: { face: Face; attrs?: number[]; className?: string }) {
  const flag = flagOf(face.natCode);
  return (
    <div className={`gc-card ${tone(face.rarity)} ${className}`} role="img" aria-label={cardLabel(face)}>
      <div className="gc-in">
        <div className="gc-top">
          <span className="gc-ovr">{face.ovr}</span>
          <span className="gc-pos">{face.pos}</span>
          {flag && <img src={flag} alt="" loading="lazy" draggable={false} className="gc-meta is-flag" />}
          {face.clubLogo && <img src={face.clubLogo} alt="" loading="lazy" draggable={false} className="gc-meta" />}
        </div>
        <Photo src={face.photo} className="gc-photo" />
        <div className="gc-name">{shortName(face.name)}</div>
        {attrs && attrs.length === 5 && (
          <div className="gc-attrs">
            {attrLabels(face.pos).map(([code], i) => (
              <div key={code}>
                <b>{attrs[i]}</b>
                <span>{code}</span>
              </div>
            ))}
          </div>
        )}
        <div className="gc-foot">{RARITIES[face.rarity].name}</div>
      </div>
    </div>
  );
}

/**
 * Carta pequena para o relvado, com o emblema do clube original do jogador. `slot` é a posição do lugar no onze: quando não é a natural, aparece a natural
 * com a penalização ao lado.
 */
export function MiniCard({ face, slot, pen = 0, className = '' }: { face: Face; slot?: Pos; pen?: number; className?: string }) {
  return (
    <div className={`gc-mini gc-r${face.rarity} ${className}`}>
      <div className="gc-in">
        <span className="gc-ovr">{face.ovr}</span>
        <span className="gc-pos">{face.pos}</span>
        {/* O clube de onde o jogador veio, por baixo da posição: no teu plantel continua a ser dele. */}
        {face.clubLogo && <img src={face.clubLogo} alt="" loading="lazy" draggable={false} className="gc-club" />}
        <Photo src={face.photo} className="gc-photo" />
        <div className="gc-name">{shortName(face.name)}</div>
      </div>
      {slot && pen > 0 && (
        <span className="absolute right-[4%] top-[4%] rounded bg-loss px-[0.35em] text-[clamp(8px,15cqw,11px)] font-bold leading-[1.5] text-white" title={`Fora da posição: −${pen} de OVR`}>
          −{pen}
        </span>
      )}
    </div>
  );
}

/** Verso da carta, na abertura dos packs. `hint` faz pulsar a cor das Épicas e Lendárias antes de virar. */
export function CardBack({ hint }: { hint?: number }) {
  return (
    <div className={hint && hint >= 2 ? `gc-hint gc-hint-${hint}` : ''}>
      <div className="gc-back grid place-items-center">
        <svg viewBox="0 0 100 100" className="relative w-[46%] text-amber/70" aria-hidden>
          <Mark />
        </svg>
      </div>
    </div>
  );
}

/** Marca do Craques (estrela dentro de um escudo): no verso das cartas e nos packs. */
export function Mark() {
  return (
    <>
      <path d="M50 6 L86 18 V48 C86 72 70 86 50 94 C30 86 14 72 14 48 V18 Z" fill="none" stroke="currentColor" strokeWidth="5" strokeLinejoin="round" />
      <path d="M50 28 L56.5 42 L72 43.6 L60.4 54 L63.8 69 L50 61.2 L36.2 69 L39.6 54 L28 43.6 L43.5 42 Z" fill="currentColor" />
    </>
  );
}
