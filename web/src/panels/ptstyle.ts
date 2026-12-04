/* =========================================================================
   PESTAÑA DISEÑO › PUNTOS — cómo se dibujan los puntos en el 3D: forma,
   tamaño, rótulo y opacidad de los naturales (PI de la barra, color de la
   barra) y de los de referencia (cotas, con color propio).
   Es de pantalla: ST.ptStyle viaja en `ui` del JSON y no entra en el deshacer.
   ========================================================================= */
import { T } from '../i18n.ts';
import { PT_SHAPES } from '../engine/ptstyle.ts';
import type { PtShape } from '../types.ts';
import { ST } from '../state.ts';
import { esc, nfield } from './fmt.ts';
import type { I18nKey } from './fmt.ts';

const SHAPE_KEY: Record<PtShape, I18nKey> = {
  sphere: 'shSphere', cube: 'shCube', octa: 'shOcta', cross: 'shCross', ring: 'shRing',
};

export function panePtStyle(): string {
  const field = (who: 'nat' | 'ref'): string => {
    const s = ST.ptStyle[who];
    const a = (k: string): string => `data-ps="${who}.${k}"`;
    return `<div class="fgrid mt6">
      <label>${T('psShape')}</label>
      <select ${a('shape')}>${PT_SHAPES.map(p =>
        `<option value="${p}" ${s.shape === p ? 'selected' : ''}>${T(SHAPE_KEY[p])}</option>`).join('')}</select>
      <label>${T('psSize')}</label>
      ${nfield('1', `min="1" max="200" ${a('size')}`, s.size, '')}
      ${who === 'nat' ? `<label>${T('psShow')}</label>
      <input type="checkbox" ${a('show')} ${ST.ptStyle.nat.show ? 'checked' : ''}>` : ''}
      <label>${T('psLabel')}</label>
      <input type="checkbox" ${a('label')} ${s.label ? 'checked' : ''}>
      <label>${T('psOpacity')}</label>
      ${nfield('.1', `min="0.1" max="1" ${a('opacity')}`, s.opacity, '')}
      ${who === 'ref' ? `<label>${T('psColor')}</label>
      <input type="color" class="sw" ${a('color')} value="${esc(ST.ptStyle.ref.color)}">` : ''}
    </div>`;
  };
  return `<div class="pane on">
    <div class="grp"><div class="eyebrow">${T('psNat')}</div><div class="body">
      <div class="hintline">${T('psNatNote')}</div>${field('nat')}
    </div></div>
    <div class="grp"><div class="eyebrow">${T('psRef')}</div><div class="body">
      <div class="hintline">${T('psRefNote')}</div>${field('ref')}
      <div class="row mt6"><button class="btn sm" data-a="psapply">${T('psApplyAll')}</button></div>
    </div></div></div>`;
}
