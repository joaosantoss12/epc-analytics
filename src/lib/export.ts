import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { matchLabel, money, odd, pct, plainPct, signed } from './format';
import { isNative } from './native';
import type { Summary } from './stats';
import { STATUS_LABEL, type Bet, type Profile } from './types';

/** Na app nativa não há transferências: grava o ficheiro e abre a folha de partilha (Ficheiros, Mail, Imprimir…). */
async function shareFile(name: string, text: string, title: string) {
  const { uri } = await Filesystem.writeFile({ path: name, data: text, directory: Directory.Cache, encoding: Encoding.UTF8 });
  await Share.share({ title, files: [uri] }).catch(() => {}); // cancelar a partilha não é erro
}

export function exportCsv(bets: Bet[]) {
  const head = ['Data', 'Competição', 'Jogo', 'Mercado', 'Seleção', 'Odd', 'Stake', 'Casa', 'Estratégia', 'Resultado', 'Lucro', 'Nota'];
  const lines = bets.map((b) =>
    [b.event_date, b.competition, matchLabel(b), b.market, b.selection, b.odd, b.stake, b.bookmaker, b.strategy, STATUS_LABEL[b.status], b.profit, b.note]
      .map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`)
      .join(';'),
  );
  const text = '﻿' + [head.join(';'), ...lines].join('\n');
  const name = `stakely-apostas-${new Date().toLocaleDateString('sv-SE')}.csv`;
  if (isNative) return void shareFile(name, text, 'Apostas Stakely');
  const blob = new Blob([text], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  URL.revokeObjectURL(a.href);
}

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** Relatório imprimível — o browser guarda-o como PDF. */
export function printReport(bets: Bet[], s: Summary, profile: Profile | null) {
  const w = isNative ? null : window.open('', '_blank');
  if (!isNative && !w) return;
  const rows = bets
    .map(
      (b) =>
        `<tr><td>${esc(b.event_date)}</td><td>${esc(matchLabel(b))}</td><td>${esc(b.market)}</td><td class="n">${odd(b.odd)}</td><td class="n">${esc(money(b.stake, profile))}</td><td>${esc(STATUS_LABEL[b.status])}</td><td class="n">${esc(signed(b.profit, profile))}</td></tr>`,
    )
    .join('');
  const html = `<!doctype html><html lang="pt"><head><meta charset="utf-8"><title>Relatório Stakely</title>
<style>body{font:12px Inter,system-ui,sans-serif;color:#111;margin:32px}h1{font-size:20px;margin:0}p{color:#666}
.k{display:flex;gap:24px;margin:16px 0}.k b{display:block;font-size:16px}table{width:100%;border-collapse:collapse}
th,td{padding:6px 8px;border-bottom:1px solid #ddd;text-align:left}.n{text-align:right;font-variant-numeric:tabular-nums}</style></head>
<body><h1>Relatório de apostas — Stakely</h1><p>Gerado a ${new Date().toLocaleString('pt-PT')}</p>
<div class="k"><div>Lucro<b>${esc(signed(s.profit, profile))}</b></div><div>ROI<b>${pct(s.roi)}</b></div><div>Acerto<b>${plainPct(s.hitRate)}</b></div><div>Apostas<b>${bets.length}</b></div></div>
<table><thead><tr><th>Data</th><th>Jogo</th><th>Mercado</th><th class="n">Odd</th><th class="n">Stake</th><th>Resultado</th><th class="n">Lucro</th></tr></thead><tbody>${rows}</tbody></table>
${isNative ? '' : '<script>window.onload=()=>window.print()</script>'}</body></html>`;
  if (!w) return void shareFile(`stakely-relatorio-${new Date().toLocaleDateString('sv-SE')}.html`, html, 'Relatório Stakely');
  w.document.write(html);
  w.document.close();
}
