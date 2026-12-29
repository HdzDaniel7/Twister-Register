/* Una edición de lo que cuelga de `ST.ext` (estudio, hojas, materiales, marcas):
   cambia, repinta y apila UN paso de deshacer. No recalcula la pieza: nada de
   esto la mueve. */
import { ST } from '../state.ts';
import type { Extras } from '../engine.ts';
import { renderRight } from '../panels.ts';
import { rebuildScene } from '../scene.ts';
import { commit } from './history.ts';

export function editExt(fn: (x: Extras) => void, opt: { scene?: boolean; paint?: boolean } = {}): void {
  fn(ST.ext);
  if (opt.paint !== false) renderRight();
  if (opt.scene) rebuildScene();
  commit();
}
