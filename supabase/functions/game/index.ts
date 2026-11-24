// Craques — o jogo de cartas. Corpo: { action, ...dados }. Tudo o que vale fichas, cartas ou Elo decide-se aqui
// (service role); a app só mostra. As cartas saem do pool montado por gamepool.ts (estatísticas reais, refeitas
// todas as semanas) e os jogos correm no `simulate` do gamecore.ts com uma semente guardada, para se poderem rever.
// Nada aqui chama a API-Football diretamente: o pool avança em segundo plano, com o teto dele.
import { admin, cors, json } from '../_shared/apifootball.ts';
import { careerActions } from './career.ts';
import { aiClubs, FRESH_DAYS, poolStatus, poolStep, toPlayer, type DbPlayer } from '../_shared/gamepool.ts';
import {
  aiReward,
  bestLineup,
  bestXI,
  BOT_K,
  BOT_LEVELS,
  botClub,
  botCrest,
  DAY_CAP,
  DAY_CAP_PRO,
  defaultCrest,
  defenseReward,
  drawRarities,
  eloDelta,
  firstWinBonus,
  FORMATION_LIST,
  naturalStyle,
  outcomeOf,
  packById,
  PVP_SAME_RIVAL,
  PVP_SAME_RIVAL_PRO,
  pvpReward,
  rewardShare,
  SAME_CLUB_FULL,
  rate,
  rng32,
  sellValue,
  simulate,
  START_COINS,
  STYLE_LIST,
  validClubName,
  validCrest,
  WELCOME_POS,
  type Formation,
  type Lineup,
  type PackDef,
  type Player,
  type Pos,
  type Style,
} from '../_shared/gamecore.ts';
import {
  addGoal,
  advance,
  eventName,
  fixturesOf,
  isEuropean,
  isKo,
  ME,
  myTie,
  newSeason,
  pensHome,
  playOthers,
  seasonEnd,
  type EuroComp,
  type SeasonData,
} from '../_shared/gameseason.ts';

/** Teto da coleção: obriga a vender repetidas de vez em quando e mantém a base de dados pequena. */
const MAX_CARDS = 1200;
/** Jogos contra a IA guardados por clube (os mais antigos apagam-se); os online ficam 30 dias. */
const KEEP_AI = 30;
/** Jogos de temporada guardados (uma temporada tem até ~50 do jogador). */
const KEEP_SEASON = 60;
/** Jogos da carreira de treinador guardados (os da temporada em curso e um pouco da anterior). */
const KEEP_CAREER = 80;
const PVP_DAYS = 30;

interface Squad {
  formation: Formation;
  style: Style;
  slots: (number | null)[];
}
interface Profile {
  user_id: string;
  club: string;
  crest: unknown;
  coins: number;
  elo: number;
  best_elo: number;
  w: number;
  d: number;
  l: number;
  gf: number;
  ga: number;
  pvp: number;
  dw: number;
  dd: number;
  dl: number;
  streak: number;
  last_daily: string | null;
  day: string | null;
  day_matches: number;
  beaten: number[];
  squad: Partial<Squad>;
  squad_ovr: number;
  created_at: string;
}
interface CardRow {
  id: number;
  pid: number;
  at: string;
}
type Body = Record<string, unknown>;

class GameError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}
function fail(message: string, status = 400): never {
  throw new GameError(message, status);
}
function must<T>(r: { data: T | null; error: { message: string } | null }): T {
  if (r.error) {
    console.error(r.error);
    fail('Erro na base de dados. Tenta outra vez.', 500);
  }
  return r.data as T;
}

/** Dia de hoje em Lisboa (é o dia do prémio diário e dos limites de jogos). */
const lisbon = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Lisbon' }).format(d);
const dayBefore = (s: string) => new Date(Date.parse(`${s}T12:00:00Z`) - 86400_000).toISOString().slice(0, 10);
const newSeed = () => crypto.getRandomValues(new Uint32Array(1))[0] >>> 1;
const since = (hours: number) => new Date(Date.now() - hours * 3600_000).toISOString();

/** Trabalho que não precisa de atrasar a resposta (o pool, limpezas). */
function later(p: Promise<unknown>) {
  const safe = p.catch((e) => console.error(e));
  (globalThis as { EdgeRuntime?: { waitUntil(p: Promise<unknown>): void } }).EdgeRuntime?.waitUntil(safe);
}

// ───────────── Leituras ─────────────

const PLAYER_COLS = 'id, name, photo, nat, nat_code, age, club_id, club, club_logo, league, pos, ovr, attrs, rarity, stats';

async function playersByIds(ids: Iterable<number>): Promise<Map<number, Player>> {
  const uniq = [...new Set(ids)];
  const chunks: number[][] = [];
  for (let i = 0; i < uniq.length; i += 150) chunks.push(uniq.slice(i, i + 150));
  const res = await Promise.all(chunks.map((c) => admin.from('game_players').select(PLAYER_COLS).in('id', c)));
  const out = new Map<number, Player>();
  for (const r of res) for (const row of must(r) as DbPlayer[]) out.set(row.id, toPlayer(row));
  return out;
}

async function allCards(uid: string): Promise<CardRow[]> {
  const out: CardRow[] = [];
  for (let from = 0; ; from += 1000) {
    const rows = must(await admin.from('game_cards').select('id, player_id, created_at').eq('user_id', uid).order('id').range(from, from + 999)) as {
      id: number;
      player_id: number;
      created_at: string;
    }[];
    for (const r of rows) out.push({ id: r.id, pid: r.player_id, at: r.created_at });
    if (rows.length < 1000) break;
  }
  return out;
}

const profileOf = async (uid: string) => must(await admin.from('game_profiles').select('*').eq('user_id', uid).maybeSingle()) as Profile | null;
async function needProfile(uid: string): Promise<Profile> {
  return (await profileOf(uid)) ?? fail('Ainda não tens clube.', 409);
}
const packsOf = async (uid: string) => must(await admin.from('game_packs').select('id, kind, created_at').eq('user_id', uid).order('id')) ?? [];

/** O onze guardado de um clube, com as cartas que ainda tem (uma carta vendida deixa o lugar vazio). */
async function lineupOf(uid: string, squad: Partial<Squad> | null, style?: Style) {
  const slots = Array.from({ length: 11 }, (_, i) => {
    const v = squad?.slots?.[i];
    return Number.isInteger(v) ? (v as number) : null;
  });
  const ids = slots.filter((x): x is number => x != null);
  const owned = ids.length
    ? (must(await admin.from('game_cards').select('id, player_id').eq('user_id', uid).in('id', ids)) as { id: number; player_id: number }[])
    : [];
  const pidOf = new Map(owned.map((c) => [c.id, c.player_id]));
  const ps = await playersByIds(pidOf.values());
  const used = new Set<number>();
  const players = slots.map((cid) => {
    const pid = cid == null ? undefined : pidOf.get(cid);
    if (pid == null || used.has(pid)) return null;
    used.add(pid);
    return ps.get(pid) ?? null;
  });
  const formation = FORMATION_LIST.includes(squad?.formation as Formation) ? (squad!.formation as Formation) : '4-4-2';
  const lineup: Lineup = { formation, style: style ?? (STYLE_LIST.includes(squad?.style as Style) ? (squad!.style as Style) : 'posse'), players };
  return { lineup, complete: players.every(Boolean) };
}

/** Os dois onzes ficam gravados como estavam no jogo (as cartas são vivas e mudam). */
const snap = (l: Lineup) => ({
  f: l.formation,
  s: l.style,
  ps: l.players.map((p) => p && { id: p.id, n: p.name, ph: p.photo, pos: p.pos, o: p.ovr, nc: p.natCode, cl: p.clubLogo, r: p.rarity }),
});

function dailyInfo(p: Profile, today: string) {
  const claimed = p.last_daily === today;
  const going = claimed || p.last_daily === dayBefore(today);
  return { claimed, streak: going ? p.streak : 0, next: going ? (p.streak % 7) + 1 : 1 };
}

// ───────────── Cartas ─────────────

async function draw(rarities: number[], league: number | null, pos: Pos[] | null): Promise<Player[]> {
  const r = await admin.rpc('game_draw', { p_rarities: rarities, p_league: league, p_pos: pos });
  if (r.error) {
    console.error(r.error);
    return [];
  }
  return ((r.data ?? []) as DbPlayer[]).map(toPlayer);
}

async function give(uid: string, ps: Player[]): Promise<CardRow[]> {
  const rows = must(
    await admin
      .from('game_cards')
      .insert(ps.map((p) => ({ user_id: uid, player_id: p.id })))
      .select('id, player_id, created_at'),
  ) as { id: number; player_id: number; created_at: string }[];
  return rows.map((r) => ({ id: r.id, pid: r.player_id, at: r.created_at }));
}

async function roomFor(uid: string, n: number) {
  const { count, error } = await admin.from('game_cards').select('id', { count: 'exact', head: true }).eq('user_id', uid);
  if (error) fail('Erro na base de dados. Tenta outra vez.', 500);
  if ((count ?? 0) + n > MAX_CARDS) fail(`A coleção está cheia (${MAX_CARDS} cartas). Vende repetidas para abrires mais packs.`, 409);
}

/** Sorteia e entrega as cartas de um pack; se alguma coisa falhar, `undo` devolve o que foi pago. */
async function deliver(uid: string, def: PackDef, undo: () => Promise<unknown>) {
  const drawn = await draw(drawRarities(def, Math.random), def.league ?? null, null);
  if (drawn.length < def.size) {
    await undo();
    fail('Agora não há cartas suficientes para este pack. Não perdeste nada.', 409);
  }
  try {
    const cards = await give(uid, drawn);
    return { addCards: cards, players: drawn, opened: { kind: def.id, cards: cards.map((c) => c.id) } };
  } catch (e) {
    await undo();
    throw e;
  }
}

// ───────────── Ações ─────────────

async function state(uid: string) {
  const today = lisbon();
  const [pool, profile, cards, packs, inbox] = await Promise.all([
    poolStatus(),
    profileOf(uid),
    allCards(uid),
    packsOf(uid),
    admin
      .from('game_matches')
      .select('id, kind, home, away, hg, ag, home_elo, away_elo, reward, away_reward, created_at, h:data->h, a:data->a')
      .eq('away', uid)
      .eq('seen', false)
      .order('id', { ascending: false })
      .limit(20),
  ]);
  // O pool só avança quando alguém está a jogar, e nunca à frente da resposta.
  if (pool.stale) later(poolStep());
  const players = await playersByIds(cards.map((c) => c.pid));
  return {
    pool,
    profile,
    cards,
    players: [...players.values()],
    packs,
    inbox: ((must(inbox) ?? []) as { home: string }[]).map((m) => ({ ...m, side: 1 })),
    daily: profile ? dailyInfo(profile, today) : null,
    today,
  };
}

async function create(uid: string, b: Body) {
  const club = validClubName(b.club) ?? fail('O nome do clube tem de ter 3 a 24 caracteres: letras, números, espaços, pontos, apóstrofos ou hífenes.');
  const crest = validCrest(b.crest) ?? defaultCrest(club);
  if (!(await poolStatus()).ready) fail('O mercado ainda está a abrir. Tenta daqui a um minuto.', 409);
  const ins = await admin.from('game_profiles').insert({ user_id: uid, club, crest, coins: START_COINS });
  if (ins.error) {
    if (ins.error.code === '23505') fail(ins.error.message.includes('game_profiles_club') ? 'Já há um clube com esse nome.' : 'Já tens um clube.', 409);
    must(ins);
  }
  // Plantel inicial: dá para um 4-4-2 completo, com uma Rara na defesa, uma no meio e uma na frente.
  const rar = WELCOME_POS.map(() => 0);
  for (const pos of ['DEF', 'MED', 'AV'] as Pos[]) {
    const idx = WELCOME_POS.flatMap((p, i) => (p === pos ? [i] : []));
    rar[idx[Math.floor(Math.random() * idx.length)]] = 1;
  }
  const drawn = await draw(rar, null, WELCOME_POS);
  const cards = drawn.length ? await give(uid, drawn) : [];
  must(await admin.from('game_packs').insert({ user_id: uid, kind: 'treino' }));
  const byId = new Map(drawn.map((p) => [p.id, p]));
  const xi = bestXI(
    cards.map((c) => ({ id: c.id, p: byId.get(c.pid)! })),
    '4-4-2',
  );
  const r = rate({ formation: '4-4-2', style: 'posse', players: xi.map((c) => c?.p ?? null) });
  const squad: Squad = { formation: '4-4-2', style: naturalStyle(r), slots: xi.map((c) => c?.id ?? null) };
  const profile = must(
    await admin
      .from('game_profiles')
      .update({ squad, squad_ovr: r.complete ? r.ovr : 0 })
      .eq('user_id', uid)
      .select('*')
      .single(),
  );
  return { profile, addCards: cards, players: drawn, packs: await packsOf(uid), opened: { kind: 'boasvindas', cards: cards.map((c) => c.id) } };
}

async function editProfile(uid: string, b: Body) {
  const patch: Record<string, unknown> = {};
  if (b.club !== undefined) patch.club = validClubName(b.club) ?? fail('O nome do clube tem de ter 3 a 24 caracteres.');
  if (b.crest !== undefined) patch.crest = validCrest(b.crest) ?? fail('Emblema inválido.');
  if (!Object.keys(patch).length) fail('Nada para mudar.');
  const r = await admin.from('game_profiles').update(patch).eq('user_id', uid).select('*').maybeSingle();
  if (r.error?.code === '23505') fail('Já há um clube com esse nome.', 409);
  return { profile: must(r) ?? fail('Ainda não tens clube.', 409) };
}

async function daily(uid: string) {
  const r = must(await admin.rpc('game_daily', { p_user: uid })) as { coins: number; streak: number; reward: number; pack: boolean } | null;
  if (!r) {
    // Null também quando não há clube: aí a mensagem certa é a do needProfile.
    await needProfile(uid);
    fail('Já recebeste o prémio de hoje.', 409);
  }
  const [profile, packs] = await Promise.all([needProfile(uid), packsOf(uid)]);
  return { profile, packs, daily: dailyInfo(profile, lisbon()), claimed: r };
}

async function buy(uid: string, b: Body) {
  const def = packById(String(b.pack ?? ''));
  if (!def || !def.shop) fail('Pack inválido.');
  await roomFor(uid, def.size);
  const coins = must(await admin.rpc('game_coins', { p_user: uid, p_delta: -def.price })) as number | null;
  if (coins == null) {
    await needProfile(uid);
    fail('Fichas insuficientes.', 409);
  }
  const got = await deliver(uid, def, () => admin.rpc('game_coins', { p_user: uid, p_delta: def.price }));
  return { coins, ...got };
}

async function open(uid: string, b: Body) {
  const id = Number(b.id);
  if (!Number.isInteger(id)) fail('Pack inválido.');
  const pk = must(await admin.from('game_packs').select('kind').eq('id', id).eq('user_id', uid).maybeSingle()) as { kind: string } | null;
  const def = (pk && packById(pk.kind)) || fail('Pack não encontrado.', 404);
  await roomFor(uid, def.size);
  // Apagar primeiro (e só uma vez): dois cliques seguidos não abrem o mesmo pack duas vezes.
  const gone = must(await admin.from('game_packs').delete().eq('id', id).eq('user_id', uid).select('id')) as { id: number }[];
  if (!gone.length) fail('Pack não encontrado.', 404);
  const got = await deliver(uid, def, () => admin.from('game_packs').insert({ user_id: uid, kind: def.id }));
  return { ...got, packs: await packsOf(uid) };
}

async function sell(uid: string, b: Body) {
  const ids = Array.isArray(b.ids) ? [...new Set(b.ids.filter((x): x is number => Number.isInteger(x)))].slice(0, 200) : [];
  if (!ids.length) fail('Escolhe as cartas a vender.');
  const prof = await needProfile(uid);
  const inXI = new Set((prof.squad?.slots ?? []).filter((x): x is number => Number.isInteger(x)));
  const sellable = ids.filter((id) => !inXI.has(id));
  if (!sellable.length) fail('Essas cartas estão no teu onze.', 409);
  // Só se paga o que foi mesmo apagado (dois pedidos iguais seguidos não pagam duas vezes).
  const gone = must(await admin.from('game_cards').delete().eq('user_id', uid).in('id', sellable).select('id, player_id')) as { id: number; player_id: number }[];
  const ps = await playersByIds(gone.map((g) => g.player_id));
  const total = gone.reduce((s, g) => s + sellValue(ps.get(g.player_id)?.ovr ?? 50), 0);
  // Sem nada vendido não vai saldo na resposta: um pedido repetido não pode repor na app um valor já antigo.
  const coins = total ? (must(await admin.rpc('game_coins', { p_user: uid, p_delta: total })) as number) : undefined;
  return { coins, removeCards: gone.map((g) => g.id), sold: total };
}

async function saveSquad(uid: string, b: Body) {
  const formation = b.formation as Formation;
  const style = b.style as Style;
  if (!FORMATION_LIST.includes(formation)) fail('Tática inválida.');
  if (!STYLE_LIST.includes(style)) fail('Estilo inválido.');
  if (!Array.isArray(b.slots) || b.slots.length !== 11) fail('Onze inválido.');
  const slots = (b.slots as unknown[]).map((x) => (Number.isInteger(x) ? (x as number) : null));
  const ids = slots.filter((x): x is number => x != null);
  if (new Set(ids).size !== ids.length) fail('A mesma carta não pode estar em dois lugares.');
  const owned = ids.length
    ? (must(await admin.from('game_cards').select('id, player_id').eq('user_id', uid).in('id', ids)) as { id: number; player_id: number }[])
    : [];
  if (owned.length !== ids.length) fail('Há cartas no onze que já não são tuas.', 409);
  const pidOf = new Map(owned.map((c) => [c.id, c.player_id]));
  if (new Set(pidOf.values()).size !== ids.length) fail('O mesmo jogador não pode estar duas vezes no onze.');
  const ps = await playersByIds(pidOf.values());
  const r = rate({ formation, style, players: slots.map((id) => (id == null ? null : (ps.get(pidOf.get(id)!) ?? null))) });
  const profile = must(
    await admin
      .from('game_profiles')
      .update({ squad: { formation, style, slots }, squad_ovr: r.complete ? r.ovr : 0 })
      .eq('user_id', uid)
      .select('*')
      .maybeSingle(),
  );
  return { profile: profile ?? fail('Ainda não tens clube.', 409) };
}

async function clubs(uid: string) {
  const [list, prof] = await Promise.all([aiClubs(), profileOf(uid)]);
  const beaten = new Set(prof?.beaten ?? []);
  return { clubs: list.map((c) => ({ id: c.id, name: c.name, logo: c.logo, league: c.league, ovr: c.ovr, f: c.f, s: c.s, beaten: beaten.has(c.id) })) };
}

async function club(_uid: string, b: Body) {
  const c = (await aiClubs()).find((x) => x.id === Number(b.id)) ?? fail('Clube não encontrado.', 404);
  const ps = await playersByIds(c.xi);
  const players = c.xi.map((id) => ps.get(id) ?? null);
  const r = rate({ formation: c.f, style: c.s, players });
  return { players, rating: { att: r.att, mid: r.mid, def: r.def, gk: r.gk, ovr: r.ovr, chem: r.chem } };
}

const styleOf = (v: unknown) => (STYLE_LIST.includes(v as Style) ? (v as Style) : undefined);
const cut = (base: number, share: number) => Math.round((base * share) / 5) * 5;

/** PRO = perfil da app com `pro_until` no futuro. */
async function isPro(uid: string) {
  const { data: app } = await admin.from('profiles').select('pro_until').eq('id', uid).maybeSingle();
  return Boolean(app?.pro_until && Date.parse(app.pro_until as string) > Date.now());
}
const perRival = (pro: boolean) => (pro ? PVP_SAME_RIVAL_PRO : PVP_SAME_RIVAL);

/** Conta mais um jogo de hoje e devolve o n.º dele e a parte do prémio que ainda dá (`rewardShare`). */
async function tick(uid: string, known?: boolean): Promise<{ n: number; share: number }> {
  // Quem tem PRO tem um teto muito mais alto.
  const pro = known ?? (await isPro(uid));
  const n = must(await admin.rpc('game_tick', { p_user: uid, p_cap: pro ? DAY_CAP_PRO : DAY_CAP })) as number | null;
  if (n == null) fail('Chegaste ao limite de jogos de hoje. Volta amanhã!', 429);
  return { n, share: rewardShare(n, pro) };
}

async function saveMatch(uid: string, row: Record<string, unknown>) {
  const m = must(await admin.from('game_matches').insert(row).select('*').single()) as Record<string, unknown>;
  later(prune(uid));
  return { ...m, side: 0 };
}

async function prune(uid: string) {
  const keep = must(await admin.from('game_matches').select('id').eq('home', uid).eq('kind', 'ai').order('id', { ascending: false }).range(KEEP_AI - 1, KEEP_AI - 1)) as {
    id: number;
  }[];
  if (keep.length) await admin.from('game_matches').delete().eq('home', uid).eq('kind', 'ai').lt('id', keep[0].id);
  const keepS = must(
    await admin.from('game_matches').select('id').eq('home', uid).eq('kind', 'season').order('id', { ascending: false }).range(KEEP_SEASON - 1, KEEP_SEASON - 1),
  ) as { id: number }[];
  if (keepS.length) await admin.from('game_matches').delete().eq('home', uid).eq('kind', 'season').lt('id', keepS[0].id);
  const keepC = must(
    await admin.from('game_matches').select('id').eq('home', uid).eq('kind', 'career').order('id', { ascending: false }).range(KEEP_CAREER - 1, KEEP_CAREER - 1),
  ) as { id: number }[];
  if (keepC.length) await admin.from('game_matches').delete().eq('home', uid).eq('kind', 'career').lt('id', keepC[0].id);
  if (Math.random() < 0.02) await admin.from('game_matches').delete().eq('kind', 'pvp').lt('created_at', since(PVP_DAYS * 24));
}

async function playAI(uid: string, b: Body) {
  const [list, prof] = await Promise.all([aiClubs(), needProfile(uid)]);
  const c = list.find((x) => x.id === Number(b.club)) ?? fail('Clube não encontrado.', 404);
  // O estilo escolhido antes do jogo vale só para este jogo; o do onze guardado (que defende online) não muda.
  const mine = await lineupOf(uid, prof.squad, styleOf(b.style));
  if (!mine.complete) fail('O teu onze tem lugares vazios. Completa-o no Plantel.', 409);
  const [{ n, share: day }, again] = await Promise.all([
    tick(uid),
    admin.from('game_matches').select('created_at').eq('home', uid).eq('kind', 'ai').eq('away_club', c.id).gte('created_at', since(26)),
  ]);
  // Repetir o mesmo clube no mesmo dia rende metade a partir do 3.º jogo.
  const rep = playedToday(again) >= SAME_CLUB_FULL;
  const share = rep ? day / 2 : day;
  const ps = await playersByIds(c.xi);
  const away: Lineup = { formation: c.f, style: c.s, players: c.xi.map((id) => ps.get(id) ?? null) };
  const seed = newSeed();
  const res = simulate(mine.lineup, away, seed, 0.08);
  const [gf, ga] = res.score;
  const o = outcomeOf(gf, ga);
  const reward = cut(aiReward(c.ovr, o, gf), share);
  const bonus = o === 'W' && !prof.beaten.includes(c.id) ? firstWinBonus(c.ovr) : 0;
  const rec = must(
    await admin.rpc('game_record', { p_user: uid, p_res: o, p_gf: gf, p_ga: ga, p_elo: 0, p_coins: reward + bonus, p_pvp: false, p_beat: o === 'W' ? c.id : null }),
  ) as Profile[];
  const data = { h: { name: prof.club, crest: prof.crest }, a: { name: c.name, logo: c.logo, league: c.league }, home: snap(mine.lineup), away: snap(away), res, reward, bonus, n, share, rep };
  const match = await saveMatch(uid, { kind: 'ai', home: uid, away_club: c.id, hg: gf, ag: ga, seed, data, reward: reward + bonus });
  return { profile: rec[0], match };
}

async function opponents(uid: string) {
  const me = await needProfile(uid);
  const cols = 'user_id, club, crest, elo, squad_ovr, pvp, dw, dd, dl, f:squad->>formation';
  const [up, down, mine, bots, pro] = await Promise.all([
    admin.from('game_profiles').select(cols).gt('squad_ovr', 0).neq('user_id', uid).gte('elo', me.elo).order('elo').limit(12),
    admin.from('game_profiles').select(cols).gt('squad_ovr', 0).neq('user_id', uid).lt('elo', me.elo).order('elo', { ascending: false }).limit(12),
    admin.from('game_matches').select('away, created_at, bot:data->>bot').eq('home', uid).eq('kind', 'pvp').gte('created_at', since(26)),
    botsOf(),
    isPro(uid),
  ]);
  const today = lisbon();
  const cap = perRival(pro);
  const played = new Map<string, number>();
  for (const m of must(mine) as { away: string | null; bot: string | null; created_at: string }[]) {
    const k = m.away ?? (m.bot ? `bot:${m.bot}` : null);
    if (k && lisbon(new Date(m.created_at)) === today) played.set(k, (played.get(k) ?? 0) + 1);
  }
  type Row = { user_id: string; club: string; crest: unknown; elo: number; squad_ovr: number; pvp: number; dw: number; dd: number; dl: number; f: string | null };
  // O estilo do adversário fica escondido: só se descobre a jogar.
  const list = [...(must(up) as Row[]).reverse(), ...(must(down) as Row[])].map((p) => ({
    id: p.user_id,
    club: p.club,
    crest: p.crest,
    elo: p.elo,
    ovr: p.squad_ovr,
    f: p.f,
    pvp: p.pvp,
    def: [p.dw, p.dd, p.dl],
    left: Math.max(0, cap - (played.get(p.user_id) ?? 0)),
  }));
  const botList = BOT_LEVELS.map((t, i) => {
    const b = bots.find((x: Bot) => x.id === t.id);
    return {
      id: `bot:${t.id}`,
      level: i + 1,
      club: botClub(t),
      crest: botCrest(t, i + 1),
      elo: t.elo,
      ovr: b?.ovr ?? t.ovr,
      f: b?.f ?? null,
      left: Math.max(0, cap - (played.get(`bot:${t.id}`) ?? 0)),
    };
  });
  return { opponents: list, bots: botList, perRival: cap };
}

const playedToday = (rows: Parameters<typeof must>[0]) => {
  const today = lisbon();
  return (must(rows) as { created_at: string }[]).filter((m) => lisbon(new Date(m.created_at)) === today).length;
};

async function playPvP(uid: string, b: Body) {
  const rival = String(b.user ?? '');
  if (rival.startsWith('bot:')) return playBot(uid, rival.slice(4), b);
  if (!/^[0-9a-f-]{36}$/i.test(rival) || rival === uid) fail('Adversário inválido.');
  const [me, opp, recent, pro] = await Promise.all([
    needProfile(uid),
    profileOf(rival),
    admin.from('game_matches').select('created_at').eq('home', uid).eq('away', rival).gte('created_at', since(26)),
    isPro(uid),
  ]);
  if (!opp || opp.squad_ovr <= 0) fail('Esse clube não tem um onze pronto.', 409);
  const cap = perRival(pro);
  if (playedToday(recent) >= cap) fail(`Já defrontaste este clube ${cap} vezes hoje. Escolhe outro.`, 429);
  const [a, d] = await Promise.all([lineupOf(uid, me.squad, styleOf(b.style)), lineupOf(rival, opp.squad)]);
  if (!a.complete) fail('O teu onze tem lugares vazios. Completa-o no Plantel.', 409);
  if (!d.complete) {
    await admin.from('game_profiles').update({ squad_ovr: 0 }).eq('user_id', rival);
    fail('Esse clube mudou o onze entretanto. Escolhe outro adversário.', 409);
  }
  const { n, share } = await tick(uid, pro);
  const seed = newSeed();
  const res = simulate(a.lineup, d.lineup, seed, 0);
  const [gf, ga] = res.score;
  const o = outcomeOf(gf, ga);
  const oo = outcomeOf(ga, gf);
  const score = o === 'W' ? 1 : o === 'D' ? 0.5 : 0;
  // Quem desafia arrisca o Elo inteiro; quem defende (sem estar a jogar) mexe metade.
  const myElo = eloDelta(me.elo, opp.elo, score, 32);
  const oppElo = eloDelta(opp.elo, me.elo, 1 - score, 16);
  const reward = cut(pvpReward(o, gf), share);
  const defense = defenseReward(oo);
  const [rec, def] = await Promise.all([
    admin.rpc('game_record', { p_user: uid, p_res: o, p_gf: gf, p_ga: ga, p_elo: myElo, p_coins: reward, p_pvp: true, p_beat: null }),
    admin.rpc('game_defend', { p_user: rival, p_res: oo, p_elo: oppElo, p_coins: defense }),
  ]);
  must(def);
  const data = { h: { name: me.club, crest: me.crest }, a: { name: opp.club, crest: opp.crest }, home: snap(a.lineup), away: snap(d.lineup), res, reward, n, share };
  const match = await saveMatch(uid, {
    kind: 'pvp',
    home: uid,
    away: rival,
    hg: gf,
    ag: ga,
    seed,
    data,
    home_elo: myElo,
    away_elo: oppElo,
    reward,
    away_reward: defense,
    seen: false,
  });
  return { profile: (must(rec) as Profile[])[0], match };
}

// ───────────── Bots online ─────────────

interface Bot {
  id: string;
  ovr: number;
  f: Formation;
  s: Style;
  xi: number[];
}
const BOTS_KEY = 'game_bots';
const hashStr = (t: string) => [...t].reduce((h, ch) => (Math.imul(h, 31) + ch.charCodeAt(0)) | 0, 7);

/** Os onzes dos bots de hoje: montados uma vez por dia (seis leituras ao pool) e guardados em cache. */
async function botsOf(): Promise<Bot[]> {
  const day = lisbon();
  const { data } = await admin.from('api_cache').select('data').eq('key', BOTS_KEY).maybeSingle();
  const c = data?.data as { day?: string; bots?: Bot[] } | null;
  if (c?.day === day && c.bots?.length === BOT_LEVELS.length) return c.bots;
  const fresh = new Date(Date.now() - FRESH_DAYS * 86400_000).toISOString();
  const bots = (
    await Promise.all(
      BOT_LEVELS.map(async (t, k) => {
        const rows = must(
          await admin.from('game_players').select(PLAYER_COLS).gt('updated_at', fresh).gte('ovr', t.ovr - 8).lte('ovr', t.ovr + 8).limit(2000),
        ) as DbPlayer[];
        const all = rows.map(toPlayer);
        const rng = rng32(hashStr(`${day}:${t.id}`) >>> 0);
        // Primeiro os mais perto do alvo; se faltar alguém numa posição, alarga-se a janela.
        for (const d of [2, 4, 8]) {
          const near = all.filter((p) => Math.abs(p.ovr - t.ovr) <= d);
          const pick = (pos: Pos, n: number) =>
            near
              .filter((p) => p.pos === pos)
              .map((p) => ({ p, r: rng() }))
              .sort((a, b) => a.r - b.r)
              .slice(0, n)
              .map((x) => ({ p: x.p }));
          const best = bestLineup([...pick('GR', 2), ...pick('DEF', 8), ...pick('MED', 8), ...pick('AV', 6)]);
          if (best.rating.complete)
            return { id: t.id, ovr: best.rating.ovr, f: best.formation, s: naturalStyle(best.rating), xi: best.xi.map((x) => x!.p.id) } as Bot;
        }
        console.warn('bot sem onze completo', t.id, k);
        return null;
      }),
    )
  ).filter((x): x is Bot => x != null);
  if (bots.length) await admin.from('api_cache').upsert({ key: BOTS_KEY, data: { day, bots }, fetched_at: new Date().toISOString() });
  return bots;
}

async function playBot(uid: string, id: string, b: Body) {
  const level = BOT_LEVELS.findIndex((x) => x.id === id);
  if (level < 0) fail('Adversário inválido.');
  const t = BOT_LEVELS[level];
  const [me, bots, recent, pro] = await Promise.all([
    needProfile(uid),
    botsOf(),
    admin.from('game_matches').select('created_at').eq('home', uid).eq('kind', 'pvp').eq('data->>bot', id).gte('created_at', since(26)),
    isPro(uid),
  ]);
  const bot = (bots as Bot[]).find((x) => x.id === id) ?? fail('Este bot está a preparar o onze. Tenta daqui a pouco.', 503);
  const cap = perRival(pro);
  if (playedToday(recent) >= cap) fail(`Já defrontaste este bot ${cap} vezes hoje. Escolhe outro.`, 429);
  const a = await lineupOf(uid, me.squad, styleOf(b.style));
  if (!a.complete) fail('O teu onze tem lugares vazios. Completa-o no Plantel.', 409);
  const ps = await playersByIds(bot.xi);
  const away: Lineup = { formation: bot.f, style: bot.s, players: bot.xi.map((x: number) => ps.get(x) ?? null) };
  if (!away.players.every(Boolean)) fail('Este bot está a preparar o onze. Tenta daqui a pouco.', 503);
  const { n, share } = await tick(uid, pro);
  const seed = newSeed();
  const res = simulate(a.lineup, away, seed, 0);
  const [gf, ga] = res.score;
  const o = outcomeOf(gf, ga);
  // O Elo do bot é fixo; quem o desafia mexe metade (não se sobe na tabela só a jogar contra bots).
  const myElo = eloDelta(me.elo, t.elo, o === 'W' ? 1 : o === 'D' ? 0.5 : 0, BOT_K);
  const reward = cut(aiReward(bot.ovr, o, gf), share);
  const rec = must(
    await admin.rpc('game_record', { p_user: uid, p_res: o, p_gf: gf, p_ga: ga, p_elo: myElo, p_coins: reward, p_pvp: true, p_beat: null }),
  ) as Profile[];
  const data = {
    h: { name: me.club, crest: me.crest },
    a: { name: botClub(t), crest: botCrest(t, level + 1), bot: id },
    bot: id,
    home: snap(a.lineup),
    away: snap(away),
    res,
    reward,
    n,
    share,
  };
  const match = await saveMatch(uid, { kind: 'pvp', home: uid, hg: gf, ag: ga, seed, data, home_elo: myElo, reward, seen: true });
  return { profile: rec[0], match };
}

async function ladder(uid: string) {
  const cols = 'user_id, club, crest, elo, best_elo, pvp, w, d, l, dw, dd, dl, squad_ovr';
  // Só entra quem já jogou online (a atacar ou a defender): toda a gente começa com 1000.
  const active = 'pvp.gt.0,dw.gt.0,dd.gt.0,dl.gt.0';
  const [top, me] = await Promise.all([
    admin.from('game_profiles').select(cols).gt('squad_ovr', 0).or(active).order('elo', { ascending: false }).order('pvp', { ascending: false }).limit(50),
    profileOf(uid),
  ]);
  let rank: number | null = null;
  if (me && me.squad_ovr > 0 && (me.pvp || me.dw || me.dd || me.dl)) {
    const { count } = await admin.from('game_profiles').select('user_id', { count: 'exact', head: true }).gt('squad_ovr', 0).or(active).gt('elo', me.elo);
    rank = (count ?? 0) + 1;
  }
  type Row = { user_id: string; club: string; crest: unknown; elo: number; best_elo: number; pvp: number; dw: number; dd: number; dl: number; squad_ovr: number };
  return {
    ladder: (must(top) as Row[]).map((p) => ({
      id: p.user_id,
      me: p.user_id === uid,
      club: p.club,
      crest: p.crest,
      elo: p.elo,
      best: p.best_elo,
      pvp: p.pvp,
      def: p.dw + p.dd + p.dl,
      ovr: p.squad_ovr,
    })),
    rank,
  };
}

/** De que lado estava o jogador: online pela coluna; na temporada o clube dele é sempre `home`, mas pode jogar fora. */
const sideOf = (uid: string, home: string, me?: number | null) => (home !== uid ? 1 : me === 1 ? 1 : 0);

async function history(uid: string) {
  const rows = must(
    await admin
      .from('game_matches')
      .select('id, kind, home, away, away_club, hg, ag, home_elo, away_elo, reward, away_reward, created_at, h:data->h, a:data->a, me:data->me, comp:data->comp')
      .or(`home.eq.${uid},away.eq.${uid}`)
      .neq('kind', 'career')
      .order('id', { ascending: false })
      .limit(25),
  ) as { home: string; me?: number | null }[];
  return { matches: rows.map(({ me, ...r }) => ({ ...r, side: sideOf(uid, r.home, me) })) };
}

async function match(uid: string, b: Body) {
  const id = Number(b.id);
  if (!Number.isInteger(id)) fail('Jogo inválido.');
  const r = must(await admin.from('game_matches').select('*').eq('id', id).or(`home.eq.${uid},away.eq.${uid}`).maybeSingle()) as {
    home: string;
    data: { me?: number } | null;
  } | null;
  if (!r) fail('Jogo não encontrado (os mais antigos vão sendo apagados).', 404);
  return { match: { ...r, side: sideOf(uid, r.home, r.data?.me) } };
}

async function seen(uid: string) {
  must(await admin.from('game_matches').update({ seen: true }).eq('away', uid).eq('seen', false));
  return { ok: true };
}

// ───────────── Temporada ─────────────
// O estado inteiro da temporada (sorteios, calendário, resultados) vive num jsonb; cada jogo do jogador corre no
// simulador como os outros, e os jogos entre clubes da IA resolvem-se pela força (gameseason.ts).

interface SeasonRow {
  id: number;
  num: number;
  league: number;
  status: 'active' | 'done' | 'quit';
  v: number;
  data: SeasonData;
  created_at: string;
  finished_at: string | null;
}
const SEASON_COLS = 'id, num, league, status, v, data, created_at, finished_at';
const activeSeason = async (uid: string) =>
  must(await admin.from('game_seasons').select(SEASON_COLS).eq('user_id', uid).eq('status', 'active').maybeSingle()) as SeasonRow | null;

async function season(uid: string) {
  const [active, past, list] = await Promise.all([
    activeSeason(uid),
    admin
      .from('game_seasons')
      .select('id, num, league, status, created_at, finished_at, end:data->end')
      .eq('user_id', uid)
      .neq('status', 'active')
      .order('id', { ascending: false })
      .limit(20),
    aiClubs(),
  ]);
  const count = new Map<number, number>();
  for (const c of list) count.set(c.league, (count.get(c.league) ?? 0) + 1);
  const leagues = [...count].filter(([, n]) => n >= 5).map(([id, clubs]) => ({ id, clubs }));
  return { season: active, past: must(past) ?? [], leagues };
}

async function seasonNew(uid: string, b: Body) {
  const league = Number(b.league);
  const [prof, list, active, last] = await Promise.all([
    needProfile(uid),
    aiClubs(),
    activeSeason(uid),
    admin.from('game_seasons').select('num, league, end:data->end').eq('user_id', uid).order('id', { ascending: false }).limit(1).maybeSingle(),
  ]);
  if (active) fail('Já tens uma temporada a decorrer.', 409);
  const mine = await lineupOf(uid, prof.squad);
  if (!mine.complete) fail('O teu onze tem lugares vazios. Completa-o no Plantel.', 409);
  const prev = must(last) as { num: number; league: number; end: { next?: EuroComp | null } | null } | null;
  // A Europa conquistada só vale se continuares na mesma liga.
  const myEuro = prev && prev.league === league && isEuropean(league) ? (prev.end?.next ?? null) : null;
  const rng = rng32(newSeed());
  const s =
    newSeason({ num: (prev?.num ?? 0) + 1, league, clubs: list, myOvr: rate(mine.lineup).ovr, myEuro, rng }) ??
    fail('Esta liga ainda não tem clubes que cheguem.', 409);
  // Nomes e posições dos onzes da liga, para os marcadores dos jogos que o jogador não joga.
  const ps = await playersByIds(s.lg.teams.filter((id) => id !== ME).flatMap((id) => s.clubs[id]?.xi ?? []));
  s.pl = Object.fromEntries([...ps.values()].map((p) => [String(p.id), [p.name, p.pos] as [string, Pos]]));
  advance(s, rng);
  const { data, error } = await admin.from('game_seasons').insert({ user_id: uid, num: s.num, league, data: s }).select(SEASON_COLS).single();
  if (error) fail(error.code === '23505' ? 'Já tens uma temporada a decorrer.' : 'Não deu para começar a temporada.', 409);
  return { season: data };
}

async function seasonPlay(uid: string, b: Body) {
  const [row, prof] = await Promise.all([activeSeason(uid), needProfile(uid)]);
  if (!row) fail('Não tens nenhuma temporada a decorrer.', 404);
  const mine = await lineupOf(uid, prof.squad, styleOf(b.style));
  if (!mine.complete) fail('O teu onze tem lugares vazios. Completa-o no Plantel.', 409);
  // Reserva a temporada: dois cliques (ou dois separadores) não jogam a mesma jornada duas vezes.
  const v = row.v + 1;
  const claimed = must(await admin.from('game_seasons').update({ v }).eq('id', row.id).eq('v', row.v).select('id')) as unknown[];
  if (!claimed.length) fail('A temporada mudou entretanto. Atualiza a página.', 409);

  const s = row.data;
  const rng = rng32(newSeed());
  advance(s, rng);
  let match: Record<string, unknown> | null = null;
  let profile: Profile | null = null;
  if (s.day < s.cal.length) {
    const e = s.cal[s.day];
    const fx = fixturesOf(s, e, rng);
    const t = myTie(fx) ?? fail('Não há jogo teu nesta data.', 409);
    const oppId = t.tie.h === ME ? t.tie.a : t.tie.h;
    const opp = s.clubs[oppId] ?? fail('Adversário desconhecido.', 500);
    const { n, share } = await tick(uid);
    const ps = await playersByIds(opp.xi);
    const them: Lineup = { formation: opp.f, style: opp.s, players: opp.xi.map((id) => ps.get(id) ?? null) };
    const atHome = t.tie.h === ME;
    const [hl, al] = atHome ? [mine.lineup, them] : [them, mine.lineup];
    const seed = newSeed();
    const res = simulate(hl, al, seed, 0.08);
    const [hg, ag] = res.score;
    const myOvr = rate(mine.lineup).ovr;
    // Empate numa eliminatória: penáltis, quase moeda ao ar.
    const pens = hg === ag && isKo(s, e) ? (rng() < pensHome(atHome ? myOvr : opp.ovr, atHome ? opp.ovr : myOvr) ? 0 : 1) : null;
    t.tie.r = pens == null ? [hg, ag] : [hg, ag, pens];
    if (t.comp === 'lg')
      for (const ev of res.events) {
        if (ev.t !== 'goal' || ev.s == null || ev.p == null) continue;
        const p = (ev.s === 0 ? hl : al).players[ev.p];
        if (p) addGoal(s, p.id, (ev.s === 0) === atHome ? ME : opp.id, p.name);
      }
    playOthers(s, e, fx, rng);
    const label = eventName(s, e, t.comp);
    s.day++;
    advance(s, rng);

    const [gf, ga] = atHome ? [hg, ag] : [ag, hg];
    const o = outcomeOf(gf, ga);
    const reward = cut(aiReward(opp.ovr, o, gf), share);
    profile = (
      must(
        await admin.rpc('game_record', { p_user: uid, p_res: o, p_gf: gf, p_ga: ga, p_elo: 0, p_coins: reward, p_pvp: false, p_beat: null }),
      ) as Profile[]
    )[0];
    const meSide = { name: prof.club, crest: prof.crest };
    const oppSide = { name: opp.name, logo: opp.logo, league: opp.league };
    const data = {
      h: atHome ? meSide : oppSide,
      a: atHome ? oppSide : meSide,
      home: snap(hl),
      away: snap(al),
      res,
      reward,
      bonus: 0,
      n,
      share,
      me: atHome ? 0 : 1,
      comp: label,
      season: row.id,
      pens,
    };
    const saved = await saveMatch(uid, {
      kind: 'season',
      home: uid,
      away_club: opp.id,
      hg,
      ag,
      seed,
      data,
      reward,
      away_reward: atHome ? 0 : reward,
    });
    t.tie.m = (saved as Record<string, unknown>).id as number;
    match = { ...saved, side: atHome ? 0 : 1 };
  }

  let status: SeasonRow['status'] = 'active';
  if (s.day >= s.cal.length) {
    // Fim: prémios em fichas e packs pela classificação e pelas taças.
    s.end = seasonEnd(s);
    status = 'done';
    const coins = must(await admin.rpc('game_coins', { p_user: uid, p_delta: s.end.coins })) as number | null;
    if (s.end.packs.length) must(await admin.from('game_packs').insert(s.end.packs.map((kind) => ({ user_id: uid, kind }))));
    if (profile && coins != null) profile = { ...profile, coins };
  }
  const saved = must(
    await admin
      .from('game_seasons')
      .update({ data: s, status, finished_at: status === 'done' ? new Date().toISOString() : null })
      .eq('id', row.id)
      .eq('v', v)
      .select(SEASON_COLS)
      .single(),
  ) as SeasonRow;
  return { season: saved, match, profile: profile ?? (await profileOf(uid)), packs: status === 'done' ? await packsOf(uid) : undefined };
}

async function seasonQuit(uid: string) {
  must(await admin.from('game_seasons').update({ status: 'quit', finished_at: new Date().toISOString() }).eq('user_id', uid).eq('status', 'active'));
  return { ok: true };
}

// Carreira de treinador (game/career.ts): não mexe nas fichas nem nas cartas do Craques.
const careerApi = careerActions({ must, fail, playersByIds, snap, newSeed, saveMatch, playerCols: PLAYER_COLS });

const ACTIONS: Record<string, (uid: string, b: Body) => Promise<unknown>> = {
  ...careerApi,
  state,
  create,
  profile: editProfile,
  daily,
  buy,
  open,
  sell,
  squad: saveSquad,
  clubs,
  club,
  playAI,
  opponents,
  playPvP,
  ladder,
  history,
  match,
  seen,
  season,
  seasonNew,
  seasonPlay,
  seasonQuit,
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Método não suportado.' }, 405);

  let body: Body;
  try {
    body = await req.json();
  } catch {
    return json({ error: 'Pedido inválido.' }, 400);
  }
  const action = String(body?.action ?? '');

  // Cron do pool (0010_pool_cron.sql, a cada minuto): avança a construção sem esperar que alguém abra o jogo. Não
  // precisa de sessão: só faz um passo, com o mesmo cadeado e os mesmos tetos de pedidos de quando vem do `state`.
  if (action === 'poolTick') {
    const pool = await poolStatus();
    if (pool.stale) await poolStep();
    return json({ ok: true, done: pool.done, total: pool.total, building: pool.building, err: pool.err, retryAt: pool.retryAt });
  }

  const token = req.headers.get('Authorization')?.replace('Bearer ', '');
  const { data: user } = await admin.auth.getUser(token ?? '');
  if (!user?.user) return json({ error: 'Sessão inválida.' }, 401);

  const fn = Object.hasOwn(ACTIONS, action) ? ACTIONS[action] : undefined;
  if (!fn) return json({ error: 'Ação desconhecida.' }, 400);
  try {
    return json(await fn(user.user.id, body));
  } catch (e) {
    if (e instanceof GameError) return json({ error: e.message }, e.status);
    console.error(e);
    return json({ error: 'Erro no servidor do jogo. Tenta outra vez.' }, 500);
  }
});
