// Definições da Previsão, no cabeçalho do painel: odd, probabilidade e confiança mínimas (atalhos ou um valor à escolha),
// valor e modo hardcore.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { odd as fmtOdd, plainPct } from '../lib/format';
import { DEFAULT_PREFS, HARDCORE, isDefault, MIN_CONFS, MIN_ODDS, MIN_PROBS, setTipPrefs, useTipPrefs } from '../lib/tipPrefs';
import { Icon } from './Icon';

/** `priced` / `total`: quantos mercados deste jogo a casa cota (o valor só é comparável nesses). */
export function TipSettings({ priced, total }: { priced: number; total: number }) {
  const p = useTipPrefs();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, [open]);
  const custom = !isDefault(p);
  const coverage = total ? priced / total : 0;

  return (
    <div ref={box} className="relative ml-auto shrink-0">
      <button
        onClick={() => setOpen((x) => !x)}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label="Definições da previsão"
        className={`relative inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber ${
          open ? 'bg-amber text-ink' : 'bg-white/[0.05] text-sub hover:text-fg'
        }`}
      >
        <Icon name={p.hardcore ? 'flame' : 'settings'} className={`h-4 w-4 ${p.hardcore && !open ? 'text-loss' : ''}`} />
        <span className="hidden sm:inline">Definições</span>
        {custom && !open && <span className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full bg-amber" aria-hidden />}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Definições da previsão"
          className="rise absolute right-0 top-full z-30 mt-2 max-h-[min(560px,calc(100dvh-9rem))] w-[min(320px,calc(100vw-2rem))] space-y-4 overflow-y-auto overscroll-contain rounded-xl border border-line bg-panel p-4 text-left shadow-[0_18px_40px_-12px_rgba(0,0,0,0.8)]"
        >
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm font-bold">Definições da previsão</p>
            <button
              onClick={() => setTipPrefs(DEFAULT_PREFS)}
              disabled={!custom}
              className="min-h-[32px] rounded-md px-2 text-[11px] font-semibold text-sub transition-colors hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber disabled:cursor-default disabled:opacity-40"
            >
              Repor
            </button>
          </div>

          <Chips
            label="Odd mínima"
            hint="A da casa ou, sem ela, a justa. Vale para todas as tips: Resumo, Ao vivo e Jogadores."
            values={MIN_ODDS}
            current={p.minOdd}
            format={(x) => fmtOdd(x)}
            custom={{ min: 1.01, max: 20, decimals: 2 }}
            onPick={(minOdd) => setTipPrefs({ minOdd })}
          />
          <Chips
            label="Probabilidade mínima"
            hint="Mais alta = menos tips, mais acerto (e odds mais baixas)."
            values={MIN_PROBS}
            current={p.minProb}
            format={(x) => plainPct(x * 100)}
            custom={{ min: 20, max: 85, decimals: 0, scale: 100, unit: '%' }}
            onPick={(minProb) => setTipPrefs({ minProb })}
          />
          <Chips
            label="Confiança mínima"
            hint="A do motor (0–100): probabilidade, jogos na amostra, acordo com o mercado e teste às cegas da liga. 58+ é média, 72+ alta. Conta no Resumo e Ao vivo; jogadores não têm."
            values={MIN_CONFS}
            current={p.minConf}
            format={(x) => (x ? String(x) : 'Qualquer')}
            custom={{ min: 0, max: 95, decimals: 0 }}
            onPick={(minConf) => setTipPrefs({ minConf })}
          />

          <Toggle
            icon="gem"
            label="Value bets (contar o valor)"
            on={p.value}
            onChange={(value) => setTipPrefs({ value })}
            hint={
              <>
                Põe primeiro os mercados em que a odd da casa paga acima da odd justa do modelo. Só funciona nos mercados que a casa cota:{' '}
                <b className="nums text-fg">
                  {priced} de {total}
                </b>{' '}
                neste jogo.
                {total === 0 || priced === 0 ? (
                  <span className="text-amber"> Sem odds da casa neste jogo: ligar ou desligar não muda as tips.</span>
                ) : (
                  coverage < 0.5 && <span className="text-amber"> Com poucas odds, a escolha fica sobretudo pela probabilidade.</span>
                )}
                {!p.value && ' Desligado: escolhe só pela probabilidade comprovada.'}
              </>
            }
          />

          <Toggle
            icon="flame"
            label="Modo hardcore"
            on={p.hardcore}
            danger
            onChange={(hardcore) => setTipPrefs({ hardcore })}
            hint={
              <>
                Junta uma aposta de odd alta (≥ <b className="nums text-fg">{fmtOdd(Math.max(p.minOdd, HARDCORE.minOdd))}</b>) com pelo menos{' '}
                <b className="nums text-fg">{plainPct(HARDCORE.minProb * 100)}</b> de hipótese: marcadores, cartões, linhas altas. Mais risco, mais retorno.
              </>
            }
          />
          <p className="text-[11px] leading-snug text-dim">
            Guardado neste dispositivo. Muda o Top 5 e a aposta hardcore; ao vivo contam a odd e a confiança mínimas, por cima dos filtros próprios.
          </p>
        </div>
      )}
    </div>
  );
}

/** Valor à escolha: escrito nas unidades mostradas (`scale` 100 = em %), limitado a [min, max]. */
interface Custom {
  min: number;
  max: number;
  decimals: number;
  scale?: number;
  unit?: string;
}

function Chips({
  label,
  hint,
  values,
  current,
  format,
  custom,
  onPick,
}: {
  label: string;
  hint: string;
  values: number[];
  current: number;
  format: (x: number) => string;
  custom: Custom;
  onPick: (x: number) => void;
}) {
  return (
    <fieldset>
      <legend className="text-xs font-semibold">{label}</legend>
      <p className="mb-1.5 text-[11px] text-dim">{hint}</p>
      <div className="flex flex-wrap gap-1.5">
        {values.map((v) => (
          <button
            key={v}
            onClick={() => onPick(v)}
            aria-pressed={current === v}
            className={`nums min-h-[36px] min-w-[52px] rounded-lg px-2.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber ${
              current === v ? 'bg-amber text-ink' : 'bg-white/[0.05] text-sub hover:text-fg'
            }`}
          >
            {format(v)}
          </button>
        ))}
        <CustomInput label={label} value={current} preset={values.includes(current)} {...custom} onPick={onPick} />
      </div>
    </fieldset>
  );
}

/** Campo "Outra": guarda ao sair do campo ou com Enter (a meio de "1,7" não muda nada); aceita vírgula ou ponto. Letra de 16px no telemóvel: abaixo disso o iOS faz zoom. */
function CustomInput({ label, value, preset, min, max, decimals, scale = 1, unit, onPick }: Custom & { label: string; value: number; preset: boolean; onPick: (x: number) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const shown = preset ? '' : String(+(value * scale).toFixed(decimals));
  const commit = () => {
    if (draft == null) return;
    setDraft(null);
    const n = Number(draft.trim().replace(',', '.'));
    if (!draft.trim() || !Number.isFinite(n)) return;
    const k = 10 ** decimals;
    onPick(Math.round(Math.min(max, Math.max(min, n)) * k) / k / scale);
  };
  const range = `${min}${unit ?? ''} a ${max}${unit ?? ''}`;
  return (
    <label
      title={`Outro valor: ${range}`}
      className={`inline-flex min-h-[36px] items-center rounded-lg text-xs font-semibold transition-colors focus-within:ring-2 focus-within:ring-amber ${
        !preset && draft == null ? 'bg-amber text-ink' : 'bg-white/[0.05] text-sub'
      }`}
    >
      <span className="sr-only">
        {label}: outro valor, de {range}
      </span>
      <input
        value={draft ?? shown}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
        inputMode={decimals ? 'decimal' : 'numeric'}
        placeholder="Outra"
        className={`nums w-[64px] bg-transparent py-1 pl-2.5 text-base font-semibold sm:text-xs outline-none placeholder:text-dim ${unit ? 'pr-0.5' : 'pr-2.5'}`}
      />
      {unit && <span className="pr-2.5">{unit}</span>}
    </label>
  );
}

function Toggle({
  icon,
  label,
  hint,
  on,
  danger,
  onChange,
}: {
  icon: 'gem' | 'flame';
  label: string;
  hint: ReactNode;
  on: boolean;
  danger?: boolean;
  onChange: (on: boolean) => void;
}) {
  return (
    <div>
      <button
        role="switch"
        aria-checked={on}
        onClick={() => onChange(!on)}
        className="flex min-h-[40px] w-full items-center gap-2.5 rounded-lg text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber"
      >
        <Icon name={icon} className={`h-4 w-4 shrink-0 ${on ? (danger ? 'text-loss' : 'text-win') : 'text-dim'}`} />
        <span className="flex-1 text-xs font-semibold">{label}</span>
        <span className={`relative h-5 w-9 shrink-0 rounded-full transition-colors ${on ? (danger ? 'bg-loss' : 'bg-win') : 'bg-white/15'}`} aria-hidden>
          <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform motion-reduce:transition-none ${on ? 'translate-x-[18px]' : 'translate-x-0.5'}`} />
        </span>
      </button>
      <p className="mt-0.5 text-[11px] leading-snug text-dim">{hint}</p>
    </div>
  );
}
