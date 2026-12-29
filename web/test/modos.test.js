/* Compatibilidad de modos: lo que queda encendido describe SIEMPRE la misma
   forma.   node test/modos.test.js  (sale 1 si falla)
   Arma la escena de verdad, sin WebGL, y la compara contra un cálculo hecho
   aquí desde cero (sin las cachés del programa). */
import { Matrix4, Vector3, Color, SRGBColorSpace } from 'three';

globalThis.document = { documentElement: {}, getElementById: () => null, querySelector: () => null, addEventListener() {} };
globalThis.getComputedStyle = () => ({ getPropertyValue: () => '' });

const E = await import('../src/engine.ts');
const S = await import('../src/state.ts');
const stage = await import('../src/scene/stage.ts');
const { rebuildScene, rebuildDev } = await import('../src/scene/build.ts');
const { barGeometry } = await import('../src/scene/geometry.ts');
const { proxUI, proxResult } = await import('../src/proxstate.ts');
const { ST } = S;
const G = stage.groups;

let fails = 0;
function ok(name, cond, detail = '') {
  console.log(`${cond ? ' PASA' : 'FALLA'}  ${name}${detail ? '   ' + detail : ''}`);
  if (!cond) fails++;
}

stage.initGroups();
function reset() {
  S.loadModel(E.demoModel());
  for (let k = 1; k < 5; k++) {
    const v = E.newVariant(E.demoModel(), 'M' + k, S.VAR_COLORS[k], 'v' + (k + 1));
    v.deltas[2 * k].angle = 2 * k;
    ST.variants.push(v);
  }
  S.syncModel();
  ST.bow = E.bowStateDefault(); ST.mat = { ...E.MAT_DEFAULT };
  ST.restraint = { ...E.RESTRAINT_DEFAULT }; ST.load = { ...E.LOAD_DEFAULT };
  ST.pins = []; ST.view.cmode = 'dev'; ST.view.cmp = 'design'; ST.view.exag = 25; ST.datum = 'pivot';
  ST.layers.held.on = false; ST.layers.bow.on = false; ST.layers.nom.on = true;
  proxUI.on = false; proxUI.a = ''; proxUI.b = ''; proxUI.axis = 'mag';
}

/* ---------------------------------------------------------- desde cero -- */
/* La forma de una variante y su matriz, sin ninguna caché de state.ts. */
function scratch(v) {
  const m = S.physModel(v);
  const A = E.anchorTransform(m, S.refModelFree(), ST.anchor, S.pivotK(), ST.datums);
  if (!S.refHeldOn()) return { model: m, A };
  const P = S.placeMatrix();
  const W = P.clone().multiply(A);
  const r = E.settle(m, ST.pins, ST.fixture, m.section, ST.restraint, ST.mat, ST.load, s => E.placePath(W, s));
  const R = E.rigidMatrix(r);
  const local = R.equals(new Matrix4()) ? R : P.clone().invert().multiply(R).multiply(P);
  return { model: r.model, A: A.premultiply(local) };
}
const placed = (S_, M) => S_.map(q => ({
  p: q.p.clone().applyMatrix4(M), x: q.x.clone().transformDirection(M),
  y: q.y.clone().transformDirection(M), z: q.z.clone().transformDirection(M), s: q.s,
}));
const byId = id => ST.variants.find(v => v.id === id);
const posOf = mesh => {                       // vértices en el marco de `root`
  const p = mesh.geometry.getAttribute('position'), out = [];
  const M = mesh.matrixAutoUpdate ? (mesh.updateMatrix(), mesh.matrix) : mesh.matrix;
  const q = new Vector3();
  for (let i = 0; i < p.count; i++) { q.fromBufferAttribute(p, i).applyMatrix4(M); out.push(q.x, q.y, q.z); }
  return out;
};
const worst = (a, b) => {
  if (a.length !== b.length) return Infinity;
  let w = 0;
  for (let i = 0; i < a.length; i++) w = Math.max(w, Math.abs(a[i] - b[i]));
  return w;
};
const labels = () => stage.extraLabels.map(l => l.txt).join('|');

/* La cercanía pintada contra la calculada desde cero. */
function proxCheck(tag, idA, idB) {
  rebuildScene();
  const st = proxResult();
  const a = scratch(byId(idA)), b = scratch(byId(idB));
  const pa = E.buildPath(a.model), sa = pa.samples, sb = E.buildPath(b.model).samples;
  const P = S.placeMatrix(), tol = ST.model.tol.point;
  const res = E.proximity(placed(sa, P.clone().multiply(a.A)), placed(sb, P.clone().multiply(b.A)), proxUI.axis, tol);
  const dv = worst(st.res.rows.map(r => r.v), res.rows.map(r => r.v));
  ok(`${tag}: cifras de cercanía = desde cero`, dv < 1e-9, `desvío ${dv.toExponential(1)} mm`);
  const sec = a.model.section;
  const g = barGeometry({ samples: placed(sa, a.A), total: pa.total },
    { ...sec, width: +sec.width + 1.2, thickness: +sec.thickness + 1.2 }, (_q, i) => {
      const r = res.rows[i], c = E.proxColor(r.v, tol, proxUI.axis !== 'mag', r.paired);
      const k = new Color().setRGB(c[0], c[1], c[2], SRGBColorSpace);
      return [k.r, k.g, k.b];
    });
  const mesh = G.prox.children[0];
  const dp = mesh ? worst(posOf(mesh), Array.from(g.getAttribute('position').array)) : Infinity;
  const dc = mesh ? worst(Array.from(mesh.geometry.getAttribute('color').array), Array.from(g.getAttribute('color').array)) : Infinity;
  ok(`${tag}: el mapa está sobre la barra que se ve, con sus colores`, dp < 1e-3 && dc < 1e-6,
    `posición ${dp.toExponential(1)} mm, color ${dc.toExponential(1)}`);
  return JSON.stringify([res.rows.map(r => +r.v.toFixed(6)), posOf(mesh).map(x => +x.toFixed(4)),
    S.placeMatrix().elements, labels()]);
}

console.log('— cercanía encendida, se conmuta todo lo demás —');
reset();
proxUI.on = true; proxUI.a = 'v2'; proxUI.b = 'v1';
S.seedFixture();
let prev = proxCheck('libre', 'v2', 'v1');
function step(tag, fn, a = 'v2', b = 'v1') {
  fn();
  const now = proxCheck(tag, a, b);
  ok(`${tag}: la pantalla cambió (nada viejo)`, now !== prev);
  prev = now;
}
step('peso', () => { ST.load.on = true; ST.restraint.refHeld = true; });
step('pines', () => { S.seedPinsFor(4); ST.restraint.on = true; });
step('pandeo', () => {
  ST.bow = { on: true, link: { v2: 'b1' }, profiles: [{ id: 'b1', name: 'L', spread: 0,
    items: [E.newBowItem({ at: 0, len: 0, dev: 4 })] }] };
});
step('colocación', () => { ST.place.rz = 30; ST.place.rx = 25; });
step('anclaje mejor ajuste', () => { ST.anchor = 'best'; });
step('anclaje por puntos', () => { ST.anchor = 'datums'; S.seedDatums321(); });
step('anclaje pivote en medio', () => { ST.anchor = 'pivot'; ST.place.pivot = 8; });
step('pedestales bajo la pieza donde está ahora', () => { S.seedFixture(); });
step('pines en el sitio nuevo', () => { S.seedPinsFor(4); });
step('se quitan los pines', () => { ST.restraint.on = false; });
step('colocación de partida, pedestales nuevos', () => { ST.place = { ...E.PLACE_DEFAULT }; S.seedFixture(); });
step('un pedestal más bajo', () => { ST.fixture[0].h -= 15; });
step('carga libre (asentada)', () => { ST.load.hold = 'free'; });
ok('  la prueba de verdad asienta (hay movimiento rígido)',
   !E.rigidMatrix(S.heldOfVariant(byId('v2'))).equals(new Matrix4()));
step('vuelven los pines', () => { ST.restraint.on = true; ST.load.hold = 'clamp'; });
step('material E', () => { ST.mat.E = 20000; });
step('edición de un ángulo', () => { byId('v2').deltas[4].angle += 5; });
step('volver a «Libre»', () => { ST.restraint.refHeld = false; });
step('otra vez «Sujeta»', () => { ST.restraint.refHeld = true; });
proxUI.a = '';
step('A = activo, se activa otro modelo', () => { ST.active = 'v3'; S.syncModel(); }, 'v3', 'v1');
proxUI.a = 'v2'; proxUI.b = 'v4';
prev = proxCheck('par v2/v4', 'v2', 'v4');
step('se borra una barra del par', () => { ST.variants = ST.variants.filter(v => v.id !== 'v4'); S.syncModel(); }, 'v2', 'v1');
ok('el par caído se declara', proxResult().idB === 'v1' && proxUI.b === 'v4');
step('eje con signo', () => { proxUI.axis = 'thick'; });
{
  const n0 = proxResult().nameA;
  byId('v2').name = 'renombrado';
  ok('renombrar una barra se ve en la leyenda', proxResult().nameA === 'renombrado', `${n0} -> ${proxResult().nameA}`);
}

console.log('\n— color entre modelos, desplazamiento y tarjetas —');
function shiftCheck(tag) {
  rebuildScene();
  const ref = scratch(byId(ST.ref));
  const pis = f => E.applyMat(f.A, E.fk(f.model).pis);
  const rp = pis(ref);
  const seg = G.diff.children.find(c => c.geometry.getAttribute('color'));
  const got = seg ? Array.from(seg.geometry.getAttribute('position').array) : [];
  const want = [];
  let cards = 0;
  for (const v of ST.variants) {
    if (v.id === ST.ref || !v.visible) continue;
    const p = pis(scratch(v));
    p.forEach((q, i) => { if (q.distanceTo(rp[i]) >= 1e-6) want.push(rp[i].x, rp[i].y, rp[i].z, q.x, q.y, q.z); });
    const far = E.farShift(p.map((q, i) => q.distanceTo(rp[i])));
    cards = Math.max(cards, Math.abs(far - E.farShift(S.shownShift(v))));
  }
  ok(`${tag}: rombos y segmentos sobre las barras que se ven`, worst(got, want) < 1e-3, worst(got, want).toExponential(1));
  ok(`${tag}: tarjeta y barra de estado dan esa misma cifra`, cards < 1e-9
     && Math.abs(S.activeShift() - (ST.active === ST.ref ? 0 : E.farShift(S.shownShift(S.V())))) < 1e-9);
  /* el mapa entre modelos: el color de cada anillo, desde cero */
  ST.view.cmode = 'map'; rebuildScene();
  const solid = G.nom.children.filter(c => c.isMesh);
  const others = ST.variants.filter(v => v.visible && v.id !== ST.ref);
  const RS = E.buildPath(ref.model).samples;
  let wc = solid.length === others.length ? 0 : Infinity;
  others.forEach((v, k) => {
    const f = scratch(v), pa = E.buildPath(f.model);
    const g = barGeometry(pa, f.model.section, q => {
      const d = q.p.clone().applyMatrix4(f.A).distanceTo(E.pathAt(RS, q.s).applyMatrix4(ref.A));
      const c = stage.devThreeColor(d, ST.model.tol.point);
      return [c.r, c.g, c.b];
    });
    if (solid[k]) wc = Math.max(wc, worst(Array.from(solid[k].geometry.getAttribute('color').array),
      Array.from(g.getAttribute('color').array)));
  });
  ok(`${tag}: color «entre modelos» = desde cero`, wc < 1e-5, wc.toExponential(1));
  ST.view.cmode = 'dev';
}
reset();
S.seedFixture();
shiftCheck('libre');
ST.load.on = true; ST.restraint.refHeld = true; shiftCheck('peso');
S.seedPinsFor(4); ST.restraint.on = true; shiftCheck('peso + pines');
ST.load.hold = 'free'; ST.anchor = 'best'; shiftCheck('asentada + mejor ajuste');
byId(ST.ref).visible = false;
{
  rebuildScene();
  const seg = G.diff.children.find(c => c.geometry.getAttribute('color'));
  const got = Array.from(seg.geometry.getAttribute('position').array).slice(0, 3);
  const f = scratch(byId(ST.ref)), p = E.applyMat(f.A, E.fk(f.model).pis);
  ok('referencia oculta: el desplazamiento sale de donde estaría dibujada',
    p.some(q => q.distanceTo(new Vector3(...got)) < 1e-3));
}

console.log('\n— desviación: el dibujo mide lo que dice la cifra —');
function devCheck(tag) {
  S.recomputeAll();
  rebuildScene();
  const ds = ST.datasets[0], ref = S.devRefOf(ds), dev = S.devOf(ds);
  const nom = E.fk(ref).pis, pos = G.dev.children[0].geometry.getAttribute('position');
  const act = S.physModel(S.V());
  const base = E.modelBow(act) && !S.cmpBowOn(ds) ? E.straightModel(act) : act;
  const T = E.anchorTransform(base, S.refModelFree(), ST.anchor, S.pivotK(), ST.datums);
  let wl = 0, wo = 0;
  for (let i = 0; i < pos.count / 2; i++) {
    const a = new Vector3().fromBufferAttribute(pos, 2 * i), b = new Vector3().fromBufferAttribute(pos, 2 * i + 1);
    if (dev.point[i] > 1e-6) wl = Math.max(wl, Math.abs(a.distanceTo(b) / ST.view.exag - dev.point[i]));
    wo = Math.max(wo, a.distanceTo(nom[i].clone().applyMatrix4(T)));
  }
  ok(`${tag}: origen en el PI del diseño`, wo < 1e-3, wo.toExponential(1) + ' mm');
  ok(`${tag}: largo/exageración = desviación por PI`, wl < 1e-3, wl.toExponential(1) + ' mm');
  /* la barra medida pasa por sus PI medidos */
  const f = S.measForm(ds);
  const P = E.applyMat(f.A, E.fk(f.model).pis), Q = E.applyMat(S.measBase(ds), dev.pis);
  const wm = Math.max(...Q.map((q, i) => q.distanceTo(P[i])));
  ok(`${tag}: la barra medida y sus puntos coinciden`, wm < 1e-6, wm.toExponential(1) + ' mm');
}
reset();
ST.view.exag = 1;
byId('v1').deltas[3].angle = 4; S.syncModel();       // tablero ≠ diseño
{
  const ds = S.addAngleDataset('r', []);
  ds.model = E.cloneModel(S.nominalModel()); ds.model.bends[5].angle += 1.5; ds.method = 'csv';
}
ST.layers.meas.on = true; ST.layers.dev.on = true;
const nPi = E.fk(S.nominalModel()).pis.length;
for (const [quien, fija] of [['P0', () => { ST.datum = 'pivot'; ST.place.pivot = 0; }],
  ['en medio', () => { ST.datum = 'pivot'; ST.place.pivot = 8; }],
  ['PE', () => { ST.datum = 'pivot'; ST.place.pivot = nPi - 1; }],
  ['mejor ajuste', () => { ST.datum = 'best'; ST.anchor = 'best'; }]]) {
  for (const bow of [false, true]) {
    ST.anchor = 'pivot'; fija();
    ST.bow = !bow ? E.bowStateDefault() : { on: true, link: { v1: 'b1' }, profiles: [{ id: 'b1', name: 'L', spread: 0,
      items: [E.newBowItem({ at: 0, len: 0, dev: 6 })] }] };
    devCheck(`${quien}${bow ? ' con pandeo' : ''}`);
    if (bow) { ST.view.cmp = 'bow'; devCheck(`${quien} «diseño + pandeo»`); ST.view.cmp = 'design'; }
  }
}
{
  ST.view.exag = 25; rebuildScene();
  const before = Array.from(G.dev.children[0].geometry.getAttribute('position').array);
  const prox0 = G.nom.children[0];
  ST.view.exag = 60; rebuildDev();
  const solo = Array.from(G.dev.children[0].geometry.getAttribute('position').array);
  ok('rebuildDev(): solo rehace los vectores', G.nom.children[0] === prox0 && worst(before, solo) > 1e-3);
  rebuildScene();
  ok('rebuildDev() = reconstrucción completa',
    worst(solo, Array.from(G.dev.children[0].geometry.getAttribute('position').array)) === 0);
}

console.log('\n— cachés y memoria —');
reset();
{
  const m = S.physModel(byId('v2'));
  const a = S.pathOf(m), b = E.buildPath(m);
  ok('pathOf = buildPath, bit a bit', JSON.stringify(a) === JSON.stringify(b));
  ok('pathOf: misma forma, mismo objeto', S.pathOf(S.physModel(byId('v2'))) === a);
  S.seedFixture(); S.seedPinsFor(4);
  ST.restraint.on = true; ST.load.on = true; ST.restraint.refHeld = true;
  ST.layers.held.on = ST.layers.fix.on = ST.layers.pins.on = true; proxUI.on = true;
  rebuildScene();
  const n = S.heldStats().solves;
  rebuildScene(); rebuildScene();
  ok('repintar sin cambios no vuelve a resolver', S.heldStats().solves === n);
  /* cada geometría que sale de la escena se libera (menos las compartidas) */
  const all = () => Object.values(G).flatMap(g => g.children);
  const freed = new Set();
  let made = [], leaks = 0, gAnt = 0;
  for (let k = 0; k < 50; k++) {
    rebuildScene();
    const now = new Set(all().flatMap(o => [o.geometry, o.material]));
    leaks += made.filter(x => !now.has(x) && !freed.has(x)).length;
    made = [...now];
    for (const x of made) if (!x._w) { x._w = true; x.addEventListener('dispose', () => freed.add(x)); }
    if (k === 0) gAnt = all().length;
  }
  ok('50 reconstrucciones: nada que salga de la escena queda sin liberar', leaks === 0, `${leaks}`);
  ok('50 reconstrucciones: la escena no crece', all().length === gAnt, `${gAnt} -> ${all().length}`);
}

console.log(fails ? `\n${fails} PRUEBA(S) FALLIDAS` : '\ntodas las pruebas de modos pasaron');
process.exit(fails ? 1 : 0);
