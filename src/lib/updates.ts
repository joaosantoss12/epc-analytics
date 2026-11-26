// Novidades da app: o utilizador vê num modal as que saíram desde a última vez que as fechou (guardado neste dispositivo).
// Para anunciar algo novo, acrescenta uma entrada NO TOPO de UPDATES com um `id` maior do que o anterior.
import type { IconName } from '../components/Icon';

export interface AppUpdate {
  /** Sempre a subir: é por aqui que se sabe o que já foi visto. */
  id: number;
  /** AAAA-MM-DD */
  date: string;
  icon: IconName;
  title: string;
  body: string;
  /** Ícone a mostrar no texto ("carrega no ✨"), quando a novidade vive atrás de um ícone. */
  hintIcon?: IconName;
  /** Onde abrir ao carregar em "Ver"; 'chat' abre o chat flutuante. */
  to?: string;
}

export const UPDATES: AppUpdate[] = [
  {
    id: 9,
    date: '2026-11-26',
    icon: 'activity',
    title: 'Painel do jogo mais claro',
    body: 'Ao abrir um jogo, a previsão tem agora Top 5 pré-jogo e Top 5 agora, e cada previsão diz se veio do Motor ou da IA. Também estão mais visíveis as odds ao vivo e os mercados.',
    to: '/jogos',
  },
  {
    id: 8,
    date: '2026-11-26',
    icon: 'sparkles',
    title: 'Temas sazonais',
    body: 'Neve, Natal ou Halloween. Escolhe o tema nas Definições ou no ícone do canto superior direito.',
    hintIcon: 'sparkles',
    to: '/definicoes',
  },
  {
    id: 7,
    date: '2026-11-26',
    icon: 'chat',
    title: 'Chat da comunidade',
    body: 'Conversa em direto com os outros apostadores: menções com @, reações e links. Abre no botão flutuante.',
    to: 'chat',
  },
  {
    id: 6,
    date: '2026-11-26',
    icon: 'share',
    title: 'Partilha de tips',
    body: 'Partilha uma aposta ou uma previsão no chat com um toque (menu da aposta → Partilhar no chat). As tips ficam no separador Tips do chat.',
  },
  {
    id: 5,
    date: '2026-11-26',
    icon: 'stethoscope',
    title: 'Diagnóstico de cada pessoa na Comunidade',
    body: 'Na página Comunidade podes ver o diagnóstico público de cada apostador: onde ganha, onde perde e como gere a banca.',
    to: '/comunidade',
  },
  {
    id: 4,
    date: '2026-11-26',
    icon: 'bell',
    title: 'Bots de notificações com Telegram',
    body: 'Cria bots que te avisam quando um jogo cumpre as tuas condições e recebe os alertas também no Telegram.',
    to: '/bots',
  },
  {
    id: 3,
    date: '2026-11-26',
    icon: 'book',
    title: 'Tutorial em cada página',
    body: 'Cada página tem um botão "?" ao lado do título que explica como funciona, com um vídeo. Abre sozinho até marcares "Não voltar a mostrar".',
  },
  {
    id: 2,
    date: '2026-11-26',
    icon: 'settings',
    title: 'Definições renovadas',
    body: 'As Definições da conta estão mais arrumadas, em duas colunas. Agora também podes cancelar ou retomar a renovação da subscrição.',
    to: '/definicoes',
  },
  {
    id: 1,
    date: '2026-11-26',
    icon: 'menu',
    title: 'Ações rápidas nas apostas',
    body: 'No histórico de apostas, o botão de opções está mais visível: resultado, cashout, editar, duplicar ou partilhar.',
    to: '/banca',
  },
];

const KEY = 'stakely:updates-seen';
export const UPDATES_SEEN_EVENT = 'stakely:updates-seen';
const latest = () => UPDATES.reduce((m, u) => Math.max(m, u.id), 0);

/** null = este dispositivo nunca registou nada (conta nova ou primeira vez desde que há novidades). */
export function seenUpdateId(): number | null {
  try {
    const v = localStorage.getItem(KEY);
    return v == null ? null : Number(v) || 0;
  } catch {
    return null;
  }
}

export function unseenUpdates(): AppUpdate[] {
  const seen = seenUpdateId() ?? 0;
  return UPDATES.filter((u) => u.id > seen);
}

/** O modal de novidades ainda vai abrir: os tutoriais das páginas esperam por ele. */
let pending = unseenUpdates().length > 0;
export const updatesPending = () => pending;

export function markUpdatesSeen() {
  try {
    localStorage.setItem(KEY, String(latest()));
  } catch {
    // Sem armazenamento: volta a aparecer na próxima visita.
  }
  pending = false;
  window.dispatchEvent(new Event(UPDATES_SEEN_EVENT));
}
