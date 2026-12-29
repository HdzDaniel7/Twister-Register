/* Escuchas del lote: cambiar el orden de las piezas (es el del documento) y
   copiar la tabla para pegarla en Excel. */
import { T, LANG } from '../../i18n.ts';
import { ST } from '../../state.ts';
import { renderPanels, renderRight } from '../../panels/render.ts';
import { renderShell } from '../../panels/shell.ts';
import { ltUI, lotPieces, lotRows } from '../../panels/study/lot.ts';
import { setMode } from '../render.ts';
import { commit } from '../history.ts';
import { gridCopyMatrix } from '../events/grid.ts';

/** Intercambia la pieza con la visible de al lado. */
export function lotMove(id: string, dir: 1 | -1): void {
  const vis = lotPieces(ST.model!);
  const k = vis.findIndex(d => d.id === id), other = vis[k + dir];
  if (k < 0 || !other) return;
  const a = ST.datasets.indexOf(vis[k]), b = ST.datasets.indexOf(other);
  [ST.datasets[a], ST.datasets[b]] = [ST.datasets[b], ST.datasets[a]];
}

export function lotText(): string {
  const R = lotRows(ST.model!);
  const s = (v: number | null): string => (v === null ? '' : String(+v.toFixed(4)));
  const safe = (x: string): string => (/^[=+\-@]/.test(x) ? `'${x}` : x);   // Excel lo tomaría por fórmula
  const head = (['ltItem', 'ltN', 'ltMean', 'ltSd', 'ltMin', 'ltMax', 'ltOut', 'ltCpk', 'ltTrend'] as const).map(k => T(k));
  const m = [head.concat(lotPieces(ST.model!).map(p => safe(p.name)))];
  
  for (const r of R.bends.concat(R.sections)) {
    const x = r.st;
    m.push([safe(r.name), String(x.n), s(x.mean), s(x.sd), s(x.min), s(x.max), r.tol === null ? '' : String(x.out),
      s(x.cpk), s(x.trend), ...r.values.map(s)]);
  }
  return gridCopyMatrix(m, LANG.cur !== 'en');
}

/** Desde file:// no siempre hay `navigator.clipboard`. */
function copyText(text: string): boolean {
  const a = document.createElement('textarea');
  a.value = text;
  document.body.appendChild(a);
  a.select();
  let ok = false;
  try { ok = document.execCommand('copy'); } catch (_) { ok = false; }
  a.remove();
  return ok;
}

export function bindLot(): void {
  document.body.addEventListener('click', e => {
    const t = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-ltup],[data-ltdn],[data-ltcopy],[data-ltmeas]');
    if (!t || t.disabled) return;
    const d = t.dataset;
    if (d.ltmeas !== undefined) { setMode('meas'); renderShell(); return; }
    if (d.ltcopy !== undefined) { ltUI.note = T(copyText(lotText()) ? 'ltCopied' : 'ltNoCopy'); renderRight(); return; }
    ltUI.note = '';
    const up = d.ltup !== undefined, id = (up ? d.ltup : d.ltdn)!;
    lotMove(id, up ? -1 : 1);
    renderPanels(); commit();
    document.querySelector<HTMLElement>(`[data-${up ? 'ltup' : 'ltdn'}="${id}"]`)?.focus();
  });
}
