/* =========================================================================
   CAPAS — una función por capa dibujable, sacadas tal cual de rebuildScene().
   Cada una lee su propio `L.<capa>.on` (la guardia se queda DENTRO de la
   función, como en el rebuildScene() de siempre) y añade su geometría al
   grupo homónimo de `groups`. `build.ts` las llama en orden fijo.
   ========================================================================= */
import {
  GridHelper, BoxGeometry, SphereGeometry, OctahedronGeometry, CylinderGeometry,
  BufferGeometry, Float32BufferAttribute,
  Line, LineSegments, LineBasicMaterial, LineDashedMaterial, Mesh, MeshStandardMaterial,
  MeshBasicMaterial, TorusGeometry, Matrix4, Euler,
  Color, Vector3, DoubleSide, SRGBColorSpace, Quaternion,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { T } from '../i18n.ts';
import { pivotName } from '../pivotlabel.ts';
import * as E from '../engine.ts';
import {
  ST, pivotK, shownPath, marksPis, refModelFree, heldResult, heldOn, placeMatrix,
  refHeldOn, pedCarrying, datumResult, settleLocal, frameMatrix, bowedPath, REF, physRefOf,
  devOf, shownFormOf, shownPisOf, devRefOf, measBase, measForm, pathOf,
} from '../state.ts';
import { bowSelItem } from '../bowstate.ts';
import { groups, cssVar, devThreeColor, ghost, solidMat, extraLabels, sharedGeometry } from './stage.ts';
import { barGeometry } from './geometry.ts';
import { ptVisible, ptResult, ptSceneMatrix, ptToScene, ptResultMatrix } from '../ptstate.ts';
import { proxVisible, proxResult, proxUI } from '../proxstate.ts';
import type { SceneCtx, DevFn } from './types.ts';
import type { Model, Dataset, PathSample } from '../types.ts';
import type { PtShape } from '../types.ts';

/* --- rejilla y pedestales: van en `world`, que la colocación no toca ---
   El pedestal está atornillado a la mesa: no se mueve cuando la pieza se
   recoloca, y por eso sus coordenadas son las del taller y no las del modelo.
   Quien se mueve es la barra, y de ahí sale si sigue apoyando o no. */
export function layerGrid(ctx: SceneCtx): void {
  const { L } = ctx;
  if (L.grid.on) {
    const g = new GridHelper(4000, 40, cssVar('--grid1', '#2A3546'), cssVar('--grid2', '#1A212C'));
    g.rotation.x = Math.PI / 2; g.position.z = E.TABLE_Z;
    groups.grid.add(g);
  }
}

/** Los pedestales del fixture, tal como están declarados.
 *
 *  Antes esto ponía una caja cada tres PI, de tamaño fijo, levantada hasta el
 *  suelo. Se veía bien y no significaba nada: no había pedestales, había
 *  adorno. Ahora dibuja los que hay en `ST.fixture`, y el que no sostiene la
 *  barra —porque le falta altura, le sobra, o la barra ni siquiera le pasa por
 *  encima— sale en el color de fuera de tolerancia. Es la misma información
 *  que la tabla, pero en el sitio donde se ve de un vistazo cuál falla. */
export function layerFixtures(ctx: SceneCtx): void {
  const { M, L } = ctx;
  if (!L.fix.on || !ST.fixture.length) return;
  const ok = cssVar('--fixture', '#3A4658'), bad = cssVar('--bad', '#FF4D5E');
  /* La misma pieza que mide la tabla —la sujeta, si algún interruptor está
     puesto—: este color y esa columna prometen ser la misma información, y lo
     serían solo por accidente si cada uno mirase una barra distinta. */
  const path = shownPath();
  const carga = pedCarrying();
  for (const [k, ped] of ST.fixture.entries()) {
    if (!ped.visible || !(ped.h > 1)) continue;
    const f = E.pedestalFit(path, M.section, ped);
    /* «apoya» es lo mismo que dicen la flecha y la reacción de la tabla: un solo
       criterio, `bears()`. Con la carga resuelta, el que lleva peso. */
    const apoya = E.bears(f, M.tol.point,
      carga && { n: carga.n[k] || 0, blind: !!carga.blind[k] });
    const mat = new MeshStandardMaterial({ color: apoya ? ok : bad, roughness: .9, metalness: .1 });
    const col = new Mesh(new BoxGeometry(28, 28, ped.h), mat);
    col.position.set(ped.x, ped.y, E.TABLE_Z + ped.h / 2);
    groups.fix.add(col);
    /* La cuna: mira por donde va la barra en planta, pero se inclina con SU
       propio `tilt` y no con el que la barra pide. Si no coinciden se ve la
       cuña de aire, que es la lectura que la columna Δ da en números.

       ES LA MISMA CAJA QUE MIDE `cradleBox()`, y desde el 2026-09-18 de verdad:
       antes se dibujaba con `Ry(+tilt)`, que deja el eje largo de la cuna con
       el seno cambiado de signo, o sea inclinada al revés que la que la física
       mide. Con la barra tendida no se notaba; con un tramo empinado la chapa
       de la pantalla apuntaba a un lado y la cuenta al otro.

       Y el GRUESO cuelga hacia abajo. Lo que sostiene es la CARA de arriba, y
       esa cara es el plano que pasa por (x, y, TABLE_Z + h): el mismo contra el
       que se mide el hueco. Dibujando la caja centrada ahí, la tapa quedaba
       tres milímetros por encima del plano medido y la barra parecía flotar. */
    const CH = 6;                                    // grueso dibujado, mm
    const cuna = new Mesh(new BoxGeometry(ped.pad, E.CRADLE_W, CH), mat.clone());
    /* El rumbo es del PEDESTAL desde el 2026-09-21, no de la barra: antes salía
       de `f.head` y la chapa se apuntaba sola en cada repintado, así que nunca
       se la veía cruzada. Verla cruzada es el punto. */
    cuna.rotation.set(0, -ped.tilt * E.D2R, ped.yaw * E.D2R, 'ZYX');
    const box = E.cradleBox(ped);
    cuna.position.copy(box.c).addScaledVector(box.e[2], -CH / 2);
    groups.fix.add(cuna);
  }
}

/** Los pines laterales, y si de verdad están tocando la barra.
 *
 *  El color dice lo mismo que la tabla: el pin que sujeta va en su color y el
 *  que no —porque le falta altura o porque la barra le pasa lejos— sale en el
 *  color de fuera de tolerancia. Un pin que no toca no es un error: puede haber
 *  más pines montados que los que esta pieza usa. Lo que no puede pasar es
 *  creerse que sujeta uno que no llega.
 *
 *  Cilindro y no caja: un pin es redondo y la barra toca su superficie, no su
 *  eje. Esa diferencia son diez milímetros en un pin de 20, y es justo lo que
 *  decide si toca o no. */
export function layerPins(ctx: SceneCtx): void {
  const { M, L } = ctx;
  if (!L.pins || !L.pins.on || !ST.pins.length) return;
  const ok = cssVar('--pincol', '#57C8D6'), bad = cssVar('--bad', '#FF4D5E');
  /* La misma pieza que mide la tabla —la sujeta, si algún interruptor está
     puesto—: este color y esa columna prometen ser la misma información, y lo
     serían solo por accidente si cada uno mirase una barra distinta. */
  const path = shownPath();
  for (const pin of ST.pins) {
    if (!pin.visible || !(pin.h > 1)) continue;
    const f = E.pinFit(path, M.section, pin);
    const toca = !!f && f.reach && Math.abs(f.gap) <= Math.max(M.tol.point, ST.restraint.tol);
    const mat = new MeshStandardMaterial({
      color: toca ? ok : bad, roughness: .55, metalness: .35,
      /* el que no sujeta se dibuja translúcido: está ahí, pero no cuenta */
      transparent: !pin.hold, opacity: pin.hold ? 1 : .45,
    });
    const col = new Mesh(new CylinderGeometry(pin.dia / 2, pin.dia / 2, pin.h, 16), mat);
    /* El cilindro de three nace con el eje en +y. Se lleva al eje REAL del pin,
       que ya no tiene por qué ser +z: desde que se pueden inclinar, la
       orientación sale de `pinAxis()` y no de una rotación fija. Con `tilt` a 0
       esto da exactamente la rotación de antes. */
    const ax = E.pinAxis(pin);
    col.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), ax.dir);
    col.position.copy(ax.base).addScaledVector(ax.dir, pin.h / 2);
    groups.pins.add(col);
  }
}

/** La pieza tal como la dejan los pines, encima de la libre.
 *
 *  Es la capa que hace visible el motivo entero del amarre: la barra sujeta NO
 *  está donde dice la tabla, y ver las dos formas a la vez es lo que convierte
 *  eso en algo que se puede juzgar. Va en alambre y no en sólido porque las dos
 *  se superponen casi por completo salvo en la punta, y dos sólidos pegados se
 *  ven sucios. */
export function layerHeld(ctx: SceneCtx): void {
  const { M, L, Axf, held } = ctx;
  /* `held` ya viene vacío cuando no toca dibujarla: ver build.ts, que la pide
     con la capa encendida O con el interruptor en sujeta. */
  if (!heldOn() || !held.length) return;

  /* Dónde NO cabe. Un rombo en el color de fuera de tolerancia en cada apoyo que
     se quedó metido dentro de una barra sujeta, con el modelo, el apoyo y los
     milímetros al lado. Hay piezas que no entran en un fixture —un doblez 8°
     distinto puede dejar la barra entera al otro lado de un pin— y esa forma
     sujeta es la más cercana que el modelo encuentra, no una que se pueda
     montar: sin el rombo se leía como que el programa dejaba atravesar el pin.
     El punto viene en coordenadas del taller y esta capa cuelga de la pieza, así
     que se deshace la colocación. */
  const taller = placeMatrix().invert();
  const bad = cssVar('--bad', '#FF4D5E');
  const rombo = sharedGeometry('oct12', () => new OctahedronGeometry(12));
  for (const e of held) {
    for (const c of e.hr!.clash) {
      const q = c.p.clone().applyMatrix4(taller);
      const m = new Mesh(rombo, new MeshBasicMaterial({ color: bad }));
      m.position.copy(q);
      groups.held.add(m);
      const quien = (c.pin ? ST.pins[c.k] : ST.fixture[c.k])?.name || '?';
      extraLabels.push({ p: q, color: e.v.color, txt: `${e.v.name} · ${quien} · ${c.depth.toFixed(1)} mm` });
    }
  }

  /* Cada variante visible, con la forma que toma SUJETA y en SU color: si todas
     salieran del mismo color rosa no se sabría cuál es cuál, y con dos modelos
     comparándose eso es justo lo que hay que distinguir. La activa se dibuja
     aparte, más abajo, porque además lleva el sólido y los desplazamientos. */
  /* con el mapa entre modelos las barras las pinta layerMap */
  for (const e of held) {
    if (e.v.id === ST.active || mapOn()) continue;
    const g = barGeometry(e.path, e.m.section, null);
    const w = ghost(g, e.v.color, .85);
    w.applyMatrix4(e.A);
    groups.held.add(w);
    g.dispose();
  }

  /* con la activa oculta no hay forma suya que dibujar */
  if (!ctx.act) return;
  const R = heldResult();
  if (!R.iters && !R.held.length) return;
  const col = cssVar('--held', '#F5A9E0');
  /* La BARRA sujeta, no su eje en una línea de un píxel: al lado de la pieza
     sólida una línea suelta no se ve, y lo que hay que poder juzgar de un
     vistazo es cuánto se separan las dos.
     · con la libre en pantalla, va en ALAMBRE — dos sólidos superpuestos se
       leen sucios, que es la misma razón por la que el nominal se vuelve
       alambre cuando hay una pieza medida encima;
     · con la libre apagada es la ÚNICA barra que queda, así que va SÓLIDA: un
       alambre solo en pantalla no se lee como una pieza;
     · y con el interruptor en sujeta va sólida SIEMPRE, también con «Las dos»:
       es la barra que se mide y la que lleva los puntos, y la libre pasa a ser
       el alambre de referencia. Ver layerActive(). */
  /* Con la carga en «libre», la sujeta además va ASENTADA: la misma matriz que
     usan la tabla y las cotas (ver `settleLocal()`), o lo que se dibuja y lo que
     se calcula dejan de ser la misma pieza. Con mordaza es `Axf` tal cual. */
  const hA = settleLocal(R).multiply(Axf);
  /* con el mapa entre modelos la barra la pinta layerMap */
  if (!mapOn()) {
    const geo = barGeometry(pathOf(R.model), M.section, null);
    if (refHeldOn() || !L.nom.on) {
      const m = new Mesh(geo, solidMat());
      m.applyMatrix4(hA);
      groups.held.add(m);
    }
    const alambre = ghost(geo, col, L.nom.on ? .9 : .5);
    alambre.applyMatrix4(hA);
    groups.held.add(alambre);
  }

  /* Y el desplazamiento de cada PI, de la forma libre a la sujeta. Es la
     lectura que convierte «se movió» en «se movió AQUÍ y tanto»: sin estos
     segmentos hay que adivinar a ojo qué parte de la barra cedió. */
  /* «libre» es la forma física, la pandeada si su material lo es: la misma que
     se le dio al solver */
  const libre = E.applyMat(Axf, E.fk(ctx.act.m).pis);
  const suj = E.applyMat(hA, E.fk(R.model).pis);
  const n = Math.min(libre.length, suj.length);
  const pos: number[] = [];
  for (let i = 0; i < n; i++) {
    if (libre[i].distanceTo(suj[i]) < 1e-6) continue;
    pos.push(libre[i].x, libre[i].y, libre[i].z, suj[i].x, suj[i].y, suj[i].z);
  }
  if (pos.length) {
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(pos, 3));
    groups.held.add(new LineSegments(g, new LineBasicMaterial({ color: col })));
  }
}

/* --- modelo activo: sólido, es el que se está editando ---------------- */
export function layerActive(ctx: SceneCtx): void {
  const { act, L, hasMeas, held } = ctx;
  /* Con el interruptor en libre se dibuja aunque alguien apagara la capa a mano:
     deshacer devuelve el interruptor pero no las capas, que no viajan en el
     documento, y quedarse sin ninguna barra en pantalla no es una vista. */
  const sujeta = refHeldOn() && held.length > 0;
  if (mapOn()) return;
  if (act && (L.nom.on || !sujeta)) {
    /* Recta o pandeada, el mismo color y formato: el material de cada modelo
       solo cambia su forma. El mapa entre modelos va aparte (layerMap). */
    const c = new Color(act.v.color);
    const g = barGeometry(act.path, act.m.section, () => [c.r * .55, c.g * .55, c.b * .55]);
    if (hasMeas || sujeta) {
      /* con una pieza medida encima el activo pasa a alambrado: dos sólidos
         translúcidos superpuestos se leen sucios. Y con la sujeta en pantalla
         también, porque la sólida es ella: la libre queda de referencia. */
      const w = ghost(g, act.v.color, .7);
      w.applyMatrix4(act.A); groups.nom.add(w);
      g.dispose();
    } else {
      const m = new Mesh(g, solidMat());
      m.applyMatrix4(act.A); groups.nom.add(m);
      const w = ghost(g, act.v.color, .5);
      w.applyMatrix4(act.A); groups.nom.add(w);
    }
  }
}

/* --- los demás modelos: alambrado en su color ------------------------- */
export function layerVariants(ctx: SceneCtx): void {
  const { shown, act, L, held } = ctx;
  if (mapOn()) return;
  if (L.var.on || !(refHeldOn() && held.length)) {
    /* Con «las dos» puesto, la libre y la sujeta de cada modelo son dos alambres
       del MISMO color, y se veían idénticos: la libre, que es la que atraviesa
       los pines, pasaba por ser la sujeta. La libre se atenúa y la sujeta se
       queda con el trazo fuerte, igual que la activa, que es sólida libre y
       alambre sujeta. */
    const tenue = held.length > 0;
    for (const e of shown) {
      if (e === act) continue;
      const g = barGeometry(e.path, e.m.section, null);
      const w = ghost(g, e.v.color, tenue ? .28 : .85);
      w.applyMatrix4(e.A); groups.var.add(w);
      g.dispose();
    }
  }
}

/* --- barras medidas --------------------------------------------------- */
/* Lo que la ESCENA compara de una pieza medida: lo mismo que la tabla de Medir,
   según «Comparar contra» (`devOf`): el diseño recto, o la pandeada si se
   eligió y la pieza la tiene (`devBow`, ver computeDev). La compensación y el
   informe de ángulos leen `dev` siempre. */
const scenePis = (ds: Dataset) => (devOf(ds) ? devOf(ds)!.pis : ds.pis);
const scenePoint = (ds: Dataset): number[] | null => (devOf(ds) ? devOf(ds)!.point : null);

export function layerMeasured(ctx: SceneCtx): void {
  const { M, L } = ctx;
  if (L.meas.on) {
    for (const ds of ST.datasets) {
      if (!ds.visible) continue;
      const f = measForm(ds);
      const p2 = pathOf(f.model);
      const base = new Color(ds.color);
      /* «Color: desviación»: punto a punto, la distancia de la pieza colocada
         como en sus cifras a su referencia FÍSICA en la misma abscisa del
         material —el diseño recto, o con el pandeo de su modelo si así se
         eligió en «Comparar contra»—. */
      const dv = ST.view.cmode === 'dev' && ds.dev
        ? E.devAlong(devRefOf(ds), ds.model, ST.datum, pivotK()) : null;
      const g = barGeometry(p2, M.section, q => {
        if (dv) {
          const c = devThreeColor(dv(q.s), M.tol.point);
          return [c.r, c.g, c.b];
        }
        return [base.r * .8, base.g * .8, base.b * .8];
      });
      const m = new Mesh(g, solidMat());
      m.applyMatrix4(f.A); groups.meas.add(m);
    }
  }
}

/* --- predicción corregida -------------------------------------------- */
export function layerPredicted(ctx: SceneCtx): void {
  const { M, Axf, L } = ctx;
  if (L.pred.on && ST.pred) {
    const p3 = pathOf(ST.pred);
    const g = barGeometry(p3, M.section, null);
    const w = ghost(g, L.pred.color, .85);
    w.applyMatrix4(Axf); groups.pred.add(w);
    g.dispose();
  }
}

/* --- desplazamiento entre modelos ------------------------------------ */
/* Es la lectura principal al comparar diseños: con un extremo fijo, cada PI
   de una variante se une con el PI homólogo de la referencia y el color dice
   cuánto se movió. La escala es relativa al MAYOR desplazamiento del cuadro,
   no a la tolerancia: aquí se comparan diseños, no piezas contra tolerancia. */
export function layerDiff(ctx: SceneCtx): void {
  const { L } = ctx;
  /* Compara lo que se está VIENDO: con el interruptor en libre, los diseños; en
     sujeta, las piezas tal como quedan montadas. Un desplazamiento medido entre
     dos formas que no son las dibujadas es un número que nadie puede comprobar
     mirando. Antes lo decidía que la capa libre estuviera apagada, y con «Las
     dos» los rombos se quedaban en la libre mientras las cifras de las tarjetas
     hablaban de la sujeta. */
  const shown = ctx.primary;
  if (L.diff.on && shown.length > 1) {
    /* La referencia, donde la escena la dibujaría aunque esté oculta: ver
       `shownPisOf()`. Con la sujeta en pantalla, anclar la forma sujeta otra vez
       contra la libre la ponía en un sitio que no es el de ninguna barra. */
    const rp = shown.find(e => e.v.id === ST.ref)?.pis || shownPisOf(REF());
    const segs: [Vector3, Vector3][] = [], mags: number[] = [];
    /* si el punto de coincidencia cae en la mitad final, las listas se alinean
       por el final (ver alignsFromEnd) */
    const deFin = E.alignsFromEnd(refModelFree(), ST.anchor, pivotK());
    for (const e of shown) {
      if (e.v.id === ST.ref) continue;
      let a = e.pis, b = rp;
      const n = Math.min(a.length, b.length);
      a = deFin ? a.slice(a.length - n) : a.slice(0, n);
      b = deFin ? b.slice(b.length - n) : b.slice(0, n);
      for (let i = 0; i < n; i++) {
        const d = a[i].distanceTo(b[i]);
        if (d < 1e-6) continue;
        segs.push([b[i], a[i]]); mags.push(d);
      }
    }
    if (segs.length) {
      const scale = Math.max(...mags) / 2 || 1;
      const pos: number[] = [], col: number[] = [];
      segs.forEach(([p, q]: [Vector3, Vector3], i: number) => {
        const c = devThreeColor(mags[i], scale);
        pos.push(p.x, p.y, p.z, q.x, q.y, q.z);
        col.push(c.r, c.g, c.b, c.r, c.g, c.b);
      });
      const g = new BufferGeometry();
      g.setAttribute('position', new Float32BufferAttribute(pos, 3));
      g.setAttribute('color', new Float32BufferAttribute(col, 3));
      groups.diff.add(new LineSegments(g, new LineBasicMaterial({ vertexColors: true })));
    }
    /* rombo + cifra en el extremo que SÍ se mueve (el opuesto al anclado) */
    const k = deFin ? 0 : -1;
    /* `fk()` devuelve siempre n+2 puntos —amarre, los PI y el extremo libre—,
       así que el primero y el último existen y `at()` nunca da undefined. */
    const rq = rp.at(k)!;
    /* el extremo libre sigue siendo un octaedro (radio 11 con el tamaño de
       fábrica, 12 mm) y crece o encoge con el tamaño de los puntos naturales */
    const NS = ST.ptStyle.nat;
    const dia = ptMarker('octa', 22 * NS.size / 12);
    for (const e of shown) {
      const q = e.pis.at(k)!;
      if (NS.show) {
        const m = new Mesh(dia, ptMat(e.v.color, NS.opacity));
        m.position.copy(q);
        groups.diff.add(m);
      }
      const d = q.distanceTo(rq);
      if (d > .01) extraLabels.push({ p: q.clone(), txt: d.toFixed(1) + ' mm', color: e.v.color });
    }
  }
}

/* --- marcadores de punto: forma y tamaño a elección (ver ST.ptStyle) --------
   `size` es el diámetro en mm. La geometría se reparte por forma+tamaño. */
export function ptMarker(shape: PtShape, size: number): BufferGeometry {
  const r = size / 2;
  /* la esfera de fábrica es la MISMA que usan las piezas medidas ('sph6') */
  const key = shape === 'sphere' && size === 12 ? 'sph6' : `pt:${shape}:${size}`;
  return sharedGeometry(key, () => {
    switch (shape) {
      case 'cube': return new BoxGeometry(size, size, size);
      case 'octa': return new OctahedronGeometry(r);
      case 'ring': return new TorusGeometry(r, Math.max(.3, r / 5), 8, 20);
      case 'cross': {
        const t = Math.max(.4, size / 6);
        return mergeGeometries([new BoxGeometry(size, t, t), new BoxGeometry(t, size, t),
                                new BoxGeometry(t, t, size)]);
      }
      default: return new SphereGeometry(r, 12, 10);
    }
  });
}
const ptMat = (color: string | number, opacity: number): MeshBasicMaterial =>
  new MeshBasicMaterial({ color, transparent: opacity < 1, opacity, depthWrite: opacity >= 1 });

/* --- puntos de referencia -------------------------------------------- */
/* Cotas sueltas: cada punto se une con el PI más cercano del modelo activo
   y la cifra dice a cuánto quedó. Sirve para acotar contra el fixture o un
   datum de taller, no contra otro modelo. */
export function layerMarks(ctx: SceneCtx): void {
  const { M, L } = ctx;
  /* Contra la barra CONTRA LA QUE SE MIDE, no contra la nominal: una cota es una
     distancia a la pieza que está en la mesa, y con el amarre puesto esa pieza
     no es la que dibuja la tabla. La misma lista que usa `paneMarks()`, para que
     la cifra escrita y la línea pintada no puedan discrepar. */
  const nomPis = marksPis();
  /* el grupo cuelga del taller con el giro de la base (ver hostMarks): las
     cotas se dibujan en su marco; las etiquetas, que se proyectan en el
     taller, se llevan con la misma matriz */
  const Fm = frameMatrix(ST.marksFrame);
  if (L.marks.on && ST.marks.length) {
    const RS = ST.ptStyle.ref;
    const oct = ptMarker(RS.shape, RS.size);
    const pos = [], col = [];
    for (const mk of ST.marks) {
      if (!mk.visible) continue;
      const q = new Vector3(mk.x, mk.y, mk.z);
      const m = new Mesh(oct, ptMat(mk.color, RS.opacity));
      m.position.copy(q);
      groups.marks.add(m);
      const near = E.nearestPoint(nomPis, q);
      if (near.i >= 0) {
        const a = nomPis[near.i], c = devThreeColor(near.d, M.tol.point);
        pos.push(a.x, a.y, a.z, q.x, q.y, q.z);
        col.push(c.r, c.g, c.b, c.r, c.g, c.b);
        if (RS.label) extraLabels.push({
          p: q.clone().applyMatrix4(Fm), color: mk.color, world: true,
          txt: `${mk.name} · ${near.d.toFixed(1)} mm`,
        });
      } else if (RS.label) {
        extraLabels.push({ p: q.clone().applyMatrix4(Fm), color: mk.color, txt: mk.name, world: true });
      }
    }
    if (pos.length) {
      const g = new BufferGeometry();
      g.setAttribute('position', new Float32BufferAttribute(pos, 3));
      g.setAttribute('color', new Float32BufferAttribute(col, 3));
      const mat = new LineDashedMaterial({ vertexColors: true, dashSize: 12, gapSize: 8 });
      const ln = new LineSegments(g, mat);
      ln.computeLineDistances();
      groups.marks.add(ln);
    }
  }
}

/* --- puntos PI -------------------------------------------------------- */
export function layerPoints(ctx: SceneCtx): void {
  const { M, primary, L } = ctx;
  /* Sobre la barra que se MUESTRA: ver `primary` en build.ts. Las piezas
     medidas, más abajo, siguen en su sitio: son medidas, no se sujetan. */
  const act = primary.find(e => e.v.id === ST.active) || null;
  const shown = primary;
  const nomPis = act ? act.pis : ctx.nomPis;
  const sph = sharedGeometry('sph6', () => new SphereGeometry(6, 12, 10));
  const NS = ST.ptStyle.nat;
  const nat = ptMarker(NS.shape, NS.size);
  if (L.pts.on) {
    for (let i = 0; NS.show && i < nomPis.length; i++) {
      const m = new Mesh(nat, ptMat(
        i === ST.sel + 1 ? 0xffffff : (act ? act.v.color : L.nom.color), NS.opacity));
      m.position.copy(nomPis[i]);
      m.userData.pi = i;
      groups.pts.add(m);
      if (NS.label) {
        extraLabels.push({ p: nomPis[i].clone(), txt: i === 0 ? 'P0' : (i === nomPis.length - 1 ? 'PE' : 'PI' + i),
                           color: act ? act.v.color : L.nom.color });
      }
    }
    for (const e of shown) {
      if (e === act || !NS.show) continue;
      for (const q of e.pis) {
        const m = new Mesh(nat, ptMat(e.v.color, NS.opacity));
        m.position.copy(q); m.scale.setScalar(.6);
        groups.pts.add(m);
      }
    }
    for (const ds of ST.datasets) {
      if (!ds.visible) continue;
      const Q = E.applyMat(measBase(ds), scenePis(ds));
      const pt = scenePoint(ds);
      for (let i = 0; i < Q.length; i++) {
        const dv = pt ? pt[i] ?? 0 : 0;
        const m = new Mesh(sph, new MeshBasicMaterial({
          color: ST.view.cmode === 'dev' ? devThreeColor(dv, M.tol.point) : new Color(ds.color),
        }));
        m.position.copy(Q[i]); m.scale.setScalar(.8);
        groups.pts.add(m);
      }
    }
  }
}

/* --- vectores de desviación (piezas medidas) -------------------------- */
export function layerDev(ctx: Pick<SceneCtx, 'M' | 'L'>): void {
  const { M, L } = ctx;
  if (L.dev.on && ST.datasets.length) {
    /* TOPE de la exageración. El vector se dibuja ×exag para que una décima se
       vea, pero con una punta a 20 mm y ×25 salen barras de medio metro que
       tapan la pieza entera y ya no dicen nada. Se acota a un 6 % de la
       longitud desarrollada: la DIRECCIÓN se sigue leyendo, que es para lo que
       está la capa, y el tamaño real lo dan la tabla y el color. */
    const tope = .06 * E.developedLength(M);
    const pos = [], col = [];
    for (const ds of ST.datasets) {
      if (!ds.visible) continue;
      /* El origen es el PI de la referencia contra la que salió la cifra —no el
         del tablero, que lleva los Δ— puesto en el mismo marco que lo medido:
         el vector mide lo que dice `dev` (antes de exagerarlo). */
      const T0 = measBase(ds);
      const nomPis = E.applyMat(T0, E.fk(devRefOf(ds)).pis);
      const Q = E.applyMat(T0, scenePis(ds));
      for (let i = 0; i < Math.min(Q.length, nomPis.length); i++) {
        const a = nomPis[i], d = Q[i].clone().sub(a);
        const largo = Math.min(d.length() * ST.view.exag, tope);
        const e2 = d.length() > 1e-9
          ? a.clone().addScaledVector(d.clone().normalize(), largo)
          : a.clone();
        const c = devThreeColor(d.length(), M.tol.point);
        pos.push(a.x, a.y, a.z, e2.x, e2.y, e2.z);
        col.push(c.r, c.g, c.b, c.r, c.g, c.b);
      }
    }
    if (pos.length) {
      const g = new BufferGeometry();
      g.setAttribute('position', new Float32BufferAttribute(pos, 3));
      g.setAttribute('color', new Float32BufferAttribute(col, 3));
      groups.dev.add(new LineSegments(g, new LineBasicMaterial({ vertexColors: true })));
    }
  }
}

/* --- punto de coincidencia -------------------------------------------- */
/* El PI que se fija común a todos los modelos y piezas. Sin marca, cambiar el
   pivote se notaba solo en que las barras se separaban en OTRO sitio, y había
   que adivinar dónde estaban pegadas: el taller pidió verlo. Tres anillos en
   los planos del marco del punto (como una mordaza vista de frente), una flecha
   a lo largo del tramo que queda fijo y la etiqueta con el nombre. Se dibuja
   encima de todo —sin prueba de profundidad— porque el punto suele quedar
   DENTRO de la barra sólida, y no depende de ninguna capa: es la referencia de
   todo lo demás que se ve. Con «mejor ajuste» no hay punto común, y no se
   pinta nada que lo sugiera. */
export const COIN_COLOR = '#ffcc00';
export function layerCoin(ctx: SceneCtx): void {
  if (ST.anchor !== 'pivot') return;                // ni 'best' ni 'datums'
  const refM = refModelFree();
  const n = E.fk(refM).pis.length;
  const k = Math.min(Math.max(pivotK(), 0), n - 1);
  /* La referencia anclada contra sí misma es la identidad: su PI `k` es donde
     está pegado todo lo demás, y su marco el de la sujeción. */
  const F = E.frameAtPi(refM, k);
  const p = new Vector3().setFromMatrixPosition(F);
  const sec = ctx.M.section;
  const r = Math.max(14, 0.9 * Math.max(+(sec?.width || 0), +(sec?.thickness || 0), 20));
  const mat = () => new MeshBasicMaterial({
    color: COIN_COLOR, depthTest: false, transparent: true, opacity: .9,
  });
  /* los tres anillos: en el plano normal a la barra y en los dos que la
     contienen. TorusGeometry nace en el plano XY, así que la normal es z. */
  const rots: [number, number, number][] = [[0, Math.PI / 2, 0], [Math.PI / 2, 0, 0], [0, 0, 0]];
  for (const [rx, ry, rz] of rots) {
    const m = new Mesh(new TorusGeometry(r, Math.max(1.2, r * .07), 8, 48), mat());
    m.matrixAutoUpdate = false;
    m.matrix.copy(F).multiply(new Matrix4().makeRotationFromEuler(new Euler(rx, ry, rz)));
    m.renderOrder = 999;
    groups.coin.add(m);
  }
  /* el núcleo y la flecha del tramo fijo, que es el eje x del marco */
  const core = new Mesh(new SphereGeometry(r * .28, 16, 12), mat());
  core.position.copy(p); core.renderOrder = 999;
  groups.coin.add(core);
  const dir = new Vector3(1, 0, 0).transformDirection(F);
  /* el tramo fijo es el que LLEGA al punto (ver frameAtPi), así que fuera del
     amarre la flecha mira hacia atrás, sobre la barra y no hacia el vacío */
  const sgn = k > 0 ? -1 : 1;
  const tip = p.clone().addScaledVector(dir, sgn * r * 2.6);
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(
    [p.x, p.y, p.z, tip.x, tip.y, tip.z], 3));
  const ln = new LineSegments(g, new LineBasicMaterial({ color: COIN_COLOR, depthTest: false }));
  ln.renderOrder = 999;
  groups.coin.add(ln);
  extraLabels.push({ p: p.clone(), txt: '⊕ ' + T('aPivot').replace('{p}', pivotName()), color: COIN_COLOR });
}

/* --- varios puntos de coincidencia (anclaje 'datums') ------------------- */
/* Cada punto activo se marca EN LA REFERENCIA —que es donde está atornillado el
   fixture—: una esfera, una flecha corta por cada eje que restringe (X rojo, Y
   verde, Z azul, los de siempre) y el nombre. Si la pieza activa es otra, una
   línea sale de ahí al punto homólogo de ella YA COLOCADO, con el residuo
   escrito cuando pasa de una centésima: es lo que le falta a ese apoyo para
   tocar. El residuo del rótulo es el de `datumResult()`, el mismo de la tabla.
   Cuelga de `groups.datums`, bajo la colocación como las variantes, y sus
   puntos están en el marco de la referencia libre, que con el anclaje es el de
   la escena: no se aplica `placeMatrix` otra vez. Sin prueba de profundidad,
   como el punto de coincidencia, porque el punto cae DENTRO de la barra. */
export const DATUM_AX_COLORS = ['#ff5a5f', '#3fd68c', '#4a8cff'];
export function layerDatums(ctx: SceneCtx): void {
  if (ST.anchor !== 'datums' || !ST.datums.length) return;
  /* la capa solo ESCONDE las figuras: el anclaje por los puntos sigue igual */
  const LD = ctx.L.datums;
  if (LD && !LD.on) return;
  const DCOL = LD ? LD.color : COIN_COLOR;
  const refM = refModelFree();
  const nPi = E.fk(refM).pis.length;
  const sec = ctx.M.section;
  const r = Math.max(5, 0.45 * Math.max(+(sec?.width || 0), +(sec?.thickness || 0), 12));
  const sph = sharedGeometry('sphDatum', () => new SphereGeometry(1, 14, 10));
  const fit = datumResult();
  const resid = new Map((fit ? fit.resid : []).map(x => [x.id, x]));
  const act = ctx.act;
  const Sref = pathOf(refM).samples;
  const Sact = act ? pathOf(act.m).samples : [];
  const axDir = [new Vector3(1, 0, 0), new Vector3(0, 1, 0), new Vector3(0, 0, 1)];
  const pos: number[] = [], col: number[] = [], apos: number[] = [], acol: number[] = [];
  for (const d of ST.datums) {
    if (!d.on) continue;
    const q = E.datumPoint(refM, d, nPi, Sref);
    if (!q) continue;
    const m = new Mesh(sph, new MeshBasicMaterial({
      color: DCOL, depthTest: false, transparent: true, opacity: .95 }));
    m.position.copy(q); m.scale.setScalar(r); m.renderOrder = 998;
    groups.datums.add(m);
    for (let a = 0; a < 3; a++) {
      if (!d.ax[a]) continue;
      /* flecha a mano y no con ArrowHelper: clearGroup() libera la geometría de
         cada hijo directo, y el ArrowHelper es un grupo que se la guardaría */
      const L1 = r * 5, tip = q.clone().addScaledVector(axDir[a], L1);
      const c = new Color(DATUM_AX_COLORS[a]);
      apos.push(q.x, q.y, q.z, tip.x, tip.y, tip.z);
      acol.push(c.r, c.g, c.b, c.r, c.g, c.b);
      const cone = new Mesh(sharedGeometry('coneDatum', () => new CylinderGeometry(0, 1.1, 1.8, 10)),
        new MeshBasicMaterial({ color: c, depthTest: false }));
      cone.scale.setScalar(r);
      cone.quaternion.copy(new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), axDir[a]));
      cone.position.copy(tip).addScaledVector(axDir[a], r * .9);
      cone.renderOrder = 998;
      groups.datums.add(cone);
    }
    const rs = resid.get(d.id);
    let txt = d.name;
    if (act && Sact.length) {
      const p0 = E.datumPoint(act.m, d, nPi, Sact);
      if (p0) {
        const p = p0.applyMatrix4(act.A);
        const dist = p.distanceTo(q);
        if (rs && isFinite(rs.n) && rs.n > .01 && dist > .01) {
          const c = devThreeColor(rs.n, ctx.M.tol.point);
          pos.push(q.x, q.y, q.z, p.x, p.y, p.z);
          col.push(c.r, c.g, c.b, c.r, c.g, c.b);
          txt += ' · ' + rs.n.toFixed(2) + ' mm';
        }
      }
    }
    extraLabels.push({ p: q.clone(), txt, color: DCOL });
  }
  for (const [P, C] of [[pos, col], [apos, acol]]) {
    if (!P.length) continue;
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(P, 3));
    g.setAttribute('color', new Float32BufferAttribute(C, 3));
    const ln = new LineSegments(g, new LineBasicMaterial({ vertexColors: true, depthTest: false }));
    ln.renderOrder = 998;
    groups.datums.add(ln);
  }
}

/* --- método «Por puntos» ---------------------------------------------- */
/* Lo que se le pide a la barra y lo que alcanza, sobre la propia pieza. Los
   objetivos (`cmd`, el punto que de verdad se le pide al motor, con la
   compensación de lo medido) van como cruces; una línea del nominal al objetivo
   enseña cuánto y hacia dónde se mueve cada PI; lo medido, en otro color, con
   su línea al nominal; y la barra resultante, en alambre. Si el motor no llega
   (`resid` pasa la tolerancia de punto) una línea roja une lo que alcanza con
   lo pedido: es el aviso de que ese objetivo no se cumple. Todo sin prueba de
   profundidad, como el punto de coincidencia, porque los PI quedan dentro de
   la barra sólida. Cuelga de `groups.pts`, bajo la colocación igual que las
   variantes, y sus puntos salen en el espacio de escena de `e.A`, así que no
   se aplica `placeMatrix` otra vez. */
export const PTS_COLOR = '#22d3ee', PTS_MEAS_COLOR = '#ff8a3d', PTS_BAD_COLOR = '#ff3b3b';
export function layerPts(ctx: SceneCtx): void {
  if (!ptVisible()) return;
  const R = ptResult();
  const Ms = ptSceneMatrix();
  const sec = ctx.M.section;
  const r = Math.max(5, 0.5 * Math.max(+(sec?.width || 0), +(sec?.thickness || 0), 20));
  const tol = ctx.M.tol?.point ?? 1;
  const pt = (p: [number, number, number]) => ptToScene(p, Ms);

  if (R.changed) {
    const g = barGeometry(E.buildPath(R.model), R.model.section || ctx.M.section, null);
    const w = ghost(g, PTS_COLOR, .9);
    w.applyMatrix4(ptResultMatrix());
    groups.pts.add(w);
    g.dispose();
  }

  const seg: number[] = [], segMeas: number[] = [], segBad: number[] = [];
  const push = (a: number[], p: Vector3, q: Vector3) => a.push(p.x, p.y, p.z, q.x, q.y, q.z);
  /* cruz de tres ejes: se lee desde cualquier cámara, a diferencia de un disco */
  const cross = (a: number[], c: Vector3, s: number) => {
    for (const d of [[1, 0, 0], [0, 1, 0], [0, 0, 1]]) {
      a.push(c.x - d[0] * s, c.y - d[1] * s, c.z - d[2] * s, c.x + d[0] * s, c.y + d[1] * s, c.z + d[2] * s);
    }
  };
  const small: number[] = [], big: number[] = [], mcross: number[] = [];
  for (const row of R.rows) {
    const nom = pt(row.nom), cmd = pt(row.cmd);
    const edited = row.edit[0] || row.edit[1] || row.edit[2];
    const active = !!edited || !!row.meas;
    cross(active ? big : small, cmd, active ? r : r * .4);
    if (cmd.distanceTo(nom) > 1e-6) push(seg, nom, cmd);
    if (row.meas) {
      const m = pt(row.meas);
      cross(mcross, m, r * .8);
      push(segMeas, m, nom);
    }
    if (row.resid > tol) {
      const got = pt(row.got);
      push(segBad, got, cmd);
      extraLabels.push({ p: got.clone(), txt: `P${row.i} ⚠ ${row.resid.toFixed(2)}`, color: PTS_BAD_COLOR });
    }
    if (edited) {
      const d = Math.hypot(row.edit[0], row.edit[1], row.edit[2]);
      extraLabels.push({ p: cmd.clone(), txt: `P${row.i} Δ${d.toFixed(2)}`, color: PTS_COLOR });
    }
  }
  const lines = (a: number[], color: string, opacity = 1) => {
    if (!a.length) return;
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(a, 3));
    const l = new LineSegments(g, new LineBasicMaterial({ color, depthTest: false, transparent: opacity < 1, opacity }));
    l.renderOrder = 998;
    groups.pts.add(l);
  };
  lines(small, PTS_COLOR, .45);
  lines(big, PTS_COLOR);
  lines(seg, PTS_COLOR, .8);
  lines(mcross, PTS_MEAS_COLOR);
  lines(segMeas, PTS_MEAS_COLOR, .8);
  lines(segBad, PTS_BAD_COLOR);
}

/* --- rastreador de cercanía --------------------------------------------
   La pieza A repintada con el mapa de color de `proximity()` contra B. Es una
   cinta con colores por vértice sobre la trayectoria de A, un poco más gruesa
   que la barra normal (0.6 mm por lado) y con polygonOffset: sin eso queda
   enterrada en la barra del mismo tamaño y parpadea. Va sin iluminar para que
   el verde sea verde en cualquier cara. Las muestras sin par (A sobresale de
   B) salen en gris. El rótulo va en el punto de mayor |valor|, en mm con signo
   si se mira un eje. Las muestras ya vienen en el marco de `root`. */
export function layerProx(ctx: SceneCtx): void {
  if (!proxVisible()) return;
  const st = proxResult();
  if (!st) return;
  const signed = proxUI.axis !== 'mag';
  /* las muestras YA ANCLADAS de A (y asentadas si va cargada): reconstruir la
     trayectoria desde el modelo perdía su matriz y el mapa se pintaba al lado
     de la barra en cuanto el anclaje o la carga la movían */
  const path = { samples: st.samples, total: st.total };
  if (path.samples.length !== st.res.rows.length) return;
  const sec = st.model.section || ctx.M.section;
  const fat = { ...sec, width: (+sec.width || 0) + 1.2, thickness: (+sec.thickness || 0) + 1.2 };
  const c = new Color();
  const g = barGeometry(path, fat, (_q, i) => {
    const r = st.res.rows[i];
    const k = E.proxColor(r.v, st.tol, signed, r.paired);
    c.setRGB(k[0], k[1], k[2], SRGBColorSpace);
    return [c.r, c.g, c.b];
  });
  const m = new Mesh(g, new MeshBasicMaterial({
    vertexColors: true, side: DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  }));
  m.renderOrder = 5;
  groups.prox.add(m);
  const s = st.res.stats;
  if (s.nPaired && s.maxAbs > 0) {
    let bi = 0;
    st.res.rows.forEach((r, i) => { if (r.paired && st.samples[i].s === s.sAtMax) bi = i; });
    const r = st.res.rows[bi];
    const k = E.proxColor(r.v, st.tol, signed);
    const col = '#' + new Color().setRGB(k[0], k[1], k[2], SRGBColorSpace).getHexString();
    extraLabels.push({ p: st.samples[bi].p.clone(), color: col,
      txt: `${signed && r.v > 0 ? '+' : ''}${r.v.toFixed(2)} mm` });
  }
}

/* --- la sombra RECTA de cada modelo pandeado -------------------------- */
/* Un modelo con lote ES la pandeada (ver physModel en state.ts): se dibuja
   sólida, del color de siempre, y todo la usa a ella. Esta capa, apagada de
   salida, añade la RECTA de diseño del mismo modelo en alambre, colocada con
   el MISMO anclaje que la sólida, más los bordes de la banda y cuánto se
   separan las puntas. Un modelo recto no lleva sombra. Solo AÑADE. */
export function layerBow(ctx: SceneCtx): void {
  const { L, shown, M } = ctx;
  if (!L.bow || !L.bow.on || !ST.bow.on) return;
  const ref = refModelFree();
  const anchorOf = (m: Model): Matrix4 => E.anchorTransform(m, ref, ST.anchor, pivotK(), ST.datums);
  for (const e of shown) {
    const prof = E.bowProfileOf(ST.bow, e.v.id);
    if (!prof || !E.modelBow(e.m)) continue;
    const recta = E.straightModel(e.m);
    const path = pathOf(recta);
    const AS = anchorOf(recta);
    /* ALAMBRE, como toda barra de referencia en esta escena, en el color de la
       variante aclarado */
    const c = '#' + new Color(e.v.color).lerp(new Color('#ffffff'), .35).getHexString();
    const g = barGeometry(path, M.section, null);
    const w = ghost(g, c, .75);
    w.applyMatrix4(AS);
    groups.bow.add(w);
    g.dispose();

    /* los bordes de la banda de incertidumbre, colocados igual que su barra */
    const k = (prof.spread || 0) / 100;
    if (k > 0) {
      for (const f of [1 - k, 1 + k]) {
        const bi = E.bowItemsOf(prof, f);
        if (!bi) continue;
        const bp = bowedPath(recta, bi);
        const lg = new BufferGeometry().setFromPoints(bp.samples.map(q => q.p));
        const ln = new Line(lg, new LineBasicMaterial({
          color: e.v.color, transparent: true, opacity: .8, depthWrite: false }));
        ln.applyMatrix4(anchorOf({ ...recta, _bow: bi }));
        groups.bow.add(ln);
      }
    }

    /* de la punta de la pandeada a la de la recta, con su valor en mm */
    const a = e.path.samples, b = path.samples;
    if (a.length && b.length) {
      const p0 = a[a.length - 1].p.clone().applyMatrix4(e.A);
      const p1 = b[b.length - 1].p.clone().applyMatrix4(AS);
      const d = p0.distanceTo(p1);
      if (d > 0.05) {
        const sg = new BufferGeometry().setFromPoints([p0, p1]);
        groups.bow.add(new Line(sg, new LineBasicMaterial({ color: L.bow.color })));
        /* Sombra y cifra son de la pieza LIBRE (recta contra pandeada). Con la
           sujeta en pantalla se dice: la barra que se ve es otra, y resolver
           además la recta sujeta costaría otro amarre por modelo. */
        extraLabels.push({ p: p1, color: e.v.color,
          txt: `${e.v.name} · ${T('bwStraight')} · ${d.toFixed(1)} mm`
            + (refHeldOn() ? ` · ${T('pinShowFree')}` : '') });
      }
    }
  }
}

/* --- el pandeo elegido, resaltado en la pieza (Diseño › Pandeo) ---------
   Adorno de interfaz: solo existe con la pestaña Pandeo abierta y un pandeo
   elegido. No entra en ST, ni en el JSON, ni en el deshacer, ni en el reporte
   ni en el STEP. Pinta el tramo SOBRE la pieza activa tal como se muestra
   (recta o pandeada, libre o sujeta) y una flecha hacia donde apunta la panza,
   en el centro del tramo o —si ahí hay un doblez— en la recta más cercana. */
function sampleAtS(S: PathSample[], s: number): PathSample {
  if (s <= S[0].s) return S[0];
  const n = S.length - 1;
  if (s >= S[n].s) return S[n];
  let lo = 0, hi = n;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (S[m].s <= s) lo = m; else hi = m; }
  const a = S[lo], b = S[hi], u = b.s > a.s ? (s - a.s) / (b.s - a.s) : 0;
  const mix = (p: Vector3, q: Vector3): Vector3 => p.clone().lerp(q, u).normalize();
  return { p: a.p.clone().lerp(b.p, u), x: mix(a.x, b.x), y: mix(a.y, b.y), z: mix(a.z, b.z), s };
}

export function layerBowHl(ctx: SceneCtx): void {
  if (ST.mode !== 'model' || ST.tab !== 'bow') return;
  const it = bowSelItem();
  const e = ctx.primary.find(x => x.v.id === ST.active) || ctx.act;
  if (!it || !e || e.path.samples.length < 2) return;
  const S = e.path.samples, Z = E.bowZones(e.m);
  const [a, b] = E.bowSpan(it, Z.total);
  if (!(b - a > 0.5)) return;
  const sub: PathSample[] = [sampleAtS(S, a), ...S.filter(q => q.s > a + 1e-6 && q.s < b - 1e-6), sampleAtS(S, b)];
  const hot = '#FFB020';
  const g = barGeometry({ ...e.path, samples: sub, total: b - a } as typeof e.path, ctx.M.section, null);
  const m = new Mesh(g, new MeshBasicMaterial({
    color: hot, transparent: true, opacity: .5, depthTest: false, side: DoubleSide }));
  m.renderOrder = 996; m.applyMatrix4(e.A); groups.bowhl.add(m);
  const w = ghost(g, hot, .95);
  w.renderOrder = 997; w.applyMatrix4(e.A); groups.bowhl.add(w);

  /* flecha: T = y local, W = z local; el signo de `dev` dice hacia dónde */
  const q = sampleAtS(S, E.bowArrowStation(Z, a, b));
  const sg = it.dev < 0 ? -1 : 1;
  const dir = (it.dir === 'W' ? q.z : q.y).clone().multiplyScalar(sg).transformDirection(e.A);
  const half = (it.dir === 'W' ? ctx.M.section.width : ctx.M.section.thickness) / 2;
  const len = Math.max(40, Math.min(160, (b - a) * 0.2));
  const p0 = q.p.clone().applyMatrix4(e.A);
  const p1 = p0.clone().addScaledVector(dir, half + len);
  const ln = new Line(new BufferGeometry().setFromPoints([p0.clone().addScaledVector(dir, half), p1]),
    new LineBasicMaterial({ color: hot, depthTest: false }));
  ln.renderOrder = 998; groups.bowhl.add(ln);
  const r = Math.max(4, len / 8);
  const cone = new Mesh(sharedGeometry('coneBow', () => new CylinderGeometry(0, 1.1, 1.8, 10)),
    new MeshBasicMaterial({ color: hot, depthTest: false }));
  cone.scale.setScalar(r);
  cone.quaternion.copy(new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), dir));
  cone.position.copy(p1).addScaledVector(dir, r * .9);
  cone.renderOrder = 998; groups.bowhl.add(cone);
}

/* --- mapa de calor ENTRE MODELOS («Color: entre modelos» en Vista) ------- */
/* Cada barra visible, tal como se muestra (libre o sujeta, recta o pandeada
   según su material), coloreada punto a punto por la distancia a la barra de
   la REFERENCIA en la misma abscisa del material. Es la lectura de «la misma
   pieza en las mismas circunstancias»: una recta y una pandeada en el mismo
   fixture, con los mismos pines, se ven separarse justo donde se separan. La
   referencia va en alambre. Sustituye el pintado de layerActive, layerVariants
   y layerHeld (que se callan con este modo); los rombos de choque y los PI
   siguen saliendo de sus capas. */
const mapOn = (): boolean => ST.view.cmode === 'map';

export function layerMap(ctx: SceneCtx): void {
  const { primary, M } = ctx;
  if (!mapOn() || !primary.length) return;
  const rid = REF()?.id;
  const re = primary.find(e => e.v.id === rid);
  /* la referencia fuera de pantalla: colocada sobre sí misma y en la MISMA
     condición que las barras que se pintan —sujeta o cargada, con su
     asentamiento, si ellas lo están—; si no, la libre. Comparar barras sujetas
     contra una referencia libre pintaba como desvío lo que hace el fixture. */
  let rm = refModelFree(), RA = new Matrix4();
  if (re) { rm = re.m; RA = re.A; }
  else if (refHeldOn() && ctx.held.length && REF()) {
    ({ model: rm, A: RA } = shownFormOf(REF()!));
  }
  const RS = re ? re.path.samples : pathOf(rm).samples;
  const tol = M.tol.point;
  for (const e of primary) {
    if (e === re) {
      const g = barGeometry(e.path, e.m.section, null);
      const w = ghost(g, e.v.color, .9);
      w.applyMatrix4(e.A); groups.nom.add(w);
      g.dispose();
      continue;
    }
    const fill: DevFn = q => {
      const d = q.p.clone().applyMatrix4(e.A).distanceTo(E.pathAt(RS, q.s).applyMatrix4(RA));
      const k = devThreeColor(d, tol);
      return [k.r, k.g, k.b];
    };
    const g = barGeometry(e.path, e.m.section, fill);
    const m = new Mesh(g, solidMat());
    m.applyMatrix4(e.A); groups.nom.add(m);
    const w = ghost(g, e.v.color, .35);
    w.applyMatrix4(e.A); groups.nom.add(w);
  }
}
