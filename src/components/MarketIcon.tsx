import { CardGlyph, CornerGlyph, GoalGlyph, OnGlyph } from './Glyphs';
import { Icon } from './Icon';
import { Crest } from './LogoSelect';

export type MarketKind = 'goal' | 'corner' | 'card' | 'shot' | 'result';

/** Tipo de mercado pela chave (a mesma no pré-jogo, ao vivo, jogadores e histórico). */
export function marketKind(key: string): MarketKind {
  if (/^yc-|cards/.test(key)) return 'card';
  if (/corners/.test(key)) return 'corner';
  if (/sot/.test(key)) return 'shot';
  if (/^(sc|ns)-|over|under|btts|^next_|^(any|home|away)_\d+$/.test(key)) return 'goal';
  return 'result';
}

const glyph = (kind: MarketKind, size: number) =>
  kind === 'card' ? <CardGlyph size={size} /> : kind === 'corner' ? <CornerGlyph size={size} /> : kind === 'shot' ? <OnGlyph size={size} /> : <GoalGlyph size={size} />;

/**
 * Ícone de uma aposta, para se perceber o mercado num relance: o emblema da equipa quando é dela, com o glifo
 * de golo, canto ou cartão no canto; sem equipa, só o glifo.
 */
export function MarketIcon({ k, logo, size = 'sm' }: { k: string; logo?: string | null; size?: 'sm' | 'md' }) {
  const kind = marketKind(k);
  const box = size === 'md' ? 'h-7 w-7' : 'h-5 w-5';
  if (!logo)
    return (
      <span className={`${box} grid shrink-0 place-items-center`} aria-hidden>
        {kind === 'result' ? <Icon name="swap" className={`${size === 'md' ? 'h-5 w-5' : 'h-4 w-4'} text-dim`} /> : glyph(kind, size === 'md' ? 22 : 16)}
      </span>
    );
  if (kind === 'result') return <Crest src={logo} size={size} />;
  return (
    <span className="relative shrink-0" aria-hidden>
      <Crest src={logo} size={size} />
      <span className="absolute -bottom-1 -right-1.5 grid place-items-center rounded-full bg-panel p-px">{glyph(kind, size === 'md' ? 13 : 11)}</span>
    </span>
  );
}
