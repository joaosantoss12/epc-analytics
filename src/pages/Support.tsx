import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Icon } from '../components/Icon';
import { StaffBubble, StatusBadge, SupportThread } from '../components/SupportThread';
import { EmptyState, PageHeader, Segmented, SkeletonList } from '../components/ui';
import { GREETING, myTickets, openTicket, STATUS_LABEL, type Ticket, type TicketStatus } from '../lib/support';

type Filter = 'all' | TicketStatus;
const when = (s: string) => new Date(s).toLocaleDateString('pt-PT', { day: 'numeric', month: 'short' });

/** Filtros por estado, com a contagem de cada um. */
export function TicketFilter({ list, value, onChange }: { list: Ticket[]; value: Filter; onChange: (f: Filter) => void }) {
  const n = (s: TicketStatus) => list.filter((t) => t.status === s).length;
  return (
    <Segmented
      label="Filtrar pedidos"
      value={value}
      onChange={onChange}
      options={[
        { value: 'all', label: `Todos · ${list.length}` },
        { value: 'waiting', label: `${STATUS_LABEL.waiting} · ${n('waiting')}` },
        { value: 'open', label: `Abertos · ${n('open')}` },
        { value: 'closed', label: `Fechados · ${n('closed')}` },
      ]}
    />
  );
}

/** Lista de pedidos (o selecionado fica marcado). */
export function TicketList({ list, selected, onSelect, staff = false }: { list: Ticket[]; selected?: string | null; onSelect: (id: string) => void; staff?: boolean }) {
  return (
    <ul className="space-y-2">
      {list.map((t) => (
        <li key={t.id}>
          <button
            onClick={() => onSelect(t.id)}
            className={`card w-full space-y-2 p-3.5 text-left transition-colors hover:border-amber/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber ${selected === t.id ? 'border-amber/60 ring-1 ring-amber/40' : ''}`}
          >
            <p className="flex items-start gap-2">
              <span className="min-w-0 flex-1 truncate font-semibold">{t.subject}</span>
              <span className="nums shrink-0 text-[11px] text-dim">{when(t.updated_at)}</span>
            </p>
            {staff && <p className="truncate text-xs text-sub">{t.email ?? t.nickname ?? 'sem email'}</p>}
            <p className="flex flex-wrap items-center gap-1.5">
              <StatusBadge status={t.status} />
            </p>
          </button>
        </li>
      ))}
    </ul>
  );
}

export default function Support() {
  const [params, setParams] = useSearchParams();
  const [list, setList] = useState<Ticket[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>('all');
  const [creating, setCreating] = useState(false);
  const selected = params.get('id');

  const load = useCallback(() => myTickets().then(setList, (e: Error) => setErr(e.message)), []);
  useEffect(() => {
    void load();
  }, [load]);

  const shown = useMemo(() => (list ?? []).filter((t) => filter === 'all' || t.status === filter), [list, filter]);
  const ticket = list?.find((t) => t.id === selected) ?? null;
  const select = (id: string | null) => {
    setCreating(false);
    setParams(id ? { id } : {}, { replace: false });
  };

  return (
    <div className="mx-auto max-w-[calc(24rem_+_70%)] space-y-6">
      <PageHeader
        icon="send"
        title="Apoio"
        subtitle="Fala connosco: dúvidas, problemas com a conta ou pagamentos, sugestões. Vês aqui todos os teus pedidos e as respostas."
        actions={
          <button
            className="btn-primary"
            onClick={() => {
              select(null);
              setCreating(true);
            }}
          >
            <Icon name="plus" className="h-4 w-4" /> Novo pedido
          </button>
        }
      />
      {err && (
        <p role="alert" className="text-sm text-loss">
          {err}
        </p>
      )}
      {!list && !err ? (
        <SkeletonList rows={4} />
      ) : (
        list && (
          <div className="space-y-3">
          {list.length > 0 && <TicketFilter list={list} value={filter} onChange={setFilter} />}
          <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
            <div className={`space-y-3 ${ticket || creating ? 'hidden lg:block' : ''}`}>
              {list.length === 0 ? (
                <EmptyState icon="send" title="Ainda não tens pedidos">
                  Carrega em <b>Novo pedido</b> e conta-nos o que precisas.
                </EmptyState>
              ) : (
                shown.length > 0 && <TicketList list={shown} selected={selected} onSelect={select} />
              )}
            </div>
            {(ticket || creating) && (
            <div>
              <button className="mb-3 inline-flex items-center gap-1 text-sm text-sub hover:text-fg lg:hidden" onClick={() => select(null)}>
                <Icon name="chevronLeft" className="h-4 w-4" /> Os meus pedidos
              </button>
              {creating ? (
                <NewTicket
                  onCancel={() => setCreating(false)}
                  onCreated={async (id) => {
                    await load();
                    select(id);
                  }}
                />
              ) : (
                ticket && <SupportThread key={ticket.id} ticket={ticket} onChange={() => void load()} />
              )}
            </div>
            )}
          </div>
          </div>
        )
      )}
    </div>
  );
}

/** Novo pedido em formato chat: abre já com a saudação da equipa; a primeira mensagem cria o pedido. */
function NewTicket({ onCancel, onCreated }: { onCancel: () => void; onCreated: (id: string) => void | Promise<void> }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function send() {
    const body = text.trim();
    if (!body || busy) return;
    // O assunto é a primeira linha da mensagem (cortada).
    const first = body.split(/\r?\n/)[0].trim();
    const subject = first.length > 70 ? `${first.slice(0, 67).trimEnd()}…` : first;
    setBusy(true);
    setErr(null);
    try {
      await onCreated(await openTicket(subject, body));
    } catch (e2) {
      setErr((e2 as Error).message);
      setBusy(false);
    }
  }

  return (
    <div className="card flex flex-col">
      <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-3">
        <h2 className="min-w-0 flex-1 truncate font-bold">Novo pedido</h2>
      </div>
      <div className="min-h-[200px] space-y-3 px-4 py-4">
        <StaffBubble text={GREETING} />
      </div>
      <div className="space-y-2 border-t border-line p-3">
        <textarea
          className="input min-h-[80px] w-full resize-y"
          placeholder="Escreve a tua mensagem: conta-nos o que se passa…"
          value={text}
          maxLength={4000}
          autoFocus
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) void send();
          }}
          aria-label="Mensagem"
        />
        <div className="flex flex-wrap items-center gap-2">
          <button className="btn-primary min-h-[40px]" disabled={busy || !text.trim()} onClick={() => void send()}>
            <Icon name="send" className="h-4 w-4" /> {busy ? 'A enviar…' : 'Enviar'}
          </button>
          <button type="button" className="btn-ghost min-h-[40px]" onClick={onCancel}>
            Cancelar
          </button>
          {err && (
            <span role="alert" className="text-xs text-loss">
              {err}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
