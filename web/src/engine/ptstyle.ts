/* =========================================================================
   ESTILO DE LOS PUNTOS EN EL 3D — forma, tamaño, rótulo y opacidad de los
   puntos naturales (PI de la barra) y de los de referencia (cotas).
   Es de PANTALLA: viaja en `ui.ptStyle` del JSON y no entra en el deshacer.
   ========================================================================= */
import { safeColor } from '../safe.ts';
import type { PtStyle, PtShape } from '../types.ts';

export const PT_SHAPES: PtShape[] = ['sphere', 'cube', 'octa', 'cross', 'ring'];
/** Color con el que nacen las cotas nuevas (el primero de la paleta de cotas). */
export const REF_COLOR_DEFAULT = '#57C8D6';

export const ptStyleDefault = (): PtStyle => ({
  nat: { shape: 'sphere', size: 12, show: true, label: false, opacity: 1 },
  ref: { shape: 'octa', size: 18, color: REF_COLOR_DEFAULT, label: true, opacity: 1 },
});

const num = (v: unknown, lo: number, hi: number, def: number): number => {
  const n = typeof v === 'number' ? v : parseFloat(String(v));
  return isFinite(n) ? Math.min(hi, Math.max(lo, n)) : def;
};
const shape = (v: unknown, def: PtShape): PtShape =>
  PT_SHAPES.includes(v as PtShape) ? (v as PtShape) : def;

/** Sanea lo que venga (archivo a mano, versión vieja): nunca lanza. */
export function normPtStyle(raw: unknown): PtStyle {
  const D = ptStyleDefault();
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, Record<string, unknown> | undefined>;
  const n = r.nat || {}, f = r.ref || {};
  return {
    nat: {
      shape: shape(n.shape, D.nat.shape), size: num(n.size, 1, 200, D.nat.size),
      show: n.show === undefined ? D.nat.show : !!n.show,
      label: n.label === undefined ? D.nat.label : !!n.label,
      opacity: num(n.opacity, 0.1, 1, D.nat.opacity),
    },
    ref: {
      shape: shape(f.shape, D.ref.shape), size: num(f.size, 1, 200, D.ref.size),
      color: safeColor(f.color, D.ref.color),
      label: f.label === undefined ? D.ref.label : !!f.label,
      opacity: num(f.opacity, 0.1, 1, D.ref.opacity),
    },
  };
}
