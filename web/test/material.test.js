/* Pruebas del motor de material.   node test/material.test.js  (sale 1 si falla) */
import { MATERIALS, normMatDef, normMaterials, findMat, toMat, matchMat } from '../src/engine/materials.ts';
import { sectionProps, bendLoads, stockPlan, resistance, thermal } from '../src/engine/secprops.ts';
import { ENDS_DEFAULT, normEnds, endNormal, endExtra, normBarMarks, placeMark, holesMass, markWarnings,
         markSpacing } from '../src/engine/barmarks.ts';
import { normSection } from '../src/engine/section.ts';
import { MAT_DEFAULT } from '../src/engine/pins.ts';
import { demoModel } from '../src/engine/model.ts';
import { buildPath, developedLength, legSpans } from '../src/engine/kinematics.ts';

let fails = 0;
function ok(name, cond, detail = '') {
  console.log(`${cond ? ' PASA' : 'FALLA'}  ${name}${detail ? '   ' + detail : ''}`);
  if (!cond) fails++;
}
const near = (a, b, rel = 1e-9) => Math.abs(a - b) <= rel * Math.max(1, Math.abs(b));
const PI = Math.PI;

console.log('— materiales —');
ok('entre 16 y 20 de fábrica', MATERIALS.length >= 16 && MATERIALS.length <= 20, `${MATERIALS.length}`);
ok('ids únicos', new Set(MATERIALS.map(m => m.id)).size === MATERIALS.length);
ok('coherencia: uts ≥ límite, E/rho positivos',
   MATERIALS.every(m => m.uts >= m.yield && m.E > 0 && m.rho > 0 && m.nu > 0 && m.nu < 0.5));
ok('cada uno se reconoce a sí mismo', MATERIALS.every(m => matchMat(toMat(m)) === m.id),
   MATERIALS.filter(m => matchMat(toMat(m)) !== m.id).map(m => m.id).join());
ok('MAT_DEFAULT es 6061-T6', matchMat(MAT_DEFAULT) === 'al-6061-t6');
ok('toMat conserva sbFac', toMat(findMat('ss-304'), { ...MAT_DEFAULT, sbFac: 1.4 }).sbFac === 1.4);
ok('toMat sin previo: sbFac 1', toMat(findMat('ss-304')).sbFac === 1);
ok('material tocado = personalizado', matchMat({ E: 70123, yield: 240, rho: 2700 }) === null);
const own = normMaterials([{ id: 'al-6061-t6', name: 'mío', E: 68000, yield: 200, rho: 2700 },
                           { id: 'x' }, { id: 'x' }, null, 7]);
ok('no pisa los de fábrica y ids únicos', own.map(m => m.id).join() === 'al-6061-t6-2,x,x-2', own.map(m => m.id).join());
ok('normalizar dos veces no cambia', JSON.stringify(normMaterials(own)) === JSON.stringify(own));
ok('tope 100', normMaterials(Array.from({ length: 150 }, (_, i) => ({ id: 'u' + i }))).length === 100);
ok('findMat de usuario', findMat('x', own)?.user === true && findMat('nada', own) === null);
ok('basura no envenena', normMatDef(null) === null && Number.isFinite(normMatDef({ E: 'abc', uts: NaN }).uts));

console.log('\n— sección —');
const rect = normSection({ kind: 'rect', width: 40, thickness: 12 });
let p = sectionProps(rect, { rho: 2700 }, 1000);
ok('rect A y perímetro', near(p.area, 480) && near(p.perimeter, 104));
ok('rect I = bh³/12', near(p.Iflat, 40 * 12 ** 3 / 12) && near(p.Iedge, 12 * 40 ** 3 / 12));
ok('rect W = bh²/6', near(p.Wflat, 40 * 144 / 6) && near(p.Wedge, 12 * 1600 / 6));
ok('rect Z = bh²/4', near(p.Zflat, 40 * 144 / 4) && near(p.Zedge, 12 * 1600 / 4));
ok('rect radio de giro h/√12', near(p.rFlat, 12 / Math.sqrt(12)) && near(p.rEdge, 40 / Math.sqrt(12)));
ok('rect J Roark', near(p.J, 40 * 1728 * (1 / 3 - 0.21 * 0.3 * (1 - 0.3 ** 4 / 12))));
ok('rect kg/m, masa, superficie', near(p.kgm, 1.296) && near(p.mass, 1.296) && near(p.surface, 1040));
ok('sin densidad: masa 0', sectionProps(rect, {}, 1000).mass === 0);
const tube = normSection({ kind: 'rect', width: 40, thickness: 20, wall: 2 });
p = sectionProps(tube, { rho: 2700 }, 500);
ok('tubo rect A, I', near(p.area, 800 - 36 * 16) && near(p.Iflat, (40 * 8000 - 36 * 4096) / 12)
   && near(p.Iedge, (20 * 64000 - 16 * 46656) / 12));
ok('tubo rect Z', near(p.Zflat, (40 * 400 - 36 * 256) / 4) && near(p.Zedge, (20 * 1600 - 16 * 1296) / 4));
ok('tubo rect W', near(p.Wflat, p.Iflat / 10) && near(p.Wedge, p.Iedge / 20));
ok('tubo rect J Bredt', near(p.J, 4 * (38 * 18) ** 2 * 2 / (2 * 56)));
const rnd = normSection({ kind: 'round', width: 20 });
p = sectionProps(rnd, { rho: 8890 }, 1000);
ok('redonda W = πD³/32', near(p.Wflat, PI * 8000 / 32) && near(p.Wedge, p.Wflat));
ok('redonda Z = D³/6, J = πD⁴/32', near(p.Zflat, 8000 / 6) && near(p.J, PI * 160000 / 32));
const pipe = normSection({ kind: 'round', width: 20, wall: 2 });
p = sectionProps(pipe, { rho: 2700 }, 1000);
ok('tubo redondo', near(p.area, PI / 4 * (400 - 256)) && near(p.Wflat, PI * (160000 - 65536) / (32 * 20))
   && near(p.Zflat, (8000 - 4096) / 6) && near(p.J, PI * (160000 - 65536) / 32));
const bl = bendLoads(rect, { yield: 240 });
ok('momentos N·m', near(bl.yieldFlat, 230.4) && near(bl.plasticFlat, 345.6)
   && near(bl.yieldEdge, 768) && near(bl.plasticEdge, 1152));

console.log('\n— material bruto, resistencia, térmica —');
let sp = stockPlan(1000, 13, 6000, 3, 0);
ok('sin mordaza', sp.perBar === 5 && sp.bars === 3 && near(sp.leftover, 985) && near(sp.leftoverLast, 2991)
   && near(sp.use, 100 * 13000 / 18000), JSON.stringify(sp));
ok('ajuste exacto sin mordaza', stockPlan(1000, 6, 6015, 3, 0).perBar === 6);
ok('con mordaza corta también la última', stockPlan(1000, 1, 1100, 3, 100).perBar === 0);
ok('datos inservibles: ceros', stockPlan(0, 1, 6000).bars === 0 && stockPlan(7000, 1, 6000).bars === 0);
ok('resistencia', near(resistance(rect, 1000, 100), 1000 / 58 / 480));
ok('resistencia sin dato', resistance(rect, 1000) === null);
ok('térmica', near(thermal(1000, 23.6, 10), 0.236));

console.log('\n— extremos —');
ok('cuadrados por defecto', ENDS_DEFAULT.a.kind === 'square' && endNormal(ENDS_DEFAULT, 'a').x === -1
   && endExtra(rect, ENDS_DEFAULT.b).max === 0);
const ends = normEnds({ a: { kind: 'miter', aFlat: 45 }, b: { kind: 'miter', aFlat: 30, aEdge: 90 } });
ok('tope ±75', ends.b.aEdge === 75);
const na = endNormal(ends, 'a');
ok('normal inglete a', near(na.x, -Math.SQRT1_2) && near(na.y, -Math.SQRT1_2) && near(na.z, 0));
const ex = endExtra(rect, ends.a);
ok('45° de plano: ±6', near(ex.max, 6) && near(ex.min, -6));
ok('normal ⟂ a la tapa', ex.pts.every(q => near(na.x * (-q.dx) + na.y * q.y + na.z * q.z,
   na.x * (-ex.pts[0].dx) + na.y * ex.pts[0].y + na.z * ex.pts[0].z)));
/* inglete: el volumen no cambia (integral numérica de dx sobre la sección) */
let sum = 0;
const tf = Math.tan(30 * PI / 180), te = Math.tan(75 * PI / 180);
for (let i = 0; i < 50; i++) for (let j = 0; j < 50; j++) sum += (-6 + 12 * (i + 0.5) / 50) * tf + (-20 + 40 * (j + 0.5) / 50) * te;
ok('inglete compuesto no cambia volumen', Math.abs(sum) < 1e-6 && near(endExtra(rect, ends.b).pts.reduce((a, q) => a + q.dx, 0), 0));
const nose = endExtra(rect, normEnds({ a: { kind: 'round' } }).a);
ok('punta redonda rebaja medio ancho', nose.min === -20 && nose.max === 0);

console.log('\n— marcas —');
const straight = { ...demoModel(), bends: [], tail: 500, section: rect };
const marks = normBarMarks([
  { id: 'h', kind: 'hole', at: 100, dia: 10, through: true },
  { id: 'h', kind: 'hole', at: 200, from: 'end', face: 'W-', off: 3, dia: 5, color: 'url(x)' },
]);
ok('saneo: ids únicos y color', marks[1].id === 'h-2' && marks[1].color.startsWith('#'));
ok('tope 200', normBarMarks(Array(300).fill({})).length === 200);
let q = placeMark(straight, marks[0]);
ok('recta, T+', near(q.p.x, 100) && near(q.p.y, 6) && near(q.p.z, 0) && near(q.n.y, 1) && q.ok && q.zone === 'leg');
q = placeMark(straight, marks[1]);
ok('desde el final, W-', near(q.p.x, 300) && near(q.p.y, 3) && near(q.p.z, -20) && q.ok, `${q.p.toArray()}`);
ok('fuera de cara', placeMark(straight, { ...marks[0], off: 18 }).warn === 'offEdge');
ok('fuera de la barra', placeMark(straight, { ...marks[0], at: 600 }).warn === 'offEdge');
q = placeMark({ ...straight, section: rnd }, { ...marks[0], off: 6, dia: 2 });
ok('redonda: sobre la superficie', near(Math.hypot(q.p.y, q.p.z), 10) && near(q.n.length(), 1));
const sp2 = markSpacing(straight, marks);
ok('separación en recta', sp2.length === 1 && near(sp2[0].dev, 200) && near(sp2[0].straight, Math.hypot(200, 3, 20)));

const M = demoModel();
const L = developedLength(M), legs = legSpans(M), S = buildPath(M).samples;
const mid = (legs[0][1] + legs[1][0]) / 2;
q = placeMark(M, { ...marks[0], at: mid }, S);
ok('barreno en doblez avisa', q.zone === 'bend' && q.index === 0 && q.warn === 'inBend' && !q.ok);
ok('raya en doblez no avisa', placeMark(M, { ...marks[0], kind: 'mark', at: mid }, S).warn === null);
ok('el diámetro invade el arco', placeMark(M, { ...marks[0], at: legs[0][1] - 2 }, S).zone === 'bend');
q = placeMark(M, { ...marks[0], at: L }, S);
ok('cabo final', q.zone === 'leg' && q.index === M.bends.length);
const c = S[S.length - 1];
ok('la marca sigue a la pieza', q.p.distanceTo(c.p.clone().addScaledVector(c.y, M.section.thickness / 2)) < 1e-9);
const bowed = { ...straight, _bow: [{ dir: 'T', shape: 'arc', at: 0, len: 0, dev: 5 }] };
ok('respeta _bow', Math.abs(placeMark(bowed, { ...marks[0], at: 250 }).p.y - 6) > 1);
const d = markSpacing(M, [{ ...marks[0], id: 'a', at: 10 }, { ...marks[0], id: 'b', at: L - 10 }]);
ok('recta ≤ desarrollada tras doblar', d[0].straight <= d[0].dev);
ok('masa de barrenos', near(holesMass(rect, [marks[0]], 2700), PI / 4 * 100 * 12 * 2700e-9));
ok('barreno en tubo: dos paredes', near(holesMass(tube, [marks[0]], 2700), PI / 4 * 100 * 4 * 2700e-9));
ok('ciego no cuenta', holesMass(rect, [{ ...marks[0], through: false }], 2700) === 0);

const wm = normBarMarks([
  { id: 'a', kind: 'hole', at: 100, dia: 10 }, { id: 'b', kind: 'hole', at: 106, dia: 10 },
  { id: 'c', kind: 'hole', at: 6, dia: 10 }, { id: 'd', kind: 'hole', at: 300, off: 19, dia: 10 },
  { id: 'e', kind: 'mark', at: 900 }, { id: 'f', kind: 'hole', at: 200, off: 11, dia: 10 },
]);
const wr = markWarnings(straight, wm);
const wj = id => wr.get(id).join();
ok('avisos: se pisan, punta, cara, fuera', wj('a') === 'overlap' && wj('b') === 'overlap' && wj('c') === 'nearEdge'
   && wj('d') === 'offFace' && wj('e') === 'out' && wj('f') === 'nearEdge', [...wr].map(([k, v]) => k + ':' + v).join(' '));

console.log(fails ? `\n${fails} FALLAS` : '\ntodas las pruebas pasaron');
process.exit(fails ? 1 : 0);
