import { Icon, type IconName } from '../components/Icon';
import { EmptyState, PageHeader, Skeleton } from '../components/ui';
import '../game/game.css';
import { CollectionScreen } from '../game/Collection';
import { HomeScreen } from '../game/Home';
import { MatchViewer } from '../game/Match';
import { Onboard } from '../game/Onboard';
import { PackOpening } from '../game/Pack';
import { PlayScreen } from '../game/Play';
import { RankingScreen } from '../game/Ranking';
import { ShopScreen } from '../game/Shop';
import { SquadScreen } from '../game/Squad';
import { useTab, type Tab } from '../game/nav';
import { GameProvider, useGame } from '../game/store';
import { fmt } from '../game/util';

// Craques: o jogo de cartas da EPC. Packs, onze, jogos contra clubes reais e contra outros jogadores.
// Tudo o que vale fichas, cartas ou Elo é decidido na função `game`; esta página só mostra e pede.

const NAV: { id: Tab; label: string; icon: IconName }[] = [
  { id: 'inicio', label: 'Início', icon: 'home' },
  { id: 'loja', label: 'Loja', icon: 'tag' },
  { id: 'plantel', label: 'Plantel', icon: 'shirt' },
  { id: 'colecao', label: 'Coleção', icon: 'cards' },
  { id: 'jogar', label: 'Jogar', icon: 'swords' },
  { id: 'ranking', label: 'Ranking', icon: 'trophy' },
];

export default function Craques() {
  return (
    <GameProvider>
      <GameShell />
    </GameProvider>
  );
}

function GameShell() {
  const { loaded, error, profile, refresh, packs, inbox } = useGame();
  const [tab, go] = useTab();

  let body;
  if (!loaded) {
    body = (
      <div className="space-y-4" role="status" aria-label="A carregar">
        <Skeleton className="h-36 rounded-2xl" />
        <Skeleton className="h-28 rounded-2xl" />
        <Skeleton className="h-48 rounded-2xl" />
      </div>
    );
  } else if (error && !profile) {
    body = (
      <EmptyState
        icon="alert"
        title="Não deu para abrir o jogo"
        action={
          <button className="btn-ghost" onClick={() => void refresh()}>
            <Icon name="refresh" className="h-4 w-4" />
            Tentar outra vez
          </button>
        }
      >
        {error}
      </EmptyState>
    );
  } else if (!profile) {
    body = <Onboard />;
  } else {
    const badge: Partial<Record<Tab, number>> = { inicio: inbox.length, loja: packs.length };
    body = (
      <>
        <nav aria-label="Secções do Craques" className="sticky top-0 z-30 -mx-4 bg-ink/90 px-4 py-2 backdrop-blur sm:static sm:mx-0 sm:bg-transparent sm:p-0 sm:backdrop-blur-none">
          <ul className="grid grid-cols-6 gap-1 rounded-2xl border border-line bg-white/[0.02] p-1">
            {NAV.map((n) => {
              const on = n.id === tab;
              const count = badge[n.id] ?? 0;
              return (
                <li key={n.id}>
                  <button
                    onClick={() => go(n.id)}
                    aria-current={on ? 'page' : undefined}
                    className={`relative flex min-h-[48px] w-full flex-col items-center justify-center gap-0.5 rounded-xl px-1 text-[11px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber sm:flex-row sm:gap-2 sm:text-sm ${
                      on ? 'bg-amber-soft text-amber shadow-[inset_0_0_0_1px_rgba(245,179,0,0.3)]' : 'text-sub hover:bg-white/[0.04] hover:text-fg'
                    }`}
                  >
                    <Icon name={n.icon} className="h-[18px] w-[18px]" />
                    <span className="truncate">{n.label}</span>
                    {count > 0 && (
                      <span className="nums absolute right-1 top-1 grid h-4 min-w-[16px] place-items-center rounded-full bg-loss px-1 text-[10px] font-black text-white sm:static sm:h-5 sm:min-w-[20px]">
                        {count > 9 ? '9+' : count}
                        <span className="sr-only">{n.id === 'loja' ? ' por abrir' : ' novos'}</span>
                      </span>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        </nav>
        <div className="mt-5">
          {tab === 'inicio' && <HomeScreen />}
          {tab === 'loja' && <ShopScreen />}
          {tab === 'plantel' && <SquadScreen />}
          {tab === 'colecao' && <CollectionScreen />}
          {tab === 'jogar' && <PlayScreen />}
          {tab === 'ranking' && <RankingScreen />}
        </div>
      </>
    );
  }

  return (
    <div className="mx-auto max-w-[calc(24rem_+_70%)] space-y-6">
      <PageHeader
        icon="cards"
        title="Craques"
        subtitle="Abre packs de jogadores reais, monta o teu onze e joga contra clubes verdadeiros e contra os outros jogadores do site."
        actions={
          profile && (
            <span className="nums flex items-center gap-1.5 rounded-full border border-amber/30 bg-amber-soft px-3 py-1.5 text-sm font-black text-amber" title="Fichas">
              <Icon name="coins" className="h-4 w-4" />
              {fmt(profile.coins)}
              <span className="sr-only">fichas</span>
            </span>
          )
        }
      />
      {body}
      <PackOpening />
      <MatchViewer />
      <Toasts />
    </div>
  );
}

function Toasts() {
  const { toasts } = useGame();
  const tone = { ok: ['check', 'border-win/40 text-win'], err: ['alert', 'border-loss/40 text-loss'], info: ['info', 'border-wait/40 text-wait'] } as const;
  return (
    <div className="pointer-events-none fixed inset-x-4 top-[calc(5rem+env(safe-area-inset-top))] z-[80] flex flex-col items-end gap-2 sm:left-auto sm:right-6 sm:top-6 sm:w-96" aria-live="polite" role="status">
      {toasts.map((t) => {
        const [icon, cls] = tone[t.tone];
        return (
          <div key={t.id} className={`gc-toast pointer-events-auto flex w-full items-start gap-2.5 rounded-xl border bg-panel/95 px-4 py-3 text-sm text-fg shadow-2xl backdrop-blur ${cls}`}>
            <Icon name={icon} className="mt-0.5 h-4 w-4 shrink-0" />
            <span className="text-fg">{t.msg}</span>
          </div>
        );
      })}
    </div>
  );
}
