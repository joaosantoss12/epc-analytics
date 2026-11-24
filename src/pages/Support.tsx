import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Icon } from '../components/Icon';
import { AgentBadge, StatusBadge, SupportThread } from '../components/SupportThread';
import { EmptyState, PageHeader, Segmented, SkeletonList } from '../components/ui';
import { myTickets, openTicket, STATUS_LABEL, type Ticket, type TicketStatus } from '../lib/support';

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
              <AgentBadge name={t.agent_name} />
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
    <div className="space-y-6">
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
          <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
            <div className={`space-y-3 ${ticket || creating ? 'hidden lg:block' : ''}`}>
              {list.length > 0 && <TicketFilter list={list} value={filter} onChange={setFilter} />}
              {list.length === 0 ? (
                <EmptyState icon="send" title="Ainda não tens pedidos">
                  Carrega em <b>Novo pedido</b> e conta-nos o que precisas.
                </EmptyState>
              ) : shown.length === 0 ? (
                <p className="text-sm text-sub">Nenhum pedido neste filtro.</p>
              ) : (
                <TicketList list={shown} selected={selected} onSelect={select} />
              )}
            </div>
            <div className={ticket || creating ? '' : 'hidden lg:block'}>
              {(ticket || creating) && (
                <button className="mb-3 inline-flex items-center gap-1 text-sm text-sub hover:text-fg lg:hidden" onClick={() => select(null)}>
                  <Icon name="chevronLeft" className="h-4 w-4" /> Os meus pedidos
                </button>
              )}
              {creating ? (
                <NewTicket
                  onCancel={() => setCreating(false)}
                  onCreated={async (id) => {
                    await load();
                    select(id);
                  }}
                />
              ) : ticket ? (
                <SupportThread key={ticket.id} ticket={ticket} onChange={() => void load()} />
              ) : (
                list.length > 0 && <div className="card grid min-h-[200px] place-items-center p-6 text-center text-sm text-sub">Escolhe um pedido para ver a conversa.</div>
              )}
            </div>
          </div>
        )
      )}
    </div>
  );
}

function NewTicket({ onCancel, onCreated }: { onCancel: () => void; onCreated: (id: string) => void | Promise<void> }) {
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const ok = subject.trim() && body.trim();

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!ok) return;
    setBusy(true);
    setErr(null);
    try {
      await onCreated(await openTicket(subject.trim(), body.trim()));
    } catch (e2) {
      setErr((e2 as Error).message);
      setBusy(false);
    }
  }

  return (
    <form className="card space-y-4 p-5" onSubmit={submit}>
      <h2 className="font-bold">Novo pedido</h2>
      <label className="block space-y-1 text-sm">
        <span className="text-sub">Assunto</span>
        <input className="input w-full" maxLength={120} value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="Ex.: Não consigo ver o meu plano" required />
      </label>
      <label className="block space-y-1 text-sm">
        <span className="text-sub">Mensagem</span>
        <textarea className="input min-h-[140px] w-full resize-y" maxLength={4000} value={body} onChange={(e) => setBody(e.target.value)} placeholder="Conta-nos o que se passa, com o máximo de detalhe." required />
      </label>
      {err && (
        <p role="alert" className="text-sm text-loss">
          {err}
        </p>
      )}
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <button type="button" className="btn-ghost min-h-[44px]" onClick={onCancel}>
          Cancelar
        </button>
        <button type="submit" className="btn-primary min-h-[44px]" disabled={!ok || busy}>
          <Icon name="send" className="h-4 w-4" /> {busy ? 'A enviar…' : 'Enviar pedido'}
        </button>
      </div>
    </form>
  );
}
