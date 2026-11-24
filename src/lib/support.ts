import { supabase } from './supabase';

/** 'waiting' = a aguardar resposta da equipa · 'open' = aberto (a equipa respondeu) · 'closed' = fechado. */
export type TicketStatus = 'waiting' | 'open' | 'closed';

export const STATUS_LABEL: Record<TicketStatus, string> = { waiting: 'A aguardar resposta', open: 'Aberto', closed: 'Fechado' };
export const STATUS_CLS: Record<TicketStatus, string> = {
  waiting: 'bg-amber-soft text-amber ring-amber/30',
  open: 'bg-win-soft text-win ring-win/30',
  closed: 'bg-white/[0.05] text-dim ring-line',
};

export interface Ticket {
  id: string;
  user_id: string;
  subject: string;
  status: TicketStatus;
  created_at: string;
  updated_at: string;
  /** Só na lista do admin. */
  nickname?: string | null;
  email?: string | null;
  messages?: number;
}
export interface TicketMessage {
  id: number;
  ticket_id: string;
  author: 'user' | 'agent' | 'system';
  body: string;
  created_at: string;
}

const must = <T>(r: { data: T | null; error: { message: string } | null }): T => {
  if (r.error) throw new Error(r.error.message);
  return r.data as T;
};

/** Só os pedidos de quem tem a sessão (a RLS deixa os admins ler todos: aqui filtra-se sempre pelo próprio). */
export async function myTickets() {
  const uid = (await supabase.auth.getSession()).data.session?.user.id;
  if (!uid) return [] as Ticket[];
  return must(
    await supabase.from('support_tickets').select('id, user_id, subject, status, created_at, updated_at').eq('user_id', uid).order('updated_at', { ascending: false }).limit(200),
  ) as Ticket[];
}
export const ticketMessages = async (id: string) =>
  must(await supabase.from('support_messages').select('id, ticket_id, author, body, created_at').eq('ticket_id', id).order('id')) as TicketMessage[];
export const openTicket = async (subject: string, body: string) => must(await supabase.rpc('support_open', { p_subject: subject, p_body: body })) as string;
/** Quem responde, para o utilizador (a equipa não tem nomes individuais). */
export const STAFF_NAME = 'Apoio EPC';
/** Saudação do sistema (igual à que o servidor grava no pedido). */
export const GREETING = 'Envia o teu problema neste chat e em breve vais receber ajuda!';
export const replyTicket = async (id: string, body: string) => void must(await supabase.rpc('support_reply', { p_ticket: id, p_body: body }));
export const setTicketStatus = async (id: string, status: TicketStatus) => void must(await supabase.rpc('support_set_status', { p_ticket: id, p_status: status }));

// Admin
export const allTickets = async () => must(await supabase.rpc('support_admin_list')) as Ticket[];
