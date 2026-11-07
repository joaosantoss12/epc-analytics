// Lance a lance: cada remate, canto, falta, cartão e golo do jogo, com equipa e minuto (lances da ESPN).
// Usa os mesmos lances do momentum: não faz pedidos extra.
import { useState } from 'react';
import type { Fixture } from '../lib/football';
import { Icon } from './Icon';
import { Crest } from './LogoSelect';
import type { EspnData } from './Momentum';

type Play = EspnData['plays'][number];

/** Nome em PT de cada tipo de lance da ESPN. */
function kindLabel(k: string) {
  if (k === 'own-goal') return 'Autogolo';
  if (k.startsWith('penalty')) return k.includes('scored') ? 'Golo de penálti' : 'Penálti falhado';
  if (k.startsWith('goal')) return k.includes('header') ? 'Golo de cabeça' : k.includes('free-kick') ? 'Golo de livre' : 'Golo';
  return (
    {
      'shot-on-target': 'Remate à baliza',
      'shot-off-target': 'Remate para fora',
      'shot-blocked': 'Remate bloqueado',
      'shot-hit-woodwork': 'Bola no ferro',
      'corner-awarded': 'Canto',
      offside: 'Fora de jogo',
      foul: 'Falta',
      'yellow-card': 'Cartão amarelo',
      'red-card': 'Cartão vermelho',
    }[k] ?? 'Lance'
  );
}

const isGoal = (k: string) => k === 'own-goal' || k.startsWith('goal') || (k.startsWith('penalty') && k.includes('scored'));

function describe(p: Play, team: string) {
  const who = p.who ? `${p.who} (${team})` : team;
  const assist = p.who2 ? `, assistência de ${p.who2}` : '';
  if (isGoal(p.k)) return `Golo! ${who}${p.k === 'own-goal' ? ', na própria baliza' : assist}.`;
  if (p.k.startsWith('shot')) return `${kindLabel(p.k)} de ${who}${assist}.`;
  if (p.k === 'foul') return `Falta de ${who}${p.who2 ? ` sobre ${p.who2}` : ''}.`;
  if (p.k === 'corner-awarded') return `Canto para o ${team}.`;
  if (p.k === 'offside') return `Fora de jogo de ${who}.`;
  if (p.k === 'yellow-card' || p.k === 'red-card') return `${kindLabel(p.k)} para ${who}.`;
  if (p.k.startsWith('penalty')) return `Penálti falhado por ${who}.`;
  return who;
}

const minute = (p: Play) => `${p.m}'${p.x ? `+${p.x}` : ''}`;

export function LivePitch({ f, plays, live }: { f: Fixture; plays: Play[]; live: boolean }) {
  // As faltas vêm repetidas (cometida e sofrida, com os jogadores trocados): conta uma vez.
  const seen = new Set<string>();
  const list = plays.filter((p) => {
    const key = `${p.m}+${p.x}:${p.k}:${[p.who, p.who2].filter(Boolean).sort().join('|')}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  // null = segue o último lance (ao vivo atualiza sozinho).
  const [picked, setPicked] = useState<number | null>(null);
  if (!list.length) return null;

  const last = list.length - 1;
  const i = picked == null ? last : Math.min(picked, last);
  const p = list[i];
  const team = p.side === 'h' ? f.teams.home : f.teams.away;
  const goal = isGoal(p.k);
  const go = (n: number) => setPicked(n >= last ? null : Math.max(0, n));

  return (
    <section className="card mb-4 overflow-hidden" aria-label="Lance a lance">
      <div className="flex items-center gap-2 border-b border-line px-4 py-2.5">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-sub">Lance a lance</h3>
        {live && i === last && (
          <span className="flex items-center gap-1.5 rounded-full bg-win-soft px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-win">
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-win motion-reduce:animate-none" aria-hidden />
            Último lance
          </span>
        )}
        <span className="nums ml-auto text-[11px] text-dim">
          {i + 1}/{list.length}
        </span>
        <div className="flex gap-1">
          <NavButton label="Lance anterior" icon="chevronLeft" disabled={i === 0} onClick={() => go(i - 1)} />
          <NavButton label="Lance seguinte" icon="chevronRight" disabled={i === last} onClick={() => go(i + 1)} />
        </div>
      </div>

      <div className="flex items-start gap-3 px-4 py-3" aria-live={live ? 'polite' : undefined}>
        <Crest src={team.logo} size="md" />
        <div className="min-w-0 flex-1">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-dim">{team.name}</p>
          <p className={`text-sm font-bold ${goal ? 'text-win' : 'text-fg'}`}>{kindLabel(p.k)}</p>
          <p className="text-xs leading-snug text-sub">{describe(p, team.name)}</p>
        </div>
        <span className="nums shrink-0 rounded-md bg-white/[0.06] px-2 py-0.5 text-xs font-bold">{minute(p)}</span>
      </div>
    </section>
  );
}

function NavButton({ label, icon, disabled, onClick }: { label: string; icon: 'chevronLeft' | 'chevronRight'; disabled: boolean; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      className="grid h-9 w-9 place-items-center rounded-lg bg-white/[0.05] text-sub transition-colors hover:bg-white/[0.1] hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber disabled:cursor-not-allowed disabled:opacity-40"
    >
      <Icon name={icon} className="h-4 w-4" />
    </button>
  );
}
