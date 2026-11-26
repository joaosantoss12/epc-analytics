// Registo global das previsões (tabela `ledger`, ver migração 0028):
//  { action: 'record', rows }    → com sessão: guarda até 300 linhas (a 1.ª escrita de cada fixture+fonte+mercado ganha).
//  { action: 'closing', fixture, odds, fair } → com sessão: odd de fecho das linhas desse jogo que ainda não a têm.
//  { action: 'settle' }          → cron (30 min): liquida no servidor os jogos acabados, com o resultado oficial.
//  { action: 'chat-settle' }     → cron (1 h): resolve as tips partilhadas no chat (os reds saem da lista).
// A liquidação tem cadeado (1×/20 min) e só gasta pedidos com a quota do dia folgada; os jogos vêm da cache partilhada.
import { admin, cors, json, usageToday } from '../_shared/apifootball.ts';
import { authUser } from '../_shared/auth.ts';
import { chatSettleRun } from '../_shared/chatSettle.ts';
import { footballData } from '../_shared/data.ts';
import { type Fx, type Settle, FINISHED, VOIDED, settleDone } from '../_shared/settle.ts';

const MAX_ROWS = 300;
const LOCK_KEY = 'ledger-settle-lock';
const LOCK_S = 20 * 60;
const BATCHES = 6;
const FAMILIES = new Set(['1x2', 'dc', 'ou', 'btts', 'team', 'ah', 'half', 'corners', 'cards', 'sot', 'other']);
const SETTLE_T = new Set(['count', 'result', 'btts', 'diff', 'next', 'window', 'player']);

const num = (x: unknown, lo: number, hi: number) => (typeof x === 'number' && isFinite(x) && x > lo && x < hi ? x : null);
const str = (x: unknown, max: number) => (typeof x === 'string' && x.length > 0 && x.length <= max ? x : null);

/** Valida uma linha vinda do cliente; null se não servir. */
function clean(r: Record<string, unknown>) {
  const fixture = typeof r.fixture === 'number' && Number.isInteger(r.fixture) && r.fixture > 0 ? r.fixture : null;
  const source = str(r.source, 24);
  const key = str(r.key, 64);
  const q = num(r.q, 0, 1);
  const family = str(r.family, 12);
  if (!fixture || !source || !key || q == null || !family || !FAMILIES.has(family)) return null;
  const s = r.settle as { t?: unknown } | null | undefined;
  const settle = s && typeof s === 'object' && SETTLE_T.has(String(s.t)) && JSON.stringify(s).length < 400 ? s : null;
  const kickoff = typeof r.kickoff === 'number' && r.kickoff > 1.5e9 && r.kickoff < 4e9 ? new Date(r.kickoff * 1000).toISOString() : null;
  return {
    fixture,
    source,
    key,
    league: typeof r.league === 'number' && Number.isInteger(r.league) ? r.league : null,
    kickoff,
    family,
    minute: typeof r.minute === 'number' && r.minute >= 0 && r.minute <= 130 ? Math.round(r.minute) : null,
    q,
    model: num(r.model, 0, 1),
    market: num(r.market, 0, 1),
    odd: num(r.odd, 1, 1000),
    strength: str(r.strength, 16),
    settle,
  };
}

async function settleRun() {
  // Cadeado: o cron corre de 30 em 30 min, mas um pedido repetido não volta a gastar a quota.
  const { data: lock } = await admin.from('api_cache').select('fetched_at').eq('key', LOCK_KEY).maybeSingle();
  if (lock && Date.now() - new Date(lock.fetched_at).getTime() < LOCK_S * 1000) return { skipped: 'locked' };
  await admin.from('api_cache').upsert({ key: LOCK_KEY, data: {}, fetched_at: new Date().toISOString() });

  const { calls, limit } = await usageToday();
  if (calls > limit * 0.8) return { skipped: 'quota' };

  // Jogos com pelo menos 2h30 desde o início (acabados de certeza, salvo atrasos) e ainda com linhas por liquidar.
  const before = new Date(Date.now() - 2.5 * 3600e3).toISOString();
  const { data: open } = await admin
    .from('ledger')
    .select('fixture, kickoff')
    .eq('outcome', 'open')
    .lt('kickoff', before)
    .order('kickoff', { ascending: true })
    .limit(2000);
  const ids = [...new Set((open ?? []).map((r) => Number(r.fixture)))].slice(0, BATCHES * 20);
  const kick = new Map((open ?? []).map((r) => [Number(r.fixture), new Date(r.kickoff).getTime()]));
  let settled = 0;
  let fixtures = 0;
  for (let i = 0; i < ids.length; i += 20) {
    const batch = ids.slice(i, i + 20);
    const r = await footballData('fixtures', { ids: batch.join('-') });
    if (r.error && !r.data) break;
    const got = new Map((((r.data as { response?: Fx[] })?.response ?? []) as Fx[]).map((f) => [f.fixture.id, f]));
    for (const id of batch) {
      const f = got.get(id);
      const st = f?.fixture.status.short;
      const old = Date.now() - (kick.get(id) ?? Date.now()) > 3 * 86400e3;
      // Por acabar: espera (salvo se já passaram 3 dias, aí fica sem efeito).
      if (!f || !st || (!FINISHED.includes(st) && !VOIDED.includes(st))) {
        if (old) await admin.from('ledger').update({ outcome: 'void', settled_at: new Date().toISOString() }).eq('fixture', id).eq('outcome', 'open');
        continue;
      }
      const { data: rows } = await admin.from('ledger').select('source, key, settle').eq('fixture', id).eq('outcome', 'open');
      const now = new Date().toISOString();
      const groups = new Map<string, { source: string; key: string }[]>();
      for (const row of rows ?? []) {
        const o = VOIDED.includes(st) ? 'void' : settleDone(row.settle as Settle | null, f);
        groups.set(o, [...(groups.get(o) ?? []), row]);
      }
      for (const [outcome, list] of groups) {
        // Uma atualização por resultado e fonte (as chaves vão no filtro `in`).
        const bySource = new Map<string, string[]>();
        for (const x of list) bySource.set(x.source, [...(bySource.get(x.source) ?? []), x.key]);
        for (const [source, keys] of bySource) {
          await admin.from('ledger').update({ outcome, settled_at: now }).eq('fixture', id).eq('source', source).in('key', keys);
          settled += keys.length;
        }
      }
      fixtures++;
    }
  }
  return { fixtures, settled };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;

  if (body.action === 'settle') {
    try {
      return json(await settleRun());
    } catch (e) {
      console.error('ledger settle', e);
      return json({ error: 'settle failed' }, 500);
    }
  }

  if (body.action === 'chat-settle') {
    try {
      return json(await chatSettleRun());
    } catch (e) {
      console.error('chat settle', e);
      return json({ error: 'chat settle failed' }, 500);
    }
  }

  const user = authUser(req);
  if (!user) return json({ error: 'Sessão inválida.' }, 401);

  if (body.action === 'record') {
    const raw = Array.isArray(body.rows) ? (body.rows as Record<string, unknown>[]).slice(0, MAX_ROWS) : [];
    const rows = raw.map((r) => (r && typeof r === 'object' ? clean(r) : null)).filter((r): r is NonNullable<typeof r> => !!r);
    // Só jogos por começar ou a decorrer (nada de "previsões" escritas depois do resultado).
    const now = Date.now();
    const ok = rows.filter((r) => !r.kickoff || new Date(r.kickoff).getTime() > now - 2.5 * 3600e3);
    const { error } = ok.length ? await admin.from('ledger').upsert(ok, { onConflict: 'fixture,source,key', ignoreDuplicates: true }) : { error: null };
    if (!ok.length) return json({ ok: true, n: 0 });
    if (error) {
      console.error('ledger record', error);
      return json({ error: 'Não foi possível guardar.' }, 500);
    }
    return json({ ok: true, n: ok.length });
  }

  if (body.action === 'closing') {
    const fixture = typeof body.fixture === 'number' && Number.isInteger(body.fixture) ? body.fixture : null;
    const odds = (body.odds ?? {}) as Record<string, unknown>;
    const fair = (body.fair ?? {}) as Record<string, unknown>;
    if (!fixture) return json({ error: 'Pedido inválido.' }, 400);
    // Só depois do apito (a odd de fecho é a última antes do início) e só onde ainda não há.
    const { data: rows } = await admin.from('ledger').select('source, key, kickoff, created_at').eq('fixture', fixture).is('oc', null).limit(500);
    let n = 0;
    for (const r of rows ?? []) {
      const kickoff = r.kickoff ? new Date(r.kickoff).getTime() : null;
      if (!kickoff || kickoff > Date.now() || new Date(r.created_at).getTime() > kickoff - 5 * 60e3) continue;
      const oc = num(odds[r.key], 1, 1000);
      if (oc == null) continue;
      await admin.from('ledger').update({ oc, pc: num(fair[r.key], 0, 1) }).eq('fixture', fixture).eq('source', r.source).eq('key', r.key).is('oc', null);
      n++;
    }
    return json({ ok: true, n });
  }

  return json({ error: 'Pedido inválido.' }, 400);
});
