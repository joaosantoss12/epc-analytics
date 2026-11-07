// Carreira de treinador — as ações da função `game` (ver _shared/career.ts para as regras). Tudo o que mexe no
// dinheiro, no plantel ou nos resultados decide-se aqui; a app só mostra e pede. Não chama a API-Football: os
// jogadores e os clubes saem do pool que o Craques já mantém (game_players e a lista de clubes em api_cache).
import { admin } from '../_shared/apifootball.ts';
import { aiClubs, clubSquad, eaFor, FRESH_DAYS, toPlayer, type AiClub, type DbPlayer, type SquadPlayer } from '../_shared/gamepool.ts';
import {
  bestLineup,
  bestXI,
  FORMATION_LIST,
  leagueName,
  outcomeOf,
  penalty,
  rate,
  rng32,
  simulate,
  slotsOf,
  STYLE_LIST,
  type Formation,
  type Lineup,
  type Player,
  type Pos,
  type Style,
} from '../_shared/gamecore.ts';
import type { EaIndex } from '../_shared/eafc.ts';
import { addGoal, advance, cupName, eventName, fixturesOf, isKo, ME, myTie, newSeason, pensHome, playOthers, seasonEnd, type SeasonData, type SClub } from '../_shared/gameseason.ts';
import {
  addNews,
  afterMatch,
  askingPrice,
  asPlayer,
  bidAnswer,
  budgetsOf,
  canLoanOut,
  canRenew,
  closeSeason,
  dropStale,
  expiring,
  firstEuro,
  growSquad,
  jobOffers,
  loanFee,
  loansOf,
  MAX_LOANS,
  maybeOffer,
  money,
  objectiveOf,
  objectiveText,
  pickXI,
  potentialOf,
  potRange,
  QUICK_SALE,
  refuses,
  releaseCost,
  renewWage,
  renewYears,
  rest,
  SCOUTS,
  scoutsLeft,
  signPlayer,
  SQUAD_MAX,
  SQUAD_MIN,
  START_TRUST,
  strengthRank,
  trustAfter,
  valueOf,
  wageOf,
  wagesOf,
  windowOpen,
  youthPlayer,
  fillSquad,
  addRealSquad,
  eaSquad,
  isReserve,
  type CareerData,
  type CPlayer,
} from '../_shared/career.ts';

type Body = Record<string, unknown>;
type DbRes<T> = { data: T | null; error: { message: string; code?: string } | null };

export interface CareerDeps {
  must: <T>(r: DbRes<T>) => T;
  fail: (message: string, status?: number) => never;
  playersByIds: (ids: Iterable<number>) => Promise<Map<number, Player>>;
  snap: (l: Lineup) => unknown;
  newSeed: () => number;
  saveMatch: (uid: string, row: Record<string, unknown>) => Promise<Record<string, unknown>>;
  playerCols: string;
}

interface CareerRow {
  id: number;
  club: number;
  num: number;
  status: 'active' | 'fired' | 'quit';
  v: number;
  data: CareerData;
  created_at: string;
  finished_at: string | null;
}
const COLS = 'id, club, num, status, v, data, created_at, finished_at';
/** A partir de quantos jogadores frescos um clube real se pode treinar. */
const MIN_CLUB = 14;

export function careerActions({ must, fail, playersByIds, snap, newSeed, saveMatch, playerCols }: CareerDeps) {
  const fresh = () => new Date(Date.now() - FRESH_DAYS * 86400_000).toISOString();
  const active = async (uid: string) =>
    must(await admin.from('game_careers').select(COLS).eq('user_id', uid).eq('status', 'active').maybeSingle()) as CareerRow | null;
  const need = async (uid: string) => (await active(uid)) ?? fail('Não tens nenhuma carreira a decorrer.', 404);

  /** Grava a carreira só se ninguém a mudou entretanto (dois cliques, dois separadores). */
  async function save(row: CareerRow, c: CareerData, status: CareerRow['status'] = 'active') {
    const rows = must(
      await admin
        .from('game_careers')
        .update({ data: c, club: c.club.id, num: c.num, v: row.v + 1, status, finished_at: status === 'active' ? null : new Date().toISOString() })
        .eq('id', row.id)
        .eq('v', row.v)
        .select(COLS),
    ) as CareerRow[];
    return rows[0] ?? fail('A carreira mudou entretanto. Atualiza a página.', 409);
  }

  const sq = (c: CareerData) => c.squad.map((p) => ({ p: asPlayer(p, c.club) }));
  /** Força do plantel no melhor onze possível (é a que os outros clubes e os jogadores veem). */
  const squadOvr = (c: CareerData) => bestLineup(sq(c)).rating.ovr;

  async function clubPlayers(ids: number[]) {
    if (!ids.length) return [] as Player[];
    const rows = must(
      await admin.from('game_players').select(playerCols).in('club_id', ids).gte('updated_at', fresh()).order('ovr', { ascending: false }).limit(3000),
    ) as DbPlayer[];
    return rows.map(toPlayer);
  }

  /**
   * Os clubes da IA que têm no onze jogadores que agora são do jogador voltam a escolher o onze sem eles (com o pool
   * fresco desses clubes). Uma consulta só, e só quando é preciso.
   */
  async function cleanClubs(s: SeasonData, mine: Set<number>) {
    const dirty = Object.values(s.clubs).filter((k) => k.xi.some((id) => mine.has(id)));
    if (!dirty.length) return;
    const all = await clubPlayers(dirty.map((k) => k.id));
    for (const k of dirty) {
      const pool = all.filter((p) => p.clubId === k.id && !mine.has(p.id)).map((p) => ({ p }));
      const xi = bestXI(pool, k.f);
      k.xi = xi.map((x, i) => x?.p.id ?? k.xi[i]);
      k.ovr = rate({ formation: k.f, style: k.s, players: xi.map((x) => x?.p ?? null) }).ovr;
      s.pl ??= {};
      for (const x of xi) if (x) s.pl[String(x.p.id)] = [x.p.name, x.p.pos];
    }
  }

  /** Temporada nova da carreira: os clubes reais da liga, sem o do jogador (que entra com o plantel dele). */
  async function seasonFor(c: CareerData, clubs: AiClub[], myEuro: CareerData['s']['myEuro'], rng: () => number) {
    const others: SClub[] = clubs.filter((k) => k.id !== c.club.id);
    const myOvr = squadOvr(c);
    const s = newSeason({ num: c.num, league: c.club.league, clubs: others, myOvr, myEuro, rng, own: true }) ?? fail('Esta liga já não tem clubes que cheguem.', 409);
    await cleanClubs(s, new Set(c.squad.map((p) => p.id)));
    const ps = await playersByIds(s.lg.teams.filter((id) => id !== ME).flatMap((id) => s.clubs[id]?.xi ?? []));
    s.pl = { ...s.pl, ...Object.fromEntries([...ps.values()].map((p) => [String(p.id), [p.name, p.pos] as [string, Pos]])) };
    advance(s, rng);
    c.s = s;
    c.obj = objectiveOf(strengthRank(s, myOvr), s.lg.teams.length);
    const ex = expiring(c);
    if (ex.length) addNews(c, 'contract', `Último ano de contrato: ${ex.map((p) => p.n).join(', ')}. Renova ou saem a custo zero no fim da temporada.`);
    return s;
  }

  const pidOf = (v: unknown) => (Number.isInteger(Number(v)) ? Number(v) : fail('Jogador inválido.'));
  const inSquad = (c: CareerData, pid: number) => c.squad.find((p) => p.id === pid) ?? fail('Esse jogador já não está no plantel.', 404);
  /** Jogador do plantel que é mesmo do clube (os emprestados não se vendem, não se renovam nem se dispensam). */
  const owned = (c: CareerData, pid: number) => {
    const p = inSquad(c, pid);
    if (p.loan) fail(`${p.n} está emprestado pelo ${p.loan.club}: volta lá no fim da temporada.`, 409);
    return p;
  };
  /** Ids que são do treinador: o plantel e os emprestados a outros clubes. */
  const mineIds = (c: CareerData) => new Set([...c.squad, ...(c.away ?? [])].map((p) => p.id));
  const needLoans = (c: CareerData) => {
    if (loansOf(c) >= MAX_LOANS) fail(`Já tens ${MAX_LOANS} empréstimos (para fora e para dentro), o máximo por temporada.`, 409);
  };

  /**
   * Plantel de um clube real: os melhores (até 26, com dois guarda-redes), contratos de 1 a 4 anos; depois os do
   * plantel verdadeiro que ainda não jogaram (se o pool já o tem) e, se ainda faltar gente, reservas.
   */
  function squadFrom(c: CareerData, ps: Player[], rng: () => number, real: SquadPlayer[] | null, ea: EaIndex | null) {
    const pick = ps.slice(0, 26);
    const gks = pick.filter((p) => p.pos === 'GR').length;
    if (gks < 2) for (const p of ps.filter((x) => x.pos === 'GR' && !pick.includes(x)).slice(0, 2 - gks)) pick.push(p);
    c.squad = pick.map((p) => ({ ...signPlayer(p, c.num, wageOf(p.ovr), 2 + (Math.abs(p.id) % 4)), in: 0 }));
    // Os do pool que ficaram de fora já tinham sido postos de lado: não voltam como reservas.
    const pool = new Set(ps.map((p) => p.id));
    if (real?.length) addRealSquad(c, real.filter((r) => !pool.has(r.id)), rng);
    c.real = !!real?.length;
    // Os do pool já têm as notas da EA; assim também as têm os do plantel real que entraram como suplentes.
    if (ea) eaSquad(c, ea);
    c.ea = !!ea;
    fillSquad(c, rng);
    while (c.squad.length < SQUAD_MIN) c.squad.push(youthPlayer(c, rng));
    Object.assign(c, budgetsOf(c.squad));
    const best = bestLineup(sq(c));
    c.f = best.formation;
    c.xi = best.xi.map((x) => x?.p.id ?? null);
  }
  /** Europa da primeira temporada num clube: a que teria pela força entre os da liga. */
  const euroFor = (list: AiClub[], k: AiClub) => firstEuro(k.league, list.filter((x) => x.league === k.league && x.id !== k.id && x.ovr > k.ovr).length + 1);
  const dropPlayer = (c: CareerData, pid: number) => {
    c.squad = c.squad.filter((p) => p.id !== pid);
    c.xi = c.xi.map((x) => (x === pid ? null : x));
    c.offers = c.offers.filter((o) => o.pid !== pid);
  };
  const minSquad = (c: CareerData) => {
    if (c.squad.length <= SQUAD_MIN) fail(`O plantel não pode ficar com menos de ${SQUAD_MIN} jogadores.`, 409);
  };
  const needWindow = (c: CareerData) => {
    if (!windowOpen(c)) fail('O mercado está fechado. Abre na pré-temporada e a meio da época.', 409);
  };

  // ───────────── Ações ─────────────

  async function career(uid: string) {
    let [row, past] = await Promise.all([
      active(uid),
      admin.from('game_careers').select('id, club, num, status, created_at, finished_at, hist:data->hist, info:data->club').eq('user_id', uid).neq('status', 'active').order('id', { ascending: false }).limit(10),
    ]);
    // Carreiras de antes dos planteis completos: uma vez, chegam os do plantel real que ainda não tinham jogado (no
    // lugar dos reservas inventados) e, se faltar alguém, reservas; a folha salarial cresce com os salários novos.
    if (row && (!row.data.filled || !row.data.real)) {
      const c = row.data;
      const rng = rng32(newSeed());
      const before = wagesOf(c.squad);
      const real = c.real ? null : await clubSquad(c.club.id);
      let changed = !c.filled;
      if (real?.length) {
        for (const p of c.squad.filter(isReserve)) dropPlayer(c, p.id);
        const n = addRealSquad(c, real, rng);
        c.real = true;
        changed = true;
        if (n) addNews(c, 'info', `Chegaram ao plantel ${n} jogadores que ainda não tinham minutos esta época: suplentes, terceiros guarda-redes e miúdos da equipa principal.`);
      }
      if (changed) {
        fillSquad(c, rng);
        const more = wagesOf(c.squad) - before;
        if (more > 0) c.wageCap += Math.round((more * 1.12) / 500) * 500;
        row = await save(row, c);
      }
    }
    // Carreiras de antes das notas da EA: na primeira temporada, o plantel passa a elas (os salários ficam); depois
    // disso os jogadores já evoluíram na carreira e ficam como estão.
    if (row && !row.data.ea) {
      const c = row.data;
      const idx = c.hist.length ? null : await eaFor(c.club.league);
      if (idx || c.hist.length) {
        const n = idx ? eaSquad(c, idx, true) : 0;
        c.ea = true;
        if (n) addNews(c, 'info', `As notas do plantel passaram a ser as do EA SPORTS FC 27 (${n} jogadores).`);
        row = await save(row, c);
      }
    }
    // A lista de clubes só faz falta para começar.
    const clubs = row ? [] : (await aiClubs()).map((k) => ({ id: k.id, name: k.name, logo: k.logo, league: k.league, ovr: k.ovr }));
    return { career: row, past: must(past) ?? [], clubs };
  }

  async function careerStart(uid: string, b: Body) {
    const coach = String(b.coach ?? '').trim().replace(/\s+/g, ' ');
    if (coach.length < 2 || coach.length > 24 || !/^[\p{L}\p{N} .'-]+$/u.test(coach)) fail('O nome do treinador tem de ter 2 a 24 letras.');
    const [list, cur] = await Promise.all([aiClubs(), active(uid)]);
    if (cur) fail('Já tens uma carreira a decorrer.', 409);
    const k = list.find((x) => x.id === Number(b.club)) ?? fail('Clube não encontrado.', 404);
    const [ps, real, ea] = await Promise.all([clubPlayers([k.id]), clubSquad(k.id), eaFor(k.league)]);
    if (ps.length < MIN_CLUB) fail('Este clube ainda não tem jogadores que cheguem no mercado.', 409);

    const c: CareerData = {
      club: { id: k.id, name: k.name, logo: k.logo, league: k.league },
      coach,
      num: 1,
      s: null as unknown as SeasonData,
      squad: [],
      f: k.f,
      st: k.s,
      xi: [],
      budget: 0,
      wageCap: 0,
      base: 0,
      obj: 0,
      trust: START_TRUST,
      offers: [],
      news: [],
      seq: 1,
      hist: [],
    };
    const rng = rng32(newSeed());
    squadFrom(c, ps, rng, real, ea);
    // Na primeira temporada a Europa é a que o clube teria pela força entre os da liga (como se viesse da anterior).
    await seasonFor(c, list, euroFor(list, k), rng);
    addNews(c, 'board', `${coach} é o novo treinador do ${k.name}. Objetivo da direção: ${objectiveText(c.obj, c.s.lg.teams.length).toLowerCase()}.`);
    addNews(c, 'info', `Orçamento para transferências: ${money(c.budget)}. Folha salarial até ${money(c.wageCap)} por semana.`);

    const { data, error } = await admin.from('game_careers').insert({ user_id: uid, club: k.id, num: 1, data: c }).select(COLS).single();
    if (error) fail(error.code === '23505' ? 'Já tens uma carreira a decorrer.' : 'Não deu para começar a carreira.', 409);
    return { career: data };
  }

  async function careerLineup(uid: string, b: Body) {
    const row = await need(uid);
    const c = row.data;
    const f = FORMATION_LIST.includes(b.f as Formation) ? (b.f as Formation) : c.f;
    const st = STYLE_LIST.includes(b.st as Style) ? (b.st as Style) : c.st;
    const ids = new Set(c.squad.map((p) => p.id));
    const raw = Array.isArray(b.xi) ? b.xi.slice(0, 11) : [];
    const seen = new Set<number>();
    c.xi = Array.from({ length: 11 }, (_, i) => {
      const v = Number(raw[i]);
      if (raw[i] == null || !ids.has(v) || seen.has(v)) return null;
      seen.add(v);
      return v;
    });
    c.f = f;
    c.st = st;
    return { career: await save(row, c) };
  }

  async function careerPlay(uid: string, b: Body) {
    const row = await need(uid);
    const c = row.data;
    if (c.end) fail('A temporada acabou. Começa a próxima.', 409);
    // Reserva já a carreira: o jogo grava-se a meio e não pode correr duas vezes.
    const v = row.v + 1;
    const claimed = must(await admin.from('game_careers').update({ v }).eq('id', row.id).eq('v', row.v).select('id')) as unknown[];
    if (!claimed.length) fail('A carreira mudou entretanto. Atualiza a página.', 409);

    const s = c.s;
    const rng = rng32(newSeed());
    const day0 = s.day;
    advance(s, rng);
    rest(c, s.day - day0);
    let match: Record<string, unknown> | null = null;
    let status: CareerRow['status'] = 'active';
    if (s.day < s.cal.length) {
      const e = s.cal[s.day];
      const fx = fixturesOf(s, e, rng);
      const t = myTie(fx) ?? fail('Não há jogo teu nesta data.', 409);
      const oppId = t.tie.h === ME ? t.tie.a : t.tie.h;
      const opp = s.clubs[oppId] ?? fail('Adversário desconhecido.', 500);
      const slots = slotsOf(c.f);
      const xi = pickXI(c, slots, penalty);
      if (xi.some((p) => !p)) fail('Não tens jogadores disponíveis que cheguem para um onze (lesões a mais). Contrata alguém.', 409);
      const mine: Lineup = { formation: c.f, style: STYLE_LIST.includes(b.style as Style) ? (b.style as Style) : c.st, players: xi.map((p) => asPlayer(p!, c.club)) };
      const ps = await playersByIds(opp.xi);
      const them: Lineup = { formation: opp.f, style: opp.s, players: opp.xi.map((id) => ps.get(id) ?? null) };
      const atHome = t.tie.h === ME;
      const [hl, al] = atHome ? [mine, them] : [them, mine];
      const seed = newSeed();
      const res = simulate(hl, al, seed, 0.08);
      const [hg, ag] = res.score;
      const myOvr = rate(mine).ovr;
      const pens = hg === ag && isKo(s, e) ? (rng() < pensHome(atHome ? myOvr : opp.ovr, atHome ? opp.ovr : myOvr) ? 0 : 1) : null;
      t.tie.r = pens == null ? [hg, ag] : [hg, ag, pens];
      const mySide = atHome ? 0 : 1;
      for (const ev of res.events) {
        if (ev.t !== 'goal' || ev.s == null || ev.p == null) continue;
        const p = (ev.s === 0 ? hl : al).players[ev.p];
        if (!p) continue;
        if (ev.s === mySide) {
          const cp = c.squad.find((x) => x.id === p.id);
          if (cp) cp.g++;
        }
        if (t.comp === 'lg') addGoal(s, p.id, ev.s === mySide ? ME : opp.id, p.name);
      }
      playOthers(s, e, fx, rng);
      const label = eventName(s, e, t.comp);
      s.day++;

      const [gf, ga] = atHome ? [hg, ag] : [ag, hg];
      const o = outcomeOf(gf, ga);
      for (const p of afterMatch(c, xi.map((p) => p!.id), rng))
        addNews(c, 'inj', `${p.n} lesionou-se contra o ${opp.name}: fica de fora ${p.inj} ${p.inj === 1 ? 'jogo' : 'jogos'}.`);
      if (t.comp === 'lg') c.trust = trustAfter(c.trust, o, myOvr, opp.ovr);
      const day1 = s.day;
      advance(s, rng);
      rest(c, s.day - day1);
      dropStale(c);
      const off = maybeOffer(c, rng);
      if (off) {
        c.offers.push(off);
        const p = c.squad.find((x) => x.id === off.pid);
        addNews(c, 'offer', `O ${off.name} ofereceu ${money(off.fee)} por ${p?.n ?? 'um jogador teu'}.`);
      }

      const meSide = { name: c.club.name, logo: c.club.logo, league: c.club.league };
      const oppSide = { name: opp.name, logo: opp.logo, league: opp.league };
      const data = { h: atHome ? meSide : oppSide, a: atHome ? oppSide : meSide, home: snap(hl), away: snap(al), res, reward: 0, bonus: 0, n: 0, me: mySide, comp: label, career: row.id, pens };
      const saved = await saveMatch(uid, { kind: 'career', home: uid, away_club: opp.id, hg, ag, seed, data, reward: 0 });
      t.tie.m = saved.id as number;
      match = { ...saved, side: mySide };

      if (c.trust <= 0) {
        status = 'fired';
        addNews(c, 'board', `A direção perdeu a paciência: ${c.coach} foi despedido.`);
      }
    }
    if (status === 'active' && s.day >= s.cal.length) {
      s.end = seasonEnd(s);
      c.end = closeSeason(c, cupName(c.club.league));
      c.hist.unshift(c.end);
      c.offers = [];
      const e = c.end;
      addNews(
        c,
        'board',
        `Fim da temporada ${c.num}: ${e.pos}.º lugar${e.trophies.length ? `, com ${e.trophies.join(', ')}` : ''}. ${e.met ? 'A direção está satisfeita' : 'O objetivo ficou por cumprir'} e dá ${money(e.prize)} para o mercado.`,
      );
      const myOvr = squadOvr(c);
      const list = await aiClubs();
      if (c.trust < 15) {
        // Despedido, mas com convites de clubes mais pequenos a carreira continua noutro lado.
        c.jobs = jobOffers(c, list, myOvr, true, rng);
        if (c.jobs.length) {
          c.sacked = true;
          addNews(c, 'board', `Sem confiança da direção, ${c.coach} não continua no ${c.club.name}. Há ${c.jobs.length === 1 ? 'um clube interessado' : `${c.jobs.length} clubes interessados`}.`);
        } else {
          status = 'fired';
          addNews(c, 'board', `Sem confiança da direção, ${c.coach} não continua no ${c.club.name}.`);
        }
      } else {
        c.jobs = jobOffers(c, list, myOvr, false, rng);
        for (const j of c.jobs) addNews(c, 'job', `O ${j.name} (${leagueName(j.league)}) convida-te para treinares lá na próxima temporada.`);
      }
    }
    const out = must(
      await admin
        .from('game_careers')
        .update({ data: c, v: v + 1, status, finished_at: status === 'active' ? null : new Date().toISOString() })
        .eq('id', row.id)
        .eq('v', v)
        .select(COLS)
        .single(),
    ) as CareerRow;
    return { career: out, match };
  }

  async function careerNext(uid: string) {
    const row = await need(uid);
    const c = row.data;
    if (!c.end) fail('A temporada ainda não acabou.', 409);
    if (c.sacked) fail('Foste despedido: aceita um dos convites ou acaba a carreira.', 409);
    const rng = rng32(newSeed());
    const next = c.s.end?.next ?? null;
    c.num++;
    c.jobs = [];
    c.scouts = SCOUTS;
    const { gone, left, youth, back, returned } = growSquad(c, rng);
    if (back.length) addNews(c, 'loan', `Acabou o empréstimo: ${back.join(', ')} ${back.length === 1 ? 'voltou ao clube dele' : 'voltaram aos clubes deles'}.`);
    if (returned.length) addNews(c, 'loan', `Voltaram de empréstimo: ${returned.join(', ')}.`);
    if (gone.length) addNews(c, 'info', `Retiraram-se: ${gone.join(', ')}.`);
    if (left.length) addNews(c, 'contract', `Saíram a custo zero, com o contrato acabado: ${left.join(', ')}.`);
    if (youth.length) addNews(c, 'youth', `A formação promoveu ${youth.join(', ')} à equipa principal.`);
    // Orçamento de referência novo; a folha salarial cresce com o plantel, mas nunca encolhe.
    const nb = budgetsOf(c.squad, c.base);
    c.base = nb.base;
    c.wageCap = Math.max(c.wageCap, nb.wageCap);
    const ids = new Set(c.squad.map((p) => p.id));
    c.xi = c.xi.map((x) => (x != null && ids.has(x) ? x : null));
    delete c.end;
    await seasonFor(c, await aiClubs(), next, rng);
    addNews(c, 'board', `Temporada ${c.num}: a direção pede ${objectiveText(c.obj, c.s.lg.teams.length).toLowerCase()}.`);
    return { career: await save(row, c) };
  }

  async function careerJob(uid: string, b: Body) {
    const row = await need(uid);
    const c = row.data;
    if (!c.end) fail('Os convites só chegam no fim da temporada.', 409);
    const id = Number(b.id);
    const j = (c.jobs ?? []).find((x) => x.id === id) ?? fail('Esse convite já não está de pé.', 404);
    if (!b.accept) {
      c.jobs = (c.jobs ?? []).filter((x) => x.id !== id);
      addNews(c, 'job', `Recusaste o convite do ${j.name}.`);
      // Despedido e sem mais convites: a carreira acaba aqui.
      const out = c.sacked && !c.jobs.length ? 'fired' : 'active';
      return { career: await save(row, c, out) };
    }
    const list = await aiClubs();
    const k = list.find((x) => x.id === j.club) ?? fail('Esse clube já não está disponível.', 404);
    const [ps, real, ea] = await Promise.all([clubPlayers([k.id]), clubSquad(k.id), eaFor(k.league)]);
    if (ps.length < MIN_CLUB) fail('Esse clube ainda não tem jogadores que cheguem no mercado.', 409);
    const rng = rng32(newSeed());
    const from = c.club.name;
    c.num++;
    c.club = { id: k.id, name: k.name, logo: k.logo, league: k.league };
    c.st = k.s;
    squadFrom(c, ps, rng, real, ea);
    c.trust = START_TRUST;
    c.offers = [];
    c.away = [];
    c.jobs = [];
    c.scouts = SCOUTS;
    delete c.sacked;
    delete c.end;
    await seasonFor(c, list, euroFor(list, k), rng);
    addNews(c, 'job', `${c.coach} deixa o ${from} e é o novo treinador do ${k.name}. Objetivo: ${objectiveText(c.obj, c.s.lg.teams.length).toLowerCase()}.`);
    addNews(c, 'info', `Orçamento para transferências: ${money(c.budget)}. Folha salarial até ${money(c.wageCap)} por semana.`);
    return { career: await save(row, c) };
  }

  async function careerQuit(uid: string) {
    must(await admin.from('game_careers').update({ status: 'quit', finished_at: new Date().toISOString() }).eq('user_id', uid).eq('status', 'active'));
    return { ok: true };
  }

  // ───────────── Mercado ─────────────

  const starterSet = (list: AiClub[]) => new Set(list.flatMap((k) => k.xi));
  const clubOvr = (list: AiClub[]) => new Map(list.map((k) => [k.id, k.ovr]));

  async function careerMarket(uid: string, b: Body) {
    const row = await need(uid);
    const c = row.data;
    let q = admin.from('game_players').select(playerCols).gte('updated_at', fresh()).neq('club_id', c.club.id);
    const pos = ['GR', 'DEF', 'MED', 'AV'].includes(String(b.pos)) ? String(b.pos) : null;
    if (pos) q = q.eq('pos', pos);
    const num = (v: unknown, lo: number, hi: number) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Math.max(lo, Math.min(hi, Math.round(Number(v)))));
    const minO = num(b.minOvr, 40, 99);
    const maxO = num(b.maxOvr, 40, 99);
    const maxAge = num(b.maxAge, 15, 45);
    const league = num(b.league, 1, 100000);
    if (minO != null) q = q.gte('ovr', minO);
    if (maxO != null) q = q.lte('ovr', maxO);
    if (maxAge != null) q = q.lte('age', maxAge);
    if (league != null) q = q.eq('league', league);
    const name = String(b.q ?? '').trim().slice(0, 40).replace(/[%_,()]/g, '');
    if (name.length >= 2) q = q.ilike('name', `%${name}%`);
    const [rows, list] = await Promise.all([q.order('ovr', { ascending: false }).limit(60), aiClubs()]);
    const mine = mineIds(c);
    const seen = new Set(c.seen ?? []);
    const starters = starterSet(list);
    const covr = clubOvr(list);
    const myOvr = squadOvr(c);
    const ucl = c.s.myEuro === 'ucl';
    const players = (must(rows) as DbPlayer[])
      .filter((r) => !mine.has(r.id))
      .slice(0, 40)
      .map((r) => {
        const p = toPlayer(r);
        const age = p.age ?? 25;
        const pot = potentialOf(p.id, p.ovr, age);
        const value = valueOf(p.ovr, age, pot);
        const starter = starters.has(p.id);
        const known = seen.has(p.id);
        return {
          id: p.id,
          name: p.name,
          photo: p.photo,
          pos: p.pos,
          nat: p.nat,
          natCode: p.natCode,
          age,
          club: p.club,
          clubLogo: p.clubLogo,
          league: p.league,
          ovr: p.ovr,
          attrs: p.attrs,
          pot: known ? pot : null,
          potRange: known ? [pot, pot] : potRange(p.id, p.ovr, age, pot),
          value,
          asking: askingPrice(value, starter, p.league === c.club.league),
          loanFee: starter ? null : loanFee(value),
          wage: Math.round((wageOf(p.ovr) * 1.1) / 500) * 500,
          starter,
          refuses: refuses(covr.get(p.clubId) ?? p.ovr, myOvr, ucl, p.ovr),
        };
      });
    return { players, myOvr, scouts: scoutsLeft(c) };
  }

  /** Um contratado que chega ao plantel: o clube que o largou, se está na temporada, escolhe outro onze sem ele. */
  const marketPlayer = async (c: CareerData, pid: number) => {
    if (mineIds(c).has(pid)) fail('Esse jogador já é teu.', 409);
    const [ps, list] = await Promise.all([playersByIds([pid]), aiClubs()]);
    const p = ps.get(pid) ?? fail('Jogador não encontrado.', 404);
    if (p.clubId === c.club.id) fail('Esse jogador já é do teu clube.', 409);
    return { p, list, age: p.age ?? 25 };
  };

  async function careerScout(uid: string, b: Body) {
    const row = await need(uid);
    const c = row.data;
    const pid = pidOf(b.pid);
    if ((c.seen ?? []).includes(pid)) fail('Os observadores já viram esse jogador.', 409);
    const left = scoutsLeft(c);
    if (left <= 0) fail('Já gastaste os relatórios desta temporada. Há mais na próxima.', 409);
    const { p, age } = await marketPlayer(c, pid);
    const pot = potentialOf(p.id, p.ovr, age);
    c.seen = [...(c.seen ?? []), pid].slice(-200);
    c.scouts = left - 1;
    const verdict = pot - p.ovr >= 10 ? 'pode vir a ser craque' : pot - p.ovr >= 5 ? 'ainda tem margem para crescer' : 'já está perto do teto';
    addNews(c, 'scout', `Relatório: ${p.name} (${p.ovr}) tem potencial ${pot} e ${verdict}.`);
    return { career: await save(row, c), pot };
  }

  async function careerLoanIn(uid: string, b: Body) {
    const row = await need(uid);
    const c = row.data;
    needWindow(c);
    needLoans(c);
    const pid = pidOf(b.pid);
    if (c.squad.length >= SQUAD_MAX) fail(`O plantel está cheio (${SQUAD_MAX}). Vende ou dispensa alguém primeiro.`, 409);
    const { p, list, age } = await marketPlayer(c, pid);
    if (starterSet(list).has(pid)) fail(`O ${p.club} não empresta titulares.`, 409);
    if (refuses(clubOvr(list).get(p.clubId) ?? p.ovr, squadOvr(c), c.s.myEuro === 'ucl', p.ovr)) fail(`${p.name} não quer ir emprestado para um clube mais fraco.`, 409);
    const fee = loanFee(valueOf(p.ovr, age, potentialOf(p.id, p.ovr, age)));
    if (fee > c.budget) fail(`O empréstimo custa ${money(fee)} e só tens ${money(c.budget)}.`, 409);
    const wage = Math.round((wageOf(p.ovr) * 1.1) / 500) * 500;
    if (wagesOf(c.squad) + wage > c.wageCap) fail(`${p.name} ganha ${money(wage)} por semana e a folha salarial não chega (teto ${money(c.wageCap)}).`, 409);
    c.budget -= fee;
    c.squad.push({ ...signPlayer(p, c.num, wage, 1), loan: { club: p.club, logo: p.clubLogo } });
    addNews(c, 'loan', `${p.name} (${p.ovr}) chega emprestado pelo ${p.club} até ao fim da temporada (${money(fee)}).`);
    await cleanClubs(c.s, new Set([pid]));
    return { career: await save(row, c), msg: `${p.name} chega emprestado ao ${c.club.name}.` };
  }

  async function careerLoanOut(uid: string, b: Body) {
    const row = await need(uid);
    const c = row.data;
    needWindow(c);
    needLoans(c);
    const p = inSquad(c, pidOf(b.pid));
    const why = canLoanOut(p, c.num);
    if (why) fail(why, 409);
    minSquad(c);
    // Vai para um clube do mesmo nível ou abaixo, onde joga.
    const rng = rng32(newSeed());
    const ks = Object.values(c.s.clubs).filter((k) => k.ovr <= p.o + 2);
    const pool = ks.length ? ks : Object.values(c.s.clubs);
    const to = pool.length ? pool[Math.floor(rng() * pool.length)].name : 'um clube da segunda liga';
    dropPlayer(c, p.id);
    c.away = [...(c.away ?? []), { ...p, fit: 100, inj: 0, to }];
    addNews(c, 'loan', `${p.n} vai emprestado para o ${to} até ao fim da temporada (menos ${money(p.wage)} por semana na folha).`);
    return { career: await save(row, c) };
  }

  async function careerBid(uid: string, b: Body) {
    const row = await need(uid);
    const c = row.data;
    needWindow(c);
    const pid = pidOf(b.pid);
    const fee = Math.round(Number(b.fee));
    if (!Number.isFinite(fee) || fee <= 0) fail('Proposta inválida.');
    if (mineIds(c).has(pid)) fail('Esse jogador já é teu.', 409);
    if (c.squad.length >= SQUAD_MAX) fail(`O plantel está cheio (${SQUAD_MAX}). Vende ou dispensa alguém primeiro.`, 409);
    if (fee > c.budget) fail(`Não tens orçamento: tens ${money(c.budget)} para transferências.`, 409);
    const [ps, list] = await Promise.all([playersByIds([pid]), aiClubs()]);
    const p = ps.get(pid) ?? fail('Jogador não encontrado.', 404);
    if (p.clubId === c.club.id) fail('Esse jogador já é do teu clube.', 409);
    const age = p.age ?? 25;
    const pot = potentialOf(p.id, p.ovr, age);
    const asking = askingPrice(valueOf(p.ovr, age, pot), starterSet(list).has(pid), p.league === c.club.league);
    const myOvr = squadOvr(c);
    if (refuses(clubOvr(list).get(p.clubId) ?? p.ovr, myOvr, c.s.myEuro === 'ucl', p.ovr))
      return { answer: 'refuses', msg: `${p.name} não quer trocar o ${p.club} por um clube mais fraco.` };
    const answer = bidAnswer(fee, asking);
    if (answer === 'no') return { answer, msg: `O ${p.club} recusou: a proposta fica muito abaixo do que pedem.` };
    if (answer === 'counter') return { answer, asking, msg: `O ${p.club} quer ${money(asking)}. Sobe a proposta para fechar o negócio.` };
    const wage = Math.round((wageOf(p.ovr) * 1.1) / 500) * 500;
    if (wagesOf(c.squad) + wage > c.wageCap)
      return { answer: 'wage', msg: `O clube aceitou, mas ${p.name} pede ${money(wage)} por semana e a folha salarial não chega (teto ${money(c.wageCap)}).` };
    c.budget -= fee;
    c.squad.push(signPlayer(p, c.num, wage));
    addNews(c, 'buy', `${p.name} (${p.ovr}) chega do ${p.club} por ${money(fee)}.`);
    // O clube que vendeu, se está na temporada, escolhe outro onze sem ele.
    await cleanClubs(c.s, new Set([pid]));
    return { answer, career: await save(row, c), msg: `${p.name} é reforço do ${c.club.name}!` };
  }

  async function careerOffer(uid: string, b: Body) {
    const row = await need(uid);
    const c = row.data;
    const id = Number(b.id);
    const o = c.offers.find((x) => x.id === id) ?? fail('Essa proposta já não está de pé.', 404);
    const p = owned(c, o.pid);
    if (b.accept) {
      needWindow(c);
      minSquad(c);
      dropPlayer(c, p.id);
      c.budget += o.fee;
      addNews(c, 'sell', `${p.n} vendido ao ${o.name} por ${money(o.fee)}.`);
    } else {
      c.offers = c.offers.filter((x) => x.id !== id);
      addNews(c, 'info', `Recusaste a proposta do ${o.name} por ${p.n}.`);
    }
    return { career: await save(row, c) };
  }

  async function careerSell(uid: string, b: Body) {
    const row = await need(uid);
    const c = row.data;
    needWindow(c);
    const p = owned(c, pidOf(b.pid));
    minSquad(c);
    const fee = Math.round((valueOf(p.o, p.age, p.pot) * QUICK_SALE) / 1e4) * 1e4;
    dropPlayer(c, p.id);
    c.budget += fee;
    addNews(c, 'sell', `${p.n} saiu numa venda rápida por ${money(fee)}.`);
    return { career: await save(row, c) };
  }

  async function careerRelease(uid: string, b: Body) {
    const row = await need(uid);
    const c = row.data;
    const p = owned(c, pidOf(b.pid));
    minSquad(c);
    const cost = releaseCost(p);
    if (cost > c.budget) fail(`Rescindir custa ${money(cost)} e só tens ${money(c.budget)}.`, 409);
    dropPlayer(c, p.id);
    c.budget -= cost;
    addNews(c, 'contract', `Contrato de ${p.n} rescindido (${money(cost)} de indemnização).`);
    return { career: await save(row, c) };
  }

  async function careerRenew(uid: string, b: Body) {
    const row = await need(uid);
    const c = row.data;
    const p = owned(c, pidOf(b.pid));
    if (!canRenew(p, c.num)) fail('Só dá para renovar no último ano de contrato.', 409);
    const wage = renewWage(p);
    if (wagesOf(c.squad) - p.wage + wage > c.wageCap) fail(`${p.n} pede ${money(wage)} por semana e a folha salarial não chega.`, 409);
    p.wage = wage;
    p.until = c.num + renewYears(p);
    addNews(c, 'contract', `${p.n} renovou até ao fim da temporada ${p.until}, a ganhar ${money(wage)} por semana.`);
    return { career: await save(row, c) };
  }

  return { career, careerStart, careerLineup, careerPlay, careerNext, careerQuit, careerJob, careerMarket, careerBid, careerOffer, careerSell, careerRelease, careerRenew, careerScout, careerLoanIn, careerLoanOut };
}

export type { CPlayer };
