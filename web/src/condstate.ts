/* =========================================================================
   «COMPARAR» — el borrador de la pestaña que pone la MISMA pieza bajo dos
   juegos de condiciones (pandeo, carga, pines) y enseña qué cambia.

   Vive a nivel de módulo, junto a ptstate/proxstate, y NO en ST: es un
   borrador de interfaz, así que no viaja en el JSON ni gasta pasos de
   deshacer. La pestaña es de solo lectura: no toca el modelo, la escena ni el
   tablero (ver `formUnder()` en state.ts).
   ========================================================================= */
import * as E from './engine.ts';
import { ST, V, formUnder, condRelease } from './state.ts';
import type { CondSet, CondForm } from './state.ts';

export type CondUI = {
  A: CondSet; B: CondSet;
  /** ¿ya se sembró B con lo que hay en pantalla? Solo la primera vez */
  init: boolean;
};

export const condUI: CondUI = {
  A: { bow: false, load: false, pins: false },
  B: { bow: false, load: false, pins: false },
  init: false,
};

/** Lo que hay puesto en pantalla ahora, como juego de condiciones. */
export const screenCond = (): CondSet => ({
  bow: !!E.bowItemsOf(E.bowProfileOf(ST.bow, V().id)),
  load: ST.load.on,
  pins: ST.restraint.on && ST.pins.length > 0,
});

/** Qué se puede conmutar para la variante activa: sin lote ligado (y encendido
 *  con pandeos con flecha) o sin pines, ese conmutador no tiene sentido. */
export function condAvail(): { bow: boolean; pins: boolean } {
  const id = ST.bow.link[V().id];
  const prof = id ? ST.bow.profiles.find(p => p.id === id) : undefined;
  return { bow: !!prof && !!E.bowItemsOf(prof), pins: ST.pins.length > 0 };
}

/** Siembra B con lo de pantalla la primera vez que se abre la pestaña. */
export function condSeed(): void {
  if (condUI.init) return;
  condUI.init = true;
  condUI.B = screenCond();
}

/** El juego EFECTIVO: lo que pidió el borrador, menos lo que no existe. */
export function condEff(c: CondSet): CondSet {
  const a = condAvail();
  return { bow: c.bow && a.bow, load: c.load, pins: c.pins && a.pins };
}

/** Las dos formas, bajo sus condiciones. Sin cambiar ST (ver `formUnder`). */
export function condForms(): { a: CondForm; b: CondForm } {
  condSeed();
  const v = V();
  return { a: formUnder(v, condEff(condUI.A), 'cmpA'), b: formUnder(v, condEff(condUI.B), 'cmpB') };
}

/** Al salir de la pestaña se sueltan las dos ranuras de caché. */
export const condClose = (): void => condRelease();

/** Un conmutador del panel: `A.bow`, `B.load`... Solo los que existen. */
export function condToggle(id: string): void {
  const [col, k] = id.split('.');
  const c = col === 'A' ? condUI.A : col === 'B' ? condUI.B : null;
  if (!c || !(k === 'bow' || k === 'load' || k === 'pins')) return;
  condSeed();
  if (k !== 'load' && !condAvail()[k]) return;
  c[k] = !c[k];
}
/** «B = lo que hay en pantalla». */
export function condNow(): void { condSeed(); condUI.B = screenCond(); }
/** «Intercambiar». */
export function condSwap(): void { condSeed(); [condUI.A, condUI.B] = [condUI.B, condUI.A]; }

