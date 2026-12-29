/* =========================================================================
   ESTUDIO EN EL 3D — en «Caras y planos», las dos caras elegidas (parche sobre
   el tramo, plano translúcido, normales, arco y etiquetas) y el toque que las
   elige; en «Secciones», los dobleces de la sección resaltada.

   Todo se dibuja sobre la forma que SE VE (anclada y, si toca, sujeta o
   pandeada: `ctx.primary`); las CIFRAS salen de la forma recta del dato. Nada
   de esto existe fuera del modo Estudio.
   ========================================================================= */
import {
  BufferGeometry, Float32BufferAttribute, Mesh, MeshBasicMaterial, Line, LineBasicMaterial,
  Vector3, DoubleSide, Quaternion,
} from 'three';
import * as E from '../../engine.ts';
import { ST, measForm, pathOf } from '../../state.ts';
import { study, studyUI, shownBar, refName, bendName } from '../../studystate.ts';
import { groups, cssVar, extraLabels, rayAt } from '../stage.ts';
import { barGeometry } from '../geometry.ts';
import { relIn, showName, showText } from '../../panels/study/faces.ts';
import type { SceneCtx, ShownEntry } from '../types.ts';
import type { Model, PathSample } from '../../types.ts';

const PICK = 'stpick';

/** Posición y marco del eje en la abscisa `s` de la trayectoria dibujada. */
function frameAt(S: PathSample[], s: number): { p: Vector3; x: Vector3; y: Vector3; z: Vector3 } {
  let i = 0;
  while (i + 2 < S.length && S[i + 1].s < s) i++;
  const a = S[i], b = S[i + 1], t = b.s > a.s ? Math.max(0, Math.min(1, (s - a.s) / (b.s - a.s))) : 0;
  const mix = (u: Vector3, v: Vector3): Vector3 => u.clone().lerp(v, t).normalize();
  return { p: a.p.clone().lerp(b.p, t), x: mix(a.x, b.x), y: mix(a.y, b.y), z: mix(a.z, b.z) };
}

/** Las muestras de [s0, s1], con los extremos puestos a medida. */
function slice(S: PathSample[], s0: number, s1: number): PathSample[] {
  const end = (s: number): PathSample => ({ ...frameAt(S, s), s });
  return [end(s0), ...S.filter(q => q.s > s0 + 1e-6 && q.s < s1 - 1e-6), end(s1)];
}

const flatMat = (color: string, opacity: number): MeshBasicMaterial => new MeshBasicMaterial({
  color, transparent: true, opacity, side: DoubleSide, depthWrite: false,
  /* por delante del mapa de cercanía, que se pega a la barra con -2 */
  polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6,
});
function quads(pts: Vector3[][], color: string, opacity: number): Mesh {
  const pos: number[] = [];
  for (const [a, b, c, d] of pts) for (const v of [a, b, c, a, c, d]) pos.push(v.x, v.y, v.z);
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  return new Mesh(g, flatMat(color, opacity));
}
function line(pts: Vector3[], color: string): Line {
  const l = new Line(new BufferGeometry().setFromPoints(pts),
    new LineBasicMaterial({ color, depthTest: false }));
  l.renderOrder = 5;
  return l;
}
const add = (e: ShownEntry, o: Mesh | Line): void => { o.applyMatrix4(e.A); groups.study.add(o); };

/** Parche sobre la cara, plano de referencia y centro/normal para el arco. */
function drawFace(e: ShownEntry, ref: E.PlaneRef, color: string): { c: Vector3; n: Vector3 } | null {
  const M = e.m, n = M.bends.length, S = e.path.samples;
  if (ref.leg > n) return null;
  const [s0, s1] = E.legSpans(M)[ref.leg];
  const round = M.section.kind === 'round';
  const hy = (round ? M.section.width : M.section.thickness) / 2, hz = M.section.width / 2;
  const cap = ref.face === 'C0' || ref.face === 'C1';
  let c: Vector3, nor: Vector3, u: Vector3;
  if (cap) {
    const f = frameAt(S, ref.face === 'C0' ? 0 : e.path.total);
    nor = f.x.clone().multiplyScalar(ref.face === 'C0' ? -1 : 1);
    u = f.y;
    c = f.p.clone().addScaledVector(nor, .8);
    const corner = (a: number, b: number): Vector3 => c.clone().addScaledVector(f.y, a * hy).addScaledVector(f.z, b * hz);
    add(e, quads([[corner(1, 1), corner(1, -1), corner(-1, -1), corner(-1, 1)]], color, .75));
  } else {
    const f = frameAt(S, (s0 + s1) / 2);
    const sign = ref.face[1] === '+' ? 1 : -1;
    nor = (ref.face[0] === 'T' ? f.y : f.z).clone().multiplyScalar(sign);
    u = f.x;
    c = f.p.clone().addScaledVector(nor, ref.face[0] === 'T' ? hy : hz);
    const seg = slice(S, s0, s1);
    if (round) {
      const g = barGeometry({ samples: seg, total: e.path.total },
        { ...M.section, width: M.section.width + 1.6, chamfer: 0, endLen: 0 }, null);
      add(e, new Mesh(g, flatMat(color, .6)));
    } else {
      const edge = (q: PathSample, k: number): Vector3 => (ref.face[0] === 'T'
        ? q.p.clone().addScaledVector(q.y, sign * (hy + .8)).addScaledVector(q.z, k * hz)
        : q.p.clone().addScaledVector(q.z, sign * (hz + .8)).addScaledVector(q.y, k * hy));
      add(e, quads(seg.slice(1).map((q, i) => [edge(seg[i], 1), edge(seg[i], -1), edge(q, -1), edge(q, 1)]), color, .75));
    }
  }
  /* el plano de la cara, algo mayor que ella (en la redonda no hay plano) */
  if (!round || cap) {
    const half = Math.max(45, M.section.width * 1.4);
    const v = nor.clone().cross(u).normalize();
    const at = (a: number, b: number): Vector3 => c.clone().addScaledVector(u, a * half).addScaledVector(v, b * half * .7);
    const pts = [at(1, 1), at(1, -1), at(-1, -1), at(-1, 1)];
    add(e, quads([pts], color, .16));
    add(e, line([...pts, pts[0]], color));
  }
  /* en la redonda lo que se compara es la dirección del tramo */
  const dir = round && !cap ? frameAt(S, (s0 + s1) / 2).x : nor;
  add(e, line([c.clone(), c.clone().addScaledVector(dir, 60)], color));
  return { c, n: dir };
}

/** La malla invisible contra la que se toca una barra mostrada. */
function pickMesh(e: ShownEntry): void {
  const pick = new Mesh(barGeometry(e.path, e.m.section, null),
    new MeshBasicMaterial({ visible: false, side: DoubleSide }));
  pick.name = PICK;
  pick.userData = { model: e.m, samples: e.path.samples };
  add(e, pick);
}

function drawFaces(e: ShownEntry): void {

  /* A no va en azul: es el color de la propia barra y el parche no se vería */
  const colors = { a: cssVar('--held', '#F5A9E0'), b: cssVar('--measured', '#F0A02E') };
  const round = e.m.section.kind === 'round';
  const got: { c: Vector3; n: Vector3 }[] = [];
  for (const w of ['a', 'b'] as const) {
    const ref = studyUI[w];
    if (!ref) continue;
    const f = drawFace(e, ref, colors[w]);
    if (!f) continue;
    got.push(f);
    extraLabels.push({
      p: f.c.clone().addScaledVector(f.n, 66).applyMatrix4(e.A), color: colors[w],
      txt: `${w.toUpperCase()} · ${refName(ref, round)}`,
    });
  }
  if (got.length < 2) return;
  const { a, b } = studyUI;
  const r = relIn(shownBar(), a!, b!).r;
  /* el arco va en A, de su normal a la de B trasladada allí */
  const [A, B] = got;
  const q = new Quaternion().setFromUnitVectors(A.n, B.n);
  const arc = Array.from({ length: 25 }, (_, i) =>
    A.c.clone().addScaledVector(A.n.clone().applyQuaternion(new Quaternion().slerp(q, i / 24)), 40));
  const ink = cssVar('--txt', '#D8DFE9');
  add(e, line(arc, ink));
  add(e, line([A.c.clone(), A.c.clone().addScaledVector(B.n, 60)], colors.b));
  if (r) {
    extraLabels.push({ p: arc[12].clone().applyMatrix4(e.A), color: ink,
      txt: `${showName(studyUI.show)} ${showText(studyUI.show, r[studyUI.show])}` });
  }
}

/** Los dobleces de la sección elegida, con su color y su signo escrito. */
function drawSection(e: ShownEntry): void {
  const sec = study().sections.find(s => s.id === studyUI.sec) || study().sections[0];
  if (!sec) return;
  const M: Model = e.m, spans = E.legSpans(M);
  const grown = { ...M.section, width: M.section.width + 4, thickness: M.section.thickness + 4, chamfer: 0, endLen: 0 };
  for (const m of sec.members) {
    if (!m.k || m.i >= M.bends.length) continue;
    const s0 = spans[m.i][1], s1 = spans[m.i + 1][0];
    /* un doblez de 0° no tiene arco: se marca un tramo corto para que se vea */
    const pad = Math.max(0, 12 - (s1 - s0)) / 2;
    const seg = slice(e.path.samples, s0 - pad, s1 + pad);
    const mesh = new Mesh(barGeometry({ samples: seg, total: e.path.total }, grown, null),
      flatMat(sec.color, m.k > 0 ? .9 : .5));
    add(e, mesh);
    extraLabels.push({ p: frameAt(e.path.samples, (s0 + s1) / 2).p.applyMatrix4(e.A), color: sec.color,
      txt: `${bendName(m.i)} ${m.k > 0 ? '+' : '−'}` });
  }
}

/** Caras elegidas, planos y secciones del estudio (grupo `study`, en `root`). */
export function layerStudy(c: SceneCtx): void {
  if (ST.mode !== 'study' || (ST.tab !== 'sface' && ST.tab !== 'ssec')) return;
  const act = c.primary.find(x => x.v.id === ST.active);
  if (!act || act.path.samples.length < 2) return;
  /* las piezas medidas que se ven: con una encima, ella es el sólido y el diseño
     queda en alambre, así que también se tocan */
  const n = act.m.bends.length;
  const meas = !c.L.meas.on ? [] : ST.datasets.filter(d => d.visible && d.model.bends.length === n).map(d => {
    const f = measForm(d);
    return { id: d.id, e: { ...act, m: f.model, A: f.A, path: pathOf(f.model) } };
  });
  /* se dibuja sobre la barra de «Cifras de», si está en pantalla */
  const key = shownBar().key, id = key.slice(2);
  const e = (key[0] === 'm' ? meas.find(x => x.id === id)?.e : c.primary.find(x => x.v.id === id)) || act;
  if (ST.tab === 'ssec') { drawSection(e); return; }
  [act, ...meas.map(x => x.e)].forEach(pickMesh);
  if (e !== act && key[0] !== 'm') pickMesh(e);
  drawFaces(e);
}

/* -------------------------------------------------------------- el toque -- */
let onFace: (ref: E.PlaneRef) => void = () => {};
export const setOnFace = (fn: typeof onFace): void => { onFace = fn; };
let cancel: (() => void) | null = null;

/** ¿Fue un toque y no un giro? El dedo tiembla más que el ratón. */
export const isTap = (moved: number, pointerType: string): boolean => moved <= (pointerType === 'touch' ? 12 : 5);

/** Un toque en el 3D: true si lo consumió el estudio (entonces no elige un PI).
 *  La cara se apunta al soltar, y solo si el puntero casi no se movió. */
export function studyPick(ev: PointerEvent | MouseEvent): boolean {
  /* un segundo dedo es un gesto de cámara: nada que elegir */
  if (cancel) { cancel(); return true; }
  if (ST.mode !== 'study' || ST.tab !== 'sface' || ev.button > 0) return false;
  const bars = groups.study.children.filter(o => o.name === PICK);
  if (!bars.length) return false;
  /* recién puestas, su matriz de mundo no existe hasta el próximo fotograma */
  for (const o of [...bars, groups.pins]) o.updateWorldMatrix(true, true);
  /* un pin por delante tapa la barra: tocarlo no elige la cara de detrás */
  const hit = rayAt(ev, [...bars, ...groups.pins.children])[0];
  if (!hit || !hit.face || hit.object.name !== PICK) return false;
  const mesh = hit.object as Mesh;
  const { model, samples } = mesh.userData as { model: Model; samples: PathSample[] };
  const ref = E.faceAt(model, mesh.worldToLocal(hit.point.clone()), hit.face.normal.clone(), samples);
  if (!ref) return false;

  const type = (ev as PointerEvent).pointerType || 'mouse';
  const x = ev.clientX, y = ev.clientY;
  let moved = 0;
  const move = (m: PointerEvent): void => { moved = Math.max(moved, Math.hypot(m.clientX - x, m.clientY - y)); };
  const up = (m: PointerEvent): void => { move(m); end(); if (isTap(moved, type)) onFace(ref); };
  const end = (): void => {
    window.removeEventListener('pointermove', move, true);
    window.removeEventListener('pointerup', up, true);
    window.removeEventListener('pointercancel', end, true);
    cancel = null;
  };
  window.addEventListener('pointermove', move, true);
  window.addEventListener('pointerup', up, true);
  window.addEventListener('pointercancel', end, true);
  cancel = end;
  return true;
}
