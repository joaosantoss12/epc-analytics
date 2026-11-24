import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useData } from '../context/DataContext';
import { CATALOG, catalogSeason, competitionByLabel, competitionLabel, flagUrl } from '../lib/competitions';
import { leagueTeams } from '../lib/football';
import { useAsync } from '../lib/useAsync';
import { ALL_TEAMS } from '../lib/leagues';
import { money, todayIso } from '../lib/format';
import { BET_TYPE_LABEL, legsOdd, MOMENT_LABEL, MOMENT_STYLE, SPORTS, splitMarket, teamMarkets, visibleDefaultMarkets, STATUS_LABEL, textRef, type Bet, type BetInput, type BetLeg, type BetStatus, type BetType } from '../lib/types';
import { parseSlip } from '../lib/slipParse';
import { BetLegs, emptyLeg, GameSearch } from './BetLegs';
import { Flag } from './Flag';
import { Icon, type IconName } from './Icon';
import { LogoSelect, type LogoOption } from './LogoSelect';
import { leagueImg } from './LeaguePicker';
import { Modal } from './Modal';
import { Suggest, type SuggestOption } from './Suggest';

/** Liga de onde a aposta vem (p. ex. do modal do jogo), quando não está no catálogo. */
export type LeagueHint = { label: string; logo: string | null; country: string; flag: string | null };

const CATALOG_OPTIONS: SuggestOption[] = CATALOG.map((c) => ({
  value: competitionLabel(c),
  label: c.name,
  logo: leagueImg(c.id),
  meta: <Flag src={flagUrl(c.flag)} country={c.country} />,
  keywords: [c.country, ...(c.aliases ?? [])].join(' '),
  fav: { kind: 'league', id: c.id },
}));
const countryOf = (leagueId: number) => CATALOG.find((c) => c.id === leagueId);
export const SPORT_ICON: Record<string, IconName> = { football: 'ball', basketball: 'target', tennis: 'zap', other: 'ticket' };
const SPORT_OPTIONS: LogoOption[] = Object.entries(SPORTS).map(([k, v]) => ({
  value: k,
  label: v,
  logo: null,
  icon: <Icon name={SPORT_ICON[k] ?? 'ticket'} className="h-5 w-5 shrink-0 text-sub" />,
  fav: { kind: 'sport', id: textRef(k) },
}));

export function BetForm({ bet, initial, league, onClose }: { bet?: Bet; initial?: Partial<BetInput>; league?: LeagueHint; onClose: () => void }) {
  const { bankrolls, activeBankroll, lists, saveBet, profile } = useData();
  const [f, setF] = useState<BetInput>(() =>
    bet
      ? { ...bet }
      : {
          bankroll_id: activeBankroll ?? bankrolls[0]?.id ?? '',
          event_date: todayIso(),
          sport: 'football',
          competition: '',
          home: '',
          away: '',
          market: '',
          selection: '',
          player: '',
          odd: 0,
          stake: 0,
          bookmaker: '',
          strategy: '',
          bet_type: 'single',
          moment: 'pre',
          status: 'pending',
          cashout_amount: null,
          note: '',
          ...initial,
        },
  );
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const set = <K extends keyof BetInput>(k: K, v: BetInput[K]) => setF((p) => ({ ...p, [k]: v }));
  const options = (kind: string) => lists.filter((l) => l.kind === kind).map((l) => l.name);
  const markets = useMemo(
    (): SuggestOption[] =>
      [...new Set([...lists.filter((l) => l.kind === 'market').map((l) => l.name), ...visibleDefaultMarkets(profile)])].map((m) => ({
        value: m,
        label: m,
        fav: { kind: 'market', id: textRef(m) },
      })),
    [lists, profile],
  );
  // Over/Under, cantos e cartões de uma só equipa, com as equipas da aposta.
  const singleMarkets = useMemo(() => [...markets, ...teamMarkets(f.home, f.away).map((m) => ({ value: m, label: m }))], [markets, f.home, f.away]);
  const legs = f.legs ?? [];
  // Odd total = produto das odds dos jogos (num sistema a odd é outra: fica a que vier).
  const setLegs = (next: BetLeg[]) => setF((p) => ({ ...p, legs: next, odd: /^Sistema/.test(p.market ?? '') ? p.odd : legsOdd(next) || p.odd }));
  const pickType = (t: BetType) =>
    setF((p) => ({ ...p, bet_type: t, legs: t === 'multiple' && !p.legs?.length && !p.selection ? [emptyLeg(), emptyLeg()] : p.legs }));
  const [paste, setPaste] = useState<string | null>(null);
  function readSlip() {
    const r = parseSlip(paste ?? '');
    if (!r.legs.length) return setErr('Não encontrei jogos no texto. Cola o boletim com as linhas “Casa - Fora” e as odds.');
    setErr(null);
    setF((p) => {
      const common = { ...p, stake: r.stake ?? p.stake, bookmaker: r.bookmaker ?? p.bookmaker };
      if (r.legs.length === 1) {
        const l = r.legs[0];
        return {
          ...common,
          bet_type: p.bet_type === 'multiple' ? 'single' : p.bet_type,
          legs: null,
          home: l.home,
          away: l.away,
          home_logo: l.home_logo,
          away_logo: l.away_logo,
          market: l.market,
          odd: l.odd || p.odd,
          moment: l.moment ?? p.moment,
        };
      }
      return { ...common, bet_type: 'multiple', legs: r.legs, market: `Múltipla ${r.legs.length}`, odd: legsOdd(r.legs) || p.odd };
    });
    setPaste(null);
  }
  function pickGame(l: BetLeg) {
    setF((p) => ({ ...p, competition: l.competition ?? p.competition, home: l.home, away: l.away, home_logo: l.home_logo ?? null, away_logo: l.away_logo ?? null, event_date: l.date ?? p.event_date }));
  }
  // "PRE | Over 2.5" ou "LIVE - Over 2.5" escrito à mão: o prefixo passa para o botão PRE/LIVE.
  const typeMarket = (v: string) => {
    const { market, moment } = splitMarket(v, f.moment);
    setF((p) => ({ ...p, market: market.trimStart(), moment }));
  };

  const compOptions = useMemo(() => {
    const known = new Set(CATALOG_OPTIONS.map((o) => o.value));
    const hint: SuggestOption[] =
      league && !known.has(league.label) ? [{ value: league.label, label: league.label, logo: league.logo, meta: <Flag src={league.flag} country={league.country} /> }] : [];
    const mine = options('competition')
      .filter((c) => !known.has(c) && c !== league?.label)
      .map((c) => ({ value: c, label: c, logo: null, meta: <span className="text-[11px] text-dim">As tuas</span> }));
    return [...hint, ...mine, ...CATALOG_OPTIONS];
  }, [lists, league]);

  // Equipas: com uma competição reconhecida, só as dessa competição (locais + API, cache de 30 dias).
  // Sem competição, todas as conhecidas; com uma competição escrita à mão, nenhuma (fica o texto livre).
  const comp = competitionByLabel(f.competition);
  const season = comp ? catalogSeason(comp.id, f.event_date ? new Date(f.event_date) : undefined) : 0;
  const remote = useAsync(() => (comp ? leagueTeams(comp.id, season) : Promise.resolve(null)), [comp?.id, season]);
  const teamOptions = useMemo((): SuggestOption[] => {
    const meta = (league: string, leagueId: number) => {
      const c = countryOf(leagueId);
      return (
        <span className="inline-flex shrink-0 items-center gap-1.5 text-[11px] text-dim">
          <Flag src={flagUrl(c?.flag)} country={c?.country ?? ''} label={false} />
          {league}
        </span>
      );
    };
    if (!comp) {
      if (f.competition?.trim()) return [];
      return ALL_TEAMS.map((t) => ({ value: t.name, label: t.name, logo: `/logos/teams/${t.id}.png`, keywords: t.league, meta: meta(t.league, t.leagueId), fav: { kind: 'team', id: t.id } }));
    }
    const local = ALL_TEAMS.filter((t) => t.leagueId === comp.id);
    const seen = new Set(local.map((t) => t.id));
    const out: SuggestOption[] = local.map((t) => ({ value: t.name, label: t.name, logo: `/logos/teams/${t.id}.png`, meta: meta(comp.name, comp.id), fav: { kind: 'team', id: t.id } }));
    for (const { team } of remote.data?.response ?? []) {
      if (seen.has(team.id)) continue;
      seen.add(team.id);
      out.push({ value: team.name, label: team.name, logo: team.logo, meta: meta(comp.name, comp.id), fav: { kind: 'team', id: team.id } });
    }
    return out.sort((x, y) => x.label.localeCompare(y.label, 'pt'));
  }, [f.competition, comp, remote.data]);
  const teamsLoading = !!comp && remote.loading;

  // O logo acompanha a equipa escolhida na lista; escrita à mão fica sem logo (a Banca tenta o catálogo).
  function pickTeam(k: 'home' | 'away', v: string) {
    const logo = teamOptions.find((o) => o.value === v)?.logo ?? null;
    setF((p) => ({ ...p, [k]: v, [`${k}_logo`]: logo ?? (v === p[k] ? p[`${k}_logo`] : null) }));
  }

  const potential = f.odd > 1 && f.stake > 0 ? f.stake * (f.odd - 1) : 0;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!f.bankroll_id) return setErr('Cria primeiro uma banca.');
    if (!(f.odd >= 1)) return setErr('Odd inválida.');
    if (!(f.stake > 0)) return setErr('Stake inválida.');
    setBusy(true);
    const clean = Object.fromEntries(Object.entries(f).map(([k, v]) => [k, v === '' ? null : v])) as BetInput;
    if (clean.status !== 'cashout') clean.cashout_amount = null;
    const filled =
      clean.bet_type === 'multiple'
        ? legs.filter((l) => l.home.trim() || l.away.trim() || l.market.trim()).map((l) => ({ ...l, home: l.home.trim(), away: l.away.trim(), market: l.market.trim() }))
        : [];
    clean.legs = filled.length ? filled : null;
    if (filled.length) {
      // A descrição e a competição continuam preenchidas: as outras páginas (calendário, rankings) usam-nas.
      clean.selection = filled.map((l) => `${l.home || '?'} vs ${l.away || '?'}${l.market ? ` — ${l.market}` : ''}${l.odd ? ` @${l.odd.toFixed(2)}` : ''}`).join(' | ');
      clean.competition = [...new Set(filled.map((l) => l.competition).filter(Boolean))].join(', ') || clean.competition;
      clean.home = clean.away = clean.home_logo = clean.away_logo = null;
      if (!clean.market || /^Múltipla \d+$/.test(clean.market)) clean.market = `Múltipla ${filled.length}`;
      clean.moment = filled.every((l) => l.moment === 'live') ? 'live' : 'pre';
    }
    const error = await saveBet(clean, bet?.id);
    setBusy(false);
    if (error) return setErr(error);
    onClose();
  }

  return (
    <Modal title={bet ? 'Editar aposta' : 'Nova aposta'} onClose={onClose} wide>
      <form onSubmit={submit} className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          {(Object.keys(BET_TYPE_LABEL) as BetType[]).map((t) => (
            <button type="button" key={t} onClick={() => pickType(t)} className={`chip ${f.bet_type === t ? 'chip-on' : ''}`}>
              {BET_TYPE_LABEL[t]}
            </button>
          ))}
          {!bet && (
            <button type="button" onClick={() => setPaste((v) => (v == null ? '' : null))} aria-expanded={paste != null} className="btn-ghost btn-sm ml-auto min-h-[36px]">
              <Icon name="ticket" className="h-4 w-4" /> Colar boletim
            </button>
          )}
        </div>
        {paste != null && (
          <div className="rounded-xl border border-amber/30 bg-amber-soft/40 p-3">
            <label className="block">
              <span className="label">Cola aqui o texto do boletim (copiado da casa de apostas)</span>
              <textarea
                className="input min-h-[120px] font-mono text-xs"
                value={paste}
                onChange={(e) => setPaste(e.target.value)}
                placeholder={SLIP_EXAMPLE}
                autoFocus
              />
            </label>
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-dim">Funciona com o texto de várias casas (Betano, Betclic, Placard, bet365, bwin…) e traduz os mercados (“Mais de 2,5” → Over 2.5). Revê tudo antes de guardar.</p>
              <button type="button" className="btn-primary btn-sm min-h-[36px]" disabled={!paste.trim()} onClick={readSlip}>
                Preencher
              </button>
            </div>
          </div>
        )}

        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Data">
            <input type="date" className="input" value={f.event_date} onChange={(e) => set('event_date', e.target.value)} required />
          </Field>
          <Field label="Desporto">
            <LogoSelect value={f.sport} options={SPORT_OPTIONS} onChange={(v) => set('sport', v)} placeholder="Desporto" />
          </Field>
          <Field label="Banca">
            <select className="input" value={f.bankroll_id} onChange={(e) => set('bankroll_id', e.target.value)}>
              {bankrolls.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </Field>
        </div>

        {f.bet_type === 'multiple' ? (
          <div>
            <span className="label">Jogos da múltipla</span>
            <BetLegs legs={legs} onChange={setLegs} date={f.event_date} markets={markets} />
            {!legs.some((l) => l.home || l.away) && !!f.selection && (
              <Field label="Descrição (aposta antiga)">
                <input className="input" value={f.selection ?? ''} onChange={(e) => set('selection', e.target.value)} />
              </Field>
            )}
          </div>
        ) : (
          <>
          {f.sport === 'football' && !bet && <GameSearch date={f.event_date} onPick={pickGame} />}
          <Field label="Competição">
            <Suggest value={f.competition ?? ''} onChange={(v) => set('competition', v)} options={compOptions} placeholder="Escreve a liga (ex.: Serie A)" />
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Casa">
              <Suggest value={f.home ?? ''} onChange={(v) => pickTeam('home', v)} options={teamOptions} loading={teamsLoading} placeholder="Equipa da casa" />
            </Field>
            <Field label="Fora">
              <Suggest value={f.away ?? ''} onChange={(v) => pickTeam('away', v)} options={teamOptions} loading={teamsLoading} placeholder="Equipa visitante" />
            </Field>
          </div>
          </>
        )}

        {f.bet_type !== 'multiple' && (
        <div className="grid gap-3 sm:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
          {/* div e não label: dentro de um label, clicar no título carregava no botão PRE. */}
          <div>
            <span className="label" id="bet-market">
              Mercado
            </span>
            <div className="flex gap-2">
              <div role="radiogroup" aria-labelledby="bet-market" className="flex shrink-0 rounded-xl bg-ink p-1 text-xs font-bold">
                {(['pre', 'live'] as const).map((m) => (
                  <button
                    type="button"
                    role="radio"
                    aria-checked={f.moment === m}
                    key={m}
                    onClick={() => set('moment', m)}
                    title={m === 'pre' ? 'Pré-jogo' : 'Ao vivo'}
                    className={`min-w-[3.25rem] rounded-lg px-2.5 transition-colors ${f.moment === m ? MOMENT_STYLE[m].tag : 'text-dim hover:text-sub'}`}
                  >
                    {MOMENT_LABEL[m]}
                  </button>
                ))}
              </div>
              <div className="min-w-0 flex-1">
                <Suggest value={f.market ?? ''} onChange={typeMarket} options={singleMarkets} placeholder="Over 2.5" labelId="bet-market" />
              </div>
            </div>
          </div>
          {f.bet_type === 'player' ? (
            <Field label="Jogador">
              <input className="input" value={f.player ?? ''} onChange={(e) => set('player', e.target.value)} />
            </Field>
          ) : (
            <Field label="Seleção (opcional)">
              <input className="input" value={f.selection ?? ''} onChange={(e) => set('selection', e.target.value)} placeholder="Ex.: Mais de 2.5 golos" />
            </Field>
          )}
        </div>
        )}

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Field label={f.bet_type === 'multiple' ? 'Odd total' : 'Odd'}>
            <NumberInput value={f.odd} onChange={(v) => set('odd', v)} step="0.01" />
          </Field>
          <Field label="Stake (€)">
            <NumberInput value={f.stake} onChange={(v) => set('stake', v)} step="0.01" />
          </Field>
          <Field label="Casa de apostas">
            <Datalist id="dl-book" value={f.bookmaker} onChange={(v) => set('bookmaker', v)} options={options('bookmaker')} placeholder="Nome da casa" />
          </Field>
          <Field label="Estratégia">
            <Datalist id="dl-strat" value={f.strategy} onChange={(v) => set('strategy', v)} options={options('strategy')} placeholder="Opcional" />
          </Field>
        </div>

        <Field label="Resultado">
          <div className="flex flex-wrap gap-2">
            {(Object.keys(STATUS_LABEL) as BetStatus[]).map((s) => (
              <button type="button" key={s} onClick={() => set('status', s)} className={`chip ${f.status === s ? 'chip-on' : ''}`}>
                {STATUS_LABEL[s]}
              </button>
            ))}
          </div>
        </Field>
        {f.status === 'cashout' && (
          <Field label="Valor recebido no cashout (€)">
            <NumberInput value={f.cashout_amount ?? 0} onChange={(v) => set('cashout_amount', v)} step="0.01" />
          </Field>
        )}

        <Field label="Nota">
          <textarea className="input min-h-[70px]" value={f.note ?? ''} onChange={(e) => set('note', e.target.value)} />
        </Field>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
          <span className="text-sm text-sub">
            Lucro potencial: <b className="nums text-win">{money(potential, profile)}</b>
          </span>
          {err && <span className="text-sm text-loss">{err}</span>}
          <div className="flex gap-2">
            <button type="button" onClick={onClose} className="btn-ghost">
              Cancelar
            </button>
            <button className="btn-primary" disabled={busy}>
              {busy ? 'A guardar…' : 'Guardar'}
            </button>
          </div>
        </div>
      </form>
    </Modal>
  );
}

const SLIP_EXAMPLE = 'Benfica - Porto\nOver 2.5\n1.85\nSporting - Braga\nAmbas marcam\n1.70\nMontante 10,00 €';

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="label">{label}</span>
      {children}
    </label>
  );
}

function Datalist({
  id,
  value,
  onChange,
  options,
  placeholder,
}: {
  id: string;
  value: string | null;
  onChange: (v: string) => void;
  options: string[];
  placeholder?: string;
}) {
  return (
    <>
      <input className="input" list={id} value={value ?? ''} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} />
      <datalist id={id}>
        {options.map((o) => (
          <option key={o} value={o} />
        ))}
      </datalist>
    </>
  );
}

function NumberInput({ value, onChange, step }: { value: number; onChange: (v: number) => void; step: string }) {
  const [text, setText] = useState(value ? String(value) : '');
  // Acompanha mudanças de fora (odd total calculada pelos jogos, boletim colado).
  useEffect(() => {
    if ((Number(text.replace(',', '.')) || 0) !== value) setText(value ? String(value) : '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  return (
    <input
      className="input nums"
      inputMode="decimal"
      step={step}
      value={text}
      onChange={(e) => {
        setText(e.target.value);
        onChange(Number(e.target.value.replace(',', '.')) || 0);
      }}
      required
    />
  );
}
