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
  agent_name: string;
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
export interface Agent {
  id: string;
  name: string;
  active: boolean;
}

const must = <T>(r: { data: T | null; error: { message: string } | null }): T => {
  if (r.error) throw new Error(r.error.message);
  return r.data as T;
};

export const myTickets = async () =>
  must(await supabase.from('support_tickets').select('id, user_id, subject, status, agent_name, created_at, updated_at').order('updated_at', { ascending: false }).limit(200)) as Ticket[];
export const ticketMessages = async (id: string) =>
  must(await supabase.from('support_messages').select('id, ticket_id, author, body, created_at').eq('ticket_id', id).order('id')) as TicketMessage[];
export const openTicket = async (subject: string, body: string, agent?: string | null) =>
  must(await supabase.rpc('support_open', { p_subject: subject, p_body: body, p_agent: agent ?? null })) as string;
/** Saudação do sistema (igual à que o servidor grava no pedido). */
export const greeting = (name: string) => `Olá, sou o ${name} e estou aqui para te ajudar.`;
export const replyTicket = async (id: string, body: string) => void must(await supabase.rpc('support_reply', { p_ticket: id, p_body: body }));
export const setTicketStatus = async (id: string, status: TicketStatus) => void must(await supabase.rpc('support_set_status', { p_ticket: id, p_status: status }));

// Admin
export const allTickets = async () => must(await supabase.rpc('support_admin_list')) as Ticket[];
export const listAgents = async () => must(await supabase.from('support_agents').select('id, name, active').order('created_at')) as Agent[];
export const saveAgent = async (a: { id?: string; name: string; active: boolean }) =>
  void must(a.id ? await supabase.from('support_agents').update({ name: a.name, active: a.active }).eq('id', a.id) : await supabase.from('support_agents').insert({ name: a.name, active: a.active }));
export const deleteAgent = async (id: string) => void must(await supabase.from('support_agents').delete().eq('id', id));
