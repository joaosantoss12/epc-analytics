// Chat flutuante, presente em todas as páginas: um ícone que se pode arrastar e que abre o painel com os separadores
// "Conversa" (mensagens) e "Tips" (apostas partilhadas, com o resultado ao vivo e o botão para ver o jogo).
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as RPointerEvent, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { useAuth } from '../context/AuthContext';
import { useData } from '../context/DataContext';
import {
  chatDelete,
  CHAT_POLL_MS,
  chatFeed,
  chatPulse,
  chatReact,
  chatRecent,
  chatSend,
  chatTime,
  chatTipAdminAdd,
  chatTipAdminStatus,
  chatTipsHistory,
  chatUi,
  linkFixtures,
  lisbonDay,
  onChatPing,
  REACTIONS,
  tipFromBet,
  useChatUi,
  type ChatMsg,
  type ChatReaction,
  type ChatRoom,
  type ChatTip,
  type ChatTipLeg,
} from '../lib/chat';
import { football, fixturesOn, isFinished, isLive, latest, statusLabel, type Fixture } from '../lib/football';
import { odd as fmtOdd } from '../lib/format';
import { teamLogo } from '../lib/leagues';
import { knownLogo } from '../lib/teamLogos';
import { isPro, STATUS_LABEL, STATUS_STYLE } from '../lib/types';
import { BetMatch } from './BetMatch';
import { Icon } from './Icon';
import { Crest } from './LogoSelect';
import { Modal } from './Modal';

// O modal do jogo é pesado: só se descarrega quando se carrega em "Ver jogo".
const FixtureModal = lazy(() => import('./FixtureModal').then((m) => ({ default: m.FixtureModal })));

const SIZE = 56;
const POS_KEY = 'stakely:chat-pos';
const SEEN_KEY = (r: ChatRoom) => `stakely:chat-seen:${r}`;
const store = {
  get(k: string) {
    try {
      return localStorage.getItem(k);
    } catch {
      return null;
    }
  },
  set(k: string, v: string) {
    try {
      localStorage.setItem(k, v);
    } catch {
      /* sem armazenamento: só não fica lembrado */
    }
  },
};

// ---- Links e menções ----

/** Por agora só são clicáveis os links da própria app. */
const APP_LINK = /(?:https?:\/\/)?(?:www\.)?epc-analytics-app\.vercel\.app(\/[^\s<>"']*)?/gi;
const esc = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** "@nick" seguido de fim ou de algo que não seja letra/número. */
const mentionRe = (nick: string, flags = 'i') => new RegExp(`@${esc(nick)}(?![\\p{L}\\p{N}_])`, `u${flags}`);
const mentions = (body: string | null | undefined, nick: string | null | undefined) => !!(body && nick && mentionRe(nick).test(body));

/** Menções: os nicknames conhecidos primeiro (podem ter espaços), senão "@palavra". */
function withMentions(text: string, known: string[], me: string | null | undefined, key: string): ReactNode[] {
  const names = [...new Set([...(me ? [me] : []), ...known])].sort((a, b) => b.length - a.length).map(esc);
  const re = new RegExp(`@(?:${names.length ? names.join('|') + '|' : ''}[\\p{L}\\p{N}_.-]+)(?![\\p{L}\\p{N}_])`, 'giu');
  const out: ReactNode[] = [];
  let last = 0;
  for (const m of text.matchAll(re)) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const isMe = !!me && m[0].slice(1).toLowerCase() === me.toLowerCase();
    out.push(
      <span key={`${key}-${m.index}`} className={`rounded px-0.5 font-semibold ${isMe ? 'bg-sky-400/20 text-sky-200' : 'text-sky-300'}`}>
        {m[0]}
      </span>,
    );
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

/** Texto de uma mensagem: links da app clicáveis e menções destacadas. */
function RichText({ text, known, me }: { text: string; known: string[]; me: string | null | undefined }) {
  const out: ReactNode[] = [];
  let last = 0;
  for (const m of text.matchAll(APP_LINK)) {
    // Pontuação no fim ("vê isto: .../banca.") não faz parte do link.
    const raw = m[0].replace(/[.,;:!?)\]]+$/, '');
    if (m.index > last) out.push(...withMentions(text.slice(last, m.index), known, me, `t${last}`));
    const path = (m[1] ?? '/').replace(/[.,;:!?)\]]+$/, '') || '/';
    out.push(
      <Link
        key={`l${m.index}`}
        to={path}
        onClick={() => mobile() && chatUi.close()}
        className="break-all font-semibold text-amber underline decoration-amber/40 underline-offset-2 hover:decoration-amber"
      >
        {raw.replace(/^https?:\/\//i, '')}
      </Link>,
    );
    last = m.index + raw.length;
  }
  if (last < text.length) out.push(...withMentions(text.slice(last), known, me, `t${last}`));
  return <>{out}</>;
}

// ---- Tips minimizadas (lembradas neste dispositivo) ----
const MIN_KEY = 'stakely:chat-tips-min';
type MinState = { all: boolean; flip: number[] };
function loadMin(): MinState {
  try {
    const v = JSON.parse(store.get(MIN_KEY) ?? 'null');
    if (v && typeof v.all === 'boolean' && Array.isArray(v.flip)) return { all: v.all, flip: v.flip.slice(-300) };
  } catch {
    /* ignora */
  }
  return { all: false, flip: [] };
}

type Pos = { r: number; b: number };
const mobile = () => window.innerWidth < 640;
const clampPos = (p: Pos, w = SIZE, h = SIZE): Pos => ({
  r: Math.round(Math.min(Math.max(8, p.r), Math.max(8, window.innerWidth - w - 8))),
  b: Math.round(Math.min(Math.max(8, p.b), Math.max(8, window.innerHeight - h - 8))),
});
function loadPos(): Pos {
  try {
    const p = JSON.parse(store.get(POS_KEY) ?? 'null');
    if (p && typeof p.r === 'number' && typeof p.b === 'number') return clampPos(p);
  } catch {
    /* posição inválida: volta à de origem */
  }
  return clampPos({ r: 16, b: mobile() ? 84 : 24 });
}

const favLogo = (m: Pick<ChatMsg, 'favorite_team' | 'favorite_league' | 'favorite_logo'>) =>
  m.favorite_team ? teamLogo(m.favorite_team, m.favorite_league ?? undefined) ?? m.favorite_logo ?? knownLogo(m.favorite_team) : null;

/**
 * Junta as últimas mensagens da cache (iguais para todos) às que já estão no ecrã: novas entram, as que desapareceram
 * da janela foram apagadas, e as reações atualizam-se. O "mine" é de cada um: fica o que já se sabia (e as reações que
 * eu próprio mudei há pouco não são pisadas por uma versão da cache mais antiga).
 */
function mergeRecent(cur: ChatMsg[], rows: ChatMsg[], mineAt: Map<number, number>): ChatMsg[] | null {
  if (!rows.length) return null;
  const lo = rows[0].id, hi = rows.at(-1)!.id;
  const byId = new Map(rows.map((r) => [r.id, r]));
  const now = Date.now();
  let changed = false;
  const out: ChatMsg[] = [];
  for (const m of cur) {
    const r = byId.get(m.id);
    // Dentro da janela da cache e já não está lá: foi apagada. Acima dela (acabei de enviar): fica.
    if (!r) {
      if (m.id >= lo && m.id <= hi) changed = true;
      else out.push(m);
      continue;
    }
    const fresh = (mineAt.get(m.id) ?? 0) > now - 8000;
    const mine = new Set((m.reactions ?? []).filter((x) => x.mine).map((x) => x.e));
    const reactions = (r.reactions ?? []).map((x) => ({ ...x, mine: mine.has(x.e) }));
    const react = !fresh && JSON.stringify(reactions) !== JSON.stringify(m.reactions ?? []);
    const tip = JSON.stringify(r.tip ?? null) !== JSON.stringify(m.tip ?? null);
    if (react || tip) {
      out.push({ ...m, ...(react ? { reactions } : {}), ...(tip ? { tip: r.tip } : {}) });
      changed = true;
    } else out.push(m);
  }
  const last = cur.at(-1)?.id ?? 0;
  const add = rows.filter((r) => r.id > last && !cur.some((m) => m.id === r.id));
  if (add.length) changed = true;
  return changed ? [...out, ...add].sort((a, b) => a.id - b.id) : null;
}

/** Mensagens de uma sala: carrega as últimas, segue a cache de 1,5 em 1,5 s (sem ligações Realtime) e as antigas. */
function useFeed(room: ChatRoom, active: boolean) {
  const [msgs, setMsgs] = useState<ChatMsg[] | null>(null);
  const [more, setMore] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const ref = useRef<ChatMsg[] | null>(null);
  ref.current = msgs;
  /** Versão da cache já aplicada. */
  const sig = useRef<string | null>(null);
  /** Quando mudei as minhas reações em cada mensagem (a cache demora ~1 s a apanhar). */
  const mineAt = useRef(new Map<number, number>());

  const newer = useCallback(async () => {
    const cur = ref.current;
    try {
      if (!cur) {
        const rows = await chatFeed(room, { limit: 50 });
        setMsgs(rows);
        setMore(rows.length >= 50);
      } else {
        const rows = await chatFeed(room, { after: cur.at(-1)?.id ?? 0, limit: 100 });
        if (rows.length) setMsgs((x) => [...(x ?? []), ...rows.filter((r) => !(x ?? []).some((y) => y.id === r.id))]);
      }
      setErr(null);
    } catch (e) {
      setErr((e as Error).message);
    }
  }, [room]);

  const older = useCallback(async () => {
    const first = ref.current?.[0]?.id;
    if (!first) return;
    const rows = await chatFeed(room, { before: first, limit: 50 }).catch(() => []);
    setMore(rows.length >= 50);
    setMsgs((x) => [...rows, ...(x ?? [])]);
  }, [room]);

  const drop = useCallback((id: number) => setMsgs((x) => x?.filter((m) => m.id !== id) ?? x), []);
  const setReactions = useCallback((id: number, reactions: ChatReaction[]) => {
    mineAt.current.set(id, Date.now());
    setMsgs((x) => x?.map((m) => (m.id === id ? { ...m, reactions } : m)) ?? x);
  }, []);

  // Sala aberta: ao abrir vai buscar o que chegou entretanto (pedido direto, com as minhas reações) e depois segue a
  // cache. Só com o separador visível; sem cache (app iOS, localhost) pergunta direto, mais devagar.
  useEffect(() => {
    if (!active) return;
    let alive = true;
    let busy = false;
    void newer();
    const tick = async () => {
      if (busy || document.visibilityState !== 'visible' || !ref.current) return;
      busy = true;
      try {
        const s = await chatPulse(room);
        if (s == null) await newer();
        else if (s !== sig.current) {
          const r = await chatRecent(room, s);
          if (!alive) return;
          sig.current = r.sig;
          setMsgs((cur) => (cur ? mergeRecent(cur, r.rows, mineAt.current) ?? cur : cur));
          setErr(null);
        }
      } catch {
        /* falha momentânea: tenta no próximo */
      } finally {
        busy = false;
      }
    };
    const t = window.setInterval(() => void tick(), CHAT_POLL_MS);
    const vis = () => document.visibilityState === 'visible' && void tick();
    document.addEventListener('visibilitychange', vis);
    return () => {
      alive = false;
      window.clearInterval(t);
      document.removeEventListener('visibilitychange', vis);
    };
  }, [room, active, newer]);

  // O que eu fiz nesta página (enviar, apagar) aparece logo, sem esperar pela cache.
  useEffect(() => {
    if (!active) return;
    return onChatPing((p) => {
      if (p.room !== room) return;
      if (p.deleted) return drop(p.deleted);
      if (!p.react) void newer();
    });
  }, [room, active, newer, drop]);

  return { msgs, more, err, older, drop, setReactions };
}

/** Jogos das tips com o estado mais recente: lista ao vivo (partilhada, 60s no servidor) e os jogos do dia. */
function useFreshFixtures(msgs: ChatMsg[] | null, active: boolean) {
  const [fresh, setFresh] = useState<Map<number, Fixture>>(new Map());
  const fixtures = useMemo(() => {
    const out = new Map<number, Fixture>();
    for (const m of msgs?.slice(-40) ?? []) for (const l of m.tip?.legs ?? []) if (l.fixture) out.set(l.fixture.fixture.id, l.fixture);
    return out;
  }, [msgs]);

  useEffect(() => {
    if (!active || !fixtures.size) return;
    let alive = true;
    const run = async () => {
      const now = Date.now();
      const list = [...fixtures.values()].map((f) => fresh.get(f.fixture.id) ?? f);
      const started = list.filter((f) => !isFinished(f) && f.fixture.timestamp * 1000 <= now + 5 * 60000 && f.fixture.timestamp * 1000 >= now - 3 * 86400000);
      if (!started.length) return false;
      const live = started.some((f) => f.fixture.timestamp * 1000 >= now - 4 * 3600000);
      const days = [...new Set(started.map((f) => lisbonDay(f.fixture.date)))].slice(0, 4);
      const res = await Promise.all([...(live ? [football<Fixture>('fixtures', { live: 'all' })] : []), ...days.map((d) => fixturesOn(d))]);
      if (!alive) return false;
      const next = new Map(fresh);
      for (const r of res)
        for (const f of r.response) {
          if (!fixtures.has(f.fixture.id)) continue;
          const prev = next.get(f.fixture.id);
          next.set(f.fixture.id, prev ? latest(prev, f) : f);
        }
      setFresh(next);
      return live;
    };
    let t: number | undefined;
    void run().then((again) => {
      if (again && alive) t = window.setInterval(() => void run(), 60000);
    });
    return () => {
      alive = false;
      window.clearInterval(t);
    };
    // `fresh` fica de fora de propósito: só se volta a pedir quando mudam as tips ou o separador.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, fixtures]);

  return fresh;
}

export function ChatWidget() {
  const { session } = useAuth();
  const { profile } = useData();
  // Escrever é só para quem tem plano ativo (ou admins); ler é para todos. A base de dados confirma (0038).
  const canWrite: Write = !(profile?.is_admin || isPro(profile)) ? 'plan' : !profile?.nickname ? 'nick' : 'ok';
  const ui = useChatUi();
  const [pos, setPos] = useState<Pos>(loadPos);
  const [, rerender] = useState(0);
  const [unread, setUnread] = useState<Record<ChatRoom, number>>({ chat: 0, tips: 0 });
  const [game, setGame] = useState<Fixture | null>(null);
  const [pick, setPick] = useState(false);
  const [history, setHistory] = useState(false);
  const uid = session?.user.id;

  const chat = useFeed('chat', ui.open && ui.tab === 'chat');
  const tips = useFeed('tips', ui.open && ui.tab === 'tips');
  const feed = ui.tab === 'chat' ? chat : tips;
  const known = useMemo(() => [...new Set((chat.msgs ?? []).map((m) => m.nickname).filter((x): x is string => !!x))], [chat.msgs]);
  const fresh = useFreshFixtures(tips.msgs, ui.open && ui.tab === 'tips');

  // Ecrã rodado / redimensionado: mantém o ícone dentro do ecrã.
  useEffect(() => {
    const f = () => {
      setPos((p) => clampPos(p));
      rerender((n) => n + 1);
    };
    window.addEventListener('resize', f);
    return () => window.removeEventListener('resize', f);
  }, []);

  // Por ler: mensagens de outros desde a última visita, nas salas que não estão abertas no ecrã. Pela cache da Vercel
  // (barato para a base de dados) de 15 em 15 s; sem cache, direto de 90 em 90 s. Só com o separador visível.
  const unreadSig = useRef<Record<ChatRoom, string | null>>({ chat: null, tips: null });
  useEffect(() => {
    if (!uid) return;
    const rooms = (['chat', 'tips'] as ChatRoom[]).filter((r) => !(ui.open && ui.tab === r));
    const count = (r: ChatRoom, rows: ChatMsg[]) => {
      const seen = Number(store.get(SEEN_KEY(r)) ?? 0);
      const n = rows.filter((m) => m.user_id !== uid && m.id > seen).length;
      setUnread((u) => (u[r] === n ? u : { ...u, [r]: n }));
    };
    const check = () => {
      if (document.visibilityState !== 'visible') return;
      for (const r of rooms)
        void chatPulse(r)
          .then(async (s) => {
            if (s == null) return count(r, await chatFeed(r, { limit: 1 }));
            if (s === unreadSig.current[r]) return;
            const res = await chatRecent(r, s);
            unreadSig.current[r] = res.sig;
            count(r, res.rows);
          })
          .catch(() => null);
    };
    const t = window.setTimeout(check, 2500);
    const i = window.setInterval(check, CHAT_POLL_MS === 1500 ? 15_000 : 90_000);
    return () => {
      window.clearTimeout(t);
      window.clearInterval(i);
    };
  }, [uid, ui.open, ui.tab]);
  // Separador aberto: dá as mensagens como lidas.
  const lastId = feed.msgs?.at(-1)?.id;
  useEffect(() => {
    if (!ui.open || !lastId) return;
    store.set(SEEN_KEY(ui.tab), String(lastId));
    setUnread((u) => (u[ui.tab] ? { ...u, [ui.tab]: 0 } : u));
  }, [ui.open, ui.tab, lastId]);

  // Arrastar (o ícone ou o cabeçalho do painel). Um toque sem mexer abre/fecha.
  const drag = useRef<{ x: number; y: number; p: Pos; moved: boolean; w: number; h: number } | null>(null);
  const onDown = (w: number, h: number) => (e: RPointerEvent<HTMLElement>) => {
    if (e.button !== 0) return;
    if ((e.target as HTMLElement).closest('[data-nodrag]')) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, y: e.clientY, p: pos, moved: false, w, h };
  };
  const onMove = (e: RPointerEvent<HTMLElement>) => {
    const d = drag.current;
    if (!d) return;
    const dx = e.clientX - d.x, dy = e.clientY - d.y;
    if (!d.moved && Math.hypot(dx, dy) < 6) return;
    d.moved = true;
    setPos(clampPos({ r: d.p.r - dx, b: d.p.b - dy }, d.w, d.h));
  };
  const onUp = (toggle: boolean) => (e: RPointerEvent<HTMLElement>) => {
    const d = drag.current;
    drag.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    if (!d) return;
    if (d.moved) {
      // Guarda a posição do ícone (o painel usa-a como canto).
      setPos((p) => {
        const c = clampPos(p);
        store.set(POS_KEY, JSON.stringify(c));
        return c;
      });
    } else if (toggle) chatUi.open();
  };

  if (!uid) return null;
  const total = unread.chat + unread.tips;
  const small = mobile();
  const W = Math.min(400, window.innerWidth - 16);
  const H = Math.min(860, window.innerHeight - 32);
  const panelPos = small ? undefined : { right: Math.min(pos.r, window.innerWidth - W - 8), bottom: Math.max(8, Math.min(pos.b, window.innerHeight - H - 8)), width: W, height: H };

  return (
    <>
      {!ui.open && (
        <button
          type="button"
          aria-label={`Abrir o chat${total ? ` (${total} por ler)` : ''}`}
          title="Chat (arrasta para mudar de sítio)"
          style={{ right: pos.r, bottom: pos.b, width: SIZE, height: SIZE, touchAction: 'none' }}
          onPointerDown={onDown(SIZE, SIZE)}
          onPointerMove={onMove}
          onPointerUp={onUp(true)}
          onPointerCancel={() => (drag.current = null)}
          onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), chatUi.open())}
          className="fixed z-40 grid cursor-grab select-none place-items-center rounded-full bg-gradient-to-br from-amber to-amber/80 text-ink shadow-[0_12px_32px_-8px_rgba(0,0,0,0.7)] ring-1 ring-black/10 transition-transform hover:scale-105 active:cursor-grabbing focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-amber/40"
        >
          <Icon name="chat" className="h-6 w-6" strokeWidth={2.2} />
          {total > 0 && (
            <span className="absolute -right-0.5 -top-0.5 grid h-5 min-w-[20px] place-items-center rounded-full bg-loss px-1 text-[11px] font-bold text-white ring-2 ring-ink">
              {total > 99 ? '99+' : total}
            </span>
          )}
        </button>
      )}

      {ui.open && (
        <section
          role="dialog"
          aria-label="Chat"
          style={panelPos}
          className={`rise fixed z-40 flex flex-col overflow-hidden border border-line bg-panel shadow-[0_24px_60px_-20px_rgba(0,0,0,0.85)] ${
            small ? 'inset-x-0 bottom-0 top-[max(env(safe-area-inset-top),0.5rem)] rounded-t-2xl pb-[env(safe-area-inset-bottom)]' : 'rounded-2xl'
          }`}
        >
          <header
            className={`border-b border-line ${small ? '' : 'cursor-grab active:cursor-grabbing'}`}
            style={small ? undefined : { touchAction: 'none' }}
            onPointerDown={small ? undefined : onDown(W, H)}
            onPointerMove={small ? undefined : onMove}
            onPointerUp={small ? undefined : onUp(false)}
          >
            <div className="flex items-center gap-2 py-2 pl-4 pr-2">
              <Icon name="chat" className="h-5 w-5 text-amber" />
              <h2 className="flex-1 font-bold">Chat EPC</h2>
              <button
                type="button"
                data-nodrag
                onClick={() => chatUi.close()}
                aria-label="Encolher o chat"
                title="Encolher"
                className="grid h-10 w-10 place-items-center rounded-xl text-sub transition-colors hover:bg-white/[0.06] hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber"
              >
                <Icon name="chevronDown" className="h-5 w-5" />
              </button>
            </div>
            <div className="flex gap-1 px-3 pb-2" role="tablist" aria-label="Separadores do chat" data-nodrag>
              {(
                [
                  ['chat', 'Conversa', 'chat'],
                  ['tips', 'Tips', 'ticket'],
                ] as const
              ).map(([k, label, icon]) => (
                <button
                  key={k}
                  role="tab"
                  aria-selected={ui.tab === k}
                  onClick={() => chatUi.tab(k)}
                  className={`relative inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-lg text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber ${
                    ui.tab === k ? 'bg-amber text-ink' : 'bg-white/[0.05] text-sub hover:text-fg'
                  }`}
                >
                  <Icon name={icon} className="h-4 w-4" /> {label}
                  {unread[k] > 0 && ui.tab !== k && <span className="h-2 w-2 rounded-full bg-loss" aria-label="mensagens novas" />}
                </button>
              ))}
            </div>
          </header>

          <Messages
            key={ui.tab}
            room={ui.tab}
            feed={feed}
            uid={uid}
            me={profile?.nickname}
            admin={!!profile?.is_admin}
            fresh={fresh}
            onGame={setGame}
          />

          {ui.tab === 'chat' ? (
            <Composer canWrite={canWrite} known={known} />
          ) : (
            <div className="border-t border-line p-3">
              <div className="flex gap-2">
                <button type="button" className="btn-ghost min-h-[44px] flex-1" onClick={() => setPick(true)}>
                  <Icon name="share" className="h-4 w-4" /> Partilhar uma aposta minha
                </button>
                <button type="button" className="btn-ghost min-h-[44px] shrink-0 px-3" onClick={() => setHistory(true)} aria-label="Histórico de todas as tips partilhadas">
                  <Icon name="clock" className="h-4 w-4" /> Histórico
                </button>
              </div>
              <p className="mt-2 text-center text-[11px] leading-snug text-dim">
                Também podes partilhar com o botão <Icon name="share" className="inline h-3 w-3" /> ao lado de qualquer sugestão, na múltipla ou no menu de cada aposta.
              </p>
            </div>
          )}
        </section>
      )}

      {ui.draft && <ShareModal draft={ui.draft} canWrite={canWrite} />}
      {pick && <PickBet onClose={() => setPick(false)} />}
      {history && <TipsHistory admin={!!profile?.is_admin} onClose={() => setHistory(false)} onGame={setGame} />}
      {game && (
        <Suspense fallback={null}>
          <FixtureModal base={game} onClose={() => setGame(null)} />
        </Suspense>
      )}
    </>
  );
}

function Messages({
  room,
  feed,
  uid,
  me,
  admin,
  fresh,
  onGame,
}: {
  room: ChatRoom;
  feed: ReturnType<typeof useFeed>;
  uid: string;
  me: string | null | undefined;
  admin: boolean;
  fresh: Map<number, Fixture>;
  onGame: (f: Fixture) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const atEnd = useRef(true);
  const lastId = feed.msgs?.at(-1)?.id;
  const firstId = feed.msgs?.[0]?.id;
  const prevFirst = useRef<number | undefined>(undefined);
  const prevHeight = useRef(0);
  const known = useMemo(() => [...new Set((feed.msgs ?? []).map((m) => m.nickname).filter((x): x is string => !!x))], [feed.msgs]);
  const [min, setMin] = useState<MinState>(loadMin);
  const saveMin = (v: MinState) => {
    setMin(v);
    store.set(MIN_KEY, JSON.stringify(v));
  };
  const isMin = (id: number) => min.all !== min.flip.includes(id);
  const toggleMin = (id: number) => saveMin({ ...min, flip: min.flip.includes(id) ? min.flip.filter((x) => x !== id) : [...min.flip, id].slice(-300) });

  // Mensagem nova: desce até ao fim se já se estava lá (ou se fui eu). Mensagens antigas: mantém o sítio.
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    if (prevFirst.current && firstId && firstId < prevFirst.current) el.scrollTop = el.scrollHeight - prevHeight.current;
    else if (atEnd.current || feed.msgs?.at(-1)?.user_id === uid) el.scrollTop = el.scrollHeight;
    prevFirst.current = firstId;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lastId, firstId]);

  async function remove(m: ChatMsg) {
    if (!confirm('Apagar esta mensagem?')) return;
    try {
      await chatDelete(m.id, room);
      feed.drop(m.id);
    } catch (e) {
      alert((e as Error).message);
    }
  }

  async function react(m: ChatMsg, emoji: string) {
    // Mostra logo a mudança e depois acerta com o que a base de dados devolve.
    const cur = m.reactions ?? [];
    const had = cur.find((x) => x.e === emoji);
    const guess = had
      ? cur.map((x) => (x.e === emoji ? { ...x, n: x.n + (x.mine ? -1 : 1), mine: !x.mine } : x)).filter((x) => x.n > 0)
      : [...cur, { e: emoji, n: 1, mine: true }];
    feed.setReactions(m.id, guess);
    try {
      feed.setReactions(m.id, await chatReact(m.id, emoji, room));
    } catch (e) {
      feed.setReactions(m.id, cur);
      alert((e as Error).message);
    }
  }

  return (
    <div
      ref={box}
      onScroll={(e) => {
        const el = e.currentTarget;
        atEnd.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60;
      }}
      className="flex-1 space-y-3 overflow-y-auto overscroll-contain px-3 py-3"
      aria-live="polite"
    >
      {feed.err && !feed.msgs && <p className="p-4 text-center text-sm text-loss">{feed.err}</p>}
      {!feed.msgs && !feed.err && <p className="p-6 text-center text-sm text-dim">A carregar…</p>}
      {room === 'tips' && !!feed.msgs?.length && (
        <div className="flex justify-end">
          <button
            type="button"
            onClick={() => saveMin({ all: !min.all, flip: [] })}
            className="inline-flex min-h-[32px] items-center gap-1 rounded-lg px-2 text-xs font-semibold text-sub hover:bg-white/[0.05] hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber"
          >
            <Icon name={min.all ? 'chevronDown' : 'chevronUp'} className="h-3.5 w-3.5" />
            {min.all ? 'Expandir todas' : 'Minimizar todas'}
          </button>
        </div>
      )}
      {feed.msgs && feed.more && (
        <button
          type="button"
          className="mx-auto block min-h-[36px] rounded-lg px-3 text-xs font-semibold text-sub hover:text-fg"
          onClick={() => {
            prevHeight.current = box.current?.scrollHeight ?? 0;
            void feed.older();
          }}
        >
          Ver mensagens anteriores
        </button>
      )}
      {feed.msgs?.length === 0 && (
        <div className="px-6 py-12 text-center">
          <Icon name={room === 'chat' ? 'chat' : 'ticket'} className="mx-auto h-8 w-8 text-dim" />
          <p className="mt-3 font-semibold">{room === 'chat' ? 'Ainda não há mensagens' : 'Ainda não há tips partilhadas'}</p>
          <p className="mt-1 text-sm text-sub">{room === 'chat' ? 'Diz olá à comunidade!' : 'Sê o primeiro a partilhar uma aposta.'}</p>
        </div>
      )}
      {feed.msgs?.map((m) =>
        room === 'chat' ? (
          <TextMsg key={m.id} m={m} mine={m.user_id === uid} me={me} known={known} canDelete={m.user_id === uid || admin} onDelete={() => remove(m)} />
        ) : (
          <TipMsg
            key={m.id}
            m={m}
            fresh={fresh}
            canDelete={m.user_id === uid || admin}
            onDelete={() => remove(m)}
            onGame={onGame}
            onReact={(e) => react(m, e)}
            minimized={isMin(m.id)}
            onToggle={() => toggleMin(m.id)}
          />
        ),
      )}
    </div>
  );
}

function Who({ m }: { m: ChatMsg }) {
  return (
    <span className="flex min-w-0 items-center gap-1.5">
      <Crest src={favLogo(m)} size="sm" />
      <span className="truncate text-sm font-bold">{m.nickname ?? 'Anónimo'}</span>
      {m.is_admin && <span className="shrink-0 rounded bg-amber-soft px-1 text-[10px] font-bold text-amber">EPC</span>}
    </span>
  );
}

function DeleteBtn({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label="Apagar mensagem"
      title="Apagar"
      className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-dim opacity-60 transition hover:bg-loss-soft hover:text-loss hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber"
    >
      <Icon name="trash" className="h-3.5 w-3.5" />
    </button>
  );
}

function TextMsg({
  m,
  mine,
  me,
  known,
  canDelete,
  onDelete,
}: {
  m: ChatMsg;
  mine: boolean;
  me: string | null | undefined;
  known: string[];
  canDelete: boolean;
  onDelete: () => void;
}) {
  // Quem é mencionado vê a mensagem a azul (a cor das próprias é o amarelo).
  const tagged = !mine && mentions(m.body, me);
  return (
    <div className={`group flex ${mine ? 'justify-end' : ''}`}>
      <div
        className={`max-w-[85%] rounded-2xl px-3 py-2 ${
          mine ? 'rounded-br-md bg-amber-soft ring-1 ring-inset ring-amber/25' : tagged ? 'rounded-bl-md bg-sky-500/15 ring-1 ring-inset ring-sky-400/40' : 'rounded-bl-md bg-white/[0.05]'
        }`}
      >
        {tagged && (
          <p className="mb-0.5 flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-sky-300">
            <Icon name="bell" className="h-3 w-3" /> Mencionou-te
          </p>
        )}
        <div className="flex items-center gap-2">
          <Who m={m} />
          <time dateTime={m.created_at} className="ml-auto shrink-0 text-[11px] text-dim">
            {chatTime(m.created_at)}
          </time>
        </div>
        <div className="mt-0.5 flex items-end gap-1">
          <p className="min-w-0 flex-1 whitespace-pre-wrap break-words text-sm leading-relaxed">
            <RichText text={m.body ?? ''} known={known} me={me} />
          </p>
          {canDelete && <DeleteBtn onClick={onDelete} />}
        </div>
      </div>
    </div>
  );
}

function TipMsg({
  m,
  fresh,
  canDelete,
  onDelete,
  onGame,
  onReact,
  minimized,
  onToggle,
}: {
  m: ChatMsg;
  fresh: Map<number, Fixture>;
  canDelete: boolean;
  onDelete: () => void;
  onGame: (f: Fixture) => void;
  onReact: (emoji: string) => void;
  minimized: boolean;
  onToggle: () => void;
}) {
  const [info, setInfo] = useState(false);
  if (!m.tip) return null;
  const n = m.tip.legs.length;
  const toggle = (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={!minimized}
      aria-label={minimized ? 'Expandir tip' : 'Minimizar tip'}
      title={minimized ? 'Expandir' : 'Minimizar'}
      className="grid h-7 w-7 shrink-0 place-items-center rounded-lg text-sub transition hover:bg-white/[0.06] hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber"
    >
      <Icon name={minimized ? 'chevronDown' : 'chevronUp'} className="h-3.5 w-3.5" />
    </button>
  );
  if (minimized)
    return (
      <article className="flex items-center gap-1.5 rounded-xl border border-line bg-white/[0.02] py-1 pl-2.5 pr-1">
        <button type="button" onClick={onToggle} className="flex min-w-0 flex-1 items-center gap-2 py-1 text-left focus-visible:outline-none" aria-label={`Expandir tip de ${m.nickname ?? 'Anónimo'}`}>
          <Who m={m} />
          <span className="ml-auto shrink-0 text-[11px] text-dim">
            {n} {n === 1 ? 'jogo' : 'jogos'}
          </span>
          <span className="nums shrink-0 text-sm font-bold text-amber">@{fmtOdd(m.tip.odd)}</span>
        </button>
        {toggle}
      </article>
    );
  return (
    <article className="rounded-xl border border-line bg-white/[0.02] px-2.5 py-2">
      <header className="flex items-center gap-1.5">
        <Who m={m} />
        <time dateTime={m.created_at} className="ml-auto shrink-0 text-[11px] text-dim">
          {chatTime(m.created_at)}
        </time>
        {toggle}
        {m.tip.note && (
          <button
            type="button"
            onClick={() => setInfo((v) => !v)}
            aria-label={info ? 'Esconder comentário' : 'Ver comentário'}
            aria-expanded={info}
            title="Comentário"
            className={`grid h-7 w-7 shrink-0 place-items-center rounded-lg transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber ${info ? 'bg-amber-soft text-amber' : 'text-sub hover:bg-white/[0.06] hover:text-fg'}`}
          >
            <Icon name="info" className="h-3.5 w-3.5" />
          </button>
        )}
        {canDelete && <DeleteBtn onClick={onDelete} />}
      </header>
      {info && m.tip.note && <p className="mt-1.5 whitespace-pre-wrap break-words rounded-lg bg-amber-soft/50 px-2 py-1.5 text-xs text-fg">{m.tip.note}</p>}
      <TipBody tip={m.tip} fresh={fresh} onGame={onGame} />
      <Reactions list={m.reactions ?? []} onReact={onReact} />
    </article>
  );
}

function Reactions({ list, onReact }: { list: ChatReaction[]; onReact: (emoji: string) => void }) {
  const [pick, setPick] = useState(false);
  const chip = 'inline-flex h-7 items-center gap-1 rounded-full px-2 text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber';
  return (
    <div className="mt-1.5 flex flex-wrap items-center gap-1">
      {list.map((r) => (
        <button
          key={r.e}
          type="button"
          onClick={() => onReact(r.e)}
          aria-pressed={r.mine}
          aria-label={`${r.e} ${r.n}${r.mine ? ' (a tua reação, toca para tirar)' : ''}`}
          className={`${chip} ${r.mine ? 'bg-amber-soft text-amber ring-1 ring-inset ring-amber/40' : 'bg-white/[0.05] text-sub hover:bg-white/[0.09]'}`}
        >
          <span className="text-sm leading-none">{r.e}</span>
          <span className="nums font-semibold">{r.n}</span>
        </button>
      ))}
      {pick ? (
        <span className="inline-flex items-center gap-0.5 rounded-full bg-white/[0.05] px-1 ring-1 ring-inset ring-line">
          {REACTIONS.map((e) => (
            <button
              key={e}
              type="button"
              aria-label={`Reagir com ${e}`}
              onClick={() => {
                setPick(false);
                onReact(e);
              }}
              className="grid h-7 w-7 place-items-center rounded-full text-base leading-none transition-transform hover:scale-125 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber"
            >
              {e}
            </button>
          ))}
          <button type="button" aria-label="Fechar reações" onClick={() => setPick(false)} className="grid h-7 w-6 place-items-center text-dim hover:text-fg">
            <Icon name="x" className="h-3 w-3" />
          </button>
        </span>
      ) : (
        <button type="button" onClick={() => setPick(true)} aria-label="Adicionar reação" title="Reagir" className={`${chip} bg-white/[0.03] text-dim hover:bg-white/[0.08] hover:text-fg`}>
          <Icon name="plus" className="h-3 w-3" />
          <span className="text-sm leading-none">🔥</span>
        </button>
      )}
    </div>
  );
}

function TipBody({ tip, fresh, onGame }: { tip: ChatTip; fresh?: Map<number, Fixture>; onGame?: (f: Fixture) => void }) {
  const multi = tip.legs.length > 1;
  return (
    <div className="mt-1.5">
      <div className="flex flex-wrap items-center gap-1 text-[10px] font-bold tracking-wide">
        <span className="rounded bg-amber-soft px-1.5 py-px text-amber">{multi ? `MÚLTIPLA · ${tip.legs.length}` : 'SIMPLES'}</span>
        {tip.moment === 'live' && <span className="rounded bg-loss-soft px-1.5 py-px text-loss">LIVE</span>}
        {tip.status && tip.status !== 'pending' && <span className={`rounded px-1.5 py-px ${STATUS_STYLE[tip.status]}`}>{STATUS_LABEL[tip.status]}</span>}
        <span className="nums ml-auto text-sm text-fg">@{fmtOdd(tip.odd)}</span>
      </div>
      <ul className="mt-1 divide-y divide-line/60">
        {tip.legs.map((l, i) => (
          <Leg key={i} l={l} f={l.fixture ? fresh?.get(l.fixture.fixture.id) ?? l.fixture : null} multi={multi} onGame={onGame} />
        ))}
      </ul>
    </div>
  );
}

function Leg({ l, f, multi, onGame }: { l: ChatTipLeg; f: Fixture | null; multi: boolean; onGame?: (f: Fixture) => void }) {
  const live = f ? isLive(f) : false;
  const done = f ? isFinished(f) : false;
  const when = f?.fixture.date ?? l.date;
  const whenTxt = when
    ? /^\d{4}-\d{2}-\d{2}$/.test(when)
      ? new Date(`${when}T12:00:00`).toLocaleDateString('pt-PT', { day: '2-digit', month: '2-digit' })
      : new Date(when).toLocaleString('pt-PT', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
    : null;
  const score = f && (live || done) && f.goals.home != null ? `${f.goals.home}-${f.goals.away}` : null;
  const meta = [l.market, multi && l.odd > 0 ? `@${fmtOdd(l.odd)}` : null].filter(Boolean).join(' · ');
  return (
    <li className="flex items-center gap-2 py-1.5">
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1 text-[13px] font-semibold leading-tight">
          <Crest src={l.home_logo ?? f?.teams.home.logo} size="xs" />
          <span className="truncate">{l.home || '—'}</span>
          <span className={`nums shrink-0 rounded px-1 text-xs ${score ? (live ? 'bg-loss-soft font-extrabold text-loss' : 'bg-white/[0.06] font-extrabold') : 'font-normal text-dim'}`}>{score ?? 'vs'}</span>
          <span className="truncate">{l.away || '—'}</span>
          <Crest src={l.away_logo ?? f?.teams.away.logo} size="xs" />
        </div>
        <p className="mt-0.5 flex items-center gap-1.5 text-[11px] leading-tight">
          <span className="min-w-0 truncate text-amber">{meta}</span>
          <span className="ml-auto shrink-0 text-dim">
            {f && live ? (
              <span className="inline-flex items-center gap-1 font-bold text-loss">
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-loss" />
                {statusLabel(f)}
              </span>
            ) : f && done ? (
              <span className="font-bold text-sub">{statusLabel(f)}</span>
            ) : (
              whenTxt
            )}
          </span>
        </p>
      </div>
      {l.result && (
        <span
          className={`grid h-6 w-6 shrink-0 place-items-center rounded-full ${l.result === 'won' ? 'bg-win-soft text-win' : l.result === 'lost' ? 'bg-loss-soft text-loss' : 'bg-white/[0.06] text-sub'}`}
          title={LEG_RESULT[l.result]}
          aria-label={LEG_RESULT[l.result]}
        >
          {l.result === 'void' ? <span className="text-xs font-bold leading-none">–</span> : <Icon name={l.result === 'won' ? 'check' : 'x'} className="h-3.5 w-3.5" />}
        </span>
      )}
      {f && onGame && (
        <button
          type="button"
          onClick={() => onGame(f)}
          aria-label="Ver jogo"
          title={`Ver jogo${l.competition ? ` · ${l.competition}` : ''}`}
          className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-sub ring-1 ring-inset ring-line transition hover:bg-white/[0.06] hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber"
        >
          <Icon name="eye" className="h-3.5 w-3.5" />
        </button>
      )}
    </li>
  );
}

const LEG_RESULT = { won: 'Acertou', lost: 'Falhou', void: 'Anulado' } as const;

// --- Histórico de todas as tips partilhadas (também as perdidas, que saem da lista do chat) ---
type Range = 'today' | '7' | '30' | '90' | 'day';
type Result = 'all' | 'green' | 'red' | 'pending' | 'void';
type MarketCat = 'all' | 'result' | 'dc' | 'goals' | 'btts' | 'corners' | 'cards' | 'other';
const MARKET_CATS: { id: MarketCat; label: string }[] = [
  { id: 'all', label: 'Todos' },
  { id: 'result', label: 'Resultado' },
  { id: 'dc', label: 'Dupla hipótese' },
  { id: 'goals', label: 'Golos +/-' },
  { id: 'btts', label: 'Ambas marcam' },
  { id: 'corners', label: 'Cantos' },
  { id: 'cards', label: 'Cartões' },
  { id: 'other', label: 'Outros' },
];
const RESULTS: { id: Result; label: string }[] = [
  { id: 'all', label: 'Todas' },
  { id: 'green', label: 'Greens' },
  { id: 'red', label: 'Reds' },
  { id: 'pending', label: 'Pendentes' },
  { id: 'void', label: 'Anuladas' },
];
const RANGES: { id: Range; label: string }[] = [
  { id: 'today', label: 'Hoje' },
  { id: '7', label: '7 dias' },
  { id: '30', label: '30 dias' },
  { id: '90', label: '90 dias' },
  { id: 'day', label: 'Dia…' },
];
const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
function marketCat(market: string): Exclude<MarketCat, 'all'> {
  const m = ` ${fold(market)} `;
  if (/canto|corner/.test(m)) return 'corners';
  if (/cartao|cartoes|card|amarelo/.test(m)) return 'cards';
  if (/ambas|btts|both teams/.test(m)) return 'btts';
  if (/handicap|asiat|marcador|scorer|jogador|player|remate|resultado exato|correct score/.test(m)) return 'other';
  if (/dupla|double chance|[^a-z0-9]1 ?x[^a-z0-9]|[^a-z0-9]x ?2[^a-z0-9]|ou empate/.test(m)) return 'dc';
  if (/mais de|menos de|over|under|acima de|abaixo de|golos/.test(m)) return 'goals';
  return 'result';
}
const tipResult = (t: ChatTip): Exclude<Result, 'all'> =>
  t.status === 'green' || t.status === 'half_green' ? 'green' : t.status === 'red' || t.status === 'half_red' ? 'red' : t.status === 'void' ? 'void' : 'pending';
const isoDay = (d: Date) => d.toLocaleDateString('sv-SE', { timeZone: 'Europe/Lisbon' });

function TipsHistory({ admin, onClose, onGame }: { admin: boolean; onClose: () => void; onGame: (f: Fixture) => void }) {
  const [adding, setAdding] = useState(false);
  const [reloadN, setReloadN] = useState(0);
  const [range, setRange] = useState<Range>('7');
  const [day, setDay] = useState(() => isoDay(new Date()));
  const [result, setResult] = useState<Result>('all');
  const [cat, setCat] = useState<MarketCat>('all');
  const [kind, setKind] = useState<'all' | 'single' | 'multiple'>('all');
  const [q, setQ] = useState('');
  const [rows, setRows] = useState<ChatMsg[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [open, setOpen] = useState<Set<number>>(new Set());

  useEffect(() => {
    let alive = true;
    const today = isoDay(new Date());
    const from = range === 'day' ? day : range === 'today' ? today : isoDay(new Date(Date.now() - (+range - 1) * 86400e3));
    const to = range === 'day' ? day : null;
    setRows(null);
    setErr(null);
    chatTipsHistory(from, to)
      .then((r) => alive && setRows(r.filter((m) => m.tip?.legs?.length)))
      .catch((e) => alive && setErr((e as Error).message));
    return () => {
      alive = false;
    };
  }, [range, day, reloadN]);

  async function setStatus(id: number, st: AdminStatus) {
    try {
      const tip = await chatTipAdminStatus(id, st);
      setRows((l) => l?.map((m) => (m.id === id ? { ...m, tip } : m)) ?? null);
    } catch (e) {
      setErr((e as Error).message);
    }
  }
  async function remove(id: number) {
    if (!window.confirm('Apagar esta tip do histórico (e do chat)?')) return;
    try {
      await chatDelete(id, 'tips');
      setRows((l) => l?.filter((m) => m.id !== id) ?? null);
    } catch (e) {
      setErr((e as Error).message);
    }
  }

  const teams = useMemo(() => [...new Set((rows ?? []).flatMap((m) => m.tip!.legs.flatMap((l) => [l.home, l.away])).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt')), [rows]);

  const list = useMemo(() => {
    const words = fold(q).split(/\s+/).filter(Boolean);
    return (rows ?? []).filter((m) => {
      const t = m.tip!;
      if (result !== 'all' && tipResult(t) !== result) return false;
      if (kind !== 'all' && (t.legs.length > 1 ? 'multiple' : 'single') !== kind) return false;
      if (cat !== 'all' && !t.legs.some((l) => marketCat(l.market) === cat)) return false;
      if (words.length) {
        const hay = fold([m.nickname, ...t.legs.flatMap((l) => [l.home, l.away, l.competition, l.market])].filter(Boolean).join(' '));
        if (!words.every((w) => hay.includes(w))) return false;
      }
      return true;
    });
  }, [rows, result, kind, cat, q]);

  const stats = useMemo(() => {
    let g = 0, r = 0, units = 0, pend = 0;
    for (const m of list) {
      const res = tipResult(m.tip!);
      if (res === 'green') {
        g++;
        units += (m.tip!.odd || 1) - 1;
      } else if (res === 'red') {
        r++;
        units -= 1;
      } else if (res === 'pending') pend++;
    }
    return { g, r, pend, units, hit: g + r ? Math.round((g / (g + r)) * 100) : null };
  }, [list]);

  const allOpen = list.length > 0 && list.every((m) => open.has(m.id));
  const toggle = (id: number) =>
    setOpen((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const filtered = result !== 'all' || cat !== 'all' || kind !== 'all' || !!q;

  return (
    <Modal title="Histórico das tips partilhadas" onClose={onClose} wide>
      <div className="space-y-3">
        {admin &&
          (adding ? (
            <AdminAddTip
              onClose={() => setAdding(false)}
              onDone={() => {
                setAdding(false);
                setReloadN((n) => n + 1);
              }}
            />
          ) : (
            <button type="button" className="btn-ghost min-h-[44px] w-full border-dashed" onClick={() => setAdding(true)}>
              <Icon name="plus" className="h-4 w-4" /> Adicionar tip ao histórico (admin)
            </button>
          ))}
        {/* Dia */}
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Período">
          {RANGES.map((r) => (
            <button key={r.id} type="button" className={`chip ${range === r.id ? 'chip-on' : ''}`} aria-pressed={range === r.id} onClick={() => setRange(r.id)}>
              {r.id === 'day' && <Icon name="calendar" className="h-3.5 w-3.5" />}
              {r.label}
            </button>
          ))}
          {range === 'day' && (
            <input type="date" className="input h-9 w-auto py-1 text-sm" value={day} max={isoDay(new Date())} onChange={(e) => e.target.value && setDay(e.target.value)} aria-label="Dia" />
          )}
        </div>

        {/* Resultado + tipo */}
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Resultado">
          {RESULTS.map((r) => (
            <button key={r.id} type="button" className={`chip ${result === r.id ? 'chip-on' : ''}`} aria-pressed={result === r.id} onClick={() => setResult(r.id)}>
              {r.label}
            </button>
          ))}
          <span className="mx-1 h-5 w-px bg-line" aria-hidden />
          {(['all', 'single', 'multiple'] as const).map((k) => (
            <button key={k} type="button" className={`chip ${kind === k ? 'chip-on' : ''}`} aria-pressed={kind === k} onClick={() => setKind(k)}>
              {k === 'all' ? 'Simples e múltiplas' : k === 'single' ? 'Simples' : 'Múltiplas'}
            </button>
          ))}
        </div>

        {/* Mercado */}
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Mercado">
          {MARKET_CATS.map((c) => (
            <button key={c.id} type="button" className={`chip ${cat === c.id ? 'chip-on' : ''}`} aria-pressed={cat === c.id} onClick={() => setCat(c.id)}>
              {c.label}
            </button>
          ))}
        </div>

        {/* Equipa / liga / tipster */}
        <div className="relative">
          <Icon name="search" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-dim" />
          <input
            type="search"
            className="input pl-9"
            placeholder="Equipa, liga, mercado ou tipster"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            list="tips-history-teams"
            aria-label="Procurar por equipa, liga, mercado ou tipster"
          />
          <datalist id="tips-history-teams">
            {teams.map((t) => (
              <option key={t} value={t} />
            ))}
          </datalist>
        </div>

        {/* Resumo */}
        {rows && (
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Stat label="Tips" value={String(list.length)} sub={stats.pend ? `${stats.pend} por resolver` : undefined} />
            <Stat label="Greens / Reds" value={`${stats.g} / ${stats.r}`} />
            <Stat label="Acerto" value={stats.hit == null ? '—' : `${stats.hit}%`} tone={stats.hit == null ? undefined : stats.hit >= 50 ? 'win' : 'loss'} />
            <Stat label="Unidades" value={`${stats.units >= 0 ? '+' : ''}${stats.units.toFixed(2)}u`} sub="1u por tip" tone={stats.g + stats.r ? (stats.units >= 0 ? 'win' : 'loss') : undefined} />
          </div>
        )}

        <div className="flex items-center justify-between gap-2">
          <p className="text-xs text-dim">
            {filtered ? (
              <button
                type="button"
                className="font-semibold text-amber hover:underline"
                onClick={() => {
                  setResult('all');
                  setCat('all');
                  setKind('all');
                  setQ('');
                }}
              >
                Limpar filtros
              </button>
            ) : (
              'Resolvidas sozinhas de hora a hora.'
            )}
          </p>
          {!!list.length && (
            <button
              type="button"
              onClick={() => setOpen(allOpen ? new Set() : new Set(list.map((m) => m.id)))}
              className="inline-flex min-h-[36px] items-center gap-1 rounded-lg px-2 text-xs font-semibold text-sub hover:bg-white/[0.05] hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber"
            >
              <Icon name={allOpen ? 'chevronUp' : 'chevronDown'} className="h-3.5 w-3.5" />
              {allOpen ? 'Encolher todas' : 'Expandir todas'}
            </button>
          )}
        </div>

        {err && <p role="alert" className="text-sm text-loss">{err}</p>}
        {!rows && !err && <p className="py-6 text-center text-sm text-dim">A carregar…</p>}
        {rows && !list.length && <p className="py-6 text-center text-sm text-dim">{rows.length ? 'Nenhuma tip com estes filtros.' : 'Ainda não há tips partilhadas neste período.'}</p>}

        <ul className="space-y-2">
          {list.map((m) => (
            <HistoryItem
              key={m.id}
              m={m}
              open={open.has(m.id)}
              onToggle={() => toggle(m.id)}
              onGame={onGame}
              admin={admin ? { setStatus: (st) => setStatus(m.id, st), remove: () => remove(m.id) } : undefined}
            />
          ))}
        </ul>
      </div>
    </Modal>
  );
}

function Stat({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: 'win' | 'loss' }) {
  return (
    <div className="rounded-xl border border-line bg-white/[0.02] px-3 py-2">
      <p className="text-[11px] font-semibold uppercase tracking-wider text-dim">{label}</p>
      <p className={`nums text-lg font-extrabold leading-tight ${tone === 'win' ? 'text-win' : tone === 'loss' ? 'text-loss' : ''}`}>{value}</p>
      {sub && <p className="text-[11px] text-dim">{sub}</p>}
    </div>
  );
}

type AdminStatus = 'green' | 'red' | 'void' | 'pending';
const ADMIN_STATUS: { id: AdminStatus; label: string }[] = [
  { id: 'green', label: 'Green' },
  { id: 'red', label: 'Red' },
  { id: 'void', label: 'Anulada' },
  { id: 'pending', label: 'Pendente' },
];

function HistoryItem({
  m,
  open,
  onToggle,
  onGame,
  admin,
}: {
  m: ChatMsg;
  open: boolean;
  onToggle: () => void;
  onGame: (f: Fixture) => void;
  admin?: { setStatus: (s: AdminStatus) => void; remove: () => void };
}) {
  const t = m.tip!;
  const res = tipResult(t);
  const st = t.status && t.status !== 'pending' ? t.status : 'pending';
  const first = t.legs[0];
  const multi = t.legs.length > 1;
  const when = new Date(m.created_at).toLocaleString('pt-PT', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  const bar = res === 'green' ? 'border-l-win' : res === 'red' ? 'border-l-loss' : res === 'void' ? 'border-l-line' : 'border-l-wait';
  return (
    <li className={`overflow-hidden rounded-xl border border-l-4 border-line bg-white/[0.02] ${bar}`}>
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className="flex min-h-[52px] w-full items-center gap-2 px-3 py-2 text-left transition-colors hover:bg-white/[0.03] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-amber"
      >
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13px] font-semibold leading-tight">{multi ? `Múltipla · ${t.legs.length} jogos` : `${first.home || '—'} vs ${first.away || '—'}`}</p>
          <p className="mt-0.5 truncate text-[11px] leading-tight">
            <span className="text-amber">{multi ? t.legs.map((l) => l.home).filter(Boolean).join(', ') : first.market}</span>
            <span className="text-dim"> · {when}{m.nickname ? ` · ${m.nickname}` : ''}</span>
          </p>
        </div>
        <span className={`shrink-0 rounded px-1.5 py-px text-[10px] font-bold tracking-wide ${STATUS_STYLE[st]}`}>{STATUS_LABEL[st]}</span>
        <span className="nums shrink-0 text-sm font-bold">@{fmtOdd(t.odd)}</span>
        <Icon name="chevronDown" className={`h-4 w-4 shrink-0 text-sub transition-transform duration-200 motion-reduce:transition-none ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div className="border-t border-line/60 px-3 pb-2">
          <TipBody tip={t} onGame={onGame} />
          {t.note && <p className="mt-1 whitespace-pre-wrap break-words text-xs text-sub">“{t.note}”</p>}
          {admin && (
            <div className="mt-2 flex flex-wrap items-center gap-1.5 border-t border-line/60 pt-2" role="group" aria-label="Resultado (admin)">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-dim">Admin</span>
              {ADMIN_STATUS.map((s) => (
                <button key={s.id} type="button" className={`chip ${st === s.id ? 'chip-on' : ''}`} aria-pressed={st === s.id} onClick={() => st !== s.id && admin.setStatus(s.id)}>
                  {s.label}
                </button>
              ))}
              <button type="button" className="chip ml-auto text-loss" onClick={admin.remove}>
                <Icon name="trash" className="h-3.5 w-3.5" /> Apagar
              </button>
              {t.history && <span className="w-full text-[11px] text-dim">Metida pelo admin: só aparece no histórico.</span>}
            </div>
          )}
        </div>
      )}
    </li>
  );
}

// --- Admin: meter uma tip no histórico (com data e resultado) ---
interface LegDraft {
  home: string;
  away: string;
  competition: string;
  market: string;
  odd: string;
  result: '' | 'won' | 'lost' | 'void';
}
const emptyLeg = (): LegDraft => ({ home: '', away: '', competition: '', market: '', odd: '', result: '' });
const LEG_RES: { id: LegDraft['result']; label: string }[] = [
  { id: '', label: 'Por resolver' },
  { id: 'won', label: 'Acertou' },
  { id: 'lost', label: 'Falhou' },
  { id: 'void', label: 'Anulado' },
];
const localNow = () => {
  const d = new Date();
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
};
const toNum = (s: string) => parseFloat(s.replace(',', '.'));
const BET_TO_TIP: Partial<Record<string, AdminStatus>> = { green: 'green', half_green: 'green', red: 'red', half_red: 'red', void: 'void', pending: 'pending' };

function AdminAddTip({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const { bets } = useData();
  const recent = useMemo(() => [...bets].sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 60), [bets]);
  const [at, setAt] = useState(localNow);
  const [legs, setLegs] = useState<LegDraft[]>([emptyLeg()]);
  const [status, setStatus] = useState<'auto' | AdminStatus>('auto');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const odd = legs.reduce((a, l) => a * (toNum(l.odd) || 1), 1);
  const autoStatus: AdminStatus = legs.some((l) => l.result === 'lost')
    ? 'red'
    : legs.every((l) => l.result)
      ? legs.every((l) => l.result === 'void')
        ? 'void'
        : 'green'
      : 'pending';
  const final = status === 'auto' ? autoStatus : status;
  const set = (i: number, patch: Partial<LegDraft>) => setLegs((l) => l.map((x, j) => (j === i ? { ...x, ...patch } : x)));

  function fromBet(id: string) {
    const b = recent.find((x) => x.id === id);
    if (!b) return;
    const t = tipFromBet(b);
    const st = BET_TO_TIP[b.status] ?? 'pending';
    setLegs(
      t.legs.map((l) => ({
        home: l.home ?? '',
        away: l.away ?? '',
        competition: l.competition ?? '',
        market: l.market ?? '',
        odd: l.odd ? String(l.odd) : '',
        result: st === 'green' ? 'won' : st === 'void' ? 'void' : '',
      })),
    );
    setStatus(st === 'pending' ? 'auto' : st);
    if (b.event_date) setAt(`${b.event_date}T12:00`);
  }

  async function save() {
    setErr(null);
    const clean = legs.filter((l) => l.home.trim() || l.market.trim());
    if (!clean.length) return setErr('Preenche pelo menos um jogo (equipas e mercado).');
    if (clean.some((l) => !l.home.trim() || !l.away.trim() || !l.market.trim())) return setErr('Cada jogo precisa da equipa da casa, de fora e do mercado.');
    if (clean.some((l) => !(toNum(l.odd) > 1))) return setErr('Cada jogo precisa de uma odd maior que 1.');
    const when = new Date(at);
    if (Number.isNaN(when.getTime())) return setErr('Data inválida.');
    setBusy(true);
    try {
      const day = lisbonDay(when.toISOString());
      let tip: ChatTip = {
        kind: clean.length > 1 ? 'multiple' : 'single',
        odd: +clean.reduce((a, l) => a * toNum(l.odd), 1).toFixed(2),
        legs: clean.map((l) => ({
          home: l.home.trim(),
          away: l.away.trim(),
          competition: l.competition.trim() || null,
          market: l.market.trim(),
          odd: +toNum(l.odd).toFixed(2),
          date: day,
          result: l.result || null,
        })),
        status: final,
        note: note.trim() || null,
        ...(final !== 'pending' ? { manual: true, settled_at: new Date().toISOString() } : {}),
      };
      // Liga aos jogos da API (logos, "Ver jogo" e resolução automática se ficar pendente); sem resposta em 8 s segue sem.
      const base = tip;
      tip = await Promise.race([linkFixtures(base), new Promise<ChatTip>((r) => setTimeout(() => r(base), 8000))]).catch(() => base);
      await chatTipAdminAdd(tip, when.toISOString());
      onDone();
    } catch (e) {
      setErr((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3 rounded-xl border border-amber/40 bg-amber-soft/40 p-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-bold">Adicionar tip ao histórico</p>
        <button type="button" className="grid h-9 w-9 place-items-center rounded-lg text-dim hover:text-fg" aria-label="Fechar" onClick={onClose}>
          <Icon name="x" className="h-4 w-4" />
        </button>
      </div>
      {recent.length > 0 && (
        <label className="block text-xs text-sub">
          Preencher a partir de uma aposta minha
          <select className="input mt-1" defaultValue="" onChange={(e) => fromBet(e.target.value)}>
            <option value="">— escolher —</option>
            {recent.map((b) => (
              <option key={b.id} value={b.id}>
                {b.event_date} · {b.home && b.away ? `${b.home} vs ${b.away}` : (b.selection ?? '—')} · {b.market ?? ''} @{fmtOdd(b.odd)}
              </option>
            ))}
          </select>
        </label>
      )}
      <label className="block text-xs text-sub">
        Data e hora em que foi dada
        <input type="datetime-local" className="input mt-1" value={at} max={localNow()} onChange={(e) => setAt(e.target.value)} />
      </label>
      <ul className="space-y-2">
        {legs.map((l, i) => (
          <li key={i} className="space-y-2 rounded-lg border border-line bg-card p-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-dim">Jogo {i + 1}</span>
              {legs.length > 1 && (
                <button
                  type="button"
                  className="grid h-8 w-8 place-items-center rounded-lg text-dim hover:text-loss"
                  aria-label={`Remover jogo ${i + 1}`}
                  onClick={() => setLegs((x) => x.filter((_, j) => j !== i))}
                >
                  <Icon name="trash" className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <input className="input" placeholder="Casa" aria-label="Equipa da casa" value={l.home} onChange={(e) => set(i, { home: e.target.value })} />
              <input className="input" placeholder="Fora" aria-label="Equipa de fora" value={l.away} onChange={(e) => set(i, { away: e.target.value })} />
              <input className="input col-span-2" placeholder="Mercado (ex.: Mais de 2,5 golos)" aria-label="Mercado" value={l.market} onChange={(e) => set(i, { market: e.target.value })} />
              <input className="input" placeholder="Liga (opcional)" aria-label="Liga" value={l.competition} onChange={(e) => set(i, { competition: e.target.value })} />
              <input className="input nums" inputMode="decimal" placeholder="Odd" aria-label="Odd" value={l.odd} onChange={(e) => set(i, { odd: e.target.value })} />
            </div>
            <div className="flex flex-wrap gap-1.5" role="group" aria-label={`Resultado do jogo ${i + 1}`}>
              {LEG_RES.map((r) => (
                <button key={r.id} type="button" className={`chip ${l.result === r.id ? 'chip-on' : ''}`} aria-pressed={l.result === r.id} onClick={() => set(i, { result: r.id })}>
                  {r.label}
                </button>
              ))}
            </div>
          </li>
        ))}
      </ul>
      <button type="button" className="btn-ghost min-h-[40px] w-full" onClick={() => setLegs((x) => [...x, emptyLeg()])}>
        <Icon name="plus" className="h-4 w-4" /> Mais um jogo (múltipla)
      </button>
      <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Resultado da tip">
        <span className="text-xs text-sub">Resultado:</span>
        <button type="button" className={`chip ${status === 'auto' ? 'chip-on' : ''}`} aria-pressed={status === 'auto'} onClick={() => setStatus('auto')}>
          Pelos jogos ({ADMIN_STATUS.find((s) => s.id === autoStatus)!.label})
        </button>
        {ADMIN_STATUS.map((s) => (
          <button key={s.id} type="button" className={`chip ${status === s.id ? 'chip-on' : ''}`} aria-pressed={status === s.id} onClick={() => setStatus(s.id)}>
            {s.label}
          </button>
        ))}
      </div>
      <textarea className="input min-h-[60px]" maxLength={300} placeholder="Comentário (opcional)" aria-label="Comentário" value={note} onChange={(e) => setNote(e.target.value)} />
      {err && (
        <p role="alert" className="text-sm text-loss">
          {err}
        </p>
      )}
      <div className="flex items-center justify-between gap-2">
        <span className="nums text-sm text-sub">
          Odd total <b className="text-fg">@{fmtOdd(odd)}</b>
        </span>
        <button type="button" className="btn-primary min-h-[44px]" disabled={busy} onClick={save}>
          <Icon name="save" className="h-4 w-4" /> {busy ? 'A guardar…' : 'Guardar no histórico'}
        </button>
      </div>
      <p className="text-[11px] text-dim">Fica só no histórico (não aparece na lista do chat). As pendentes dos últimos 14 dias resolvem-se sozinhas se o jogo for encontrado.</p>
    </div>
  );
}

type Write = 'ok' | 'plan' | 'nick';

/** Porque é que não pode escrever, com o caminho para resolver. */
function NoWrite({ why, onGo, share }: { why: Exclude<Write, 'ok'>; onGo: () => void; share?: boolean }) {
  return why === 'plan' ? (
    <>
      {share ? 'Partilhar' : 'Escrever'} no chat é para quem tem um plano ativo.{' '}
      <Link to="/pro" className="font-semibold text-amber underline-offset-2 hover:underline" onClick={onGo}>
        Ver planos
      </Link>
    </>
  ) : (
    <>
      Para {share ? 'partilhares' : 'escreveres'} no chat escolhe um nickname nas{' '}
      <Link to="/definicoes" className="font-semibold text-amber underline-offset-2 hover:underline" onClick={onGo}>
        Definições
      </Link>
      .
    </>
  );
}

function Composer({ canWrite, known }: { canWrite: Write; known: string[] }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const ref = useRef<HTMLTextAreaElement>(null);
  // Menção a ser escrita: o "@..." imediatamente antes do cursor.
  const [tag, setTag] = useState<{ q: string; at: number } | null>(null);
  const [found, setFound] = useState<string[]>([]);
  const [pickI, setPickI] = useState(0);
  const sugg = useMemo(() => {
    if (!tag) return [];
    const q = tag.q.toLowerCase();
    return [...new Set([...known.filter((n) => n.toLowerCase().startsWith(q)), ...found])].slice(0, 6);
  }, [tag, known, found]);

  useEffect(() => {
    setFound([]);
    setPickI(0);
    if (!tag?.q) return;
    let alive = true;
    const t = setTimeout(async () => {
      const { data } = await supabase.rpc('chat_nicknames', { p_q: tag.q });
      if (alive) setFound(((data as { nickname: string }[] | null) ?? []).map((r) => r.nickname));
    }, 250);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [tag?.q]);

  function onType(v: string, caret: number) {
    setText(v);
    const m = /(^|\s)@([^\s@]{0,30})$/u.exec(v.slice(0, caret));
    setTag(m ? { q: m[2], at: caret - m[2].length - 1 } : null);
  }

  function pick(nick: string) {
    if (!tag) return;
    const end = tag.at + 1 + tag.q.length;
    const v = `${text.slice(0, tag.at)}@${nick} ${text.slice(end)}`.slice(0, 500);
    setText(v);
    setTag(null);
    const pos = tag.at + nick.length + 2;
    requestAnimationFrame(() => {
      ref.current?.focus();
      ref.current?.setSelectionRange(pos, pos);
    });
  }

  if (canWrite !== 'ok')
    return (
      <p className="border-t border-line p-3 text-center text-sm text-sub">
        <NoWrite why={canWrite} onGo={() => chatUi.close()} />
      </p>
    );

  async function send() {
    const body = text.trim();
    if (!body || busy) return;
    setBusy(true);
    setErr(null);
    try {
      await chatSend('chat', { body });
      setText('');
      setTag(null);
      ref.current?.focus();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      className="border-t border-line p-2"
      onSubmit={(e) => {
        e.preventDefault();
        void send();
      }}
    >
      {err && (
        <p role="alert" className="px-1 pb-1.5 text-xs text-loss">
          {err}
        </p>
      )}
      {tag && sugg.length > 0 && (
        <ul role="listbox" aria-label="Mencionar" className="mb-1.5 overflow-hidden rounded-xl border border-line bg-panel shadow-lg">
          {sugg.map((n, i) => (
            <li key={n} role="option" aria-selected={i === pickI}>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pick(n)}
                className={`flex min-h-[40px] w-full items-center gap-2 px-3 text-left text-sm ${i === pickI ? 'bg-white/[0.06] text-fg' : 'text-sub hover:bg-white/[0.04]'}`}
              >
                <span className="text-sky-300">@</span>
                <span className="truncate font-semibold">{n}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex items-end gap-2">
        <label className="sr-only" htmlFor="chat-input">
          Mensagem
        </label>
        <textarea
          id="chat-input"
          ref={ref}
          rows={1}
          maxLength={500}
          value={text}
          onChange={(e) => onType(e.target.value, e.target.selectionStart ?? e.target.value.length)}
          onKeyDown={(e) => {
            if (tag && sugg.length > 0) {
              if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                e.preventDefault();
                setPickI((i) => (i + (e.key === 'ArrowDown' ? 1 : sugg.length - 1)) % sugg.length);
                return;
              }
              if (e.key === 'Enter' || e.key === 'Tab') {
                e.preventDefault();
                pick(sugg[Math.min(pickI, sugg.length - 1)]);
                return;
              }
              if (e.key === 'Escape') {
                e.preventDefault();
                setTag(null);
                return;
              }
            }
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              void send();
            }
          }}
          placeholder="@ para mencionar"
          className="input max-h-32 min-h-[44px] flex-1 resize-none py-2.5 text-base sm:text-sm"
        />
        <button type="submit" disabled={!text.trim() || busy} aria-label="Enviar" className="btn-primary grid h-11 w-11 shrink-0 place-items-center p-0">
          <Icon name="send" className="h-4 w-4" />
        </button>
      </div>
    </form>
  );
}

/** Pré-visualização da aposta + comentário opcional antes de a partilhar no separador Tips. */
function ShareModal({ draft, canWrite }: { draft: ChatTip; canWrite: Write }) {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [tip, setTip] = useState<ChatTip>(draft);

  // Liga logo os jogos à API para a pré-visualização já mostrar os logos e a hora.
  useEffect(() => {
    let alive = true;
    void linkFixtures(draft).then((t) => alive && setTip(t));
    return () => {
      alive = false;
    };
  }, [draft]);

  async function share() {
    setBusy(true);
    setErr(null);
    try {
      const linked = await linkFixtures(tip);
      const moment = linked.moment ?? (linked.legs.some((l) => l.fixture && isLive(l.fixture)) ? 'live' : 'pre');
      await chatSend('tips', { tip: { ...linked, moment, note: note.trim() || null } });
      chatUi.cancelShare();
      chatUi.open('tips');
    } catch (e) {
      setErr((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <Modal title="Partilhar no chat" onClose={() => chatUi.cancelShare()}>
      <div className="space-y-4">
        <div className="rounded-xl border border-line p-3">
          <TipBody tip={tip} />
        </div>
        {canWrite === 'ok' ? (
          <>
            <div>
              <label htmlFor="tip-note" className="label">
                Comentário (opcional)
              </label>
              <textarea id="tip-note" rows={2} maxLength={280} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Porque gostas desta aposta?" className="input w-full resize-none text-base sm:text-sm" />
            </div>
            {err && (
              <p role="alert" className="text-sm text-loss">
                {err}
              </p>
            )}
            <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
              <button type="button" className="btn-ghost min-h-[44px]" onClick={() => chatUi.cancelShare()}>
                Cancelar
              </button>
              <button type="button" className="btn-primary min-h-[44px] px-5" onClick={share} disabled={busy}>
                <Icon name="share" className="h-4 w-4" /> {busy ? 'A partilhar…' : 'Partilhar em Tips'}
              </button>
            </div>
          </>
        ) : (
          <p className="text-sm text-sub">
            <NoWrite why={canWrite} share onGo={() => chatUi.cancelShare()} />
          </p>
        )}
      </div>
    </Modal>
  );
}

/** Escolher uma das minhas apostas para partilhar. */
function PickBet({ onClose }: { onClose: () => void }) {
  const { bets } = useData();
  const recent = useMemo(() => [...bets].sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 40), [bets]);
  return (
    <Modal title="Partilhar uma aposta minha" onClose={onClose}>
      {recent.length === 0 ? (
        <p className="text-sm text-sub">Ainda não registaste apostas. Regista-as na Banca e depois partilha-as aqui.</p>
      ) : (
        <ul className="-mx-2 space-y-1">
          {recent.map((b) => (
            <li key={b.id}>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  chatUi.share(tipFromBet(b));
                }}
                className="flex min-h-[52px] w-full items-center gap-3 rounded-xl px-2 text-left transition-colors hover:bg-white/[0.05] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber"
              >
                <span className="min-w-0 flex-1">
                  <BetMatch b={b} className="text-sm font-semibold" />
                  <span className="block truncate text-xs text-dim">
                    {new Date(`${b.event_date}T12:00:00`).toLocaleDateString('pt-PT', { day: '2-digit', month: '2-digit' })} · {b.market ?? b.selection ?? '—'}
                  </span>
                </span>
                <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold ${STATUS_STYLE[b.status]}`}>{STATUS_LABEL[b.status]}</span>
                <span className="nums shrink-0 text-sm font-bold">@{fmtOdd(b.odd)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}
