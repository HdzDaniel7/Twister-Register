/* Cuánto se acumulan las tolerancias de cada doblez sobre una magnitud: peor
   caso y RSS, quién aporta más, contra la tolerancia de la meta. La tolerancia
   por doblez se guarda con el estudio; vacía = la del modelo. */
import * as E from '../../engine.ts';
import { T } from '../../i18n.ts';
import type { Model } from '../../types.ts';
import { bendName, study } from '../../studystate.ts';
import { fx, nx, esc, eyebrowH } from '../fmt.ts';
import { lvContext, lvHead } from './levers.ts';

export function tolList(M: Model): number[] {
  return M.bends.map((_, i) => {
    return study().tols[i] ?? M.tol.angle;
  });
}

export function paneTol(M: Model): string {
  if (!M.bends.length) return `<div class="pane on"><div class="grp"><div class="body"><div class="hintline">${T('lvNoBends')}</div></div></div></div>`;
  const c = lvContext(M), u = c.mag.unit, m = c.src.model;
  const tol = tolList(M);
  const lev = E.levers(m, c.mag.f, 0.05, c.mag.angular);
  const st = E.tolStack(m, c.mag.f, tol, c.mag.angular);
  const part = lev.map(x => ({ i: x.i, v: Math.abs(x.dAngle * tol[x.i]) }));
  const sq = part.reduce((a, x) => a + x.v * x.v, 0);
  const max = Math.max(1e-12, ...part.map(x => x.v));
  const goal = c.mag.tol ?? (u === '°' ? M.tol.angle : M.tol.point);
  const rows = part.slice().sort((a, b) => b.v - a.v).map(x => `<tr><td>${esc(bendName(x.i))}</td>
    <td><input type="text" inputmode="decimal" data-lvtol="${x.i}" value="${nx(study().tols[x.i], 0)}" placeholder="${fx(M.tol.angle, 2)}"
      aria-label="${esc(T('lvTolOf').replace('{b}', bendName(x.i)))}"></td>
    <td>±${fx(x.v, 3)}<span class="lvbar" aria-hidden="true"><i style="width:${(x.v / max * 100).toFixed(1)}%"></i></span></td>
    <td>${sq ? fx(x.v * x.v / sq * 100, 0) : '0'} %</td></tr>`).join('');
  const line = (k: 'lvWorst' | 'lvRss', v: number): string =>
    `<div class="stat"><div class="k">${T(k)}</div><div class="v ${v <= goal + 1e-9 ? 'v-ok' : 'v-bad'}">±${fx(v, 3)}<span class="u">${u}</span></div>
      <div class="lvfit">${T(v <= goal + 1e-9 ? 'lvFits' : 'lvNoFit')}</div></div>`;
  return `<div class="pane on"><div class="grp">${eyebrowH('lvtolhelp', T('lvTolTitle'), T('lvTolHelp'))}<div class="body">
    ${lvHead(c, false)}
    <div class="stats">${line('lvWorst', st.worst)}${line('lvRss', st.rss)}
      <div class="stat"><div class="k">${T('lvTolGoal')}</div><div class="v">±${fx(goal, 3)}<span class="u">${u}</span></div>
      <div class="lvfit">${T(c.mag.tol === null ? 'lvTolModel' : 'lvTolDef')}</div></div></div>
    <div class="tw"><table class="lvtab"><thead><tr><th scope="col">${T('lvColBend')}</th><th scope="col">${T('lvColTol')}</th>
      <th scope="col">${T('lvColAdds').replace('{u}', u)}</th><th scope="col">${T('lvColShare')}</th></tr></thead><tbody>${rows}</tbody></table></div>
  </div></div></div>`;
}
