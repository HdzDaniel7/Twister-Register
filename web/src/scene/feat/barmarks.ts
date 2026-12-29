/* =========================================================================
   BARRENOS, MARCAS Y EXTREMOS sobre la barra ACTIVA tal como se muestra
   (sujeta, cargada o pandeada): todo sale de su propio modelo y trayectoria.
   La malla de la barra no se toca; esto se posa encima.
   ========================================================================= */
import {
  BufferGeometry, Float32BufferAttribute, CylinderGeometry, SphereGeometry, Mesh, MeshBasicMaterial,
  LineLoop, LineSegments, LineBasicMaterial, Matrix4, Vector3, DoubleSide,
} from 'three';
import * as E from '../../engine.ts';
import { ST } from '../../state.ts';
import { groups, cssVar, extraLabels, sharedGeometry } from '../stage.ts';
import type { SceneCtx, ShownEntry } from '../types.ts';

const UP = new Vector3(0, 1, 0);
const LABEL_MAX = 40;

/* geometrías unitarias compartidas: cada marca solo las escala */
const disc = (): BufferGeometry => sharedGeometry('mt-disc', () => new CylinderGeometry(1, 1, 1, 24));
const ball = (): BufferGeometry => sharedGeometry('mt-ball', () => new SphereGeometry(1, 12, 8));
const ring = (): BufferGeometry => sharedGeometry('mt-ring', () => {
  const g = new BufferGeometry(), p: number[] = [];
  for (let i = 0; i < 32; i++) p.push(Math.cos(i / 32 * 2 * Math.PI), 0, Math.sin(i / 32 * 2 * Math.PI));
  g.setAttribute('position', new Float32BufferAttribute(p, 3));
  return g;
});

function lines(pts: Vector3[], color: string, A: Matrix4, loop = true): void {
  const g = new BufferGeometry().setFromPoints(pts);
  const m = new LineBasicMaterial({ color });
  const l = loop ? new LineLoop(g, m) : new LineSegments(g, m);
  l.applyMatrix4(A); groups.barmk.add(l);
}

/** Disco o esfera en `p`, mirando según `n`. */
function solid(geo: BufferGeometry, color: string, p: Vector3, n: Vector3, r: number, h: number, A: Matrix4): void {
  const m = new Mesh(geo, new MeshBasicMaterial({ color, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6 }));
  m.position.copy(p);
  m.quaternion.setFromUnitVectors(UP, n);
  m.scale.set(r, h, r);
  m.updateMatrix(); m.matrix.premultiply(A); m.matrix.decompose(m.position, m.quaternion, m.scale);
  groups.barmk.add(m);
}

function circle(color: string, p: Vector3, n: Vector3, r: number, A: Matrix4): void {
  const l = new LineLoop(ring(), new LineBasicMaterial({ color }));
  l.position.copy(p);
  l.quaternion.setFromUnitVectors(UP, n);
  l.scale.set(r, 1, r);
  l.updateMatrix(); l.matrix.premultiply(A); l.matrix.decompose(l.position, l.quaternion, l.scale);
  groups.barmk.add(l);
}

function drawMarks(e: ShownEntry): void {
  const marks = ST.ext.barMarks.filter(m => m.visible);
  if (!marks.length) return;
  const M = e.m, S = e.path.samples, sec = M.section, total = E.developedLength(M);
  const hole = cssVar('--mtHole', '#05070A');
  let labels = 0;
  marks.forEach(mk => {
    const raw = mk.from === 'end' ? total - mk.at : mk.at;
    /* fuera de la barra no se dibuja: pintarla en la punta sería inventar */
    if (raw < -1e-6 || raw > total + 1e-6) return;
    const q = E.placeMark(M, mk, S);
    /* con el mapa de cercanía encendido la barra engorda 0.6 mm por lado */
    const lift = groups.prox.children.length ? .8 : 0;
    const out = (d: number): Vector3 => q.p.clone().addScaledVector(q.n, d < 0 ? d - lift : d + lift);
    const r = Math.max(mk.dia / 2, 2);
    const across = new Vector3().crossVectors(q.x, q.n).normalize();
    const onT = mk.face[0] === 'T';
    const width = onT || sec.kind === 'round' ? sec.width : sec.thickness;
    const depth = onT ? sec.thickness : sec.width;
    if (mk.kind === 'hole') {
      solid(disc(), hole, out(0.1), q.n, r, 0.6, e.A);
      circle(mk.color, out(0.5), q.n, r, e.A);
      if (mk.through) {
        const d = sec.kind === 'round' ? 2 * Math.sqrt(Math.max(0, (sec.width / 2) ** 2 - mk.off ** 2)) : depth;
        solid(disc(), hole, out(-d - 0.1), q.n, r, 0.6, e.A);
        circle(mk.color, out(-d - 0.5), q.n, r, e.A);
      }
    } else if (mk.kind === 'weld') {
      solid(disc(), mk.color, out(0.3), q.n, r, 1, e.A);
    } else if (mk.kind === 'clamp') {
      /* una banda alrededor de la barra, del largo que diga el diámetro */
      const half = Math.max(mk.dia, 10) / 2;
      const hy = (sec.kind === 'round' ? sec.width : sec.thickness) / 2 + 0.6 + lift, hz = sec.width / 2 + 0.6 + lift;
      for (const s of [q.s - half, q.s + half]) {
        const at = Math.min(total, Math.max(0, s));
        const f = E.placeMark(M, { ...mk, kind: 'mark', from: 'start', at, off: 0, face: 'T+' }, S);
        const c = f.p.clone().addScaledVector(f.n, -(sec.kind === 'round' ? sec.width : sec.thickness) / 2);
        const z = new Vector3().crossVectors(f.x, f.n).normalize();
        const at2 = (a: number, b: number): Vector3 => c.clone().addScaledVector(f.n, a * hy).addScaledVector(z, b * hz);
        lines([at2(1, 1), at2(1, -1), at2(-1, -1), at2(-1, 1)], mk.color, e.A);
      }
    } else if (mk.kind === 'mark') {
      const a = out(0.5).addScaledVector(across, width / 2), b = out(0.5).addScaledVector(across, -width / 2);
      lines([a, b], mk.color, e.A, false);
    } else {
      solid(ball(), mk.color, out(2), q.n, 2.5, 2.5, e.A);
    }
    if (mk.name && labels < LABEL_MAX) {
      labels++;
      extraLabels.push({ p: out(3).applyMatrix4(e.A), txt: mk.name, color: mk.color });
    }
  });
}

/** La cara de corte de un cabo que no es recto. */
function drawEnd(e: ShownEntry, which: 'a' | 'b'): void {
  const end = ST.ext.ends[which];
  if (end.kind === 'square') return;
  const sec = e.m.section, S = e.path.samples, f = S[which === 'a' ? 0 : S.length - 1];
  const dir = which === 'a' ? -1 : 1;
  const at = (y: number, z: number, dx: number): Vector3 =>
    f.p.clone().addScaledVector(f.y, y).addScaledVector(f.z, z).addScaledVector(f.x, dir * dx);
  const color = cssVar('--txt', '#D8DFE9');
  if (end.kind === 'round') {
    /* la media caña, dibujada en las dos caras anchas */
    const hz = sec.width / 2, hy = (sec.kind === 'round' ? sec.width : sec.thickness) / 2;
    for (const y of [hy, -hy]) {
      const arc: Vector3[] = [];
      for (let i = 0; i <= 24; i++) {
        const t = -Math.PI / 2 + Math.PI * i / 24;
        arc.push(at(sec.kind === 'round' ? 0 : y, hz * Math.sin(t), hz * (Math.cos(t) - 1)));
      }
      lines(arc.flatMap((p, i) => (i ? [arc[i - 1], p] : [])), color, e.A, false);
      if (sec.kind === 'round') break;
    }
    return;
  }
  const t = E.endExtra(sec, end);
  let pts = t.pts;
  if (sec.kind === 'round') {
    const r = sec.width / 2;
    const ky = Math.tan(end.aFlat * Math.PI / 180), kz = Math.tan(end.aEdge * Math.PI / 180);
    pts = Array.from({ length: 32 }, (_, i) => {
      const y = r * Math.cos(i / 32 * 2 * Math.PI), z = r * Math.sin(i / 32 * 2 * Math.PI);
      return { y, z, dx: y * ky + z * kz };
    });
  }
  const P = pts.map(p => at(p.y, p.z, p.dx));
  lines(P, color, e.A);
  const g = new BufferGeometry().setFromPoints(P.slice(1, -1).flatMap((p, i) => [P[0], p, P[i + 2]]));
  const face = new Mesh(g, new MeshBasicMaterial({
    color, side: DoubleSide, transparent: true, opacity: .25, depthWrite: false,
  }));
  face.applyMatrix4(e.A); groups.barmk.add(face);
}

/** Barrenos, marcas y extremos cortados de la barra activa (grupo `barmk`). */
export function layerBarMarks(c: SceneCtx): void {
  const e = c.primary.find(x => x.v.id === ST.active);
  if (!e || !e.path.samples.length) return;
  drawMarks(e);
  drawEnd(e, 'a');
  drawEnd(e, 'b');
}
