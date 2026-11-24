// Corre por cron a cada minuto (ver README). Lê os jogos ao vivo (1 pedido partilhado, cache 60s) e avalia os bots ativos.
// Só usa marcador e minuto (vem no live=all): nenhum pedido extra por jogo.
// De 5 em 5 minutos liquida os disparos pendentes com 1 pedido `fixtures?ids=` (até 20 jogos).
import { admin, json } from '../_shared/apifootball.ts';
import { dataCall, footballData } from '../_shared/data.ts';
import { type BotConfig, type LiveGame, MAX_FIRES, marketName, matches, settle } from '../_shared/bots.ts';
import { type PushMessage, type PushSub, sendPush } from '../_shared/push.ts';
import { esc, sendTelegram } from '../_shared/telegram.ts';

// Regras antigas (antes dos bots): lista de condições, todas têm de bater.
type Field = 'minute' | 'goals_total' | 'goals_home' | 'goals_away' | 'goal_diff' | 'red_cards';
interface Condition {
  field: Field;
  op: 'gte' | 'lte' | 'eq';
  value: number;
}
interface Live extends LiveGame {
  league: { id: number; name: string };
  teams: { home: { name: string }; away: { name: string } };
  score?: { halftime?: { home: number | null; away: number | null } | null; fulltime?: { home: number | null; away: number | null } | null };
}
interface Rule {
  id: string;
  user_id: string;
  name: string;
  leagues: number[] | null;
  conditions: Condition[] | null;
  config: Partial<BotConfig> | null;
  market: string | null;
  telegram: boolean;
  push: boolean;
}

function read(f: Live, field: Field) {
  const h = f.goals.home ?? 0;
  const a = f.goals.away ?? 0;
  switch (field) {
    case 'minute': return f.fixture.status.elapsed ?? 0;
    case 'goals_total': return h + a;
    case 'goals_home': return h;
    case 'goals_away': return a;
    case 'goal_diff': return h - a;
    case 'red_cards': return (f.events ?? []).filter((e) => e.type === 'Card' && e.detail === 'Red Card').length;
  }
}
const test = (v: number, c: Condition) => (c.op === 'gte' ? v >= c.value : c.op === 'lte' ? v <= c.value : v === c.value);

function ruleMatches(r: Rule, f: Live) {
  const legacy = (!r.config || !Object.keys(r.config).length) && (r.conditions ?? []).length > 0;
  if (!legacy) return matches(r.config ?? {}, r.leagues ?? [], f);
  if (r.leagues?.length && !r.leagues.includes(f.league.id)) return false;
  return ['1H', '2H', 'HT'].includes(f.fixture.status.short) && r.conditions!.every((c) => test(read(f, c.field), c));
}

const FINISHED = ['FT', 'AET', 'PEN'];
const VOID = ['PST', 'CANC', 'ABD', 'AWD', 'WO'];

Deno.serve(async (req) => {
  if (req.headers.get('x-cron-secret') !== Deno.env.get('CRON_SECRET') || !Deno.env.get('CRON_SECRET')) {
    return json({ error: 'forbidden' }, 403);
  }
  if (Deno.env.get('ALERTS_ENABLED') !== 'true') return json({ skipped: 'ALERTS_ENABLED != true' });

  const { data: rulesRaw } = await admin
    .from('alert_rules')
    .select('id, user_id, name, leagues, conditions, config, market, telegram, push')
    .eq('active', true);
  let rules = (rulesRaw ?? []) as Rule[];

  // Só MASTER, ELITE (ou PRO dado à mão, sem plano) e admins: filtra antes de gastar o pedido ao vivo.
  const userIds = [...new Set(rules.map((r) => r.user_id))];
  const { data: profiles } = userIds.length
    ? await admin.from('profiles').select('id, telegram_chat_id, pro_until, pro_plan, is_admin').in('id', userIds)
    : { data: [] };
  const byUser = new Map((profiles ?? []).map((p) => [p.id, p]));
  rules = rules.filter((r) => {
    const p = byUser.get(r.user_id);
    return p?.is_admin || (p?.pro_until && new Date(p.pro_until) > new Date() && p.pro_plan !== 'pro');
  });

  let all: Live[] | null = null;
  let cached = true;
  let hits = 0;
  let pushed = 0;
  if (rules.length) {
    const live = await footballData('fixtures', { live: 'all' });
    cached = live.cached;
    all = (live.data as { response: Live[] }).response ?? [];
    const fixtures = all.filter((f) => ['1H', '2H', 'HT'].includes(f.fixture.status.short));

    // Disparos anteriores nestes jogos (para não repetir, ou repetir só depois do cooldown).
    const prev = new Map<string, { n: number; at: number }>();
    if (fixtures.length) {
      const { data } = await admin
        .from('alert_hits')
        .select('rule_id, fixture_id, n, created_at')
        .in('rule_id', rules.map((r) => r.id))
        .in('fixture_id', fixtures.map((f) => f.fixture.id));
      for (const h of data ?? []) {
        const k = `${h.rule_id}:${h.fixture_id}`;
        const at = new Date(h.created_at).getTime();
        const cur = prev.get(k);
        if (!cur || h.n > cur.n) prev.set(k, { n: h.n, at });
      }
    }

    const outbox = new Map<string, PushMessage[]>();
    for (const rule of rules) {
      const prof = byUser.get(rule.user_id)!;
      for (const f of fixtures) {
        if (!ruleMatches(rule, f)) continue;
        const before = prev.get(`${rule.id}:${f.fixture.id}`);
        let n = 1;
        if (before) {
          const cool = rule.config?.refire;
          if (!cool || before.n >= MAX_FIRES || Date.now() - before.at < cool * 60_000) continue;
          n = before.n + 1;
        }
        const market = rule.market && rule.market !== 'none' ? rule.market : null;
        const payload = {
          league: f.league.name,
          home: f.teams.home.name,
          away: f.teams.away.name,
          score: `${f.goals.home ?? 0}-${f.goals.away ?? 0}`,
          gh: f.goals.home ?? 0,
          ga: f.goals.away ?? 0,
          minute: f.fixture.status.short === 'HT' ? 'Int.' : f.fixture.status.elapsed,
        };
        const { error } = await admin
          .from('alert_hits')
          .insert({ rule_id: rule.id, user_id: rule.user_id, fixture_id: f.fixture.id, payload, market, n });
        if (error) continue; // corrida com outra execução: já disparou
        hits++;
        const minute = typeof payload.minute === 'number' ? `${payload.minute}'` : payload.minute;
        if (rule.push) {
          const list = outbox.get(rule.user_id) ?? [];
          list.push({
            title: rule.name,
            body: `${payload.home} ${payload.score} ${payload.away} · ${minute}${market ? ` · ${marketName(market)}` : ''}`,
            url: '/bots',
            tag: `${rule.id}-${f.fixture.id}-${n}`,
            silent: Boolean(rule.config?.silent),
          });
          outbox.set(rule.user_id, list);
        }
        if (rule.telegram && prof.telegram_chat_id) {
          await sendTelegram(
            prof.telegram_chat_id,
            `🔔 <b>${esc(rule.name)}</b>\n${esc(payload.home)} ${payload.score} ${esc(payload.away)}\n⏱ ${minute} · ${esc(payload.league)}`,
          );
        }
      }
    }

    if (outbox.size) {
      const { data: subs } = await admin.from('push_subscriptions').select('id, user_id, endpoint, p256dh, auth').in('user_id', [...outbox.keys()]);
      for (const [uid, msgs] of outbox) {
        const mine = (subs ?? []).filter((s) => s.user_id === uid) as (PushSub & { user_id: string })[];
        for (const m of msgs) pushed += await sendPush(mine, m);
      }
    }
  }

  const settled = new Date().getUTCMinutes() % 5 === 0 ? await settlePending(all) : 0;
  return json({ live: all?.length ?? null, rules: rules.length, hits, pushed, settled, cached });
});

/** Fecha os disparos com mercado cujos jogos já acabaram. No máximo 1 pedido à API. */
async function settlePending(live: Live[] | null) {
  const { data: pending } = await admin
    .from('alert_hits')
    .select('id, fixture_id, market, payload, created_at')
    .is('result', null)
    .not('market', 'is', null)
    .order('created_at')
    .limit(300);
  if (!pending?.length) return 0;

  const liveIds = new Set((live ?? []).map((f) => f.fixture.id));
  const now = Date.now();
  let done = 0;

  // Sem resultado ao fim de 2 dias: anula (jogo suspenso, falta de dados…).
  const stale = pending.filter((h) => now - new Date(h.created_at).getTime() > 2 * 86400_000).map((h) => h.id);
  if (stale.length) {
    await admin.from('alert_hits').update({ result: 'void', settled_at: new Date().toISOString() }).in('id', stale);
    done += stale.length;
  }

  // Candidatos: já não estão ao vivo (ou, sem lista ao vivo, disparados há mais de 2h).
  const ids = [
    ...new Set(
      pending
        .filter((h) => !stale.includes(h.id))
        .filter((h) => (live ? !liveIds.has(h.fixture_id) : now - new Date(h.created_at).getTime() > 2 * 3600_000))
        .map((h) => h.fixture_id),
    ),
  ].slice(0, 20);
  if (!ids.length) return done;

  const res = await dataCall('fixtures', { ids: ids.join('-') });
  if (res.error) return done;
  for (const f of (res.data!.response as Live[]) ?? []) {
    const st = f.fixture.status.short;
    const mine = pending.filter((h) => h.fixture_id === f.fixture.id);
    if (VOID.includes(st)) {
      await admin.from('alert_hits').update({ result: 'void', settled_at: new Date().toISOString() }).in('id', mine.map((h) => h.id));
      done += mine.length;
      continue;
    }
    if (!FINISHED.includes(st)) continue;
    // Mercados liquidam aos 90': em prolongamento usa o resultado do tempo regulamentar.
    const ftS = f.score?.fulltime;
    const ft = { h: ftS?.home ?? f.goals.home ?? 0, a: ftS?.away ?? f.goals.away ?? 0 };
    const ht = { h: f.score?.halftime?.home ?? 0, a: f.score?.halftime?.away ?? 0 };
    for (const h of mine) {
      const p = h.payload as { gh?: number; ga?: number; score?: string };
      const [sh, sa] = (p.score ?? '0-0').split('-').map(Number);
      const result = settle(h.market!, ft, ht, { h: p.gh ?? sh, a: p.ga ?? sa });
      if (!result) continue;
      await admin.from('alert_hits').update({ result, settled_at: new Date().toISOString() }).eq('id', h.id);
      done++;
    }
  }
  return done;
}
