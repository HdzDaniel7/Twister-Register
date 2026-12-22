/* =========================================================================
   BORRADORES DE INTERFAZ DEL PANDEO — viven aquí y no en panels/bow.ts porque
   la escena (resalte 3D) los lee y la escena no debe importar paneles.
   Nada de esto va en ST, ni al JSON, ni al deshacer (igual que proxstate.ts).
   ========================================================================= */
import { ST } from './state.ts';
import type { BowProfile, BowItem } from './types.ts';
import type { BowFit } from './engine/bowfit.ts';

export const bowUI = {
  /** perfil que se edita ('' = el de la variante activa, o el primero) */
  sel: '',
  /** pandeo seleccionado (-1 = el primero, si hay) */
  item: -1,
  /** exageración elegida; 0 = automática */
  exag: 0,
  /** exageración congelada mientras se arrastra (0 = libre) */
  lock: 0,
  ref: 'chord' as 'chord' | 'tan',
  /** true = la vista «desde el canto» va arriba */
  swap: false,
  solo: '' as '' | 'face' | 'edge',
  /** desde dónde se teclean las distancias del paso 1 (solo pantalla: se
   *  guarda siempre desde el cabo inicial) */
  from: 'start' as 'start' | 'end',
  /** sentido recordado cuando la flecha vale 0 y el signo no se puede leer */
  sgn: {} as Record<number, 1 | -1>,
  /** lecturas de regla en borrador (texto tal cual se teclea) */
  reads: [] as { x: string; g: string }[],
  /** la última propuesta de «Proponer» */
  fit: null as BowFit | null,
  /** el pandeo al que pertenecen `reads` y `fit` */
  owner: null as BowItem | null,
};

export function bowCur(): BowProfile | null {
  const P = ST.bow.profiles;
  return P.find(p => p.id === bowUI.sel)
    || P.find(p => p.id === ST.bow.link[ST.active ?? '']) || P[0] || null;
}

/** Índice del pandeo que se edita: el elegido si existe, si no el primero. */
export function bowSel(): number {
  const p = bowCur();
  if (!p || !p.items.length) return -1;
  return bowUI.item >= 0 && bowUI.item < p.items.length ? bowUI.item : 0;
}

export function bowSelItem(): BowItem | null {
  const p = bowCur(), i = bowSel();
  return p && i >= 0 ? p.items[i] : null;
}

/** Las lecturas y la propuesta son de UN pandeo: si el elegido cambió (otro
 *  de la lista, otro lote, deshacer), se descartan. Se llama antes de usarlas. */
export function bowDrafts(): void {
  const it = bowSelItem();
  if (bowUI.owner !== it) { bowUI.owner = it; bowUI.reads = []; bowUI.fit = null; }
}

/** Hacia dónde apunta la panza de un pandeo: +1 / −1. Con flecha 0 no se puede
 *  leer del número, y se recuerda el último sentido elegido (o + si no hay). */
export function itemSign(idx: number, it: BowItem): 1 | -1 {
  return it.dev < 0 ? -1 : it.dev > 0 ? 1 : (bowUI.sgn[idx] ?? 1);
}
