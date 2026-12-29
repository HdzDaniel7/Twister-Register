/* =========================================================================
   RECONSTRUCCIÓN — rebuildScene() arma el contexto que comparten las capas
   (SceneCtx) y llama a las diez capas en el mismo orden de siempre. Destruye
   y reconstruye TODA la geometría: cada objeto va dentro de un grupo de
   `groups{}` y se hace dispose() de geometrías y materiales al vaciarlo.
   ========================================================================= */
import { Matrix4 } from 'three';
import * as E from '../engine.ts';
import { ST, pivotK, refModelFree, placeMatrix, heldOfVariant, heldOn, refHeldOn, settleLocal, frameMatrix, physModel, physActive, pathOf, inHeldPass } from '../state.ts';
import { groups, root, hostMarks, clearGroup, clearLabels, markDirty, fault } from './stage.ts';
import {
  layerGrid, layerFixtures, layerPins, layerActive, layerVariants, layerMeasured,
  layerPredicted, layerHeld, layerDiff, layerMarks, layerPoints, layerDev, layerCoin, layerDatums, layerPts, layerProx, layerBow, layerBowHl, layerMap,
} from './layers.ts';
import { layerStudy } from './feat/faces.ts';
import { layerBarMarks } from './feat/barmarks.ts';
import type { ShownEntry, SceneCtx } from './types.ts';

/* --------------------------------------------------------- reconstrucción */
export function rebuildScene(): void { inHeldPass(build); }

/** Rehace SOLO los vectores de desviación: es lo único que cambia la
 *  exageración, y su deslizador no tiene por qué reconstruir la escena. */
export function rebuildDev(): void {
  const M = ST.model;
  if (!M || !groups.dev) return;
  clearGroup(groups.dev);
  try { layerDev({ M, L: ST.layers }); } catch (err) { fault(err); }
  markDirty();
}

function build(): void {
  const M = ST.model;
  if (!M) return;
  const L = ST.layers;
  for (const k in groups) clearGroup(groups[k]);
  clearLabels();
  hostMarks(frameMatrix(ST.marksFrame));
  root.matrix.copy(placeMatrix());
  root.updateMatrixWorld(true);

  const anchor = ST.anchor;
  const hasMeas = ST.datasets.some(d => d.visible);

  /* --- todas las variantes visibles, ancladas al extremo elegido --------
     Contra la referencia LIBRE, y no contra la que se haya elegido para medir.
     Es la segunda cara del lazo que cerró T-01, y quedaba abierta justo aquí:
     con «medir contra: sujeta», la referencia sujeta depende del fixture, así
     que subir un pedestal cambiaba la referencia, la referencia cambiaba esta
     matriz, y la barra LIBRE dibujada se recorría entera por la pantalla. La
     tabla ya no lo hacía —usa `placeAt()`, que ancla contra el nominal— y el
     resultado era peor que el fallo: el 3D y la tabla colocaban la misma pieza
     en sitios distintos.
     La regla, otra vez: el fixture se monta contra el nominal. Lo que el
     interruptor cambia son las CIFRAS que se comparan, no dónde se para la
     pieza. Ver `refModelFree()` y `placeAt()` en state.ts. */
  const shown: ShownEntry[] = [];
  for (const v of ST.variants) {
    if (!v.visible) continue;
    /* la pieza FÍSICA: si su material es un lote, la pandeada (ver physModel) */
    const vm = physModel(v);
    const A = E.anchorTransform(vm, refModelFree(), anchor, pivotK(), ST.datums);
    shown.push({ v, m: vm, A, path: pathOf(vm), pis: E.applyMat(A, E.fk(vm).pis) });
  }
  const act = shown.find(e => e.v.id === ST.active) || null;

  /* --- las mismas, sujetas por los pines -------------------------------
     El fixture sujeta a la pieza que haya montada, así que si el amarre está
     puesto lo están TODAS las que se vean, no solo la que se edita. Enseñar una
     sujeta y la otra libre no compara nada: es la mitad de cada cosa.

     Se anclan contra la referencia LIBRE, igual que la colocación y por el
     mismo motivo (ver refModelFree()): el fixture se monta contra el nominal.

     Y se ancla la forma LIBRE —`e.m`, no `hm`— aplicando su matriz a la forma
     sujeta, que es exactamente lo que hace `heldFor()` en state.ts. Anclar la
     forma sujeta contra sí misma la vuelve a ajustar cada vez que cambia: con
     anclaje «mejor ajuste», tocar un pedestal recolocaba la barra COMPLETA y se
     veía como que el fixture arrastraba la pieza. La colocación la decide el
     nominal; el amarre solo decide la forma que toma ahí. */
  const held: ShownEntry[] = [];
  if (heldOn() && (L.held.on || refHeldOn())) {
    for (const e of shown) {
      const hr = heldOfVariant(e.v);
      const hm = hr.model;
      /* Con la carga en «libre» la pieza además se ASIENTA entera: esa matriz
         va entre la colocación y el anclaje. Con mordaza es la identidad. Ver
         `settleLocal()` en state.ts. */
      const A = E.anchorTransform(e.m, refModelFree(), anchor, pivotK(), ST.datums)
        .premultiply(settleLocal(hr));
      held.push({ v: e.v, m: hm, A, path: pathOf(hm), pis: E.applyMat(A, E.fk(hm).pis), hr });
    }
  }
  /* La barra QUE SE ESTÁ MOSTRANDO, la de cada modelo: la sujeta con «Sujeta» o
     «Las dos», la libre con «Libre». De aquí cuelgan los puntos, las etiquetas y
     el desplazamiento entre modelos. Hasta el 2026-09-14 colgaban de la libre
     siempre, y con la sujeta en pantalla los PI flotaban al lado de la barra, en
     el sitio donde estaría sin fixture. Un solo interruptor para todo: el taller
     lo pidió así —«si está sujeta, todo va con la sujeta»—. */
  const primary = refHeldOn() && held.length ? held : shown;
  /* todo lo que se compara contra la ACTIVA (piezas medidas, predicción,
     vectores de desviación) viaja con su misma transformación de anclaje. La
     desviación de una pieza medida sigue siendo contra el DISEÑO, que es contra
     lo que se calcula su cifra: por eso `nomPis` es la libre y no `primary`. */
  const Axf = act ? act.A : new Matrix4();
  const nomPis = act ? act.pis : E.applyMat(Axf, E.fk(physActive()).pis);

  const ctx: SceneCtx = { M, L, shown, act, held, primary, Axf, nomPis, hasMeas };
  /* Cada capa por su cuenta: si una falla, las demás se dibujan igual y el
     fallo se dice (ver `fault()`). Antes, una excepción en cualquiera dejaba la
     escena recién vaciada y a medio construir, sin la pieza y sin aviso. */
  for (const layer of [layerGrid, layerFixtures, layerPins, layerActive, layerMap, layerVariants,
                       layerMeasured, layerPredicted, layerHeld, layerDiff, layerMarks,
                       layerPoints, layerDev, layerCoin, layerDatums, layerPts, layerProx, layerBow, layerBowHl,
                       layerStudy, layerBarMarks]) {
    try { layer(ctx); } catch (err) { fault(err); }
  }
  markDirty();
}
