import { useCallback, useEffect, useRef, useState } from 'react';
import { Icon } from './Icon';
import { SkeletonList } from './ui';
import { replyTicket, setTicketStatus, STATUS_CLS, STATUS_LABEL, ticketMessages, type Ticket, type TicketMessage, type TicketStatus } from '../lib/support';

const when = (s: string) => new Date(s).toLocaleString('pt-PT', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

/** Estado do pedido em etiqueta. */
export function StatusBadge({ status }: { status: TicketStatus }) {
  return <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold ring-1 ring-inset ${STATUS_CLS[status]}`}>{STATUS_LABEL[status]}</span>;
}

/** Quem ajuda neste pedido. */
export function AgentBadge({ name }: { name: string }) {
  return (
    <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-white/[0.05] px-2 py-0.5 text-[11px] font-semibold text-fg ring-1 ring-inset ring-line">
      <span className="grid h-4 w-4 place-items-center rounded-full bg-amber text-[9px] font-extrabold text-ink">{name.slice(0, 1).toUpperCase()}</span>
      {name}
    </span>
  );
}

/**
 * Conversa de um pedido. `staff`: vista do admin (as respostas saem como o agente e pode mudar o estado).
 * Atualiza sozinha a cada 15 s enquanto está aberta.
 */
export function SupportThread({ ticket, staff = false, onChange }: { ticket: Ticket; staff?: boolean; onChange: () => void }) {
  const [msgs, setMsgs] = useState<TicketMessage[] | null>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const end = useRef<HTMLDivElement>(null);

  const load = useCallback(() => ticketMessages(ticket.id).then(setMsgs, (e: Error) => setErr(e.message)), [ticket.id]);
  useEffect(() => {
    setMsgs(null);
    void load();
    const t = window.setInterval(() => document.visibilityState === 'visible' && void load(), 15000);
    return () => window.clearInterval(t);
  }, [load]);
  // Bloco com chaves: no Chrome recente o scrollIntoView devolve uma Promise, e o React tomava-a pela limpeza do efeito.
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'nearest' });
  }, [msgs?.length]);

  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setErr(null);
    try {
      await fn();
      await load();
      onChange();
    } catch (e) {
      setErr((e as Error).message);
    }
    setBusy(false);
  }

  const send = () => {
    const body = text.trim();
    if (!body) return;
    void run(async () => {
      await replyTicket(ticket.id, body);
      setText('');
    });
  };

  return (
    <div className="card flex flex-col">
      <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-3">
        <h2 className="min-w-0 flex-1 truncate font-bold">{ticket.subject}</h2>
        <AgentBadge name={ticket.agent_name} />
        <StatusBadge status={ticket.status} />
      </div>
      {staff && (
        <p className="border-b border-line px-4 py-2 text-xs text-sub">
          {ticket.email ?? 'sem email'}
          {ticket.nickname ? ` · ${ticket.nickname}` : ''} · aberto a {when(ticket.created_at)}
        </p>
      )}

      <div className="max-h-[60vh] min-h-[200px] space-y-3 overflow-y-auto px-4 py-4">
        {!msgs ? (
          <SkeletonList rows={3} />
        ) : (
          msgs.map((m) => {
            if (m.author === 'system')
              return (
                <div key={m.id} className="flex items-start gap-2.5">
                  <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-amber text-sm font-extrabold text-ink">{ticket.agent_name.slice(0, 1).toUpperCase()}</span>
                  <div className="rounded-2xl rounded-tl-sm border border-amber/30 bg-amber-soft px-3.5 py-2.5 text-sm">
                    <p className="text-[11px] font-bold text-amber">{ticket.agent_name}</p>
                    <p className="mt-0.5 text-fg">{m.body}</p>
                  </div>
                </div>
              );
            // Do lado direito: as mensagens de quem está a ver (o utilizador na página de apoio, o agente no admin).
            const mine = staff ? m.author === 'agent' : m.author === 'user';
            return (
              <div key={m.id} className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
                <div className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-sm ${mine ? 'rounded-tr-sm bg-amber/15 text-fg' : 'rounded-tl-sm border border-line bg-white/[0.03] text-fg'}`}>
                  <p className="text-[11px] font-semibold text-sub">
                    {m.author === 'agent' ? ticket.agent_name : staff ? ticket.nickname || 'Utilizador' : 'Tu'} · {when(m.created_at)}
                  </p>
                  <p className="mt-0.5 whitespace-pre-wrap break-words">{m.body}</p>
                </div>
              </div>
            );
          })
        )}
        <div ref={end} />
      </div>

      <div className="space-y-2 border-t border-line p-3">
        {ticket.status === 'closed' && !staff && <p className="text-xs text-dim">Este pedido está fechado. Se escreveres, volta a abrir.</p>}
        <textarea
          className="input min-h-[80px] w-full resize-y"
          placeholder={staff ? `Responder como ${ticket.agent_name}…` : 'Escreve a tua mensagem…'}
          value={text}
          maxLength={4000}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) send();
          }}
          aria-label="Mensagem"
        />
        <div className="flex flex-wrap items-center gap-2">
          <button className="btn-primary min-h-[40px]" disabled={busy || !text.trim()} onClick={send}>
            <Icon name="send" className="h-4 w-4" /> {busy ? 'A enviar…' : 'Enviar'}
          </button>
          {staff ? (
            <select
              className="input w-auto"
              value={ticket.status}
              disabled={busy}
              onChange={(e) => void run(() => setTicketStatus(ticket.id, e.target.value as TicketStatus))}
              aria-label="Estado do pedido"
            >
              {(Object.keys(STATUS_LABEL) as TicketStatus[]).map((s) => (
                <option key={s} value={s}>
                  {STATUS_LABEL[s]}
                </option>
              ))}
            </select>
          ) : (
            ticket.status !== 'closed' && (
              <button className="btn-ghost min-h-[40px]" disabled={busy} onClick={() => void run(() => setTicketStatus(ticket.id, 'closed'))}>
                <Icon name="check" className="h-4 w-4" /> Marcar como resolvido
              </button>
            )
          )}
          {err && <span className="text-xs text-loss">{err}</span>}
        </div>
      </div>
    </div>
  );
}
