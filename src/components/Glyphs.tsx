import type { ReactNode } from 'react';

// Glifos dos lances em vetor (não emoji): cada um tem forma própria (não depende só da cor), nítidos a qualquer
// tamanho e iguais no momentum, na lista de eventos e no campo dos onzes.

const G = ({ size, children }: { size: number; children: ReactNode }) => (
  <svg viewBox="0 0 16 16" width={size} height={size} className="block shrink-0 overflow-visible" aria-hidden>
    {children}
  </svg>
);

export const GoalGlyph = ({ size = 15 }: { size?: number }) => (
  <G size={size}>
    <circle cx="8" cy="8" r="7.2" fill="#F2F4F8" stroke="#2BD47D" strokeWidth="1.6" />
    <path d="m8 4.6 3 2.2-1.15 3.5h-3.7L5 6.8z" fill="#0B0F1A" />
    <path d="M8 4.6V1.4M11 6.8l2.9-1M9.85 10.3l1.8 2.5M6.15 10.3l-1.8 2.5M5 6.8l-2.9-1" stroke="#0B0F1A" strokeWidth="1" />
  </G>
);
export const OnGlyph = ({ size = 12 }: { size?: number }) => (
  <G size={size}>
    <circle cx="8" cy="8" r="7" fill="#2BD47D" />
    <path d="m4.6 8.2 2.2 2.2 4.6-4.8" fill="none" stroke="#0B0F1A" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </G>
);
export const OffGlyph = ({ size = 11 }: { size?: number }) => (
  <G size={size}>
    <circle cx="8" cy="8" r="6.4" fill="#0B0F1A" stroke="#98A2B3" strokeWidth="1.6" />
    <path d="m5.6 5.6 4.8 4.8m0-4.8-4.8 4.8" stroke="#98A2B3" strokeWidth="1.6" strokeLinecap="round" />
  </G>
);
export const BlockedGlyph = ({ size = 11 }: { size?: number }) => (
  <G size={size}>
    <circle cx="8" cy="8" r="6.4" fill="#0B0F1A" stroke="#5E6878" strokeWidth="1.6" />
    <path d="M4.8 8h6.4" stroke="#98A2B3" strokeWidth="2" strokeLinecap="round" />
  </G>
);
export const PostGlyph = ({ size = 12 }: { size?: number }) => (
  <G size={size}>
    <rect x="1" y="1" width="14" height="14" rx="3.5" fill="#0B0F1A" stroke="#F5B300" strokeWidth="1.4" />
    <path d="M4.5 12.5V4.5h7v8" fill="none" stroke="#F5B300" strokeWidth="1.8" strokeLinejoin="round" />
  </G>
);
export const PenMissGlyph = ({ size = 12 }: { size?: number }) => (
  <G size={size}>
    <circle cx="8" cy="8" r="7" fill="#FF5A5F" />
    <path d="m5.5 5.5 5 5m0-5-5 5" stroke="#0B0F1A" strokeWidth="1.8" strokeLinecap="round" />
  </G>
);
export const CornerGlyph = ({ size = 12 }: { size?: number }) => (
  <G size={size}>
    <path d="M4 15V1.5" stroke="#C9D1DD" strokeWidth="1.6" strokeLinecap="round" />
    <path d="M4.6 1.6h8.2L10.6 4.6l2.2 3H4.6z" fill="#C9D1DD" />
    <path d="M1.5 15h6" stroke="#5E6878" strokeWidth="1.4" strokeLinecap="round" />
  </G>
);
export const CardGlyph = ({ red, size = 12 }: { red?: boolean; size?: number }) => (
  <G size={size}>
    <rect x="3.5" y="1" width="9" height="14" rx="1.6" fill={red ? '#FF5A5F' : '#F5B300'} stroke="#0B0F1A" strokeOpacity=".4" />
  </G>
);
export const AssistGlyph = ({ size = 15 }: { size?: number }) => (
  <G size={size}>
    <circle cx="8" cy="8" r="7.2" fill="#F2F4F8" stroke="#7C8CFF" strokeWidth="1.6" />
    <path d="M3.6 5h3.2l.6 2.1 3.1.9c1 .3 1.8.8 1.8 1.8v1.3H3.6z" fill="#0B0F1A" />
  </G>
);
export const SubOffGlyph = ({ size = 12 }: { size?: number }) => (
  <G size={size}>
    <circle cx="8" cy="8" r="7" fill="#FF5A5F" />
    <path d="M8 4v7.2M5 8.4 8 11.4l3-3" fill="none" stroke="#0B0F1A" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
  </G>
);
/** Substituição: entra (seta verde para cima) e sai (seta vermelha para baixo). */
export const SubGlyph = ({ size = 16 }: { size?: number }) => (
  <G size={size}>
    <path d="M5 13.5V3M2 6l3-3 3 3" fill="none" stroke="#2BD47D" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M11 2.5V13M8 10l3 3 3-3" fill="none" stroke="#FF5A5F" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
  </G>
);
