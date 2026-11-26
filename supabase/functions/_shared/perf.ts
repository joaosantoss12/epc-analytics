// Histórico real das tips sugeridas pela app (tabela `ledger_perf`, migração 0029): acerto e ROI por mercado, por liga e
// no total. A IA recebe aqui SÓ o histórico das tips dela (nunca o do motor, nunca as apostas dos utilizadores):
// o motor e a IA escolhem tips diferentes e cada um aprende com as suas (o motor lê os scopes motor-* no cliente).
import { admin } from './apifootball.ts';

/** Igual a `marketFamily` do motor (src/lib/engine.ts). */
export function marketFamily(key: string): string {
  if (/^(corners|corners1h|corners2h|hcorners|acorners|chcap)_/.test(key)) return 'corners';
  if (/^(cards|cards1h|cards2h|hcards|acards|khcap)_/.test(key)) return 'cards';
  if (/^(sot|hsot|asot)_/.test(key)) return 'sot';
  if (key === 'home' || key === 'draw' || key === 'away') return '1x2';
  if (key === '1X' || key === 'X2' || key === '12') return 'dc';
  if (/^(over|under)_\d+_5$/.test(key)) return 'ou';
  if (key === 'btts_yes' || key === 'btts_no') return 'btts';
  if (/^(home|away)_(over|under)_/.test(key)) return 'team';
  if (/^(ah_|dnb_)/.test(key)) return 'ah';
  if (/^(h1|h2)/.test(key) || key.startsWith('wb_')) return 'half';
  return 'other';
}

/** Igual a `marketGroup` do motor e a `ledger_group` na base de dados: tipo + lado ("corners:over"). */
export function marketGroup(key: string): string {
  const fam = marketFamily(key);
  const side = /(^|_)over_/.test(key)
    ? 'over'
    : /(^|_)under_/.test(key)
      ? 'under'
      : key === 'btts_yes'
        ? 'yes'
        : key === 'btts_no'
          ? 'no'
          : fam === '1x2' || fam === 'dc'
            ? key
            : null;
  return side ? `${fam}:${side}` : fam;
}

const FAMILY_PT: Record<string, string> = {
  '1x2': 'resultado',
  dc: 'dupla hipótese',
  ou: 'golos',
  btts: 'ambas marcam',
  team: 'golos de uma equipa',
  ah: 'handicap asiático / empate anula',
  half: 'mercados de uma parte',
  corners: 'cantos',
  cards: 'cartões',
  sot: 'remates à baliza',
  other: 'outros mercados',
};
const SIDE_PT: Record<string, string> = {
  over: 'mais',
  under: 'menos',
  yes: 'sim',
  no: 'não',
  home: 'casa',
  draw: 'empate',
  away: 'fora',
  '1X': '1X',
  X2: 'X2',
  '12': '12',
};
const groupLabel = (g: string) => {
  const [f, s] = g.split(':');
  return `${FAMILY_PT[f] ?? f}${s ? ` ${SIDE_PT[s] ?? s}` : ''}`;
};

interface PerfRow {
  grp: string;
  league: number;
  n: number;
  hit: number;
  avg_q: number;
  n_odd: number;
  roi: number | null;
  roi_se: number | null;
}

/**
 * Juízo sobre o histórico de um mercado (igual a `trackVerdict` em src/lib/engine.ts). São probabilidades: uma série
 * de azar não pode fazer o motor ou a IA largar um mercado que até é bom. Por isso compara-se o acerto real com o
 * PREVISTO (30% num mercado a odd 3,5 é bom; 55% num "menos" previsto a 75% é mau) e só conta com muitas tips e um
 * desvio que o azar não explica (z = desvios-padrão abaixo do previsto):
 *  - pé atrás: ≥ 100 tips, acerto ≤ 80% do previsto e z ≤ −3 (por azar: ~1 em 700 por mercado);
 *  - evitar:   ≥ 250 tips, acerto ≤ 60% do previsto e z ≤ −4 (por azar: menos de 1 em 30 000).
 * Abaixo disso é variação normal e não muda nada. O histórico é dos últimos 120 dias: um mercado evitado deixa de ter
 * tips novas, as antigas saem da janela e ele volta sozinho.
 */
const TRACK = { cautionN: 100, avoidN: 250, cautionRatio: 0.8, avoidRatio: 0.6, cautionZ: 3, avoidZ: 4 } as const;
function trackVerdict(n: number, hit: number, q: number): 'avoid' | 'caution' | null {
  if (n < TRACK.cautionN || !(q > 0 && q < 1)) return null;
  const z = (hit - q) / Math.sqrt((q * (1 - q)) / n);
  if (n >= TRACK.avoidN && hit <= TRACK.avoidRatio * q && z <= -TRACK.avoidZ) return 'avoid';
  if (hit <= TRACK.cautionRatio * q && z <= -TRACK.cautionZ) return 'caution';
  return null;
}
const roiCaution = (nOdd: number, roi: number | null, se: number | null) => nOdd >= 150 && roi != null && se != null && roi <= -0.1 && roi + 3 * se < 0;

const pct = (x: number) => `${Math.round(x * 100)}%`;
const signed = (x: number) => `${x >= 0 ? '+' : '−'}${Math.abs(Math.round(x * 100))}%`;

/**
 * Linhas como "as nossas tips de cantos mais nesta liga: 41% de acerto em 120 (previsto 55%), ROI −12%" para os
 * mercados da lista. Usa só o histórico da IA (pré ou ao vivo); sem amostra da IA, não diz nada. A linha da
 * liga ganha à geral; só entra quem tem pelo menos 50 tips liquidadas (já filtrado na tabela). A etiqueta segue
 * `trackVerdict`: só "EVITAR" / "PÉ ATRÁS" com amostra grande; o resto é variação normal.
 */
export async function perfLines(live: boolean, league: number | null, keys: string[]): Promise<string[]> {
  const groups = [...new Set(keys.map(marketGroup))];
  if (!groups.length) return [];
  const scopes = live ? ['ia-live'] : ['ia-pre'];
  const leagues = league ? [0, league] : [0];
  const { data, error } = await admin
    .from('ledger_perf')
    .select('scope, grp, league, n, hit, avg_q, n_odd, roi, roi_se')
    .in('scope', scopes)
    .in('grp', groups)
    .eq('band', '')
    .in('league', leagues);
  if (error || !data?.length) return [];
  const rows = data as (PerfRow & { scope: string })[];
  const out: string[] = [];
  for (const g of groups) {
    for (const scope of scopes) {
      const mine = rows.filter((r) => r.scope === scope && r.grp === g);
      const r = mine.find((x) => league && x.league === league) ?? mine.find((x) => x.league === 0);
      if (!r) continue;
      const who = 'as tuas tips';
      const where = r.league ? 'nesta liga' : 'em todas as ligas';
      const roi = r.roi != null && r.n_odd >= 50 ? `, ROI ${signed(r.roi)} em ${r.n_odd} com odd` : '';
      const v = trackVerdict(r.n, r.hit, r.avg_q);
      const tag = v === 'avoid'
        ? ' → EVITAR: muitas tips e muito abaixo do previsto'
        : v === 'caution' || roiCaution(r.n_odd, r.roi, r.roi_se)
          ? ' → PÉ ATRÁS: abaixo do previsto com amostra grande'
          : r.hit < r.avg_q
            ? ' → variação normal (pode ser azar): não é razão para evitar'
            : r.roi != null && r.n_odd >= 100 && r.roi > 0.03
              ? ' → a dar lucro'
              : '';
      out.push(`${who} de ${groupLabel(g)} ${where}: ${pct(r.hit)} de acerto em ${r.n} (previsto ${pct(r.avg_q)})${roi}${tag}`);
      break;
    }
  }
  return out;
}
