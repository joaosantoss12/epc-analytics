// Histórico das tips deste jogo: o que a Previsão mostrou, quando, com que probabilidade, e como acabou.
import { useEffect, useState } from 'react';
import { isFinished, isLive, type Fixture } from '../lib/football';
import { useAsync } from '../lib/useAsync';
import { odd as fmtOdd, plainPct } from '../lib/format';
import { fairOdd } from '../lib/poisson';
import { settle, tipLog, useTipLog, type LoggedTip, type Outcome, type TipSource } from '../lib/tipLog';
import { Icon, type IconName } from './Icon';
import { MarketIcon } from './MarketIcon';
import { espnMomentum, type EspnData } from './Momentum';

const SOURCE: Record<TipSource, string> = { value: 'Value Bets', live: 'Ao vivo', 'live-risk': 'Ao vivo · arrisca', ladder: 'Golo até ao minuto', scorer: 'Marcador', yellow: 'Cartão amarelo', pre: 'Previsão #1', hardcore: 'Hardcore', 'hardcore-live': 'Hardcore ao vivo', 'hardcore-players': 'Hardcore jogadores', ia: 'IA ao vivo', 'ia-pre': 'IA pré-jogo', 'ia-force': 'IA mercado forçado' };
const OUTCOME: Record<Outcome, { label: string; icon: IconName; tone: string }> = {
  won: { label: 'Ganha', icon: 'check', tone: 'bg-win-soft text-win' },
  lost: { label: 'Perdida', icon: 'x', tone: 'bg-loss-soft text-loss' },
  open: { label: 'Em jogo', icon: 'clock', tone: 'bg-white/[0.05] text-sub' },
  void: { label: 'Sem dados', icon: 'info', tone: 'bg-white/[0.05] text-dim' },
};
const SHOW = 8;
const min = (m: number | null) => (m == null ? 'pré-jogo' : `${m}'`);
const when = new Intl.DateTimeFormat('pt-PT', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

export function TipHistory({ f }: { f: Fixture }) {
  const log = useTipLog(f.fixture.id);
  const [all, setAll] = useState(false);
  const st = f.fixture.status.short;
  // Cantos ao intervalo: as linhas de cantos da 1ª parte só se liquidam com esta contagem. Vêm dos lances da Sportmonks
  // (o mesmo pedido do momentum); sem eles, da estatística se o jogo estava aberto ao intervalo.
  const past1h = !['NS', 'TBD', '1H'].includes(st);
  const needHt = past1h && Object.values(log?.tips ?? {}).some((t) => t.settle?.t === 'count' && t.settle.what === 'corners1h');
  const espn = useAsync(() => (needHt ? espnMomentum(f) : Promise.resolve(null)), [f.fixture.id, needHt]);
  const espnHt = halfCorners(espn.data?.response[0]);
  const corners = (f.statistics ?? []).map((t) => Number(t.statistics.find((s) => s.type === 'Corner Kicks')?.value ?? NaN));
  const statHt = corners.length === 2 && corners.every((x) => !isNaN(x)) && (st === 'HT' || (st === '1H' && (f.fixture.status.elapsed ?? 0) >= 45)) ? corners[0] + corners[1] : null;
  const htCorners = espnHt ?? statHt;
  useEffect(() => {
    if (htCorners != null) tipLog.halftime(f.fixture.id, htCorners);
  }, [f.fixture.id, htCorners]);
  useEffect(() => {
    if (log) tipLog.meta(f.fixture.id, f);
  }, [f, log]);
  // Acabou: guarda o resultado final (depois de ter a contagem dos cantos ao intervalo, se for precisa).
  const finished = isFinished(f);
  useEffect(() => {
    if (finished && log && !log.done && (!needHt || !espn.loading)) tipLog.close(f.fixture.id, f);
  }, [finished, log, needHt, espn.loading, f]);

  const tips = Object.values(log?.tips ?? {}).sort((a, b) => b.t0 - a.t0);
  if (!tips.length) return null;
  const rows = tips.map((t) => ({ t, o: t.o ?? settle(t.settle, f, log) }));
  const won = rows.filter((r) => r.o === 'won').length;
  const lost = rows.filter((r) => r.o === 'lost').length;
  const live = isLive(f);

  return (
    <section className="rounded-xl border border-line bg-white/[0.02]">
      <header className="flex flex-wrap items-center gap-x-2 gap-y-0.5 border-b border-line px-3 py-2.5">
        <Icon name="list" className="h-4 w-4 text-amber" />
        <h3 className="text-sm font-bold">Histórico de tips</h3>
        <span className="nums ml-auto text-[11px] text-dim">
          {tips.length} {tips.length === 1 ? 'tip' : 'tips'}
          {won + lost > 0 && (
            <>
              {' · '}
              <b className="text-win">{won} ganhas</b> · <b className="text-loss">{lost} perdidas</b>
            </>
          )}
        </span>
        <span className="w-full text-[11px] text-dim">
          Todas as tips deste jogo (Resumo, Ao vivo e Jogadores) ficam aqui, da mais recente para a mais antiga, mesmo depois de deixarem de passar o filtro, com a probabilidade, a odd da casa e a odd justa de quando apareceu. Liquida sozinho com os eventos do jogo
          {live ? ' (atualiza a cada minuto)' : ''}. Guardado na tua conta.
        </span>
      </header>
      <ul className="divide-y divide-line">
        {(all ? rows : rows.slice(0, SHOW)).map(({ t, o }) => (
          <Row key={t.id} t={t} o={o} />
        ))}
      </ul>
      {rows.length > SHOW && (
        <button
          onClick={() => setAll((x) => !x)}
          className="flex min-h-[40px] w-full items-center justify-center gap-1.5 border-t border-line text-xs font-semibold text-sub transition-colors hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-amber"
        >
          <Icon name={all ? 'chevronUp' : 'chevronDown'} className="h-3.5 w-3.5" />
          {all ? 'Mostrar menos' : `Ver todas (${rows.length})`}
        </button>
      )}
    </section>
  );
}

function Row({ t, o }: { t: LoggedTip; o: Outcome }) {
  const out = OUTCOME[o];
  const active = t.out == null;
  const fair = fairOdd(t.q0);
  const value = t.odd0 ? t.q0 * t.odd0 - 1 : null;
  return (
    <li className="flex items-center gap-2.5 px-3 py-2.5">
      <MarketIcon k={t.id.slice(t.id.indexOf(':') + 1)} logo={t.logo} />
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold leading-snug">{t.label}</span>
        <span className="nums block text-[11px] leading-snug text-dim">
          {SOURCE[t.source]} ·{' '}
          <time dateTime={new Date(t.t0).toISOString()} title="Quando a tip apareceu">
            {when.format(t.t0)}
          </time>{' '}
          · desde {min(t.m0)} a {plainPct(t.q0 * 100)}
          {active ? (
            t.q !== t.q0 && ` · agora ${plainPct(t.q * 100)}`
          ) : (
            <span className="text-amber"> · já não válida desde {min(t.out)}</span>
          )}
        </span>
        <span className="nums mt-0.5 flex flex-wrap gap-x-3 text-[11px] leading-snug text-sub">
          <span title="A odd da casa quando a tip apareceu">
            Odd real {t.odd0 ? <b className="text-fg">{fmtOdd(t.odd0)}</b> : <span className="text-dim">sem odd</span>}
          </span>
          <span title="1 ÷ probabilidade do modelo quando a tip apareceu">
            Justa <b className="text-fg">{fmtOdd(fair)}</b>
          </span>
          {value != null && (
            <span title="Quanto a odd da casa pagava acima da justa">
              Valor <b className={value > 0 ? 'text-win' : 'text-loss'}>{value > 0 ? '+' : ''}{plainPct(value * 100)}</b>
            </span>
          )}
        </span>
      </span>
      <span className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold ${out.tone}`}>
        <Icon name={out.icon} className="h-3 w-3" />
        {out.label}
      </span>
    </li>
  );
}

/** Cantos da 1ª parte pelos lances (descontos da 1ª parte vêm como 45+x). Null se os lances não chegam à 2ª parte. */
export function halfCorners(d: EspnData | undefined): number | null {
  const plays = d?.plays ?? [];
  if (!plays.some((p) => p.m > 45)) return null;
  return plays.filter((p) => p.k === 'corner-awarded' && p.m <= 45).length;
}
